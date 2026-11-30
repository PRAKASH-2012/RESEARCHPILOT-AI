"""Deadline reminder scheduler (runs only while the backend process is alive)."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from app.database.connection import SessionLocal
from app.database.models import Deadline
from app.services.notification_service import notify

logger = logging.getLogger(__name__)


def check_due_deadlines() -> dict:
    db = SessionLocal()
    notified = 0
    try:
        now = datetime.utcnow()
        deadlines = (
            db.query(Deadline)
            .filter(Deadline.status == "active", Deadline.notified_at.is_(None))
            .all()
        )
        for deadline in deadlines:
            trigger_at = deadline.due_at - timedelta(minutes=max(0, deadline.reminder_minutes))
            if trigger_at > now:
                continue
            overdue = deadline.due_at < now
            when = deadline.due_at.strftime("%d %b %Y, %H:%M")
            notify(
                db,
                deadline.user_id,
                f"Deadline {'overdue' if overdue else 'approaching'}: {deadline.title}",
                f"“{deadline.title}” is due {when} UTC"
                + (" and is now overdue." if overdue else f" (in less than {deadline.reminder_minutes} minutes)."),
                notification_type="deadline",
                link="/schedule",
            )
            deadline.notified_at = now
            notified += 1
        db.commit()
        if notified:
            logger.info("Sent %s deadline reminder(s).", notified)
        return {"notified": notified}
    except Exception:
        logger.exception("Deadline reminder job failed")
        db.rollback()
        return {"notified": 0, "error": "deadline job failed"}
    finally:
        db.close()
