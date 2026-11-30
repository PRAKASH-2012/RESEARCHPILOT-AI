"""Prompt for the Research Gap Agent."""
from __future__ import annotations

import json
from typing import Any

from app.utils.text_cleaner import truncate


def build_gap_prompt(paper_evidence: list[dict[str, Any]], topic: str) -> str:
    compact = []
    for item in paper_evidence:
        compact.append(
            {
                "label": item["label"],
                "title": truncate(item.get("title", ""), 220),
                "year": item.get("year"),
                "limitations": [truncate(str(x), 320) for x in item.get("limitations", [])[:4]],
                "future_scope": truncate(item.get("future_scope", ""), 400),
                "results": truncate(item.get("results", ""), 350),
            }
        )
    data = json.dumps(compact, ensure_ascii=False)
    return f"""Identify possible research gaps for the topic: {topic}

<DATA>
{truncate(data, 16_000)}
</DATA>

Return JSON only:
{{
  "gaps": [
    {{
      "title": "Short gap title (max 120 chars)",
      "description": "Explain the gap in 2-4 sentences and cite supporting labels such as [P1], [P3].",
      "evidence_paper_ids": ["P1", "P3"],
      "supporting_limitations": ["exact limitation text taken from the DATA"],
      "suggested_direction": "A concrete, testable research direction.",
      "confidence": "suggested"
    }}
  ]
}}

Rules:
- Produce at most 5 gaps.
- Every gap MUST cite at least one paper label that appears in DATA.
- Never say a gap is 'novel', 'unexplored' or 'first' as a fact. Use wording such as
  'the analyzed papers suggest' or 'this may be underexplored in the retrieved set'.
- Only use limitations/future work present in DATA. Do not invent evidence.
- confidence must be "suggested" (never claim certainty).
- If no evidence supports a gap, return {{"gaps": []}}.
"""


GAP_PROMPT_VERSION = "gap-v1"
