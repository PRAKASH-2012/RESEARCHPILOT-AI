"""Conference finder with cached WikiCFP results."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import User
from app.schemas import ConferenceSearchIn
from app.services.conference_service import ConferenceError, search_conferences

router = APIRouter(prefix="/conferences", tags=["Conference Finder"])


@router.post("/search", summary="Search WikiCFP and cross-check event detail pages")
async def search(
    payload: ConferenceSearchIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    current_year = datetime.utcnow().year
    year_from = payload.year_from or current_year
    year_to = payload.year_to or (current_year + 3)
    try:
        return await search_conferences(
            db,
            query=payload.query,
            year_from=year_from,
            year_to=year_to,
            limit=payload.limit,
            refresh=payload.refresh,
        )
    except ConferenceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
