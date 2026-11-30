"""Deadline CRUD with reminder metadata."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Deadline, ResearchProject, User
from app.schemas import DeadlineCreate, DeadlineUpdate
from app.services.notification_service import notify
from app.utils.serializers import deadline_out

router = APIRouter(prefix="/deadlines", tags=["Deadlines"])


def _utc_naive(value: datetime) -> datetime:
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _owned_deadline(db: Session, deadline_id: str, user: User) -> Deadline:
    deadline = db.query(Deadline).filter(Deadline.id == deadline_id, Deadline.user_id == user.id).first()
    if deadline is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deadline not found.")
    return deadline


@router.get("", summary="List research deadlines")
def list_deadlines(
    status_filter: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Deadline).filter(Deadline.user_id == user.id)
    if status_filter in {"active", "completed"}:
        query = query.filter(Deadline.status == status_filter)
    deadlines = query.order_by(Deadline.due_at.asc()).all()
    now = datetime.utcnow()
    return {
        "items": [deadline_out(deadline, now) for deadline in deadlines],
        "total": len(deadlines),
        "upcoming": sum(1 for d in deadlines if d.status == "active" and d.due_at >= now),
        "overdue": sum(1 for d in deadlines if d.status == "active" and d.due_at < now),
    }


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a deadline and in-app reminder")
def create_deadline(
    payload: DeadlineCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.project_id:
        project = (
            db.query(ResearchProject)
            .filter(ResearchProject.id == payload.project_id, ResearchProject.user_id == user.id)
            .first()
        )
        if project is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    due_at = _utc_naive(payload.due_at)
    deadline = Deadline(
        user_id=user.id,
        project_id=payload.project_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        due_at=due_at,
        reminder_minutes=payload.reminder_minutes,
        status="active",
    )
    db.add(deadline)
    db.commit()
    db.refresh(deadline)
    notify(
        db,
        user.id,
        "Reminder scheduled",
        f"“{deadline.title}” is due {due_at.strftime('%d %b %Y, %H:%M')} UTC. "
        f"A reminder will fire {deadline.reminder_minutes} minutes before (while the backend runs).",
        notification_type="deadline",
        link="/schedule",
    )
    return deadline_out(deadline)


@router.put("/{deadline_id}", summary="Update or complete a deadline")
def update_deadline(
    deadline_id: str,
    payload: DeadlineUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    deadline = _owned_deadline(db, deadline_id, user)
    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is not None:
        deadline.title = data["title"].strip()
    if "description" in data and data["description"] is not None:
        deadline.description = data["description"].strip()
    if "due_at" in data and data["due_at"] is not None:
        deadline.due_at = _utc_naive(data["due_at"])
        deadline.notified_at = None
    if "reminder_minutes" in data and data["reminder_minutes"] is not None:
        deadline.reminder_minutes = data["reminder_minutes"]
        deadline.notified_at = None
    if "status" in data and data["status"] is not None:
        deadline.status = data["status"]
    db.commit()
    db.refresh(deadline)
    return deadline_out(deadline)


@router.delete("/{deadline_id}", summary="Delete a deadline")
def delete_deadline(
    deadline_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    deadline = _owned_deadline(db, deadline_id, user)
    db.delete(deadline)
    db.commit()
    return {"deleted": True, "id": deadline_id}
