"""Personalized recommendations and feedback."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Paper, RecommendationFeedback, User
from app.schemas import RecommendationFeedbackIn
from app.services.recommendation_service import recommend_papers

router = APIRouter(prefix="/recommendations", tags=["Personalized Recommendations"])


@router.get("", summary="Rank library papers and optional arXiv discoveries against a project")
async def recommendations(
    project_id: str = Query(...),
    include_external: bool = Query(default=False),
    limit: int = Query(default=12, ge=1, le=30),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, project_id, user)
    return await recommend_papers(
        db,
        user,
        project,
        include_external=include_external,
        limit=limit,
    )


@router.post("/{paper_id}/feedback", summary="Save or dismiss a library recommendation")
def feedback(
    paper_id: str,
    payload: RecommendationFeedbackIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = db.query(Paper).filter(Paper.id == paper_id, Paper.user_id == user.id).first()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found in your library.")
    row = (
        db.query(RecommendationFeedback)
        .filter(
            RecommendationFeedback.user_id == user.id,
            RecommendationFeedback.paper_id == paper.id,
        )
        .first()
    )
    if row is None:
        row = RecommendationFeedback(user_id=user.id, paper_id=paper.id, action=payload.action)
        db.add(row)
    else:
        row.action = payload.action
    if payload.action == "save":
        paper.is_saved = True
    db.commit()
    return {"paper_id": paper.id, "action": row.action, "is_saved": bool(paper.is_saved)}


@router.delete("/feedback/{paper_id}", summary="Clear recommendation feedback for a paper")
def clear_feedback(
    paper_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    deleted = (
        db.query(RecommendationFeedback)
        .filter(
            RecommendationFeedback.user_id == user.id,
            RecommendationFeedback.paper_id == paper_id,
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted}
