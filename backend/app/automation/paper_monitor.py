"""Publication monitor: checks topics, deduplicates and notifies about new papers."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime

from sqlalchemy.orm import Session

from app.agents.discovery_agent import discover_papers, paper_fingerprint, rank_papers
from app.database.connection import SessionLocal
from app.database.models import Paper, ResearchMonitor
from app.services.notification_service import notify
from app.utils.text_cleaner import clean_text, truncate

logger = logging.getLogger(__name__)

_scan_lock = asyncio.Lock()


def _monitor_query(monitor: ResearchMonitor) -> str:
    keywords = [clean_text(k, 60) for k in (monitor.keywords or []) if clean_text(k, 60)]
    extra = [k for k in keywords if k.lower() not in monitor.topic.lower()][:3]
    return " ".join([monitor.topic] + extra)[:400]


async def check_monitor(db: Session, monitor: ResearchMonitor) -> dict:
    query = _monitor_query(monitor)
    discovered, sources_status = await discover_papers(
        query, monitor.year_from, monitor.year_to, 20
    )
    existing = {
        row[0]
        for row in db.query(Paper.fingerprint).filter(Paper.user_id == monitor.user_id).all()
    }
    seen = set(monitor.last_seen or [])
    candidates = []
    for item in discovered:
        fingerprint = item.get("fingerprint") or paper_fingerprint(item["title"])
        if fingerprint in existing or fingerprint in seen:
            continue
        candidates.append({**item, "fingerprint": fingerprint})

    keywords = list(monitor.keywords or [])
    ranked = rank_papers(candidates, keywords, monitor.topic, monitor.year_from, monitor.year_to, 5)
    added: list[Paper] = []
    for item in ranked:
        paper = Paper(
            user_id=monitor.user_id,
            project_id=None,
            monitor_id=monitor.id,
            fingerprint=item["fingerprint"],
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

    fingerprints = [item["fingerprint"] for item in ranked]
    monitor.last_seen = list(seen.union(fingerprints))[-500:]
    monitor.last_checked_at = datetime.utcnow()
    db.commit()
    for paper in added:
        db.refresh(paper)

    if added:
        titles = "; ".join(truncate(paper.title, 110) for paper in added[:3])
        notify(
            db,
            monitor.user_id,
            f"{len(added)} new paper(s) for “{truncate(monitor.topic, 80)}”",
            f"{titles}{'…' if len(added) > 3 else ''}",
            notification_type="new_paper",
            link=f"/library?monitor={monitor.id}",
        )

    errors = [
        f"{source}: {info.get('error')}"
        for source, info in sources_status.items()
        if isinstance(info, dict) and info.get("error")
    ]
    return {
        "new_papers": len(added),
        "papers": [
            {
                "id": paper.id,
                "title": paper.title,
                "year": paper.year,
                "source": paper.source,
                "url": paper.url,
            }
            for paper in added
        ],
        "sources_status": sources_status,
        "errors": errors,
        "checked_at": datetime.utcnow().isoformat() + "Z",
    }


async def scan_all_monitors() -> dict:
    if _scan_lock.locked():
        logger.info("Monitor scan already running; skipping overlap.")
        return {"skipped": True}
    async with _scan_lock:
        db = SessionLocal()
        checked = 0
        total_new = 0
        failures = 0
        try:
            monitors = (
                db.query(ResearchMonitor)
                .filter(ResearchMonitor.active.is_(True))
                .order_by(ResearchMonitor.last_checked_at.asc().nullsfirst())
                .all()
            )
            now = datetime.utcnow()
            for monitor in monitors:
                if monitor.last_checked_at is not None:
                    elapsed = (now - monitor.last_checked_at).total_seconds() / 60
                    if elapsed < max(15, monitor.interval_minutes):
                        continue
                try:
                    result = await check_monitor(db, monitor)
                    checked += 1
                    total_new += result["new_papers"]
                except Exception:
                    failures += 1
                    logger.exception("Monitor scan failed for monitor %s", monitor.id)
                    db.rollback()
                await asyncio.sleep(1)
            return {"checked": checked, "new_papers": total_new, "failures": failures}
        finally:
            db.close()
