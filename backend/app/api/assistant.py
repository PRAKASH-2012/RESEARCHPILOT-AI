"""Multilingual (English/Tamil) research assistant with voice-mode telemetry."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import AssistantInteraction, User
from app.schemas import AssistantAskIn
from app.services.qa_service import answer_question, suggested_prompts
from app.utils.serializers import iso

router = APIRouter(prefix="/assistant", tags=["Multilingual Assistant"])


@router.get("/prompts", summary="Suggested grounded questions in English and Tamil")
def prompts(language: str = Query(default="en", pattern="^(en|ta)$")) -> dict:
    return {"language": language, "items": suggested_prompts(language)}


@router.post("/ask", summary="Ask the grounded assistant in English or Tamil")
async def ask_assistant(
    payload: AssistantAskIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.project_id:
        owned_project(db, payload.project_id, user)
    result = await answer_question(
        db,
        user,
        payload.question,
        project_id=payload.project_id,
        paper_ids=payload.paper_ids or None,
        language=payload.language,
    )
    interaction = AssistantInteraction(
        user_id=user.id,
        project_id=payload.project_id,
        language=payload.language,
        mode=payload.mode,
        question=payload.question,
        answer=result["answer"],
        citations=result["citations"],
        grounded=result["grounded"],
        refused=result["refused"],
        response_mode=result["mode"],
    )
    db.add(interaction)
    db.commit()
    db.refresh(interaction)
    return {
        **result,
        "id": interaction.id,
        "created_at": iso(interaction.created_at),
        "suggested_prompts": suggested_prompts(payload.language),
        "voice_note": (
            "Voice input/output uses the browser Web Speech API. The transcript is sent as text; "
            "no audio is stored by the backend."
        ),
    }


@router.get("/history", summary="Recent assistant interactions")
def history(
    project_id: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if project_id:
        owned_project(db, project_id, user)
    query = db.query(AssistantInteraction).filter(AssistantInteraction.user_id == user.id)
    if project_id:
        query = query.filter(AssistantInteraction.project_id == project_id)
    rows = query.order_by(AssistantInteraction.created_at.desc()).limit(limit).all()
    return {
        "items": [
            {
                "id": row.id,
                "project_id": row.project_id,
                "language": row.language,
                "mode": row.mode,
                "question": row.question,
                "answer": row.answer,
                "citations": row.citations or [],
                "grounded": bool(row.grounded),
                "refused": bool(row.refused),
                "response_mode": row.response_mode,
                "created_at": iso(row.created_at),
            }
            for row in rows
        ],
        "total": len(rows),
    }


@router.delete("/history", summary="Clear assistant history")
def clear_history(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(AssistantInteraction).filter(AssistantInteraction.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(AssistantInteraction.project_id == project_id)
    deleted = query.delete(synchronize_session=False)
    db.commit()
    return {"deleted": deleted}
