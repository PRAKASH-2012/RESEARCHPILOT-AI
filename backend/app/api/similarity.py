"""Internal similarity checker (not plagiarism detection)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.access import owned_paper, owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import SimilarityReport, User
from app.schemas import SimilarityCheckIn
from app.services.similarity_service import DISCLAIMER, check_similarity
from app.utils.serializers import similarity_out

router = APIRouter(prefix="/similarity", tags=["Similarity Checker"])


def _owned_report(db: Session, report_id: str, user: User) -> SimilarityReport:
    report = (
        db.query(SimilarityReport)
        .filter(SimilarityReport.id == report_id, SimilarityReport.user_id == user.id)
        .first()
    )
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Similarity report not found.")
    return report


@router.post("/check", status_code=status.HTTP_201_CREATED, summary="Compare text with stored papers")
def check(
    payload: SimilarityCheckIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.project_id:
        owned_project(db, payload.project_id, user)
    if not payload.text and not payload.paper_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide text or select a paper from your library.",
        )
    if payload.paper_id:
        owned_paper(db, payload.paper_id, user)
    try:
        report = check_similarity(
            db,
            user,
            text=payload.text,
            paper_id=payload.paper_id,
            project_id=payload.project_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {
        "report": similarity_out(report),
        "disclaimer": DISCLAIMER,
    }


@router.get("", summary="List similarity reports")
def list_reports(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(SimilarityReport).filter(SimilarityReport.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(SimilarityReport.project_id == project_id)
    reports = query.order_by(SimilarityReport.created_at.desc()).limit(50).all()
    return {"items": [similarity_out(report, include_matches=False) for report in reports], "total": len(reports)}


@router.get("/{report_id}", summary="Read a similarity report")
def get_report(
    report_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return similarity_out(_owned_report(db, report_id, user))


@router.delete("/{report_id}", summary="Delete a similarity report")
def delete_report(
    report_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    report = _owned_report(db, report_id, user)
    db.delete(report)
    db.commit()
    return {"deleted": True, "id": report_id}
