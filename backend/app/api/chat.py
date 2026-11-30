"""Chat with papers: indexed, page-referenced, refusal-aware QA."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import ChatMessage, ChatSession, Paper, ResearchProject, User
from app.schemas import ChatAskIn, ChatIndexIn, ChatSessionCreate
from app.services.paper_index_service import ensure_project_index
from app.services.qa_service import answer_question
from app.utils.serializers import chat_message_out, chat_session_out, paper_out

router = APIRouter(prefix="/chat", tags=["Chat with Papers"])


def _owned_session(db: Session, session_id: str, user: User) -> ChatSession:
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == user.id)
        .first()
    )
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
    return session


def _validate_papers(db: Session, user: User, project_id: str | None, paper_ids: list[str]) -> list[Paper]:
    if project_id:
        owned_project(db, project_id, user)
    query = db.query(Paper).filter(Paper.user_id == user.id)
    if project_id:
        query = query.filter(Paper.project_id == project_id)
    if paper_ids:
        query = query.filter(Paper.id.in_(paper_ids))
    papers = query.all()
    if paper_ids and len(papers) != len(set(paper_ids)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One or more papers are not in the selected project or library.",
        )
    return papers


@router.get("/papers", summary="List papers available for grounded chat")
def chat_papers(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if project_id:
        owned_project(db, project_id, user)
    query = db.query(Paper).filter(Paper.user_id == user.id)
    if project_id:
        query = query.filter(Paper.project_id == project_id)
    papers = query.order_by(Paper.relevance_score.desc()).limit(100).all()
    items = []
    for paper in papers:
        data = paper_out(paper)
        data.update(
            {
                "chunk_count": paper.chunk_count or 0,
                "indexed": bool(paper.chunk_count),
                "evidence_scope": "full_text" if paper.pdf_path and paper.chunk_count else "abstract",
            }
        )
        items.append(data)
    return {"items": items, "total": len(items)}


@router.post("/index", summary="Index paper PDFs or abstracts for page-referenced chat")
def index_papers(
    payload: ChatIndexIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if payload.project_id:
        owned_project(db, payload.project_id, user)
    if payload.paper_ids:
        _validate_papers(db, user, payload.project_id, payload.paper_ids)
    result = ensure_project_index(
        db,
        user,
        project_id=payload.project_id,
        paper_ids=payload.paper_ids or None,
        force=payload.force,
        limit=40,
    )
    return result


@router.post("/sessions", status_code=status.HTTP_201_CREATED, summary="Create a paper chat session")
def create_session(
    payload: ChatSessionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, payload.project_id, user) if payload.project_id else None
    papers = _validate_papers(db, user, payload.project_id, payload.paper_ids)
    if not papers:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Add or select at least one paper before starting a chat.",
        )
    selected_ids = payload.paper_ids or [paper.id for paper in papers]
    title = (payload.title or "").strip()
    if not title:
        title = f"Chat · {project.title}" if project else "Library paper chat"
    session = ChatSession(
        user_id=user.id,
        project_id=payload.project_id,
        title=title[:300],
        paper_ids=selected_ids,
        language=payload.language,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return chat_session_out(session)


@router.get("/sessions", summary="List chat sessions")
def list_sessions(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(ChatSession).filter(ChatSession.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(ChatSession.project_id == project_id)
    sessions = query.order_by(ChatSession.updated_at.desc()).limit(50).all()
    items = []
    for session in sessions:
        messages = (
            db.query(ChatMessage)
            .filter(ChatMessage.session_id == session.id)
            .order_by(ChatMessage.created_at.desc())
            .all()
        )
        items.append(
            chat_session_out(
                session,
                message_count=len(messages),
                last_message=messages[0].content[:160] if messages else "",
            )
        )
    return {"items": items, "total": len(items)}


@router.get("/sessions/{session_id}", summary="Get chat messages and citations")
def get_session(
    session_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    session = _owned_session(db, session_id, user)
    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session.id)
        .order_by(ChatMessage.created_at)
        .all()
    )
    return {
        "session": chat_session_out(session, message_count=len(messages)),
        "messages": [chat_message_out(message) for message in messages],
    }


@router.post("/sessions/{session_id}/messages", summary="Ask a question grounded in selected papers")
async def ask_in_session(
    session_id: str,
    payload: ChatAskIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    session = _owned_session(db, session_id, user)
    language = payload.language or session.language or "en"
    session.language = language
    result = await answer_question(
        db,
        user,
        payload.question,
        project_id=session.project_id,
        paper_ids=session.paper_ids or None,
        language=language,
    )
    user_message = ChatMessage(
        user_id=user.id,
        session_id=session.id,
        role="user",
        content=payload.question,
        mode=result["mode"],
    )
    assistant_message = ChatMessage(
        user_id=user.id,
        session_id=session.id,
        role="assistant",
        content=result["answer"],
        citations=result["citations"],
        grounded=result["grounded"],
        refused=result["refused"],
        mode=result["mode"],
    )
    db.add_all([user_message, assistant_message])
    if session.title in {"Paper chat", "Library paper chat"} or not session.title.startswith("Chat"):
        session.title = payload.question[:120]
    session.updated_at = __import__("datetime").datetime.utcnow()
    db.commit()
    db.refresh(assistant_message)
    return {
        "message": chat_message_out(assistant_message),
        "question": chat_message_out(user_message),
        "result": result,
    }


@router.delete("/sessions/{session_id}", summary="Delete a chat session")
def delete_session(
    session_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    session = _owned_session(db, session_id, user)
    db.query(ChatMessage).filter(ChatMessage.session_id == session.id).delete()
    db.delete(session)
    db.commit()
    return {"deleted": True, "id": session_id}
