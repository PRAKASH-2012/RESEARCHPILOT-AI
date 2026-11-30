"""Publication monitor CRUD and manual checks."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import ResearchMonitor, User
from app.schemas import MonitorCreate, MonitorUpdate
from app.utils.serializers import monitor_out

router = APIRouter(prefix="/monitors", tags=["Publication Monitoring"])


def _owned_monitor(db: Session, monitor_id: str, user: User) -> ResearchMonitor:
    monitor = (
        db.query(ResearchMonitor)
        .filter(ResearchMonitor.id == monitor_id, ResearchMonitor.user_id == user.id)
        .first()
    )
    if monitor is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research monitor not found.")
    return monitor


@router.get("", summary="List publication monitors")
def list_monitors(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    monitors = (
        db.query(ResearchMonitor)
        .filter(ResearchMonitor.user_id == user.id)
        .order_by(ResearchMonitor.created_at.desc())
        .all()
    )
    return {"items": [monitor_out(m) for m in monitors], "total": len(monitors)}


@router.post("", status_code=status.HTTP_201_CREATED, summary="Subscribe to a research topic")
def create_monitor(
    payload: MonitorCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.year_to < payload.year_from:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="End year must be after start year.")
    monitor = ResearchMonitor(
        user_id=user.id,
        topic=payload.topic.strip(),
        keywords=payload.keywords,
        domain=payload.domain.strip() or "General",
        year_from=payload.year_from,
        year_to=payload.year_to,
        interval_minutes=payload.interval_minutes,
        active=True,
    )
    db.add(monitor)
    db.commit()
    db.refresh(monitor)
    return monitor_out(monitor)


@router.put("/{monitor_id}", summary="Pause, resume or adjust a monitor")
def update_monitor(
    monitor_id: str,
    payload: MonitorUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    monitor = _owned_monitor(db, monitor_id, user)
    if payload.active is not None:
        monitor.active = payload.active
    if payload.interval_minutes is not None:
        monitor.interval_minutes = payload.interval_minutes
    db.commit()
    db.refresh(monitor)
    return monitor_out(monitor)


@router.delete("/{monitor_id}", summary="Delete a publication monitor")
def delete_monitor(
    monitor_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    monitor = _owned_monitor(db, monitor_id, user)
    db.delete(monitor)
    db.commit()
    return {"deleted": True, "id": monitor_id}


@router.post("/{monitor_id}/check", summary="Run a monitor check immediately")
async def check_monitor_now(
    monitor_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    from app.automation.paper_monitor import check_monitor

    monitor = _owned_monitor(db, monitor_id, user)
    try:
        result = await check_monitor(db, monitor)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Monitor check failed: {exc}",
        ) from exc
    return {"monitor": monitor_out(monitor), **result}
