"""In-app notification helpers that respect user preferences."""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.database.models import Notification, User


def notify(
    db: Session,
    user_id: str,
    title: str,
    message: str,
    *,
    notification_type: str = "info",
    link: str | None = None,
) -> Notification | None:
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        return None
    prefs = user.notification_prefs or {}
    if prefs.get("in_app") is False:
        return None
    if notification_type == "new_paper" and prefs.get("new_papers") is False:
        return None
    if notification_type == "deadline" and prefs.get("deadlines") is False:
        return None
    notification = Notification(
        user_id=user_id,
        title=title[:300],
        message=message[:4000],
        type=notification_type,
        link=link,
    )
    db.add(notification)
    db.commit()
    db.refresh(notification)
    return notification
