"""Citation formatting (APA 7 and IEEE) from stored paper metadata."""
from __future__ import annotations

import re
from typing import Any


def _author_name(author: Any) -> str:
    if isinstance(author, str):
        return author.strip()
    if isinstance(author, dict):
        return str(author.get("name") or author.get("full_name") or "").strip()
    return ""


def _split_name(name: str) -> tuple[str, str]:
    parts = [p for p in name.replace(".", " ").split() if p]
    if not parts:
        return "", ""
    if len(parts) == 1:
        return parts[0], ""
    return parts[-1], " ".join(parts[:-1])


def _initials(given: str) -> str:
    return " ".join(f"{part[0]}." for part in given.split() if part)


def _apa_authors(authors: list[str]) -> str:
    formatted: list[str] = []
    for name in authors[:20]:
        family, given = _split_name(name)
        formatted.append(f"{family}, {_initials(given)}".strip().rstrip(","))
    if not formatted:
        return "Authors unavailable"
    if len(formatted) == 1:
        return formatted[0]
    if len(formatted) <= 20:
        return ", ".join(formatted[:-1]) + ", & " + formatted[-1]
    return ", ".join(formatted[:19]) + ", ... " + formatted[-1]


def _ieee_authors(authors: list[str]) -> str:
    formatted: list[str] = []
    for name in authors[:6]:
        family, given = _split_name(name)
        initials = _initials(given)
        formatted.append(f"{initials} {family}".strip())
    if not formatted:
        return "Authors unavailable"
    if len(authors) > 6:
        return formatted[0] + " et al."
    if len(formatted) == 1:
        return formatted[0]
    if len(formatted) == 2:
        return f"{formatted[0]} and {formatted[1]}"
    return ", ".join(formatted[:-1]) + ", and " + formatted[-1]


def _clean_title(title: str) -> str:
    return re.sub(r"\s+", " ", title or "Untitled").strip().rstrip(".")


def format_citation(paper: Any, fmt: str = "APA", index: int | None = None) -> str:
    authors = [_author_name(a) for a in (getattr(paper, "authors", None) or [])]
    authors = [a for a in authors if a]
    title = _clean_title(getattr(paper, "title", "") or "")
    year = getattr(paper, "year", None) or "n.d."
    venue = (getattr(paper, "venue", None) or "").strip()
    doi = (getattr(paper, "doi", None) or "").strip()
    url = (getattr(paper, "url", None) or "").strip()
    fmt = (fmt or "APA").upper()

    link = ""
    if doi:
        link = doi if doi.startswith("http") else f"https://doi.org/{doi}"
    elif url:
        link = url

    if fmt == "IEEE":
        number = index if index is not None else 1
        parts = [f'[{number}] {_ieee_authors(authors)}, "{title},"']
        if venue:
            parts.append(f"{venue},")
        parts.append(f"{year}.")
        if link:
            parts.append(f"doi: {link}." if doi else f"Available: {link}.")
        return " ".join(parts)

    # APA 7
    text = f"{_apa_authors(authors)} ({year}). {title}."
    if venue:
        text += f" {venue}."
    if link:
        text += f" {link}"
    return re.sub(r"\s+", " ", text).strip()


def citations_for_papers(papers: list[Any], fmt: str = "APA") -> list[str]:
    return [format_citation(paper, fmt, index=i + 1) for i, paper in enumerate(papers)]
