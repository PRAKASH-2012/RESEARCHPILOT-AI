"""Methodology diagram generation and downloads."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.access import owned_paper, owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import MethodologyDiagram, User
from app.schemas import DiagramGenerateIn
from app.services.diagram_service import generate_diagram
from app.utils.serializers import diagram_out

router = APIRouter(prefix="/diagrams", tags=["Methodology Diagrams"])


def _owned_diagram(db: Session, diagram_id: str, user: User) -> MethodologyDiagram:
    diagram = (
        db.query(MethodologyDiagram)
        .filter(MethodologyDiagram.id == diagram_id, MethodologyDiagram.user_id == user.id)
        .first()
    )
    if diagram is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Diagram not found.")
    return diagram


@router.post("/generate", status_code=status.HTTP_201_CREATED, summary="Generate an SVG/PNG methodology flow")
def create_diagram(
    payload: DiagramGenerateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if not payload.project_id and not payload.paper_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Select a project or a paper.",
        )
    project = owned_project(db, payload.project_id, user) if payload.project_id else None
    paper = owned_paper(db, payload.paper_id, user) if payload.paper_id else None
    try:
        diagram = generate_diagram(
            db,
            user,
            project=project,
            paper=paper,
            title=payload.title,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return diagram_out(diagram, include_steps=True)


@router.get("", summary="List generated diagrams")
def list_diagrams(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(MethodologyDiagram).filter(MethodologyDiagram.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(MethodologyDiagram.project_id == project_id)
    diagrams = query.order_by(MethodologyDiagram.created_at.desc()).limit(50).all()
    return {"items": [diagram_out(diagram) for diagram in diagrams], "total": len(diagrams)}


@router.get("/{diagram_id}", summary="Read diagram steps")
def get_diagram(
    diagram_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return diagram_out(_owned_diagram(db, diagram_id, user), include_steps=True)


@router.get("/{diagram_id}/image", summary="Download the SVG or PNG diagram")
def download_diagram(
    diagram_id: str,
    format: str = Query(default="svg", pattern="^(svg|png)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    diagram = _owned_diagram(db, diagram_id, user)
    raw_path = diagram.svg_path if format == "svg" else diagram.png_path
    if not raw_path or not Path(raw_path).exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"The {format.upper()} diagram is not available.",
        )
    return FileResponse(
        raw_path,
        media_type="image/svg+xml" if format == "svg" else "image/png",
        filename=f"ResearchPilot_Methodology_{diagram.id[:8]}.{format}",
    )


@router.delete("/{diagram_id}", summary="Delete a diagram")
def delete_diagram(
    diagram_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    diagram = _owned_diagram(db, diagram_id, user)
    for raw_path in (diagram.svg_path, diagram.png_path):
        if raw_path:
            try:
                Path(raw_path).unlink(missing_ok=True)
            except OSError:
                pass
    db.delete(diagram)
    db.commit()
    return {"deleted": True, "id": diagram_id}
