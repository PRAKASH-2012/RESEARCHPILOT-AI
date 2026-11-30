"""Smart literature review generation and export."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import LiteratureReview, User
from app.schemas import ReviewGenerateIn
from app.services.review_service import generate_review
from app.utils.serializers import review_out

router = APIRouter(prefix="/reviews", tags=["Smart Literature Review"])


def _owned_review(db: Session, review_id: str, user: User) -> LiteratureReview:
    review = (
        db.query(LiteratureReview)
        .filter(LiteratureReview.id == review_id, LiteratureReview.user_id == user.id)
        .first()
    )
    if review is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Literature review not found.")
    return review


@router.post("/generate", status_code=status.HTTP_201_CREATED, summary="Generate a thematic, citation-backed review")
async def create_review(
    payload: ReviewGenerateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, payload.project_id, user)
    review = await generate_review(
        db,
        project,
        focus=payload.focus.strip(),
        include_trends=payload.include_trends,
    )
    return review_out(review, include_content=True)


@router.get("", summary="List generated literature reviews")
def list_reviews(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(LiteratureReview).filter(LiteratureReview.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(LiteratureReview.project_id == project_id)
    reviews = query.order_by(LiteratureReview.created_at.desc()).limit(50).all()
    return {"items": [review_out(review) for review in reviews], "total": len(reviews)}


@router.get("/{review_id}", summary="Read a generated literature review")
def get_review(
    review_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    review = _owned_review(db, review_id, user)
    return review_out(review, include_content=True)


@router.get("/{review_id}/download", summary="Download a literature review as PDF or DOCX")
def download_review(
    review_id: str,
    format: str = Query(default="pdf", pattern="^(pdf|docx)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    review = _owned_review(db, review_id, user)
    raw_path = review.pdf_path if format == "pdf" else review.docx_path
    if not raw_path or not Path(raw_path).exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"The {format.upper()} export is not available for this review.",
        )
    media = "application/pdf" if format == "pdf" else (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    return FileResponse(
        raw_path,
        media_type=media,
        filename=f"ResearchPilot_Review_{review.id[:8]}.{format}",
    )


@router.delete("/{review_id}", summary="Delete a literature review and its exports")
def delete_review(
    review_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    review = _owned_review(db, review_id, user)
    for raw_path in (review.pdf_path, review.docx_path):
        if raw_path:
            try:
                Path(raw_path).unlink(missing_ok=True)
            except OSError:
                pass
    db.delete(review)
    db.commit()
    return {"deleted": True, "id": review_id}
