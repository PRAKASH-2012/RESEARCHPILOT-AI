"""Paper analysis endpoints (single-paper analysis and project listings)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.agents.analyzer_agent import analyze_paper_record
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Paper, PaperAnalysis, ResearchProject, User
from app.services.ai_service import gemini
from app.utils.serializers import analysis_out, paper_out

router = APIRouter(prefix="/analysis", tags=["Analysis"])


def _owned_paper(db: Session, paper_id: str, user: User) -> Paper:
    paper = db.query(Paper).filter(Paper.id == paper_id, Paper.user_id == user.id).first()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    return paper


@router.get("", summary="List analyses (optionally by project)")
def list_analyses(
    project_id: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = (
        db.query(PaperAnalysis, Paper)
        .join(Paper, Paper.id == PaperAnalysis.paper_id)
        .filter(PaperAnalysis.user_id == user.id)
    )
    if project_id:
        project = (
            db.query(ResearchProject)
            .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
            .first()
        )
        if project is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
        query = query.filter(Paper.project_id == project_id)
    rows = query.order_by(PaperAnalysis.updated_at.desc()).all()
    return {
        "items": [
            {"paper": paper_out(paper), "analysis": analysis_out(analysis)}
            for analysis, paper in rows
        ],
        "total": len(rows),
    }


@router.get("/{paper_id}", summary="Get a paper's structured analysis")
def get_analysis(
    paper_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    analysis = db.query(PaperAnalysis).filter(PaperAnalysis.paper_id == paper.id).first()
    if analysis is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This paper has not been analyzed yet. Run analysis or upload its PDF.",
        )
    return {"paper": paper_out(paper), "analysis": analysis_out(analysis)}


@router.post("/{paper_id}", summary="Analyze a paper (re-runs if already analyzed)")
async def analyze_paper(
    paper_id: str,
    allow_download: bool = Query(default=True, description="Allow fetching an open-access PDF"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    try:
        analysis = await analyze_paper_record(db, paper, gemini, allow_download=allow_download)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Analysis could not be completed: {exc}",
        ) from exc
    return {
        "paper": paper_out(paper),
        "analysis": analysis_out(analysis),
        "message": "Analysis completed using "
        + ("Gemini." if analysis.analysis_method == "gemini" else "deterministic extraction (Gemini unavailable)."),
    }
