"""
Test helpers: mint tokens for *real* users.

Since P0-D, ``get_current_active_user`` requires the token's user to exist in the
database and be active, so tests can no longer sign tokens for random UUIDs.
"""

import os
import uuid
from typing import Dict, Tuple

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.auth.jwt import create_tokens_for_user
from app.models.user import User, UserRole


def create_user(role: str = "analyst", is_active: bool = True, sync_url: str = None) -> User:
    """Insert a user row directly (bypassing the API / rate limits) and return it."""
    engine = create_engine(sync_url or os.environ["DATABASE_SYNC_URL"])
    suffix = uuid.uuid4().hex[:10]
    try:
        with Session(engine, expire_on_commit=False) as session:
            user = User(
                email=f"{role}-{suffix}@contexta.io",
                username=f"{role}_{suffix}",
                hashed_password="not-a-real-hash",
                full_name=f"Test {role}",
                role=UserRole(role),
                is_active=is_active,
            )
            session.add(user)
            session.commit()
            return user
    finally:
        engine.dispose()


def auth_headers_for(user: User) -> Dict[str, str]:
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    tokens = create_tokens_for_user(user_id=str(user.id), email=user.email, role=role)
    return {"Authorization": f"Bearer {tokens.access_token}"}


def make_auth_headers(role: str = "analyst", sync_url: str = None) -> Dict[str, str]:
    """Create a real user with ``role`` and return Bearer headers for it."""
    return auth_headers_for(create_user(role=role, sync_url=sync_url))


def make_user_and_tokens(role: str = "analyst", sync_url: str = None) -> Tuple[User, object]:
    user = create_user(role=role, sync_url=sync_url)
    role_value = user.role.value if hasattr(user.role, "value") else str(user.role)
    return user, create_tokens_for_user(user_id=str(user.id), email=user.email, role=role_value)
