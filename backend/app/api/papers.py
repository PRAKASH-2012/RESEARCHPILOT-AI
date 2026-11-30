"""Paper library, upload, PDF retrieval and citation endpoints."""
from __future__ import annotations

import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, Response
from sqlalchemy import String, cast, or_
from sqlalchemy.orm import Session

from app.agents.analyzer_agent import analyze_paper_record
from app.agents.discovery_agent import paper_fingerprint
from app.api.deps import get_current_user
from app.config import UPLOAD_DIR, settings
from app.database.connection import get_db
from app.database.models import Citation, Paper, PaperAnalysis, ResearchNote, ResearchProject, User
from app.schemas import SavePaperIn
from app.services.ai_service import gemini
from app.services.citation_service import format_citation
from app.services.pdf_service import (
    PDFExtractionError,
    ScannedPDFError,
    download_pdf,
    extract_pdf,
    save_upload,
)
from app.utils.serializers import analysis_out, note_out, paper_out
from app.utils.validators import validate_pdf_bytes, validate_pdf_filename

router = APIRouter(prefix="/papers", tags=["Papers"])


def _owned_paper(db: Session, paper_id: str, user: User) -> Paper:
    paper = db.query(Paper).filter(Paper.id == paper_id, Paper.user_id == user.id).first()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    return paper


def _safe_download_name(title: str) -> str:
    base = re.sub(r"[^A-Za-z0-9._ -]", "_", title).strip()[:90] or "paper"
    return f"{base}.pdf"


@router.get("", summary="List and filter the paper library")
def list_papers(
    q: str | None = Query(default=None, max_length=300),
    project_id: str | None = None,
    monitor_id: str | None = None,
    source: str | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
    analyzed: bool | None = None,
    saved: bool | None = None,
    sort: str = Query(default="recent", pattern="^(recent|relevance|year|citations|title)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Paper).filter(Paper.user_id == user.id)
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Paper.title.ilike(needle),
                Paper.abstract.ilike(needle),
                cast(Paper.authors, String).ilike(needle),
                Paper.venue.ilike(needle),
            )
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
    if monitor_id:
        query = query.filter(Paper.monitor_id == monitor_id)
    if source:
        query = query.filter(Paper.source == source)
    if year_from is not None:
        query = query.filter(Paper.year >= year_from)
    if year_to is not None:
        query = query.filter(Paper.year <= year_to)
    if analyzed is not None:
        query = query.filter(Paper.is_analyzed.is_(analyzed))
    if saved is not None:
        query = query.filter(Paper.is_saved.is_(saved))

    total = query.count()
    if sort == "relevance":
        query = query.order_by(Paper.relevance_score.desc(), Paper.created_at.desc())
    elif sort == "year":
        query = query.order_by(Paper.year.desc(), Paper.relevance_score.desc())
    elif sort == "citations":
        query = query.order_by(Paper.citation_count.desc(), Paper.relevance_score.desc())
    elif sort == "title":
        query = query.order_by(Paper.title.asc())
    else:
        query = query.order_by(Paper.created_at.desc(), Paper.relevance_score.desc())

    papers = query.offset(offset).limit(limit).all()
    sources = [
        row[0]
        for row in db.query(Paper.source)
        .filter(Paper.user_id == user.id)
        .distinct()
        .order_by(Paper.source)
        .all()
    ]
    years = [
        row[0]
        for row in db.query(Paper.year)
        .filter(Paper.user_id == user.id, Paper.year.is_not(None))
        .distinct()
        .order_by(Paper.year.desc())
        .all()
    ]
    return {
        "items": [paper_out(p) for p in papers],
        "total": total,
        "limit": limit,
        "offset": offset,
        "facets": {"sources": sources, "years": years},
    }


@router.post("/upload", status_code=status.HTTP_201_CREATED, summary="Upload and analyze a research PDF")
async def upload_paper(
    file: UploadFile = File(...),
    project_id: str | None = Form(default=None),
    title: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    validate_pdf_filename(file.filename)
    max_bytes = settings.max_pdf_mb * 1024 * 1024
    data = await file.read(max_bytes + 1)
    try:
        validate_pdf_bytes(data, settings.max_pdf_mb)
        extracted = extract_pdf(data)
    except ScannedPDFError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except PDFExtractionError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not read this PDF: {exc}"
        ) from exc

    project = None
    if project_id:
        project = (
            db.query(ResearchProject)
            .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
            .first()
        )
        if project is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")

    metadata = extracted.get("metadata") or {}
    final_title = (title or metadata.get("title") or Path(file.filename or "uploaded paper").stem).strip()
    final_title = re.sub(r"\s+", " ", final_title)[:900] or "Uploaded research paper"
    fingerprint = paper_fingerprint(final_title)
    duplicate_query = db.query(Paper).filter(Paper.user_id == user.id, Paper.fingerprint == fingerprint)
    if project is not None:
        duplicate_query = duplicate_query.filter(Paper.project_id == project.id)
    else:
        duplicate_query = duplicate_query.filter(Paper.project_id.is_(None))
    duplicate = duplicate_query.first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This PDF already exists in your library as paper {duplicate.id}.",
        )

    stored_name = f"{uuid.uuid4().hex[:10]}_{validate_pdf_filename(file.filename)}"
    stored_path = save_upload(data, stored_name)
    author_meta = (metadata.get("author") or "").strip()
    paper = Paper(
        user_id=user.id,
        project_id=project.id if project else None,
        fingerprint=fingerprint,
        title=final_title,
        authors=[author_meta] if author_meta else [],
        abstract="",
        year=None,
        source="upload",
        external_id=None,
        doi=None,
        url=None,
        pdf_url=None,
        pdf_path=str(stored_path),
        venue="Uploaded PDF",
        citation_count=0,
        relevance_score=1.0,
        is_saved=True,
    )
    db.add(paper)
    db.commit()
    db.refresh(paper)

    analysis = await analyze_paper_record(db, paper, gemini, allow_download=False)
    return {
        "paper": paper_out(paper),
        "analysis": analysis_out(analysis),
        "pages": extracted.get("page_count"),
        "message": "PDF uploaded, text extracted and analyzed.",
    }


@router.get("/{paper_id}", summary="Get paper details, analysis, notes and formatted citation")
def get_paper(
    paper_id: str,
    citation_format: str | None = Query(default=None, alias="format", pattern="^(APA|IEEE|apa|ieee)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    analysis = db.query(PaperAnalysis).filter(PaperAnalysis.paper_id == paper.id).first()
    notes = (
        db.query(ResearchNote)
        .filter(ResearchNote.user_id == user.id, ResearchNote.paper_id == paper.id)
        .order_by(ResearchNote.updated_at.desc())
        .all()
    )
    project = (
        db.query(ResearchProject).filter(ResearchProject.id == paper.project_id).first()
        if paper.project_id
        else None
    )
    fmt = (citation_format or (project.citation_format if project else user.citation_format) or "APA").upper()
    return {
        "paper": paper_out(paper),
        "analysis": analysis_out(analysis) if analysis else None,
        "notes": [note_out(n) for n in notes],
        "citation": {"format": fmt, "text": format_citation(paper, fmt)},
        "project": {"id": project.id, "title": project.title} if project else None,
    }


@router.post("/{paper_id}/save", summary="Save or unsave a paper")
def save_paper(
    paper_id: str,
    payload: SavePaperIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    paper.is_saved = payload.saved
    db.commit()
    db.refresh(paper)
    return paper_out(paper)


@router.delete("/{paper_id}", summary="Remove a paper and its stored PDF")
def delete_paper(
    paper_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    if paper.pdf_path:
        path = Path(paper.pdf_path)
        try:
            if path.exists() and path.resolve().is_relative_to(UPLOAD_DIR.resolve()):
                path.unlink(missing_ok=True)
        except (OSError, ValueError):
            pass
    db.delete(paper)
    db.commit()
    return {"deleted": True, "id": paper_id}


@router.get("/{paper_id}/pdf", summary="Download the paper PDF (uploaded or open access)")
async def download_paper_pdf(
    paper_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    paper = _owned_paper(db, paper_id, user)
    filename = _safe_download_name(paper.title)
    if paper.pdf_path:
        path = Path(paper.pdf_path)
        if path.exists():
            return FileResponse(str(path), media_type="application/pdf", filename=filename)
    if paper.pdf_url:
        try:
            data = await download_pdf(paper.pdf_url)
        except PDFExtractionError as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
        return Response(
            content=data,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No downloadable PDF is available for this paper. Use the source link instead.",
    )


@router.get("/{paper_id}/citation", summary="Get a formatted citation (APA or IEEE)")
def get_citation(
    paper_id: str,
    citation_format: str | None = Query(default=None, alias="format", pattern="^(APA|IEEE|apa|ieee)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    paper = _owned_paper(db, paper_id, user)
    fmt = (citation_format or user.citation_format or "APA").upper()
    text = format_citation(paper, fmt)
    existing = (
        db.query(Citation)
        .filter(Citation.paper_id == paper.id, Citation.format == fmt)
        .first()
    )
    if existing is None:
        db.add(
            Citation(
                user_id=user.id,
                paper_id=paper.id,
                project_id=paper.project_id,
                format=fmt,
                text=text,
            )
        )
        db.commit()
    return {"paper_id": paper.id, "format": fmt, "text": text}
