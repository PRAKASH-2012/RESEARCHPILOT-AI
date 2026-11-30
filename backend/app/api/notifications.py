"""In-app notifications."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Notification, User
from app.schemas import NotificationReadIn
from app.utils.serializers import notification_out

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("", summary="List notifications and unread count")
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(default=30, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Notification).filter(Notification.user_id == user.id)
    unread_count = query.filter(Notification.is_read.is_(False)).count()
    if unread_only:
        query = query.filter(Notification.is_read.is_(False))
    items = query.order_by(Notification.created_at.desc()).limit(limit).all()
    return {"items": [notification_out(n) for n in items], "unread_count": unread_count}


@router.post("/read", summary="Mark notifications as read")
def mark_read(
    payload: NotificationReadIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read.is_(False))
    if payload.mark_all:
        count = query.update({Notification.is_read: True}, synchronize_session=False)
    elif payload.ids:
        count = query.filter(Notification.id.in_(payload.ids)).update(
            {Notification.is_read: True}, synchronize_session=False
        )
    else:
        count = 0
    db.commit()
    unread = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.is_read.is_(False))
        .count()
    )
    return {"updated": count, "unread_count": unread}


@router.delete("/{notification_id}", summary="Delete a notification")
def delete_notification(
    notification_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    notification = (
        db.query(Notification)
        .filter(Notification.id == notification_id, Notification.user_id == user.id)
        .first()
    )
    if notification is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    db.delete(notification)
    db.commit()
    return {"deleted": True, "id": notification_id}
