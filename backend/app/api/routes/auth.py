"""
Contexta Backend - Authentication Routes

Handles user authentication, registration, and token management.
"""

from typing import Optional
import uuid
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
import structlog

from app.database import get_db
from app.models.user import User, UserRole
from app.schemas.user import UserCreate, UserResponse, UserLogin
from app.auth.jwt import (
    create_access_token,
    create_refresh_token,
    verify_token,
    Token,
    create_tokens_for_user,
    get_current_active_user,
    revoke_token,
    TokenData,
)
from app.auth.password import hash_password, verify_password
from app.ledger.chain import LedgerEventTypes
from app.services.ledger_service import LedgerService  # persistent audit ledger

logger = structlog.get_logger()
router = APIRouter()


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def register_user(
    user_data: UserCreate,
    db: AsyncSession = Depends(get_db)
):
    """
    Register a new user.
    
    - **email**: User's email address (must be unique)
    - **password**: User's password (min 8 characters)
    - **full_name**: User's full name
    """
    # Check if user already exists
    result = await db.execute(select(User).where(User.email == user_data.email))
    existing_user = result.scalar_one_or_none()
    
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered"
        )
    
    # Check if username already exists
    result = await db.execute(select(User).where(User.username == user_data.username))
    existing_username = result.scalar_one_or_none()
    
    if existing_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username already taken"
        )
    
    # Create new user
    user = User(
        email=user_data.email,
        username=user_data.username,
        hashed_password=hash_password(user_data.password),
        full_name=user_data.full_name,
        role=UserRole.ANALYST  # Default role
    )
    
    db.add(user)
    await db.flush()

    # Log to the persistent ledger in the same transaction as the new user
    await LedgerService(db).append_block(
        action_type=LedgerEventTypes.ACCESS_GRANTED,
        actor="system",
        resource_type="user",
        resource_id=str(user.id),
        data={
            "user_id": str(user.id),
            "email": user.email,
            "action": "user_registered"
        },
    )

    await db.commit()
    await db.refresh(user)
    
    logger.info("User registered", user_id=str(user.id), email=user.email)
    
    return user


@router.post("/login", response_model=Token)
async def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db)
):
    """
    Authenticate user and return tokens.
    
    Uses OAuth2 password flow.
    """
    # Find user
    result = await db.execute(select(User).where(User.email == form_data.username))
    user = result.scalar_one_or_none()
    
    if not user or not verify_password(form_data.password, user.hashed_password):
        logger.warning("Login failed", email=form_data.username)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is disabled"
        )
    
    # Create tokens
    tokens = create_tokens_for_user(
        user_id=str(user.id),
        email=user.email,
        role=user.role.value
    )
    
    # Log to the persistent ledger
    await LedgerService(db).append_block(
        action_type=LedgerEventTypes.USER_LOGIN,
        actor=str(user.id),
        resource_type="user",
        resource_id=str(user.id),
        data={
            "user_id": str(user.id),
            "email": user.email
        },
    )
    
    logger.info("User logged in", user_id=str(user.id), email=user.email)
    
    return tokens


class RefreshRequest(BaseModel):
    """JSON body for token refresh (and optional refresh token on logout)."""
    refresh_token: Optional[str] = None


@router.post("/refresh", response_model=Token)
async def refresh_tokens(
    body: Optional[RefreshRequest] = Body(None),
    refresh_token: Optional[str] = Query(
        None, description="Deprecated: send {\"refresh_token\": ...} in the JSON body instead"
    ),
    db: AsyncSession = Depends(get_db)
):
    """
    Exchange a valid refresh token for a new access/refresh token pair.

    The refresh token is read from the JSON body ``{"refresh_token": "..."}``;
    the ``?refresh_token=`` query parameter is still accepted for older clients.
    The presented refresh token is revoked (rotation), so it can't be reused.
    """
    presented = (body.refresh_token if body else None) or refresh_token
    if not presented:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="refresh_token is required"
        )

    # Verify refresh token (signature, expiry, type, revocation)
    token_data = verify_token(presented, token_type="refresh")
    
    # Verify user still exists and is active
    try:
        user_uuid = uuid.UUID(str(token_data.user_id))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID in token"
        )
    result = await db.execute(
        select(User).where(User.id == user_uuid)
    )
    user = result.scalar_one_or_none()
    
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or inactive"
        )
    
    # Create new tokens, then retire the presented refresh token (rotation)
    tokens = create_tokens_for_user(
        user_id=str(user.id),
        email=user.email,
        role=user.role.value
    )
    revoke_token(token_data)

    logger.debug("Token refreshed", user_id=str(user.id))

    return tokens


@router.get("/me", response_model=UserResponse)
async def get_current_user_info(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get current authenticated user's information.
    """
    try:
        user_uuid = uuid.UUID(str(current_user.user_id))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID in token"
        )
    result = await db.execute(
        select(User).where(User.id == user_uuid)
    )
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )
    
    return user


@router.post("/logout")
async def logout(
    body: Optional[RefreshRequest] = Body(None),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Log out: revoke the current access token and, if sent as
    ``{"refresh_token": "..."}``, that refresh token too (only if it is valid and
    belongs to the same user). The logout is recorded in the audit ledger.
    """
    revoke_token(current_user)

    refresh_revoked = False
    if body and body.refresh_token:
        try:
            refresh_data = verify_token(body.refresh_token, token_type="refresh")
        except HTTPException:
            refresh_data = None  # already invalid/expired/revoked: nothing to do
        if refresh_data and refresh_data.user_id == current_user.user_id:
            revoke_token(refresh_data)
            refresh_revoked = True

    # Log to the persistent ledger
    await LedgerService(db).append_block(
        action_type=LedgerEventTypes.USER_LOGOUT,
        actor=current_user.user_id,
        resource_type="user",
        resource_id=current_user.user_id,
        data={
            "user_id": current_user.user_id,
            "email": current_user.email,
            "refresh_token_revoked": refresh_revoked,
        },
    )

    logger.info("User logged out", user_id=current_user.user_id, refresh_revoked=refresh_revoked)

    return {
        "message": "Successfully logged out",
        "access_token_revoked": True,
        "refresh_token_revoked": refresh_revoked,
    }
