"""Prompt for an AI-assisted analytical synthesis inside the report."""
from __future__ import annotations

import json
from typing import Any

from app.utils.text_cleaner import truncate


def build_report_synthesis_prompt(context: dict[str, Any]) -> str:
    return f"""Write a concise analytical synthesis for a literature review. Return JSON only.

<DATA>
{truncate(json.dumps(context, ensure_ascii=False, default=str), 18_000)}
</DATA>

Return:
{{
  "synthesis": "3-5 paragraphs synthesizing the evidence. Cite paper labels like [P1].",
  "caveats": "2-3 sentences on what this retrieved set cannot establish."
}}

Rules:
- Use ONLY the supplied data. Do not add external facts, papers or numbers.
- Do not claim novelty or certainty. Gaps are possibilities supported by cited limitations.
- If evidence is thin, say so explicitly.
- Keep under 500 words total.
"""


REPORT_PROMPT_VERSION = "report-v1"
