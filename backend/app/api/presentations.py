"""AI presentation generation and PPTX export."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Presentation, User
from app.schemas import PresentationGenerateIn
from app.services.pptx_service import generate_presentation
from app.utils.serializers import presentation_out

router = APIRouter(prefix="/presentations", tags=["AI Presentation Generator"])


def _owned_presentation(db: Session, presentation_id: str, user: User) -> Presentation:
    presentation = (
        db.query(Presentation)
        .filter(Presentation.id == presentation_id, Presentation.user_id == user.id)
        .first()
    )
    if presentation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Presentation not found.")
    return presentation


@router.post("/generate", status_code=status.HTTP_201_CREATED, summary="Generate an evidence-linked PPTX")
async def create_presentation(
    payload: PresentationGenerateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, payload.project_id, user)
    presentation = await generate_presentation(
        db,
        project,
        title=payload.title,
        theme=payload.theme,
        slide_limit=payload.slide_limit,
    )
    return presentation_out(presentation, include_outline=True)


@router.get("", summary="List generated presentations")
def list_presentations(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Presentation).filter(Presentation.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(Presentation.project_id == project_id)
    rows = query.order_by(Presentation.created_at.desc()).limit(50).all()
    return {"items": [presentation_out(row) for row in rows], "total": len(rows)}


@router.get("/{presentation_id}", summary="Read a presentation outline")
def get_presentation(
    presentation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    presentation = _owned_presentation(db, presentation_id, user)
    return presentation_out(presentation, include_outline=True)


@router.get("/{presentation_id}/download", summary="Download the generated PPTX file")
def download_presentation(
    presentation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    presentation = _owned_presentation(db, presentation_id, user)
    if not presentation.pptx_path or not Path(presentation.pptx_path).exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The PPTX file is not available for this presentation.",
        )
    return FileResponse(
        presentation.pptx_path,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        filename=f"ResearchPilot_Presentation_{presentation.id[:8]}.pptx",
    )


@router.delete("/{presentation_id}", summary="Delete a presentation and its PPTX")
def delete_presentation(
    presentation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    presentation = _owned_presentation(db, presentation_id, user)
    if presentation.pptx_path:
        try:
            Path(presentation.pptx_path).unlink(missing_ok=True)
        except OSError:
            pass
    db.delete(presentation)
    db.commit()
    return {"deleted": True, "id": presentation_id}
