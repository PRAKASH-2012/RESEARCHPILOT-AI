"""Research Planner Agent: turns a topic into a concrete discovery plan."""
from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from app.database.models import ResearchProject
from app.prompts.planner_prompt import build_planner_prompt
from app.services.ai_service import GeminiService
from app.utils.text_cleaner import clean_text, dedupe_keep_order, keywords_from_text, truncate

logger = logging.getLogger(__name__)


def heuristic_plan(project: ResearchProject) -> dict[str, Any]:
    supplied = [clean_text(k, 80) for k in (project.keywords or []) if clean_text(k, 80)]
    topic_keywords = keywords_from_text(f"{project.topic} {project.domain}", 8)
    keywords = dedupe_keep_order(supplied + topic_keywords)[:10]
    topic = clean_text(project.topic, 400)
    queries = dedupe_keep_order(
        [
            topic,
            f"{topic} {project.domain}".strip(),
            f"{topic} systematic review",
            f"{topic} {' '.join(keywords[:3])}".strip(),
        ]
    )[:4]
    return {
        "keywords": keywords,
        "search_queries": [truncate(q, 280) for q in queries],
        "research_questions": [
            f"What methods are currently used to address {topic}?",
            f"Which datasets and evaluation practices are common in {project.domain} research on this topic?",
            "What limitations recur across the retrieved studies?",
            "Which future directions do the authors themselves propose?",
        ],
        "strategy": (
            "Search arXiv, Semantic Scholar and Crossref with the primary topic query, "
            f"filter to {project.year_from}-{project.year_to}, deduplicate by title/DOI, "
            "then rank by keyword relevance, recency and citation signal."
        ),
        "scope_notes": (
            "This plan is generated without an LLM key (deterministic heuristic mode). "
            "It covers the retrieved literature only and does not claim exhaustive coverage."
        ),
        "generated_by": "heuristic",
        "model": None,
        "created_at": datetime.utcnow().isoformat(),
    }


def _coerce_plan(payload: dict[str, Any], fallback: dict[str, Any], model: str) -> dict[str, Any]:
    def str_list(value: Any, limit: int, max_len: int = 300) -> list[str]:
        if isinstance(value, str):
            value = [value]
        if not isinstance(value, list):
            return []
        return [truncate(clean_text(str(item), max_len), max_len) for item in value if str(item).strip()][:limit]

    keywords = str_list(payload.get("keywords"), 10, 80) or fallback["keywords"]
    queries = str_list(payload.get("search_queries"), 4) or fallback["search_queries"]
    questions = str_list(payload.get("research_questions"), 5) or fallback["research_questions"]
    strategy = truncate(clean_text(payload.get("strategy"), 1500), 1200) or fallback["strategy"]
    scope = truncate(clean_text(payload.get("scope_notes"), 1000), 800) or fallback["scope_notes"]
    return {
        "keywords": keywords,
        "search_queries": queries,
        "research_questions": questions,
        "strategy": strategy,
        "scope_notes": scope,
        "generated_by": "gemini",
        "model": model,
        "created_at": datetime.utcnow().isoformat(),
    }


class PlannerAgent:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()

    async def run(self, state: dict) -> dict:
        from app.database.connection import SessionLocal
        from app.agents.task_tracker import update_task

        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before planning.")
            fallback = heuristic_plan(project)
            plan = fallback
            if self.ai.configured:
                update_task(db, project, "Research Planner", message="Gemini is drafting the research plan…")
                prompt = build_planner_prompt(
                    topic=project.topic,
                    domain=project.domain,
                    objective=project.objective,
                    keywords=project.keywords or [],
                    year_from=project.year_from,
                    year_to=project.year_to,
                    target_papers=project.target_papers,
                )
                try:
                    payload = await self.ai.generate_json(prompt, max_tokens=1400)
                    if isinstance(payload, dict):
                        plan = _coerce_plan(payload, fallback, self.ai.model)
                    else:
                        logger.warning("Planner returned non-object JSON; using heuristic plan")
                except Exception as exc:
                    logger.warning("Gemini planning failed, using heuristic plan: %s", exc)
                    fallback["scope_notes"] += f" (Gemini planning unavailable: {exc.__class__.__name__}.)"
                    plan = fallback

            project.plan = plan
            project.status = "planning"
            db.commit()
            mode = "Gemini" if plan["generated_by"] == "gemini" else "heuristic fallback"
            return {
                "plan": plan,
                "task_message": f"Research plan ready ({mode}); {len(plan['search_queries'])} discovery queries.",
                "task_output": {
                    "keywords": plan["keywords"],
                    "queries": plan["search_queries"],
                    "generated_by": plan["generated_by"],
                },
            }
        finally:
            db.close()
