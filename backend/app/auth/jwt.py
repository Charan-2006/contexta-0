"""
Contexta Backend - JWT Authentication

JWT token creation and verification utilities.
"""

from typing import Optional, List
from datetime import datetime, timedelta, timezone
import uuid
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.auth.revocation import is_jti_revoked, revoke_jti
from app.config import get_settings
from app.database import get_db
from app.models.user import User, UserRole

logger = structlog.get_logger()
settings = get_settings()

# OAuth2 scheme
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


class Token(BaseModel):
    """Token response model."""
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class TokenData(BaseModel):
    """Token payload data."""
    user_id: Optional[str] = None
    email: Optional[str] = None
    role: Optional[str] = None
    exp: Optional[datetime] = None
    jti: Optional[str] = None
    token_type: Optional[str] = None


def _new_jti() -> str:
    return str(uuid.uuid4())


def seconds_until(exp: Optional[datetime]) -> float:
    """Seconds from now until ``exp`` (0 if past/unknown) — the revocation TTL."""
    if exp is None:
        return 0.0
    return max((exp - datetime.now(timezone.utc)).total_seconds(), 0.0)


def revoke_token(token_data: "TokenData") -> None:
    """Revoke a verified token until it would have expired anyway."""
    revoke_jti(token_data.jti, seconds_until(token_data.exp))


def create_access_token(
    data: dict,
    expires_delta: Optional[timedelta] = None
) -> str:
    """
    Create a JWT access token.
    
    Args:
        data: Payload data to encode
        expires_delta: Optional custom expiration time
        
    Returns:
        Encoded JWT token
    """
    to_encode = data.copy()
    
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=settings.access_token_expire_minutes
        )
    
    to_encode.update({
        "exp": expire,
        "iat": datetime.now(timezone.utc),
        "type": "access",
        "jti": _new_jti(),
    })
    
    encoded_jwt = jwt.encode(
        to_encode,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm
    )
    
    logger.debug(
        "Access token created",
        user_id=data.get("sub"),
        expires=expire.isoformat()
    )
    
    return encoded_jwt


def create_refresh_token(
    data: dict,
    expires_delta: Optional[timedelta] = None
) -> str:
    """
    Create a JWT refresh token.
    
    Args:
        data: Payload data to encode
        expires_delta: Optional custom expiration time
        
    Returns:
        Encoded JWT refresh token
    """
    to_encode = data.copy()
    
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            days=settings.refresh_token_expire_days
        )
    
    to_encode.update({
        "exp": expire,
        "iat": datetime.now(timezone.utc),
        "type": "refresh",
        "jti": _new_jti(),
    })
    
    encoded_jwt = jwt.encode(
        to_encode,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm
    )
    
    logger.debug(
        "Refresh token created",
        user_id=data.get("sub"),
        expires=expire.isoformat()
    )
    
    return encoded_jwt


def verify_token(token: str, token_type: str = "access") -> TokenData:
    """
    Verify and decode a JWT token.
    
    Args:
        token: JWT token to verify
        token_type: Expected token type ('access' or 'refresh')
        
    Returns:
        Decoded token data
        
    Raises:
        HTTPException: If token is invalid
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm]
        )
        
        # Verify token type
        if payload.get("type") != token_type:
            logger.warning(
                "Token type mismatch",
                expected=token_type,
                actual=payload.get("type")
            )
            raise credentials_exception
        
        user_id: str = payload.get("sub")
        if user_id is None:
            raise credentials_exception

        # Every token we issue carries a jti; one without it can't be revoked.
        jti = payload.get("jti")
        if not jti:
            logger.warning("Token without jti rejected", user_id=user_id)
            raise credentials_exception

        if is_jti_revoked(jti):
            logger.warning("Revoked token rejected", user_id=user_id, token_type=token_type)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token has been revoked",
                headers={"WWW-Authenticate": "Bearer"},
            )

        token_data = TokenData(
            user_id=user_id,
            email=payload.get("email"),
            role=payload.get("role"),
            exp=datetime.fromtimestamp(payload.get("exp"), tz=timezone.utc),
            jti=jti,
            token_type=token_type,
        )

        return token_data
        
    except JWTError as e:
        logger.warning("JWT verification failed", error=str(e))
        raise credentials_exception


async def get_current_user(
    token: str = Depends(oauth2_scheme)
) -> TokenData:
    """
    FastAPI dependency to get current user from JWT token.
    
    Args:
        token: JWT token from request header
        
    Returns:
        Token data with user information
    """
    return verify_token(token, "access")


async def get_current_active_user(
    current_user: TokenData = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TokenData:
    """
    FastAPI dependency: the token's user must still exist and be active.

    Deleting or disabling a user takes effect on their very next request, even
    with an unexpired token. The returned role/email come from the database, so
    a role change (e.g. admin demoted to analyst) also applies immediately.

    Raises:
        HTTPException 401: user id malformed, user missing, or user disabled
    """
    inactive = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="User not found or inactive",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        user_uuid = uuid.UUID(str(current_user.user_id))
    except (ValueError, TypeError, AttributeError):
        raise inactive

    user = await db.get(User, user_uuid)
    if user is None or not user.is_active:
        logger.warning("Rejected token for missing/inactive user", user_id=current_user.user_id)
        raise inactive

    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    return current_user.model_copy(update={"role": role, "email": user.email})


def require_role(allowed_roles: List[UserRole]):
    """
    FastAPI dependency factory for role-based access control.
    
    Args:
        allowed_roles: List of roles that can access the endpoint
        
    Returns:
        Dependency function
        
    Usage:
        @router.get("/admin", dependencies=[Depends(require_role([UserRole.ADMIN]))])
    """
    async def role_checker(
        current_user: TokenData = Depends(get_current_active_user)
    ) -> TokenData:
        if current_user.role is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User role not found"
            )
        
        try:
            user_role = UserRole(current_user.role)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid user role"
            )
        
        if user_role not in allowed_roles:
            logger.warning(
                "Access denied - insufficient role",
                user_id=current_user.user_id,
                user_role=current_user.role,
                required_roles=[r.value for r in allowed_roles]
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions"
            )
        
        return current_user
    
    return role_checker


def create_tokens_for_user(
    user_id: str,
    email: str,
    role: str
) -> Token:
    """
    Create both access and refresh tokens for a user.
    
    Args:
        user_id: User's ID
        email: User's email
        role: User's role
        
    Returns:
        Token object with both tokens
    """
    token_data = {
        "sub": user_id,
        "email": email,
        "role": role
    }
    
    access_token = create_access_token(token_data)
    refresh_token = create_refresh_token(token_data)
    
    return Token(
        access_token=access_token,
        refresh_token=refresh_token,
        token_type="bearer",
        expires_in=settings.access_token_expire_minutes * 60
    )


# Optional auth scheme for demo purposes
oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


async def get_current_user_optional(
    token: Optional[str] = Depends(oauth2_scheme_optional)
) -> Optional[TokenData]:
    """
    FastAPI dependency to optionally get current user from JWT token.

    Never fabricates an identity: a missing or invalid Bearer token yields
    None, and callers must treat that as an anonymous request.

    Args:
        token: Optional JWT token from request header

    Returns:
        Token data with user information, or None if unauthenticated
    """
    if token is None:
        return None

    try:
        return verify_token(token, "access")
    except HTTPException:
        return None
