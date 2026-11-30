"""arXiv API integration (Atom feed, no key required)."""
from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from datetime import datetime

import httpx

from app.utils.text_cleaner import clean_text

logger = logging.getLogger(__name__)

ARXIV_URL = "https://export.arxiv.org/api/query"
ATOM = {"atom": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
USER_AGENT = "ResearchPilotAI/1.0 (academic research assistant; contact: local-demo)"
STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into", "is",
    "of", "on", "or", "the", "to", "using", "with", "within", "via", "toward", "towards",
}


def build_arxiv_query(query: str) -> str:
    """Build a forgiving arXiv query.

    Quoting the entire topic (``all:"long phrase"``) returns almost nothing for
    descriptive research topics. arXiv matches unquoted ``all:`` terms with AND,
    so the first meaningful terms are combined instead. Stopwords and duplicates
    are removed; the whole phrase is used only when no usable term remains.
    """
    terms = [
        term
        for term in re.findall(r"[a-z0-9]+", (query or "").lower())
        if len(term) > 2 and term not in STOPWORDS
    ]
    unique = list(dict.fromkeys(terms))[:5]
    if not unique:
        return f'all:"{clean_text(query, 300)}"'
    return " AND ".join(f"all:{term}" for term in unique)


class ResearchAPIError(RuntimeError):
    def __init__(self, source: str, message: str):
        self.source = source
        self.message = message
        super().__init__(f"{source}: {message}")


def _parse_year(value: str | None) -> int | None:
    if not value:
        return None
    match = re.search(r"(19|20)\d{2}", value)
    return int(match.group(0)) if match else None


def parse_arxiv_feed(xml_text: str) -> list[dict]:
    papers: list[dict] = []
    root = ET.fromstring(xml_text)
    for entry in root.findall("atom:entry", ATOM):
        title = clean_text(entry.findtext("atom:title", default="", namespaces=ATOM), 1200)
        if not title:
            continue
        abstract = clean_text(entry.findtext("atom:summary", default="", namespaces=ATOM), 12_000)
        published = entry.findtext("atom:published", default="", namespaces=ATOM)
        year = _parse_year(published)
        authors = [
            clean_text(author.findtext("atom:name", default="", namespaces=ATOM), 200)
            for author in entry.findall("atom:author", ATOM)
        ]
        authors = [a for a in authors if a]
        abs_url = ""
        pdf_url = ""
        for link in entry.findall("atom:link", ATOM):
            rel = link.get("rel")
            title_attr = (link.get("title") or "").lower()
            href = link.get("href") or ""
            if rel == "alternate" and not abs_url:
                abs_url = href
            if title_attr == "pdf" or (link.get("type") == "application/pdf" and not pdf_url):
                pdf_url = href
        arxiv_id = clean_text(entry.findtext("atom:id", default="", namespaces=ATOM), 300)
        external_id = arxiv_id.rstrip("/").split("/")[-1] if arxiv_id else None
        doi = entry.findtext("arxiv:doi", default=None, namespaces=ATOM)
        journal_ref = entry.findtext("arxiv:journal_ref", default=None, namespaces=ATOM)
        papers.append(
            {
                "title": title,
                "authors": authors[:30],
                "abstract": abstract,
                "year": year,
                "source": "arXiv",
                "external_id": external_id,
                "doi": clean_text(doi, 255) if doi else None,
                "url": abs_url or (f"https://arxiv.org/abs/{external_id}" if external_id else None),
                "pdf_url": pdf_url or (f"https://arxiv.org/pdf/{external_id}.pdf" if external_id else None),
                "venue": clean_text(journal_ref, 400) if journal_ref else "arXiv preprint",
                "citation_count": 0,
            }
        )
    return papers


async def search_arxiv(
    query: str, year_from: int, year_to: int, max_results: int = 20
) -> list[dict]:
    search_query = build_arxiv_query(query)
    params = {
        "search_query": search_query,
        "start": 0,
        "max_results": max(1, min(max_results, 40)),
        "sortBy": "relevance",
        "sortOrder": "descending",
    }
    headers = {"User-Agent": USER_AGENT}
    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=True, headers=headers) as client:
            response = await client.get(ARXIV_URL, params=params)
        if response.status_code == 429:
            raise ResearchAPIError("arXiv", "rate limit reached; try again in a few seconds")
        if response.status_code >= 400:
            raise ResearchAPIError("arXiv", f"HTTP {response.status_code}")
        papers = parse_arxiv_feed(response.text)
    except ResearchAPIError:
        raise
    except ET.ParseError as exc:
        raise ResearchAPIError("arXiv", "returned an unreadable response") from exc
    except httpx.HTTPError as exc:
        raise ResearchAPIError("arXiv", f"network error ({exc.__class__.__name__})") from exc

    filtered = [p for p in papers if p.get("year") is None or year_from <= p["year"] <= year_to]
    logger.info("arXiv query=%r returned %s papers", query, len(filtered))
    return filtered[:max_results]


def arxiv_timestamp() -> str:
    return datetime.utcnow().strftime("%Y%m%d%H%M%S")
