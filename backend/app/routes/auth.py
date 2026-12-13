"""Authentication endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import User
from ..schemas import LoginIn, RegisterIn
from ..security import (
    create_token,
    current_user_optional,
    find_user,
    hash_password,
    valid_email,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _user_dict(user: User) -> dict:
    return {"id": user.id, "email": user.email, "name": user.name}


@router.post("/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    if not valid_email(email):
        raise HTTPException(422, "Enter a valid email address")
    if find_user(db, email):
        raise HTTPException(409, "An account with this email already exists")
    try:
        password_hash = hash_password(body.password)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    user = User(email=email, name=body.name.strip() or email.split("@")[0], password_hash=password_hash)
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"token": create_token(user), "user": _user_dict(user)}


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = find_user(db, body.email)
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")
    if not user.is_active:
        raise HTTPException(403, "Account disabled")
    return {"token": create_token(user), "user": _user_dict(user)}


@router.get("/me")
def me(user: User | None = Depends(current_user_optional)):
    return {"user": _user_dict(user) if user else None, "auth_required": settings.auth_required}


@router.get("/config")
def auth_config():
    return {
        "auth_required": settings.auth_required,
        "demo": (
            {"email": settings.demo_email, "password": settings.demo_password}
            if settings.seed_demo
            else None
        ),
    }
