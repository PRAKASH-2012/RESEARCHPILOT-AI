"""Citation intelligence: metadata analytics plus optional Semantic Scholar enrichment."""
from __future__ import annotations

import logging
import math
from collections import Counter
from datetime import datetime
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.database.models import CitationProfile, Paper, PaperAnalysis, ResearchProject
from app.services.text_retrieval import terms

logger = logging.getLogger(__name__)

S2_BATCH_URL = "https://api.semanticscholar.org/graph/v1/paper/batch"
S2_FIELDS = (
    "title,year,citationCount,influentialCitationCount,referenceCount,"
    "references.title,references.year,references.citationCount,"
    "citations.title,citations.year,citations.citationCount"
)


class CitationEnrichmentError(RuntimeError):
    pass


def _profile_out(profile: CitationProfile) -> dict:
    return {
        "paper_id": profile.paper_id,
        "source": profile.source,
        "citation_count": profile.citation_count,
        "influential_citation_count": profile.influential_citation_count,
        "reference_count": profile.reference_count,
        "references": profile.references or [],
        "citations": profile.citations or [],
        "fetched_at": profile.fetched_at.isoformat() + "Z" if profile.fetched_at else None,
        "error": profile.error,
    }


def _coupling_edges(papers: list[Paper], analyses: list[PaperAnalysis]) -> list[dict]:
    method_map = {analysis.paper_id: set(analysis.technologies or []) for analysis in analyses}
    term_map = {
        paper.id: set(terms(f"{paper.title} {paper.abstract or ''}"))
        for paper in papers
    }
    edges: list[dict] = []
    for index, left in enumerate(papers):
        for right in papers[index + 1 :]:
            shared_methods = method_map.get(left.id, set()) & method_map.get(right.id, set())
            shared_terms = term_map.get(left.id, set()) & term_map.get(right.id, set())
            shared = len(shared_methods) * 2 + min(len(shared_terms), 8)
            if shared < 3:
                continue
            edges.append(
                {
                    "source": left.id,
                    "target": right.id,
                    "source_title": left.title,
                    "target_title": right.title,
                    "weight": shared,
                    "shared_methods": sorted(shared_methods)[:5],
                    "shared_terms": sorted(shared_terms)[:6],
                    "type": "semantic_coupling",
                }
            )
    return sorted(edges, key=lambda edge: edge["weight"], reverse=True)[:30]


def compute_citation_intelligence(db: Session, project: ResearchProject) -> dict:
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.citation_count.desc())
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([paper.id for paper in papers]))
        .all()
        if papers
        else []
    )
    profiles = (
        db.query(CitationProfile)
        .filter(CitationProfile.paper_id.in_([paper.id for paper in papers]))
        .all()
        if papers
        else []
    )
    profile_map = {profile.paper_id: profile for profile in profiles}
    current_year = datetime.utcnow().year
    max_log = max((math.log1p(max(0, int(paper.citation_count or 0))) for paper in papers), default=1.0)
    enriched = []
    for paper in papers:
        citations = max(0, int(paper.citation_count or 0))
        age = max(1, current_year - (paper.year or current_year) + 1)
        recency = max(0.0, 1 - min(10, current_year - (paper.year or current_year)) / 10)
        completeness = 1.0 if paper.doi and paper.venue else 0.6 if paper.doi or paper.venue else 0.3
        influence = (
            0.65 * (math.log1p(citations) / max(0.001, max_log))
            + 0.25 * recency
            + 0.10 * completeness
        ) * 100
        enriched.append(
            {
                "paper_id": paper.id,
                "title": paper.title,
                "year": paper.year,
                "source": paper.source,
                "venue": paper.venue,
                "doi": paper.doi,
                "citation_count": citations,
                "citation_velocity": round(citations / age, 2),
                "influence_score": round(influence, 1),
                "profile": _profile_out(profile_map[paper.id]) if paper.id in profile_map else None,
            }
        )
    enriched.sort(key=lambda item: item["influence_score"], reverse=True)

    by_source = Counter(paper.source or "unknown" for paper in papers)
    by_venue = Counter(paper.venue or "Venue unavailable" for paper in papers)
    total_citations = sum(int(paper.citation_count or 0) for paper in papers)
    top_citations = sorted((int(paper.citation_count or 0) for paper in papers), reverse=True)
    median = top_citations[len(top_citations) // 2] if top_citations else 0
    external_nodes: dict[str, dict] = {}
    external_edges: list[dict] = []
    for profile in profiles:
        for kind, items in (("reference", profile.references or []), ("citation", profile.citations or [])):
            for item in items[:20]:
                title = str(item.get("title") or "").strip()
                if not title:
                    continue
                node_id = f"external:{abs(hash((kind, title.lower()))) % 10_000_000}"
                external_nodes[node_id] = {
                    "id": node_id,
                    "label": title[:140],
                    "type": kind,
                    "year": item.get("year"),
                    "citation_count": item.get("citation_count") or 0,
                }
                external_edges.append(
                    {
                        "source": profile.paper_id,
                        "target": node_id,
                        "type": kind,
                        "label": "references" if kind == "reference" else "cited by",
                    }
                )
    return {
        "project_id": project.id,
        "papers": enriched,
        "metrics": {
            "papers": len(papers),
            "total_citations": total_citations,
            "median_citations": median,
            "max_citations": top_citations[0] if top_citations else 0,
            "avg_citations": round(total_citations / max(1, len(papers)), 2),
            "enriched_profiles": len(profiles),
            "profiles_with_errors": sum(1 for profile in profiles if profile.error),
        },
        "by_source": [{"name": name, "count": count} for name, count in by_source.most_common()],
        "by_venue": [{"name": name, "count": count} for name, count in by_venue.most_common(12)],
        "coupling": _coupling_edges(papers, analyses),
        "external_network": {
            "nodes": list(external_nodes.values())[:60],
            "edges": external_edges[:100],
        },
        "disclaimer": (
            "Citation counts are source metadata (arXiv, Semantic Scholar, Crossref) and can lag or differ "
            "between providers. Semantic coupling is computed from stored text and is not a verified citation "
            "link. Enrichment uses Semantic Scholar when available and may be rate-limited."
        ),
    }


def _semantic_scholar_id(paper: Paper) -> str | None:
    doi = (paper.doi or "").strip()
    if doi:
        return f"DOI:{doi}"
    external = (paper.external_id or "").strip()
    if not external:
        return None
    if external.startswith("10."):
        return f"DOI:{external}"
    if (paper.source or "").lower() == "arxiv":
        return f"ARXIV:{external}"
    return None


def _trim_related(items: Any, limit: int = 20) -> list[dict]:
    if not isinstance(items, list):
        return []
    cleaned = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        cleaned.append(
            {
                "title": title[:300],
                "year": item.get("year"),
                "citation_count": int(item.get("citationCount") or 0),
            }
        )
    cleaned.sort(key=lambda item: item["citation_count"], reverse=True)
    return cleaned[:limit]


async def enrich_citation_profiles(db: Session, project: ResearchProject) -> dict:
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.citation_count.desc())
        .limit(20)
        .all()
    )
    id_map: dict[str, Paper] = {}
    for paper in papers:
        external_id = _semantic_scholar_id(paper)
        if external_id:
            id_map[external_id] = paper
    if not id_map:
        return {
            "updated": 0,
            "skipped": len(papers),
            "errors": ["No DOI or arXiv IDs are available for Semantic Scholar enrichment."],
        }
    headers = {"User-Agent": "ResearchPilotAI/1.1 (citation enrichment)"}
    if settings.semantic_scholar_api_key.strip():
        headers["x-api-key"] = settings.semantic_scholar_api_key.strip()
    try:
        async with httpx.AsyncClient(timeout=35, follow_redirects=True, headers=headers) as client:
            response = await client.post(
                S2_BATCH_URL,
                params={"fields": S2_FIELDS},
                json={"ids": list(id_map.keys())},
            )
        if response.status_code == 429:
            raise CitationEnrichmentError("Semantic Scholar is rate-limited. Try again later.")
        if response.status_code >= 400:
            raise CitationEnrichmentError(f"Semantic Scholar returned HTTP {response.status_code}.")
        payload = response.json()
    except CitationEnrichmentError:
        raise
    except httpx.HTTPError as exc:
        raise CitationEnrichmentError(f"Semantic Scholar request failed ({exc.__class__.__name__}).") from exc

    if not isinstance(payload, list):
        raise CitationEnrichmentError("Semantic Scholar returned an unexpected response.")
    updated = 0
    errors: list[str] = []
    for index, external_id in enumerate(id_map.keys()):
        paper = id_map[external_id]
        item = payload[index] if index < len(payload) else None
        profile = db.query(CitationProfile).filter(CitationProfile.paper_id == paper.id).first()
        if profile is None:
            profile = CitationProfile(user_id=paper.user_id, paper_id=paper.id)
            db.add(profile)
        if not isinstance(item, dict):
            profile.error = "Semantic Scholar did not return a record for this identifier."
            errors.append(f"{paper.title[:80]}: no record")
            continue
        profile.source = "Semantic Scholar"
        profile.citation_count = int(item.get("citationCount") or 0)
        profile.influential_citation_count = int(item.get("influentialCitationCount") or 0)
        profile.reference_count = int(item.get("referenceCount") or 0)
        profile.references = _trim_related(item.get("references"))
        profile.citations = _trim_related(item.get("citations"))
        profile.fetched_at = datetime.utcnow()
        profile.error = None
        updated += 1
    db.commit()
    return {
        "updated": updated,
        "requested": len(id_map),
        "skipped": len(papers) - len(id_map),
        "errors": errors[:10],
    }
