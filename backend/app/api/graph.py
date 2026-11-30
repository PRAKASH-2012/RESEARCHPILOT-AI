"""Knowledge graph endpoint."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import User
from app.services.graph_service import build_knowledge_graph

router = APIRouter(prefix="/graph", tags=["Knowledge Graph"])


@router.get("/{project_id}", summary="Build an evidence-linked knowledge graph for a project")
def get_graph(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, project_id, user)
    return build_knowledge_graph(db, project)
