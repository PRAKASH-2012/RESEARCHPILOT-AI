"""Research notes CRUD."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Paper, ResearchNote, ResearchProject, User
from app.schemas import NoteCreate, NoteUpdate
from app.utils.serializers import note_out

router = APIRouter(prefix="/notes", tags=["Notes"])


def _owned_note(db: Session, note_id: str, user: User) -> ResearchNote:
    note = db.query(ResearchNote).filter(ResearchNote.id == note_id, ResearchNote.user_id == user.id).first()
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found.")
    return note


def _validate_links(db: Session, user: User, project_id: str | None, paper_id: str | None) -> None:
    if project_id:
        exists = (
            db.query(ResearchProject)
            .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
            .first()
        )
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    if paper_id:
        exists = db.query(Paper).filter(Paper.id == paper_id, Paper.user_id == user.id).first()
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a research note")
def create_note(
    payload: NoteCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _validate_links(db, user, payload.project_id, payload.paper_id)
    note = ResearchNote(
        user_id=user.id,
        project_id=payload.project_id,
        paper_id=payload.paper_id,
        title=payload.title.strip(),
        content=payload.content.strip(),
        tags=[tag.strip() for tag in payload.tags if tag.strip()][:10],
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note_out(note)


@router.get("", summary="List research notes")
def list_notes(
    project_id: str | None = None,
    paper_id: str | None = None,
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=100, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(ResearchNote).filter(ResearchNote.user_id == user.id)
    if project_id:
        query = query.filter(ResearchNote.project_id == project_id)
    if paper_id:
        query = query.filter(ResearchNote.paper_id == paper_id)
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(ResearchNote.title.ilike(needle) | ResearchNote.content.ilike(needle))
    notes = query.order_by(ResearchNote.updated_at.desc()).limit(limit).all()
    return {"items": [note_out(note) for note in notes], "total": len(notes)}


@router.put("/{note_id}", summary="Update a research note")
def update_note(
    note_id: str,
    payload: NoteUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    note = _owned_note(db, note_id, user)
    if payload.title is not None:
        note.title = payload.title.strip()
    if payload.content is not None:
        note.content = payload.content.strip()
    if payload.tags is not None:
        note.tags = [tag.strip() for tag in payload.tags if tag.strip()][:10]
    db.commit()
    db.refresh(note)
    return note_out(note)


@router.delete("/{note_id}", summary="Delete a research note")
def delete_note(
    note_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    note = _owned_note(db, note_id, user)
    db.delete(note)
    db.commit()
    return {"deleted": True, "id": note_id}
