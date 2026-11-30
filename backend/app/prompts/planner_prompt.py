"""Prompt for the Research Planner Agent."""
from __future__ import annotations


def build_planner_prompt(
    topic: str,
    domain: str,
    objective: str,
    keywords: list[str],
    year_from: int,
    year_to: int,
    target_papers: int,
) -> str:
    keyword_text = ", ".join(keywords) if keywords else "none supplied"
    objective_text = objective.strip() or "No explicit objective supplied; infer scope only from the topic."
    return f"""Create an academic literature-review plan. Return JSON only.

TOPIC: {topic}
DOMAIN: {domain}
USER KEYWORDS: {keyword_text}
YEAR RANGE: {year_from}-{year_to}
TARGET PAPER COUNT: {target_papers}
OBJECTIVE: {objective_text}

Return exactly this JSON shape:
{{
  "keywords": ["6-10 precise search keywords, no generic filler"],
  "search_queries": ["2-4 academic search queries suitable for arXiv/Semantic Scholar/Crossref"],
  "research_questions": ["3-5 answerable literature-review questions"],
  "strategy": "2-3 sentences describing inclusion criteria and discovery strategy",
  "scope_notes": "1-2 sentences on scope boundaries"
}}

Rules:
- Queries must target published research, not news or opinion.
- Do not claim any results or gaps yet.
- Keep every string under 300 characters.
"""


PLANNER_PROMPT_VERSION = "planner-v1"
