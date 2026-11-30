"""Conference discovery through WikiCFP with cached, cross-checked event pages."""
from __future__ import annotations

import hashlib
import html as html_lib
import logging
import re
from datetime import datetime, timedelta

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.database.models import ConferenceCache

logger = logging.getLogger(__name__)

DISCLAIMER = (
    "Conference metadata is aggregated from WikiCFP and cross-checked against each event's WikiCFP detail "
    "page. Dates and deadlines can change. Always confirm on the official conference website before "
    "submitting or booking travel."
)


class ConferenceError(RuntimeError):
    pass


DATE_FORMATS = ("%b %d, %Y", "%B %d, %Y", "%d %b %Y", "%d %B %Y", "%Y-%m-%d")


def _parse_date(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _strip_tags(value: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", value or ""))).strip()


def _search_url(query: str) -> str:
    base = settings.wikicfp_base_url.rstrip("/")
    return f"{base}/cfp/servlet/tool.search?q={httpx.QueryParams({'q': query})['q']}&year=all"


async def _get(client: httpx.AsyncClient, url: str) -> str:
    try:
        response = await client.get(url)
    except httpx.HTTPError as exc:
        raise ConferenceError(f"WikiCFP request failed ({exc.__class__.__name__}).") from exc
    if response.status_code >= 400:
        raise ConferenceError(f"WikiCFP returned HTTP {response.status_code}.")
    return response.text


def _parse_search_results(page: str) -> list[dict]:
    pattern = re.compile(
        r'<td rowspan="2"[^>]*>\s*<a href="([^"]*event\.showcfp[^"]*)"[^>]*>(.*?)</a>\s*</td>\s*'
        r'<td[^>]*colspan="3"[^>]*>(.*?)</td>\s*</tr>\s*<tr[^>]*>\s*'
        r'<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>',
        re.S | re.I,
    )
    results: list[dict] = []
    seen: set[str] = set()
    for match in pattern.finditer(page):
        href, acronym, name, when, where, deadline = match.groups()
        href = html_lib.unescape(href)
        event_id_match = re.search(r"eventid=(\d+)", href)
        event_id = event_id_match.group(1) if event_id_match else href
        if event_id in seen:
            continue
        seen.add(event_id)
        when_text = _strip_tags(when)
        dates = re.split(r"\s+-\s+", when_text)
        results.append(
            {
                "event_id": event_id,
                "acronym": _strip_tags(acronym),
                "name": _strip_tags(name),
                "when": when_text,
                "start_date": _parse_date(dates[0]) if dates else None,
                "end_date": _parse_date(dates[1]) if len(dates) > 1 else None,
                "location": _strip_tags(where),
                "submission_deadline": _parse_date(_strip_tags(deadline)),
                "wikicfp_url": f"{settings.wikicfp_base_url.rstrip('/')}{href}",
            }
        )
    return results


def _parse_detail(page: str) -> dict:
    text = _strip_tags(page)
    detail: dict = {}
    when = re.search(r"When\s+(.+?)\s+Where\s+(.+?)\s+Submission Deadline\s+(.+?)(?:\s+Notification Due|\s+Final Version Due|$)", text)
    if when:
        detail["when"] = when.group(1).strip()
        detail["location"] = when.group(2).strip()
        detail["submission_deadline"] = _parse_date(when.group(3).strip()) or detail.get("submission_deadline")
    notification = re.search(r"Notification Due\s+(.+?)(?:\s+Final Version Due|$)", text)
    if notification:
        detail["notification_due"] = _parse_date(notification.group(1).strip())
    final = re.search(r"Final Version Due\s+(.+?)$", text)
    if final:
        detail["final_version_due"] = _parse_date(final.group(1).strip())
    link = re.search(r"Link:\s*(https?://[^\s<]+)", text)
    if link:
        detail["official_url"] = link.group(1).rstrip(".,;)")
    categories = re.findall(r"href=\"/cfp/call\?conference=([^&\"]+)\"", page)
    if categories:
        detail["categories"] = list(dict.fromkeys(html_lib.unescape(item).replace("+", " ") for item in categories))[:8]
    return detail


def _days_until(date_value: str | None) -> int | None:
    if not date_value:
        return None
    try:
        target = datetime.strptime(date_value, "%Y-%m-%d").date()
    except ValueError:
        return None
    return (target - datetime.utcnow().date()).days


def _cache_key(query: str, year_from: int, year_to: int, limit: int) -> str:
    raw = f"{query.strip().lower()}|{year_from}|{year_to}|{limit}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def search_conferences(
    db: Session,
    *,
    query: str,
    year_from: int,
    year_to: int,
    limit: int = 12,
    refresh: bool = False,
) -> dict:
    query = re.sub(r"\s+", " ", query or "").strip()
    if len(query) < 2:
        raise ConferenceError("Enter a topic or conference keyword.")
    if year_to < year_from:
        raise ConferenceError("The end year must be greater than or equal to the start year.")
    key = _cache_key(query, year_from, year_to, limit)
    now = datetime.utcnow()
    cached = db.query(ConferenceCache).filter(ConferenceCache.cache_key == key).first()
    if cached and not refresh and cached.expires_at and cached.expires_at > now:
        payload = dict(cached.payload or {})
        payload["cached"] = True
        payload["fetched_at"] = cached.fetched_at.isoformat() + "Z" if cached.fetched_at else None
        return payload

    headers = {"User-Agent": "ResearchPilotAI/1.1 (conference discovery; contact: local app)"}
    async with httpx.AsyncClient(
        timeout=settings.conference_request_timeout_seconds,
        follow_redirects=True,
        headers=headers,
    ) as client:
        search_page = await _get(client, _search_url(query))
        results = _parse_search_results(search_page)
        # Newest / most relevant events first, then cross-check detail pages.
        filtered = []
        for item in results:
            start_year = None
            if item.get("start_date"):
                start_year = int(item["start_date"][:4])
            elif item.get("when"):
                year_match = re.search(r"(19|20)\d{2}", item["when"])
                start_year = int(year_match.group(0)) if year_match else None
            if start_year is not None and not (year_from <= start_year <= year_to):
                continue
            item["start_year"] = start_year
            filtered.append(item)
        filtered.sort(
            key=lambda item: (
                item.get("start_date") or "9999-12-31",
                item.get("acronym") or "",
            )
        )
        selected = filtered[: max(limit, 8)]
        verified: list[dict] = []
        for item in selected:
            detail: dict = {}
            try:
                detail_page = await _get(client, item["wikicfp_url"])
                detail = _parse_detail(detail_page)
            except ConferenceError as exc:
                logger.warning("WikiCFP detail fetch failed for %s: %s", item["wikicfp_url"], exc)
            start_date = item.get("start_date")
            end_date = item.get("end_date")
            when_text = detail.get("when") or item.get("when") or ""
            if when_text and (not start_date or not end_date):
                pieces = re.split(r"\s+-\s+", when_text)
                start_date = start_date or _parse_date(pieces[0]) if pieces else start_date
                end_date = end_date or (_parse_date(pieces[1]) if len(pieces) > 1 else end_date)
            deadline = detail.get("submission_deadline") or item.get("submission_deadline")
            entry = {
                "event_id": item["event_id"],
                "acronym": item["acronym"],
                "name": item["name"],
                "when": when_text,
                "start_date": start_date,
                "end_date": end_date,
                "location": detail.get("location") or item.get("location"),
                "submission_deadline": deadline,
                "notification_due": detail.get("notification_due"),
                "final_version_due": detail.get("final_version_due"),
                "days_until_deadline": _days_until(deadline),
                "official_url": detail.get("official_url"),
                "wikicfp_url": item["wikicfp_url"],
                "categories": detail.get("categories", []),
                "source": "WikiCFP",
                "verification": (
                    "Cross-checked against the WikiCFP event detail page."
                    if detail
                    else "Search-result metadata only; the detail page could not be fetched."
                ),
                "verified_at": now.isoformat() + "Z",
            }
            verified.append(entry)
    verified.sort(
        key=lambda item: (
            item.get("submission_deadline") or "9999-12-31",
            item.get("start_date") or "9999-12-31",
        )
    )
    items = verified[:limit]
    payload = {
        "query": query,
        "year_from": year_from,
        "year_to": year_to,
        "items": items,
        "total": len(items),
        "source": "WikiCFP",
        "source_url": _search_url(query),
        "cached": False,
        "fetched_at": now.isoformat() + "Z",
        "disclaimer": DISCLAIMER,
        "notes": [
            "Deadlines are shown in the source's local date wording and may change.",
            "Only events whose start year falls inside the selected range are shown.",
        ],
    }
    if cached is None:
        cached = ConferenceCache(
            cache_key=key,
            query=query,
            year_from=year_from,
            year_to=year_to,
            source="WikiCFP",
        )
        db.add(cached)
    cached.payload = payload
    cached.fetched_at = now
    cached.expires_at = now + timedelta(hours=max(1, settings.conference_cache_hours))
    db.commit()
    return payload
