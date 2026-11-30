"""Citation intelligence and optional Semantic Scholar enrichment."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import User
from app.schemas import ChatIndexIn
from app.services.citation_intel_service import (
    CitationEnrichmentError,
    compute_citation_intelligence,
    enrich_citation_profiles,
)

router = APIRouter(prefix="/citations", tags=["Citation Intelligence"])


@router.get("/intelligence/{project_id}", summary="Bibliometric analysis, coupling and external citation profiles")
def intelligence(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, project_id, user)
    return compute_citation_intelligence(db, project)


@router.post("/enrich", summary="Fetch reference and citing-paper profiles from Semantic Scholar")
async def enrich(
    payload: ChatIndexIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if not payload.project_id:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="project_id is required.")
    project = owned_project(db, payload.project_id, user)
    try:
        result = await enrich_citation_profiles(db, project)
    except CitationEnrichmentError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    return {**result, "intelligence": compute_citation_intelligence(db, project)}
