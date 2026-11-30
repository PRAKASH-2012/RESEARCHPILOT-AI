"""Comparison Agent: builds a real comparison table and optional AI synthesis."""
from __future__ import annotations

import logging
from collections import Counter

from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.database.models import Paper, PaperAnalysis, ResearchProject
from app.prompts.comparison_prompt import build_comparison_prompt
from app.services.ai_service import GeminiService
from app.utils.text_cleaner import dedupe_keep_order, truncate

logger = logging.getLogger(__name__)


def _row_for(label: str, paper: Paper, analysis: PaperAnalysis | None) -> dict:
    limitations = analysis.limitations if analysis else []
    limitation_text = "; ".join(str(x) for x in limitations[:2]) if limitations else "Not analyzed"
    return {
        "label": label,
        "paper_id": paper.id,
        "title": truncate(paper.title, 260),
        "year": paper.year,
        "source": paper.source,
        "methodology": truncate(analysis.methodology, 500) if analysis else "Not analyzed",
        "dataset": truncate(analysis.dataset, 320) if analysis else "Not analyzed",
        "results": truncate(analysis.results, 420) if analysis else "Not analyzed",
        "limitations": truncate(limitation_text, 420) if analysis else "Not analyzed",
        "analysis_method": analysis.analysis_method if analysis else "none",
    }


def deterministic_narrative(rows: list[dict], topic: str) -> dict:
    if not rows:
        return {
            "narrative": "No papers were analyzed, so a comparison cannot be produced from evidence.",
            "similarities": [],
            "differences": [],
            "methodology_observations": [],
        }
    years = [r["year"] for r in rows if isinstance(r["year"], int)]
    methods = [r["methodology"] for r in rows if r["methodology"] != "Not analyzed"]
    datasets = [r["dataset"] for r in rows if r["dataset"] not in {"Not analyzed", "Not stated in the available text."}]
    missing_results = sum(1 for r in rows if r["results"] == "Not stated in the available text.")
    observations = [
        f"{len(rows)} papers were analyzed across {len({r['source'] for r in rows})} source(s).",
        f"Methodological detail was available for {len(methods)} paper(s).",
        f"Dataset detail was available for {len(datasets)} paper(s).",
    ]
    if missing_results:
        observations.append(f"Reported results were not available in the analyzed text for {missing_results} paper(s).")
    narrative = (
        f"The analyzed set for “{topic}” contains {len(rows)} paper(s)"
        + (f" published between {min(years)} and {max(years)}" if years else "")
        + ". The table below is populated directly from each paper's extracted analysis; fields marked "
        "“Not stated in the available text” were not found in the accessible content. "
        "No cross-paper performance claim is made because evaluation settings are not directly comparable."
    )
    return {
        "narrative": narrative,
        "similarities": [],
        "differences": [],
        "methodology_observations": observations,
    }


class ComparisonAgent:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()

    async def run(self, state: dict) -> dict:
        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before comparison.")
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
            rows = [_row_for(f"P{i}", paper, analyses.get(paper.id)) for i, paper in enumerate(papers, start=1)]

            result = deterministic_narrative(rows, project.topic)
            generated_by = "deterministic"
            if self.ai.configured and rows:
                try:
                    payload = await self.ai.generate_json(
                        build_comparison_prompt(rows, project.topic), temperature=0.2, max_tokens=1600
                    )
                    if isinstance(payload, dict) and isinstance(payload.get("narrative"), str):
                        result = {
                            "narrative": truncate(payload["narrative"], 2500),
                            "similarities": [truncate(str(x), 500) for x in (payload.get("similarities") or [])][:5],
                            "differences": [truncate(str(x), 500) for x in (payload.get("differences") or [])][:5],
                            "methodology_observations": [
                                truncate(str(x), 500) for x in (payload.get("methodology_observations") or [])
                            ][:5],
                        }
                        generated_by = "gemini"
                except Exception as exc:
                    logger.warning("Gemini comparison failed: %s", exc)

            comparison = {
                "rows": rows,
                "dimensions": ["methodology", "dataset", "results", "limitations"],
                "generated_by": generated_by,
                "model": self.ai.model if generated_by == "gemini" else None,
                **result,
            }
            project.comparison = comparison
            db.commit()
            analyzed_count = sum(1 for row in rows if row["analysis_method"] != "none")
            message = (
                f"Compared {len(rows)} papers ({analyzed_count} analyzed) using "
                f"{'Gemini' if generated_by == 'gemini' else 'a deterministic evidence table'}."
            )
            return {
                "comparison": comparison,
                "task_message": message,
                "task_output": {
                    "rows": len(rows),
                    "generated_by": generated_by,
                    "methodologies": len({r["methodology"] for r in rows if r["methodology"] not in {"Not analyzed", "Not stated in the available text."}}),
                },
            }
        finally:
            db.close()
