"""Semantic Scholar Graph API integration."""
from __future__ import annotations

import logging

import httpx

from app.config import settings
from app.utils.text_cleaner import clean_text
from app.services.arxiv_service import ResearchAPIError

logger = logging.getLogger(__name__)

S2_SEARCH_URL = "https://api.semanticscholar.org/graph/v1/paper/search"
FIELDS = "title,abstract,year,authors,externalIds,openAccessPdf,citationCount,venue,url,publicationDate"


async def search_semantic_scholar(
    query: str, year_from: int, year_to: int, max_results: int = 20
) -> list[dict]:
    params = {
        "query": query,
        "limit": max(1, min(max_results, 30)),
        "fields": FIELDS,
        "year": f"{year_from}-{year_to}",
    }
    headers = {"User-Agent": "ResearchPilotAI/1.0"}
    if settings.semantic_scholar_api_key.strip():
        headers["x-api-key"] = settings.semantic_scholar_api_key.strip()

    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=True, headers=headers) as client:
            response = await client.get(S2_SEARCH_URL, params=params)
        if response.status_code == 429:
            raise ResearchAPIError("Semantic Scholar", "rate limit reached (free tier). Try again shortly.")
        if response.status_code >= 400:
            raise ResearchAPIError("Semantic Scholar", f"HTTP {response.status_code}")
        payload = response.json()
    except ResearchAPIError:
        raise
    except httpx.HTTPError as exc:
        raise ResearchAPIError("Semantic Scholar", f"network error ({exc.__class__.__name__})") from exc
    except ValueError as exc:
        raise ResearchAPIError("Semantic Scholar", "returned invalid JSON") from exc

    papers: list[dict] = []
    for item in payload.get("data") or []:
        title = clean_text(item.get("title"), 1200)
        if not title:
            continue
        external_ids = item.get("externalIds") or {}
        open_pdf = item.get("openAccessPdf") or {}
        authors = [
            clean_text(author.get("name"), 200)
            for author in (item.get("authors") or [])
            if author.get("name")
        ]
        paper_id = item.get("paperId")
        doi = external_ids.get("DOI")
        papers.append(
            {
                "title": title,
                "authors": authors[:30],
                "abstract": clean_text(item.get("abstract"), 12_000),
                "year": item.get("year"),
                "source": "Semantic Scholar",
                "external_id": paper_id,
                "doi": clean_text(doi, 255) if doi else None,
                "url": item.get("url") or (f"https://www.semanticscholar.org/paper/{paper_id}" if paper_id else None),
                "pdf_url": open_pdf.get("url") or None,
                "venue": clean_text(item.get("venue"), 400) or None,
                "citation_count": int(item.get("citationCount") or 0),
            }
        )
    logger.info("Semantic Scholar query=%r returned %s papers", query, len(papers))
    return papers
