"""Internal text-similarity checking against the user's stored papers.

This is deliberately *not* a plagiarism detection service.  It reports textual
overlap with the papers already stored in the workspace using a deterministic
5-word shingle method, so authors can spot near-duplicate passages before
submission.
"""
from __future__ import annotations

import logging
from datetime import datetime
from typing import Iterable

from sqlalchemy.orm import Session

from app.database.models import Paper, PaperChunk, SimilarityReport, User
from app.services.text_retrieval import (
    containment,
    jaccard,
    normalize_text,
    overlap_score,
    shingles,
    split_sentences,
    tokenize,
)

logger = logging.getLogger(__name__)

DISCLAIMER = (
    "Internal similarity check only. It compares your text with papers stored in this workspace using "
    "5-word shingle overlap. It is not a plagiarism detector, does not search the web or proprietary "
    "databases, and cannot certify originality. Always verify matches and consult your institution's "
    "official integrity process."
)


def _paper_corpus(db: Session, papers: list[Paper]) -> dict[str, dict]:
    chunks = (
        db.query(PaperChunk)
        .filter(PaperChunk.paper_id.in_([paper.id for paper in papers]))
        .order_by(PaperChunk.paper_id, PaperChunk.chunk_index)
        .all()
        if papers
        else []
    )
    by_paper: dict[str, list[PaperChunk]] = {}
    for chunk in chunks:
        by_paper.setdefault(chunk.paper_id, []).append(chunk)
    corpus: dict[str, dict] = {}
    for paper in papers:
        paper_chunks = by_paper.get(paper.id, [])
        if paper_chunks:
            text = "\n\n".join(chunk.content for chunk in paper_chunks)
            segments = [
                {"page": chunk.page, "text": chunk.content}
                for chunk in paper_chunks
            ]
            scope = "full_text"
        else:
            text = normalize_text(f"{paper.title}. {paper.abstract or ''}")
            segments = [{"page": None, "text": text}] if text else []
            scope = "abstract"
        corpus[paper.id] = {
            "paper": paper,
            "text": text,
            "segments": segments,
            "scope": scope,
        }
    return corpus


def _sentence_units(corpus: dict[str, dict], paper_id: str, limit: int = 260) -> list[dict]:
    units: list[dict] = []
    for segment in corpus[paper_id]["segments"]:
        for sentence in split_sentences(segment["text"], max_sentences=limit):
            if len(sentence) < 45:
                continue
            units.append({"text": sentence, "page": segment["page"], "tokens": set(tokenize(sentence))})
            if len(units) >= limit:
                return units
    return units


def _best_sentence_matches(
    source_sentences: list[dict],
    target_units: list[dict],
    *,
    limit: int = 4,
) -> list[dict]:
    matches: list[dict] = []
    for source in source_sentences:
        best = None
        best_score = 0.0
        for target in target_units:
            shared = len(source["tokens"] & target["tokens"])
            if shared < 4:
                continue
            union = len(source["tokens"] | target["tokens"])
            jaccard_score = shared / max(1, union)
            containment_score = shared / max(1, len(source["tokens"]))
            score = max(jaccard_score, containment_score * 0.92)
            if score > best_score:
                best_score = score
                best = target
        if best is not None and best_score >= 0.34:
            matches.append(
                {
                    "source_text": source["text"][:600],
                    "matched_text": best["text"][:600],
                    "page": best["page"],
                    "page_label": f"p. {best['page']}" if best["page"] else "Abstract",
                    "similarity": round(best_score * 100, 1),
                }
            )
    matches.sort(key=lambda item: item["similarity"], reverse=True)
    # De-duplicate by matched sentence prefix.
    seen: set[str] = set()
    unique = []
    for match in matches:
        key = match["matched_text"][:100].lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(match)
        if len(unique) >= limit:
            break
    return unique


def check_similarity(
    db: Session,
    user: User,
    *,
    text: str = "",
    paper_id: str | None = None,
    project_id: str | None = None,
    source_name: str | None = None,
) -> SimilarityReport:
    source_paper: Paper | None = None
    if paper_id:
        source_paper = (
            db.query(Paper)
            .filter(Paper.id == paper_id, Paper.user_id == user.id)
            .first()
        )
        if source_paper is None:
            raise ValueError("Paper not found in your library.")
        if not text:
            chunks = (
                db.query(PaperChunk)
                .filter(PaperChunk.paper_id == source_paper.id)
                .order_by(PaperChunk.chunk_index)
                .all()
            )
            text = (
                "\n\n".join(chunk.content for chunk in chunks)
                if chunks
                else normalize_text(f"{source_paper.title}. {source_paper.abstract or ''}")
            )
    text = normalize_text(text)
    if len(tokenize(text)) < 30:
        raise ValueError("Provide at least 30 meaningful words to compare.")

    query = db.query(Paper).filter(Paper.user_id == user.id)
    if project_id:
        query = query.filter(Paper.project_id == project_id)
    papers = query.order_by(Paper.relevance_score.desc()).limit(80).all()
    if paper_id:
        papers = [paper for paper in papers if paper.id != paper_id]
    corpus = _paper_corpus(db, papers)

    ranked: list[dict] = []
    for paper in papers:
        entry = corpus.get(paper.id)
        if not entry or len(tokenize(entry["text"])) < 20:
            continue
        score = overlap_score(text, entry["text"])
        ranked.append(
            {
                "paper_id": paper.id,
                "paper_title": paper.title,
                "year": paper.year,
                "scope": entry["scope"],
                "score": round(score["score"] * 100, 1),
                "containment": round(score["containment"] * 100, 1),
                "shared_shingles": score["shared_shingles"],
            }
        )
    ranked.sort(key=lambda item: item["score"], reverse=True)
    top = ranked[:8]

    source_sentences = [
        {"text": sentence, "tokens": set(tokenize(sentence))}
        for sentence in split_sentences(text, max_sentences=140)
        if len(sentence) >= 45
    ]
    matches: list[dict] = []
    for item in top:
        if item["score"] < 3.0:
            continue
        entry = corpus.get(item["paper_id"])
        if not entry:
            continue
        units = _sentence_units(corpus, item["paper_id"])
        excerpt_matches = _best_sentence_matches(source_sentences, units, limit=3)
        matches.append(
            {
                **item,
                "excerpts": excerpt_matches,
            }
        )

    if ranked:
        # Weight the closest match heavily but keep broader corpus overlap visible.
        top_scores = [item["score"] for item in ranked[:3]]
        aggregate = 0.7 * top_scores[0] + 0.2 * (top_scores[1] if len(top_scores) > 1 else 0) + 0.1 * (
            top_scores[2] if len(top_scores) > 2 else 0
        )
    else:
        aggregate = 0.0

    report = SimilarityReport(
        user_id=user.id,
        project_id=project_id,
        source_name=(source_name or (source_paper.title if source_paper else "Pasted text"))[:300],
        source_chars=len(text),
        score=round(min(100.0, aggregate), 2),
        matches=matches,
        method="5-word shingle containment (72%) + Jaccard (28%); sentence Jaccard excerpts",
        disclaimer=DISCLAIMER,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report
