"""
Create an administrator, or promote / reset an existing account.

No account is seeded and ``/api/auth/register`` only ever creates analysts, so a
new deployment gets its first admin from here. Run from ``backend/``:

    python scripts/create_admin.py --email admin@example.com --username admin

The password is prompted for, or read from ADMIN_PASSWORD when not interactive. It
is never accepted as an argument (arguments end up in shell history and `ps`).
"""

import argparse
import asyncio
import getpass
import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from sqlalchemy import select  # noqa: E402

from app.auth.password import hash_password  # noqa: E402
from app.ledger.chain import LedgerEventTypes  # noqa: E402
from app.models.user import User, UserRole  # noqa: E402
from app.services.ledger_service import LedgerService  # noqa: E402

MIN_PASSWORD_LENGTH = 12


async def create_admin(db, email: str, username: str, password: str, full_name: str = "Administrator") -> str:
    """Create or promote the account, record it in the ledger, return "created" or "updated"."""
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters")

    user = await db.scalar(select(User).where(User.email == email))
    outcome = "updated" if user else "created"
    if user is None:
        if await db.scalar(select(User).where(User.username == username)):
            raise ValueError(f"Username '{username}' is already taken by another account")
        user = User(email=email, username=username, full_name=full_name)
        db.add(user)
    user.hashed_password = hash_password(password)
    user.role = UserRole.ADMIN
    user.is_active = True
    user.is_verified = True
    await db.flush()
    await LedgerService(db).append_block(
        action_type=LedgerEventTypes.ACCESS_GRANTED,
        actor="system:create_admin",
        resource_type="user",
        resource_id=str(user.id),
        data={"user_id": str(user.id), "email": email, "action": f"admin_{outcome}"},
    )
    await db.commit()
    return outcome


async def _main(args: argparse.Namespace, password: str) -> None:
    from app.database import AsyncSessionLocal, close_db

    try:
        async with AsyncSessionLocal() as db:
            outcome = await create_admin(db, args.email, args.username, password, args.full_name)
        print(f"Admin {outcome}: {args.email}")
    finally:
        await close_db()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create or promote a CONTEXTA administrator")
    parser.add_argument("--email", required=True)
    parser.add_argument("--username", required=True)
    parser.add_argument("--full-name", default="Administrator")
    cli_args = parser.parse_args()

    secret = os.environ.get("ADMIN_PASSWORD")
    if not secret:
        secret = getpass.getpass("Password: ")
        if secret != getpass.getpass("Repeat password: "):
            sys.exit("Passwords do not match")
    try:
        asyncio.run(_main(cli_args, secret))
    except ValueError as exc:
        sys.exit(str(exc))
