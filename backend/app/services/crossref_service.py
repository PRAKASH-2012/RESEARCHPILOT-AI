"""Crossref REST API integration."""
from __future__ import annotations

import logging

import httpx

from app.config import settings
from app.services.arxiv_service import ResearchAPIError
from app.utils.text_cleaner import clean_text, strip_jats

logger = logging.getLogger(__name__)

CROSSREF_URL = "https://api.crossref.org/works"
SELECT = "DOI,title,author,abstract,issued,container-title,is-referenced-by-count,URL,link,type"


async def search_crossref(
    query: str, year_from: int, year_to: int, max_results: int = 20
) -> list[dict]:
    params = {
        "query.bibliographic": query,
        "rows": max(1, min(max_results, 30)),
        "filter": f"from-pub-date:{year_from}-01-01,until-pub-date:{year_to}-12-31",
        "select": SELECT,
        "sort": "relevance",
        "order": "desc",
    }
    if settings.crossref_mailto.strip():
        params["mailto"] = settings.crossref_mailto.strip()
    headers = {"User-Agent": f"ResearchPilotAI/1.0 (mailto:{settings.crossref_mailto or 'demo@example.com'})"}

    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=True, headers=headers) as client:
            response = await client.get(CROSSREF_URL, params=params)
        if response.status_code == 429:
            raise ResearchAPIError("Crossref", "rate limit reached. Try again shortly.")
        if response.status_code >= 400:
            raise ResearchAPIError("Crossref", f"HTTP {response.status_code}")
        payload = response.json()
    except ResearchAPIError:
        raise
    except httpx.HTTPError as exc:
        raise ResearchAPIError("Crossref", f"network error ({exc.__class__.__name__})") from exc
    except ValueError as exc:
        raise ResearchAPIError("Crossref", "returned invalid JSON") from exc

    papers: list[dict] = []
    for item in (payload.get("message") or {}).get("items") or []:
        titles = item.get("title") or []
        title = clean_text(titles[0] if titles else "", 1200)
        if not title:
            continue
        authors: list[str] = []
        for author in item.get("author") or []:
            name = " ".join(part for part in [author.get("given"), author.get("family")] if part)
            if name.strip():
                authors.append(clean_text(name, 200))
        issued = (item.get("issued") or {}).get("date-parts") or [[None]]
        year = issued[0][0] if issued and issued[0] else None
        doi = item.get("DOI")
        links = item.get("link") or []
        pdf_url = None
        for link in links:
            if "pdf" in (link.get("content-type") or "").lower() and link.get("URL"):
                pdf_url = link["URL"]
                break
        venues = item.get("container-title") or []
        papers.append(
            {
                "title": title,
                "authors": authors[:30],
                "abstract": strip_jats(item.get("abstract"))[:12_000],
                "year": year,
                "source": "Crossref",
                "external_id": doi,
                "doi": doi,
                "url": item.get("URL") or (f"https://doi.org/{doi}" if doi else None),
                "pdf_url": pdf_url,
                "venue": clean_text(venues[0], 400) if venues else None,
                "citation_count": int(item.get("is-referenced-by-count") or 0),
            }
        )
    logger.info("Crossref query=%r returned %s papers", query, len(papers))
    return papers
