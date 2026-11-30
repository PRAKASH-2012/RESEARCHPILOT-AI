"""Personalized paper recommendations from the library plus optional arXiv discovery."""
from __future__ import annotations

import logging
import math
from collections import Counter
from datetime import datetime

from sqlalchemy.orm import Session

from app.database.models import Paper, PaperAnalysis, RecommendationFeedback, ResearchProject, User
from app.services.arxiv_service import ResearchAPIError, search_arxiv
from app.services.text_retrieval import coverage_score, terms
from app.utils.text_cleaner import clean_text, truncate

logger = logging.getLogger(__name__)

PROFILE_STOP = {
    "paper", "study", "research", "method", "methods", "result", "results", "approach",
    "proposed", "using", "based", "show", "data", "model", "models", "system", "systems",
    "performance", "analysis", "experiment", "experiments", "work", "article", "author",
    "authors", "abstract", "introduction", "conclusion", "future", "however", "also",
}


def _profile(db: Session, user: User, project: ResearchProject) -> dict:
    project_papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.relevance_score.desc())
        .limit(40)
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([paper.id for paper in project_papers]))
        .all()
        if project_papers
        else []
    )
    saved = (
        db.query(Paper)
        .filter(Paper.user_id == user.id, Paper.is_saved.is_(True))
        .order_by(Paper.created_at.desc())
        .limit(40)
        .all()
    )
    keyword_terms: list[str] = []
    for keyword in project.keywords or []:
        keyword_terms.extend(terms(str(keyword)))
    keyword_terms.extend(terms(project.topic)[:8])
    keyword_terms.extend(terms(project.objective or "")[:6])

    methods: Counter[str] = Counter()
    for analysis in analyses:
        for technology in analysis.technologies or []:
            label = clean_text(str(technology), 100).lower()
            if label and len(label) > 2:
                methods[label] += 2
    for paper in saved:
        for term in terms(f"{paper.title} {paper.abstract or ''}")[:30]:
            if term not in PROFILE_STOP:
                methods[term] += 1
    seen = set(keyword_terms)
    for term, _ in methods.most_common(20):
        if term not in seen:
            keyword_terms.append(term)
            seen.add(term)
    return {
        "papers": project_papers,
        "saved": saved,
        "terms": list(dict.fromkeys(keyword_terms))[:24],
        "methods": [name for name, _ in methods.most_common(8)],
    }


def _reason(matched: list[str], methods: list[str], year: int | None, citations: int) -> str:
    pieces = []
    if matched:
        pieces.append("Matches project/profile terms: " + ", ".join(matched[:5]))
    if methods:
        pieces.append("Shares methods or topics: " + ", ".join(methods[:3]))
    if year and year >= datetime.utcnow().year - 2:
        pieces.append(f"Recent publication ({year})")
    if citations >= 20:
        pieces.append(f"{citations} citations in source metadata")
    return "; ".join(pieces) or "Broad topical similarity to the project profile."


def _score_candidate(
    text: str,
    *,
    profile_terms: list[str],
    profile_methods: list[str],
    year: int | None,
    citations: int,
    max_citations: int,
    method_text: str = "",
) -> dict:
    query = " ".join(profile_terms)
    coverage = coverage_score(query, text)
    matched = sorted(set(terms(query)) & set(terms(text)))
    current_year = datetime.utcnow().year
    recency = max(0.0, 1 - min(10, max(0, current_year - (year or current_year))) / 10)
    citation_score = (
        math.log1p(max(0, citations)) / max(0.001, math.log1p(max(1, max_citations)))
        if max_citations
        else 0.0
    )
    method_hits = [method for method in profile_methods if method and method in method_text.lower()]
    score = (
        55 * coverage
        + 18 * recency
        + 15 * min(1.0, citation_score)
        + 12 * min(1.0, len(method_hits) / max(1, len(profile_methods)))
    )
    return {
        "score": round(min(100.0, score), 1),
        "matched_terms": matched[:8],
        "method_hits": method_hits[:5],
        "coverage": round(coverage, 3),
    }


async def recommend_papers(
    db: Session,
    user: User,
    project: ResearchProject,
    *,
    include_external: bool = False,
    limit: int = 12,
) -> dict:
    profile = _profile(db, user, project)
    dismissed = {
        row[0]
        for row in db.query(RecommendationFeedback.paper_id)
        .filter(
            RecommendationFeedback.user_id == user.id,
            RecommendationFeedback.action == "dismiss",
        )
        .all()
    }
    project_ids = {paper.id for paper in profile["papers"]}
    candidates = (
        db.query(Paper)
        .filter(Paper.user_id == user.id, Paper.project_id != project.id)
        .order_by(Paper.created_at.desc())
        .limit(150)
        .all()
    )
    candidate_ids = [paper.id for paper in candidates]
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_(candidate_ids))
        .all()
        if candidate_ids
        else []
    )
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}
    max_citations = max((int(paper.citation_count or 0) for paper in candidates), default=1)
    items: list[dict] = []
    for paper in candidates:
        if paper.id in dismissed or paper.id in project_ids:
            continue
        analysis = analysis_map.get(paper.id)
        method_text = " ".join(analysis.technologies or []) if analysis else ""
        text = f"{paper.title} {paper.abstract or ''} {method_text} {paper.venue or ''}"
        scoring = _score_candidate(
            text,
            profile_terms=profile["terms"],
            profile_methods=profile["methods"],
            year=paper.year,
            citations=int(paper.citation_count or 0),
            max_citations=max_citations,
            method_text=method_text,
        )
        if scoring["score"] < 6:
            continue
        items.append(
            {
                "kind": "library",
                "paper_id": paper.id,
                "title": paper.title,
                "authors": paper.authors or [],
                "year": paper.year,
                "venue": paper.venue,
                "source": paper.source,
                "citation_count": int(paper.citation_count or 0),
                "url": paper.url,
                "doi": paper.doi,
                "project_id": paper.project_id,
                "abstract": truncate(clean_text(paper.abstract, 2000), 520),
                "score": scoring["score"],
                "matched_terms": scoring["matched_terms"],
                "reason": _reason(
                    scoring["matched_terms"],
                    scoring["method_hits"],
                    paper.year,
                    int(paper.citation_count or 0),
                ),
                "feedback_allowed": True,
            }
        )
    items.sort(key=lambda item: item["score"], reverse=True)

    external_error = None
    external_items: list[dict] = []
    if include_external:
        query = " OR ".join(profile["terms"][:6]) or project.topic
        try:
            discovered = await search_arxiv(
                query,
                project.year_from or 2018,
                project.year_to or datetime.utcnow().year,
                max_results=18,
            )
        except ResearchAPIError as exc:
            external_error = str(exc)
            discovered = []
        existing_titles = {
            clean_text(paper.title, 400).lower()
            for paper in db.query(Paper).filter(Paper.user_id == user.id).all()
        }
        ext_max = max((int(paper.get("citation_count") or 0) for paper in discovered), default=1)
        for paper in discovered:
            title_key = clean_text(paper.get("title"), 400).lower()
            if not title_key or title_key in existing_titles:
                continue
            text = f"{paper.get('title', '')} {paper.get('abstract', '')}"
            scoring = _score_candidate(
                text,
                profile_terms=profile["terms"],
                profile_methods=profile["methods"],
                year=paper.get("year"),
                citations=int(paper.get("citation_count") or 0),
                max_citations=ext_max,
                method_text=text,
            )
            if scoring["score"] < 8:
                continue
            external_items.append(
                {
                    "kind": "external",
                    "paper_id": None,
                    "title": paper.get("title"),
                    "authors": paper.get("authors") or [],
                    "year": paper.get("year"),
                    "venue": paper.get("venue"),
                    "source": paper.get("source") or "arXiv",
                    "citation_count": int(paper.get("citation_count") or 0),
                    "url": paper.get("url"),
                    "doi": paper.get("doi"),
                    "pdf_url": paper.get("pdf_url"),
                    "abstract": truncate(clean_text(paper.get("abstract"), 2000), 520),
                    "score": scoring["score"],
                    "matched_terms": scoring["matched_terms"],
                    "reason": _reason(
                        scoring["matched_terms"],
                        scoring["method_hits"],
                        paper.get("year"),
                        int(paper.get("citation_count") or 0),
                    ),
                    "feedback_allowed": False,
                }
            )
            existing_titles.add(title_key)
            if len(external_items) >= max(4, limit // 2):
                break
        external_items.sort(key=lambda item: item["score"], reverse=True)

    combined = sorted(items + external_items, key=lambda item: item["score"], reverse=True)[:limit]
    return {
        "project_id": project.id,
        "profile_terms": profile["terms"],
        "profile_methods": profile["methods"],
        "items": combined,
        "library_candidates": len(items),
        "external_candidates": len(external_items),
        "external_requested": include_external,
        "external_error": external_error,
        "dismissed_count": len(dismissed),
        "disclaimer": (
            "Recommendations are ranked by deterministic text, method, recency and citation signals from "
            "your library and (when requested) arXiv. Scores are relevance heuristics, not quality or "
            "novelty judgments. Verify every paper before relying on it."
        ),
    }
