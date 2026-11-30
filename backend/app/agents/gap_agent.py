"""Research Gap Agent: evidence-linked, explicitly non-novelty gap suggestions."""
from __future__ import annotations

import logging
import re
from collections import defaultdict

from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.database.models import Paper, PaperAnalysis, ResearchGap, ResearchProject
from app.prompts.gap_prompt import build_gap_prompt
from app.services.ai_service import GeminiService
from app.services.extractive import NOT_STATED
from app.utils.text_cleaner import clean_text, dedupe_keep_order, truncate

logger = logging.getLogger(__name__)


def _valid_limitations(analysis: PaperAnalysis) -> list[str]:
    values = analysis.limitations or []
    return [
        truncate(clean_text(str(value), 500), 450)
        for value in values
        if str(value).strip() and str(value).strip() != NOT_STATED and len(str(value)) > 12
    ][:4]


def _evidence(paper: Paper, limitation: str) -> dict:
    return {
        "paper_id": paper.id,
        "title": truncate(paper.title, 240),
        "limitation": truncate(limitation, 420),
    }


_LIMITATION_PREFIX = re.compile(
    r"^(?:\d+\s*)?(?:lesser\s+limitations?\s+and\s+notes?|limitations?\s+and\s+notes?|"
    r"limitations?|future\s+(?:work|scope|research)|challenges?|intro(?:duction)?)"
    r"\s*(?:[:•·\-–—]\s*|$)",
    re.IGNORECASE,
)


def gap_title(limitation: str) -> str:
    """Turn a quoted limitation into a readable, evidence-honest gap title.

    Extracted limitations often start with labels such as ``Limitations:`` or
    ``Intro:``. They are stripped, and only the first sentence is used so cards
    do not show an entire paragraph as their heading.
    """
    text = clean_text(str(limitation or ""), 500).strip().strip('"“”')
    previous = None
    while text and text != previous:
        previous = text
        text = _LIMITATION_PREFIX.sub("", text).strip()
    text = text.strip('"“” ')
    first = re.split(r"(?<=[.!?])\s+", text, maxsplit=1)[0].strip().rstrip(" .;:")
    first = truncate(first, 150)
    if not first:
        return "Reported limitation in the analyzed papers"
    if first[0].islower():
        first = first[0].upper() + first[1:]
    return truncate(f"Reported limitation: {first}", 200)


def heuristic_gaps(papers: list[Paper], analyses: dict[str, PaperAnalysis]) -> list[dict]:
    limitation_groups: dict[str, dict] = {}
    future_groups: dict[str, dict] = {}

    for paper in papers:
        analysis = analyses.get(paper.id)
        if analysis is None:
            continue
        for limitation in _valid_limitations(analysis):
            key = re.sub(r"[^a-z0-9 ]", "", limitation.lower())[:90]
            group = limitation_groups.setdefault(
                key, {"text": limitation, "evidence": [], "future": []}
            )
            group["evidence"].append(_evidence(paper, limitation))
            if analysis.future_scope and analysis.future_scope != NOT_STATED:
                group["future"].append(analysis.future_scope)
        if analysis.future_scope and analysis.future_scope != NOT_STATED:
            future_text = truncate(clean_text(analysis.future_scope, 500), 420)
            key = re.sub(r"[^a-z0-9 ]", "", future_text.lower())[:90]
            group = future_groups.setdefault(key, {"text": future_text, "evidence": []})
            group["evidence"].append(_evidence(paper, future_text))

    candidates: list[dict] = []
    for group in sorted(limitation_groups.values(), key=lambda g: len(g["evidence"]), reverse=True):
        count = len(group["evidence"])
        future = dedupe_keep_order([truncate(str(f), 300) for f in group["future"]])[:2]
        description = (
            f"{count} analyzed paper(s) report the following limitation: “{group['text']}”. "
            "This may indicate an area where further work is warranted, but it is not a verified "
            "novelty claim; it reflects only the retrieved and analyzed set."
        )
        if future:
            description += f" The authors propose: “{future[0]}”."
        candidates.append(
            {
                "title": gap_title(group["text"]),
                "description": description,
                "evidence": group["evidence"][:6],
                "supporting_limitations": dedupe_keep_order(
                    [e["limitation"] for e in group["evidence"]]
                )[:4],
                "suggested_direction": future[0]
                if future
                else "Design a study that directly addresses this limitation and compares outcomes with the cited work.",
                "confidence": "suggested",
            }
        )

    covered = " ".join(c["title"].lower() for c in candidates)
    for group in sorted(future_groups.values(), key=lambda g: len(g["evidence"]), reverse=True):
        if len(candidates) >= 5:
            break
        if truncate(group["text"], 80).lower()[:50] in covered:
            continue
        candidates.append(
            {
                "title": truncate(f"Author-proposed direction: {group['text']}", 240),
                "description": (
                    f"{len(group['evidence'])} analyzed paper(s) explicitly propose this future direction: "
                    f"“{group['text']}”. It is included as an evidence-linked opportunity, not as proof of novelty."
                ),
                "evidence": group["evidence"][:6],
                "supporting_limitations": [group["text"]],
                "suggested_direction": group["text"],
                "confidence": "suggested",
            }
        )
    return candidates[:5]


def _coerce_ai_gaps(payload: dict, papers: list[Paper], analyses: dict[str, PaperAnalysis]) -> list[dict]:
    labels = {f"P{i}": paper for i, paper in enumerate(papers, start=1)}
    id_map = {paper.id: f"P{i}" for i, paper in enumerate(papers, start=1)}
    gaps = payload.get("gaps") if isinstance(payload, dict) else None
    if not isinstance(gaps, list):
        return []
    output: list[dict] = []
    for item in gaps[:5]:
        if not isinstance(item, dict):
            continue
        title = truncate(clean_text(item.get("title"), 400), 300)
        description = truncate(clean_text(item.get("description"), 2000), 1500)
        if not title or not description:
            continue
        raw_ids = item.get("evidence_paper_ids") or []
        if isinstance(raw_ids, str):
            raw_ids = [raw_ids]
        evidence: list[dict] = []
        for raw in raw_ids:
            raw = str(raw).strip()
            paper = labels.get(raw) or next((p for p in papers if p.id == raw), None)
            if paper is None:
                continue
            analysis = analyses.get(paper.id)
            limitation = ""
            if analysis and analysis.limitations:
                limitation = str(analysis.limitations[0])
            evidence.append(_evidence(paper, limitation))
        if not evidence:
            continue
        limitations = item.get("supporting_limitations") or []
        if isinstance(limitations, str):
            limitations = [limitations]
        output.append(
            {
                "title": title,
                "description": description,
                "evidence": evidence[:6],
                "supporting_limitations": [
                    truncate(clean_text(str(x), 500), 450) for x in limitations if str(x).strip()
                ][:4],
                "suggested_direction": truncate(clean_text(item.get("suggested_direction"), 900), 800),
                "confidence": "suggested",
                "labels": [id_map.get(e["paper_id"]) for e in evidence],
            }
        )
    return output


class GapAgent:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()

    async def run(self, state: dict) -> dict:
        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before gap analysis.")
            papers = (
                db.query(Paper)
                .filter(Paper.project_id == project.id)
                .order_by(Paper.relevance_score.desc())
                .limit(12)
                .all()
            )
            analyses = {
                a.paper_id: a
                for a in db.query(PaperAnalysis)
                .filter(PaperAnalysis.user_id == project.user_id, PaperAnalysis.paper_id.in_([p.id for p in papers]))
                .all()
            } if papers else {}

            db.query(ResearchGap).filter(ResearchGap.project_id == project.id).delete()
            db.commit()

            if not analyses:
                return {
                    "gaps": [],
                    "task_message": "No analyzed papers were available, so no evidence-linked gaps were generated.",
                    "task_output": {"gaps": 0, "reason": "no_analyses"},
                }

            evidence = []
            for index, paper in enumerate(papers, start=1):
                analysis = analyses.get(paper.id)
                if analysis is None:
                    continue
                evidence.append(
                    {
                        "label": f"P{index}",
                        "paper_id": paper.id,
                        "title": paper.title,
                        "year": paper.year,
                        "limitations": _valid_limitations(analysis),
                        "future_scope": analysis.future_scope,
                        "results": analysis.results,
                    }
                )

            generated_by = "heuristic"
            candidates = heuristic_gaps(papers, analyses)
            if self.ai.configured and evidence:
                try:
                    payload = await self.ai.generate_json(
                        build_gap_prompt(evidence, project.topic), temperature=0.3, max_tokens=2400
                    )
                    ai_candidates = _coerce_ai_gaps(payload, papers, analyses)
                    if ai_candidates:
                        candidates = ai_candidates
                        generated_by = "gemini"
                except Exception as exc:
                    logger.warning("Gemini gap analysis failed: %s", exc)

            for candidate in candidates[:5]:
                db.add(
                    ResearchGap(
                        user_id=project.user_id,
                        project_id=project.id,
                        title=candidate["title"],
                        description=candidate["description"],
                        evidence=candidate["evidence"],
                        supporting_limitations=candidate["supporting_limitations"],
                        suggested_direction=candidate["suggested_direction"],
                        confidence="suggested",
                    )
                )
            db.commit()
            stored = (
                db.query(ResearchGap)
                .filter(ResearchGap.project_id == project.id)
                .order_by(ResearchGap.created_at)
                .all()
            )
            message = (
                f"Identified {len(stored)} evidence-linked possible gap(s) using "
                f"{'Gemini' if generated_by == 'gemini' else 'recurring extracted limitations'}. "
                "All are suggestions, not novelty claims."
            )
            return {
                "gaps": [{"id": gap.id, "title": gap.title} for gap in stored],
                "task_message": message,
                "task_output": {
                    "gaps": len(stored),
                    "generated_by": generated_by,
                    "analyzed_papers": len(analyses),
                },
            }
        finally:
            db.close()
