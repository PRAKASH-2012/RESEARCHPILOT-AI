"""Paper Discovery Agent: real arXiv, Semantic Scholar and Crossref search."""
from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import re
from typing import Any

from sqlalchemy.orm import Session

from app.agents.task_tracker import update_task
from app.database.connection import SessionLocal
from app.database.models import Paper, ResearchProject
from app.services.arxiv_service import ResearchAPIError, search_arxiv
from app.services.crossref_service import search_crossref
from app.services.semantic_scholar import search_semantic_scholar
from app.utils.text_cleaner import clean_text, dedupe_keep_order, tokenize

logger = logging.getLogger(__name__)


def normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (title or "").lower()).strip()


def paper_fingerprint(title: str) -> str:
    return hashlib.sha1(normalize_title(title).encode("utf-8")).hexdigest()


def _merge(existing: dict, incoming: dict) -> dict:
    merged = dict(existing)
    if len(incoming.get("abstract") or "") > len(merged.get("abstract") or ""):
        merged["abstract"] = incoming["abstract"]
    if len(incoming.get("authors") or []) > len(merged.get("authors") or []):
        merged["authors"] = incoming["authors"]
    if incoming.get("citation_count", 0) > merged.get("citation_count", 0):
        merged["citation_count"] = incoming["citation_count"]
    for field in ("pdf_url", "doi", "url", "venue", "external_id"):
        if not merged.get(field) and incoming.get(field):
            merged[field] = incoming[field]
    if not merged.get("year") and incoming.get("year"):
        merged["year"] = incoming["year"]
    return merged


def dedupe_papers(papers: list[dict]) -> list[dict]:
    by_title: dict[str, dict] = {}
    by_doi: dict[str, str] = {}
    for paper in papers:
        title_key = normalize_title(paper.get("title", ""))
        if not title_key:
            continue
        doi_key = (paper.get("doi") or "").strip().lower()
        existing_key = by_title.get(title_key)
        if not existing_key and doi_key and doi_key in by_doi:
            existing_key = by_title.get(by_doi[doi_key])
        if existing_key:
            by_title[title_key] = _merge(existing_key, paper)
        else:
            by_title[title_key] = dict(paper)
        if doi_key:
            by_doi[doi_key] = title_key
    return list(by_title.values())


def rank_papers(
    papers: list[dict], keywords: list[str], topic: str, year_from: int, year_to: int, limit: int
) -> list[dict]:
    terms = dedupe_keep_order([k.lower() for k in keywords if k] + tokenize(topic))[:12]
    span = max(1, year_to - year_from)
    for paper in papers:
        haystack = f"{paper.get('title', '')} {paper.get('abstract', '')} {paper.get('venue', '')}".lower()
        overlap = (
            sum(1 for term in terms if re.search(rf"\b{re.escape(term)}\b", haystack)) / len(terms)
            if terms
            else 0.0
        )
        year = paper.get("year")
        recency = 1 - min(max(year_to - year, 0), span) / span if isinstance(year, int) else 0.25
        citations = max(0, int(paper.get("citation_count") or 0))
        citation_signal = min(math.log1p(citations) / 6.5, 1.0)
        score = round(0.58 * overlap + 0.27 * recency + 0.15 * citation_signal, 4)
        paper["relevance_score"] = score
    papers.sort(
        key=lambda p: (
            p.get("relevance_score", 0),
            p.get("citation_count", 0),
            p.get("year") or 0,
        ),
        reverse=True,
    )
    return papers[:limit]


def build_query(project: ResearchProject) -> str:
    topic = clean_text(project.topic, 300)
    keywords = [clean_text(k, 60) for k in (project.keywords or []) if clean_text(k, 60)]
    extra = [k for k in keywords if k.lower() not in topic.lower()][:3]
    return " ".join([topic] + extra)[:400]


async def discover_papers(
    query: str, year_from: int, year_to: int, limit: int
) -> tuple[list[dict], dict[str, dict]]:
    """Run all three sources concurrently; partial failures are surfaced, not hidden."""
    max_per_source = max(20, min(limit * 2, 40))
    calls = {
        "arXiv": search_arxiv(query, year_from, year_to, max_per_source),
        "Semantic Scholar": search_semantic_scholar(query, year_from, year_to, max_per_source),
        "Crossref": search_crossref(query, year_from, year_to, max_per_source),
    }
    results = await asyncio.gather(*calls.values(), return_exceptions=True)

    sources_status: dict[str, dict] = {}
    collected: list[dict] = []
    for source, result in zip(calls.keys(), results):
        if isinstance(result, Exception):
            message = result.message if isinstance(result, ResearchAPIError) else str(result)
            sources_status[source] = {"status": "error", "count": 0, "error": message}
            logger.warning("%s discovery failed: %s", source, message)
            continue
        clean_results = []
        for paper in result:
            if not paper.get("title"):
                continue
            if paper.get("year") and not (year_from <= paper["year"] <= year_to):
                continue
            paper["source"] = source
            paper["fingerprint"] = paper_fingerprint(paper["title"])
            clean_results.append(paper)
        sources_status[source] = {"status": "ok", "count": len(clean_results), "error": None}
        collected.extend(clean_results)

    deduped = dedupe_papers(collected)
    return deduped, sources_status


class DiscoveryAgent:
    def __init__(self, ai=None):
        self.ai = ai

    async def run(self, state: dict) -> dict:
        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before discovery.")
            query = build_query(project)
            update_task(db, project, "Paper Discovery", message=f"Searching academic sources for “{query[:120]}”…")

            discovered, sources_status = await discover_papers(
                query, project.year_from, project.year_to, project.target_papers
            )
            plan = project.plan or {}
            keywords = list(plan.get("keywords") or project.keywords or [])
            ranked = rank_papers(
                discovered, keywords, project.topic, project.year_from, project.year_to, project.target_papers
            )

            existing_fingerprints = {
                row[0]
                for row in db.query(Paper.fingerprint)
                .filter(Paper.project_id == project.id, Paper.user_id == project.user_id)
                .all()
            }
            added: list[Paper] = []
            for item in ranked:
                fingerprint = item.get("fingerprint") or paper_fingerprint(item["title"])
                if fingerprint in existing_fingerprints:
                    continue
                existing_fingerprints.add(fingerprint)
                paper = Paper(
                    user_id=project.user_id,
                    project_id=project.id,
                    fingerprint=fingerprint,
                    title=clean_text(item["title"], 1000),
                    authors=[clean_text(a, 200) for a in (item.get("authors") or []) if clean_text(a, 200)][:30],
                    abstract=clean_text(item.get("abstract"), 15_000),
                    year=item.get("year"),
                    source=item.get("source") or "unknown",
                    external_id=clean_text(item.get("external_id"), 250),
                    doi=clean_text(item.get("doi"), 250) or None,
                    url=clean_text(item.get("url"), 1000) or None,
                    pdf_url=clean_text(item.get("pdf_url"), 1000) or None,
                    venue=clean_text(item.get("venue"), 450) or None,
                    citation_count=int(item.get("citation_count") or 0),
                    relevance_score=float(item.get("relevance_score") or 0),
                )
                db.add(paper)
                added.append(paper)

            project.sources_status = sources_status
            if not added:
                errors = [f"{source}: {info['error']}" for source, info in sources_status.items() if info.get("error")]
                project.errors = dedupe_keep_order(
                    list(project.errors or []) + errors + ["No new papers matched this query and year range."]
                )
            db.commit()
            for paper in added:
                db.refresh(paper)

            papers_state = [
                {
                    "id": p.id,
                    "title": p.title,
                    "year": p.year,
                    "source": p.source,
                    "relevance_score": p.relevance_score,
                    "has_pdf": bool(p.pdf_url),
                    "abstract": p.abstract,
                }
                for p in added
            ]
            working = [s for s, info in sources_status.items() if info["status"] == "ok"]
            failed = [f"{s} ({info['error']})" for s, info in sources_status.items() if info["status"] == "error"]
            message = f"Selected {len(added)} relevant papers from {', '.join(working) or 'no available sources'}."
            if failed:
                message += f" Unavailable: {'; '.join(failed)}."
            return {
                "papers": papers_state,
                "sources_status": sources_status,
                "task_message": message,
                "task_output": {
                    "query": query,
                    "selected": len(added),
                    "sources": sources_status,
                    "failed_sources": failed,
                },
            }
        finally:
            db.close()
