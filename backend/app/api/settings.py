"""Profile, integration status and connection tests. Never returns secrets."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.config import REPORT_DIR, STORAGE_DIR, UPLOAD_DIR, settings
from app.database.connection import check_database, get_db
from app.database.models import User
from app.schemas import ProfileUpdate
from app.services.ai_service import gemini
from app.utils.serializers import user_out

router = APIRouter(prefix="/settings", tags=["Settings"])


@router.get("/status", summary="Integration and configuration status (no secrets)")
def status(
    request: Request,
    user: User = Depends(get_current_user),
) -> dict:
    scheduler = getattr(request.app.state, "scheduler", None)
    return {
        "user": user_out(user),
        "gemini": {
            "configured": settings.gemini_configured,
            "model": settings.gemini_model,
            "mode": "Gemini-assisted" if settings.gemini_configured else "Extractive fallback",
        },
        "database": {
            "label": settings.database_label,
            "connected": check_database(),
            "supabase_configured": settings.supabase_configured,
            "using_supabase": settings.using_supabase,
        },
        "research_apis": {
            "arxiv": {"configured": True, "requires_key": False},
            "semantic_scholar": {
                "configured": True,
                "api_key_configured": bool(settings.semantic_scholar_api_key.strip()),
            },
            "crossref": {
                "configured": True,
                "mailto_configured": bool(settings.crossref_mailto.strip()),
            },
        },
        "scheduler": {
            "enabled": settings.scheduler_enabled,
            "running": bool(scheduler and scheduler.running),
            "monitor_interval_minutes": settings.monitor_interval_minutes,
            "monitor_scan_interval_minutes": settings.monitor_scan_interval_minutes,
            "deadline_check_interval_minutes": settings.deadline_check_interval_minutes,
            "note": (
                f"Monitors are scanned every {settings.monitor_scan_interval_minutes} minutes; "
                f"each monitor runs when its own interval (default {settings.monitor_interval_minutes} min) "
                "has elapsed. Scheduled tasks only run while the FastAPI backend is running."
            ),
        },
        "storage": {
            "root": str(STORAGE_DIR),
            "uploads": str(UPLOAD_DIR),
            "reports": str(REPORT_DIR),
            "max_pdf_mb": settings.max_pdf_mb,
        },
        "api": {"docs": "/docs", "version": settings.app_version},
    }


@router.put("/profile", summary="Update profile, citation format and notification preferences")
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


@router.post("/test-gemini", summary="Send a minimal live request to Gemini")
async def test_gemini(user: User = Depends(get_current_user)) -> dict:
    return await gemini.test_connection()


@router.post("/test-database", summary="Test the configured database connection")
def test_database(user: User = Depends(get_current_user)) -> dict:
    connected = check_database()
    return {
        "ok": connected,
        "label": settings.database_label,
        "message": "Database connection is healthy." if connected else "Database connection failed.",
    }
