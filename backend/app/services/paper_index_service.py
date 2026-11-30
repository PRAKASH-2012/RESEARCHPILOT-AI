"""Page-aware paper indexing used by chat, similarity and recommendations."""
from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path

from sqlalchemy.orm import Session

from app.database.models import Paper, PaperChunk, User
from app.services.pdf_service import PDFExtractionError, extract_pdf_pages
from app.services.text_retrieval import chunk_page_text, normalize_text

logger = logging.getLogger(__name__)


def _delete_chunks(db: Session, paper_id: str) -> None:
    db.query(PaperChunk).filter(PaperChunk.paper_id == paper_id).delete(synchronize_session=False)


def ensure_paper_index(db: Session, paper: Paper, *, force: bool = False) -> int:
    """Index a paper's stored PDF or abstract.  Returns the chunk count."""
    existing_count = (
        db.query(PaperChunk).filter(PaperChunk.paper_id == paper.id).count()
    )
    if not force and existing_count and paper.chunk_count:
        return existing_count
    if not force and existing_count and not paper.pdf_path:
        paper.chunk_count = existing_count
        return existing_count

    if force:
        _delete_chunks(db, paper.id)
    elif existing_count:
        # A PDF became available after an abstract-only index.
        _delete_chunks(db, paper.id)

    chunks: list[dict] = []
    pages: list[str] = []
    if paper.pdf_path:
        path = Path(paper.pdf_path)
        if path.exists():
            try:
                extracted = extract_pdf_pages(path.read_bytes())
                pages = extracted.get("pages") or []
                chunks = chunk_page_text(pages, max_chunks=120)
            except PDFExtractionError as exc:
                logger.warning("Could not index PDF for paper %s: %s", paper.id, exc)
            except Exception:
                logger.exception("Unexpected PDF indexing error for paper %s", paper.id)

    if not chunks and paper.abstract:
        abstract = normalize_text(paper.abstract)
        if abstract:
            chunks = chunk_page_text([abstract], size=1400, max_chunks=8)
            for chunk in chunks:
                chunk["page"] = None

    if not chunks:
        paper.chunk_count = 0
        paper.indexed_at = datetime.utcnow()
        db.commit()
        return 0

    for index, chunk in enumerate(chunks):
        content = normalize_text(chunk.get("text"))
        if len(content) < 20:
            continue
        db.add(
            PaperChunk(
                user_id=paper.user_id,
                paper_id=paper.id,
                page=chunk.get("page"),
                chunk_index=index,
                content=content,
                char_count=len(content),
            )
        )
    paper.chunk_count = len(chunks)
    paper.indexed_at = datetime.utcnow()
    db.commit()
    return paper.chunk_count


def ensure_project_index(
    db: Session,
    user: User,
    *,
    project_id: str | None = None,
    paper_ids: list[str] | None = None,
    force: bool = False,
    limit: int = 30,
) -> dict:
    query = db.query(Paper).filter(Paper.user_id == user.id)
    if project_id:
        query = query.filter(Paper.project_id == project_id)
    if paper_ids:
        query = query.filter(Paper.id.in_(paper_ids))
    papers = query.order_by(Paper.relevance_score.desc()).limit(max(1, min(limit, 60))).all()

    indexed = 0
    failed: list[str] = []
    chunks = 0
    for paper in papers:
        try:
            count = ensure_paper_index(db, paper, force=force)
            chunks += count
            if count:
                indexed += 1
        except Exception as exc:  # keep the batch usable if one PDF is corrupt
            logger.warning("Indexing failed for paper %s: %s", paper.id, exc)
            failed.append(paper.id)
    return {
        "papers": len(papers),
        "indexed": indexed,
        "chunks": chunks,
        "failed_paper_ids": failed,
        "message": (
            f"Indexed {indexed} of {len(papers)} papers ({chunks} text chunks)."
            if papers
            else "No papers matched the requested scope."
        ),
    }


def chunks_for_papers(db: Session, paper_ids: list[str]) -> list[PaperChunk]:
    if not paper_ids:
        return []
    return (
        db.query(PaperChunk)
        .filter(PaperChunk.paper_id.in_(paper_ids))
        .order_by(PaperChunk.paper_id, PaperChunk.chunk_index)
        .all()
    )


def ensure_library_index(db: Session, user: User, *, limit: int = 40, force: bool = False) -> dict:
    return ensure_project_index(db, user, force=force, limit=limit)
