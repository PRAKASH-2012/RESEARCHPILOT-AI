"""Authentication endpoints (local email/password + seeded demo account)."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.config import settings
from app.database.connection import get_db
from app.database.models import User
from app.schemas import LoginIn, ProfileUpdate, RegisterIn
from app.utils.security import create_access_token, hash_password, verify_password
from app.utils.serializers import user_out

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["Authentication"])


def _token_response(user: User) -> dict:
    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": user_out(user),
    }


@router.post("/register", summary="Create a local ResearchPilot account")
def register(payload: RegisterIn, db: Session = Depends(get_db)) -> dict:
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        citation_format="APA",
        notification_prefs={"in_app": True, "deadlines": True, "new_papers": True},
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return _token_response(user)


@router.post("/login", summary="Sign in with email and password")
def login(payload: LoginIn, db: Session = Depends(get_db)) -> dict:
    user = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is disabled.")
    return _token_response(user)


@router.post("/demo", summary="Enter the seeded demo workspace")
def demo_login(db: Session = Depends(get_db)) -> dict:
    email = settings.demo_email.lower()
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(
            email=email,
            full_name="Demo Researcher",
            password_hash=hash_password(settings.demo_password),
            citation_format="APA",
            notification_prefs={"in_app": True, "deadlines": True, "new_papers": True},
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    return _token_response(user)


@router.get("/me", summary="Current authenticated user")
def me(user: User = Depends(get_current_user)) -> dict:
    return user_out(user)


@router.put("/profile", summary="Update profile and preferences")
def update_profile(
    payload: ProfileUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.citation_format is not None:
        user.citation_format = payload.citation_format
    if payload.notification_prefs is not None:
        allowed = {"in_app", "deadlines", "new_papers"}
        merged = dict(user.notification_prefs or {})
        merged.update({key: bool(value) for key, value in payload.notification_prefs.items() if key in allowed})
        user.notification_prefs = merged
    db.commit()
    db.refresh(user)
    return user_out(user)
