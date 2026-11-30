"""Research Analyzer Agent: PDF/abstract analysis with Gemini + extractive fallback."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.database.models import Citation, Paper, PaperAnalysis, ResearchProject
from app.prompts.analyzer_prompt import build_analyzer_prompt
from app.services.ai_service import GeminiService
from app.services.citation_service import format_citation
from app.services.extractive import NOT_STATED, extractive_analysis
from app.services.pdf_service import (
    PDFExtractionError,
    chunk_text,
    download_pdf,
    extract_pdf,
    pdf_bytes_from_path,
    select_chunks_for_analysis,
)
from app.utils.text_cleaner import clean_text, truncate

logger = logging.getLogger(__name__)

MAX_GEMINI_ANALYSES = 8
MAX_FULLTEXT_DOWNLOADS = 3


def _ensure_citation(db: Session, paper: Paper, fmt: str) -> None:
    existing = (
        db.query(Citation)
        .filter(Citation.paper_id == paper.id, Citation.format == fmt.upper())
        .first()
    )
    if existing is None:
        db.add(
            Citation(
                user_id=paper.user_id,
                paper_id=paper.id,
                project_id=paper.project_id,
                format=fmt.upper(),
                text=format_citation(paper, fmt),
            )
        )


def _coerce_ai_analysis(payload: dict[str, Any], fallback: dict[str, Any], scope: str, model: str) -> dict[str, Any]:
    def text_field(key: str) -> str:
        value = payload.get(key)
        value = clean_text(value, 2000) if isinstance(value, str) else ""
        return truncate(value, 1200) if value else fallback[key]

    def list_field(key: str, fallback_value: list[str], limit: int = 6) -> list[str]:
        value = payload.get(key)
        if isinstance(value, str):
            value = [value]
        if not isinstance(value, list):
            return fallback_value
        cleaned = [truncate(clean_text(str(item), 600), 500) for item in value if str(item).strip()]
        return cleaned[:limit] or fallback_value

    limitations = list_field("limitations", fallback["limitations"])
    return {
        "objective": text_field("objective"),
        "problem_statement": text_field("problem_statement"),
        "methodology": text_field("methodology"),
        "technologies": list_field("technologies", fallback["technologies"], 8),
        "dataset": text_field("dataset"),
        "results": text_field("results"),
        "limitations": limitations,
        "future_scope": text_field("future_scope"),
        "summary": text_field("summary"),
        "key_contributions": list_field("key_contributions", fallback["key_contributions"]),
        "evidence_scope": scope,
        "analysis_method": "gemini",
        "model": model,
    }


async def _full_text_for(paper: Paper) -> tuple[str, str, str | None]:
    """Return (text, scope, error). Falls back to abstract without inventing content."""
    if paper.pdf_path:
        try:
            data = pdf_bytes_from_path(paper.pdf_path)
            result = extract_pdf(data)
            return result["text"], "full_text", None
        except PDFExtractionError as exc:
            return "", "abstract", str(exc)
        except Exception as exc:  # pragma: no cover - defensive
            return "", "abstract", f"Stored PDF could not be read: {exc.__class__.__name__}"
    if paper.pdf_url:
        try:
            data = await download_pdf(paper.pdf_url)
            result = extract_pdf(data)
            return result["text"], "full_text", None
        except PDFExtractionError as exc:
            return "", "abstract", str(exc)
        except Exception as exc:  # pragma: no cover
            return "", "abstract", f"PDF extraction failed: {exc.__class__.__name__}"
    return "", "abstract", "No open-access PDF is available; abstract-only analysis."


async def analyze_paper_record(
    db: Session,
    paper: Paper,
    ai: GeminiService,
    *,
    allow_download: bool = True,
) -> PaperAnalysis:
    project = (
        db.query(ResearchProject).filter(ResearchProject.id == paper.project_id).first()
        if paper.project_id
        else None
    )
    citation_format = (project.citation_format if project else "APA") or "APA"

    full_text = ""
    scope = "abstract"
    pdf_note: str | None = None
    if paper.pdf_path:
        # Uploaded PDFs are always read locally; this does not perform a download.
        full_text, scope, pdf_note = await _full_text_for(paper)
    elif allow_download:
        full_text, scope, pdf_note = await _full_text_for(paper)
    else:
        pdf_note = "External full-text download disabled for this run; abstract-only analysis."

    base_text = full_text or paper.abstract or ""
    fallback = extractive_analysis(paper.title, paper.abstract or "", full_text or None, scope)
    analysis_data: dict[str, Any] = dict(fallback)
    chunks = select_chunks_for_analysis(chunk_text(full_text, max_chunks=8)) if full_text else []

    if ai.configured and base_text.strip():
        excerpts = "\n\n---\n\n".join(chunks) if chunks else ""
        prompt = build_analyzer_prompt(
            title=paper.title,
            authors=paper.authors or [],
            year=paper.year,
            venue=paper.venue,
            abstract=paper.abstract or "",
            excerpts=excerpts,
            evidence_scope=scope,
        )
        try:
            payload = await ai.generate_json(prompt, temperature=0.15, max_tokens=2200)
            if isinstance(payload, dict):
                analysis_data = _coerce_ai_analysis(payload, fallback, scope, ai.model)
            else:
                logger.warning("Analyzer returned non-object JSON for %s", paper.id)
        except Exception as exc:
            logger.warning("Gemini analysis failed for %s (%s); using extractive fallback", paper.id, exc)
            analysis_data = dict(fallback)

    analysis_data["chunks_used"] = len(chunks)
    analysis_data["evidence_scope"] = scope if full_text else "abstract"

    existing = db.query(PaperAnalysis).filter(PaperAnalysis.paper_id == paper.id).first()
    if existing is None:
        existing = PaperAnalysis(user_id=paper.user_id, paper_id=paper.id)
        db.add(existing)
    for field, value in analysis_data.items():
        setattr(existing, field, value)
    existing.updated_at = datetime.utcnow()
    paper.is_analyzed = True
    _ensure_citation(db, paper, citation_format)
    db.commit()
    db.refresh(existing)
    if pdf_note and "No open-access" not in pdf_note:
        logger.info("Paper %s analysis note: %s", paper.id, pdf_note)
    return existing


class AnalyzerAgent:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()

    async def run(self, state: dict) -> dict:
        from app.agents.task_tracker import update_task

        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before analysis.")
            papers = (
                db.query(Paper)
                .filter(Paper.project_id == project.id)
                .order_by(Paper.relevance_score.desc())
                .limit(project.target_papers)
                .all()
            )
            if not papers:
                return {
                    "analyses": [],
                    "task_message": "No papers available to analyze.",
                    "task_output": {"analyzed": 0},
                }

            limit = min(len(papers), MAX_GEMINI_ANALYSES) if self.ai.configured else len(papers)
            analyzed: list[PaperAnalysis] = []
            full_text_count = 0
            gemini_count = 0
            failures: list[str] = []
            downloads = 0

            for index, paper in enumerate(papers[:limit], start=1):
                update_task(
                    db,
                    project,
                    "Research Analyzer",
                    message=f"Analyzing {index}/{limit}: {truncate(paper.title, 100)}",
                    progress=40 + int(32 * (index - 1) / max(limit, 1)),
                )
                allow_download = downloads < MAX_FULLTEXT_DOWNLOADS and bool(paper.pdf_url)
                if allow_download:
                    downloads += 1
                try:
                    analysis = await analyze_paper_record(db, paper, self.ai, allow_download=allow_download)
                    analyzed.append(analysis)
                    if analysis.evidence_scope == "full_text":
                        full_text_count += 1
                    if analysis.analysis_method == "gemini":
                        gemini_count += 1
                except Exception as exc:
                    logger.exception("Analysis failed for paper %s", paper.id)
                    failures.append(f"{truncate(paper.title, 80)}: {exc.__class__.__name__}")
                if self.ai.configured and index < limit:
                    await asyncio.sleep(0.4)

            method = "Gemini" if gemini_count else "extractive"
            message = (
                f"Analyzed {len(analyzed)} of {len(papers)} papers ({full_text_count} with full text, "
                f"{gemini_count} via Gemini, {len(analyzed) - gemini_count} extractive)."
            )
            if failures:
                message += f" {len(failures)} analysis failure(s)."
            if len(papers) > limit:
                message += f" Gemini is limited to {limit} analyses per run to control cost."

            analyses_state = [
                {
                    "paper_id": analysis.paper_id,
                    "summary": analysis.summary,
                    "methodology": analysis.methodology,
                    "limitations": analysis.limitations,
                    "analysis_method": analysis.analysis_method,
                }
                for analysis in analyzed
            ]
            return {
                "analyses": analyses_state,
                "task_message": message,
                "task_output": {
                    "analyzed": len(analyzed),
                    "total_papers": len(papers),
                    "full_text": full_text_count,
                    "gemini": gemini_count,
                    "extractive": len(analyzed) - gemini_count,
                    "failures": failures,
                },
            }
        finally:
            db.close()
