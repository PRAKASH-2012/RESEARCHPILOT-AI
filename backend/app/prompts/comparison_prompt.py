"""Prompt for the Comparison Agent."""
from __future__ import annotations

import json
from typing import Any

from app.utils.text_cleaner import truncate


def build_comparison_prompt(rows: list[dict[str, Any]], topic: str) -> str:
    compact = [
        {
            "label": row["label"],
            "title": truncate(row["title"], 220),
            "year": row["year"],
            "methodology": truncate(row["methodology"], 380),
            "dataset": truncate(row["dataset"], 260),
            "results": truncate(row["results"], 320),
            "limitations": truncate(row["limitations"], 320),
        }
        for row in rows[:10]
    ]
    return f"""Compare the analyzed papers on the topic: {topic}

<DATA>
{truncate(json.dumps(compact, ensure_ascii=False), 16_000)}
</DATA>

Return JSON only:
{{
  "narrative": "A 150-250 word comparative synthesis.",
  "similarities": ["2-4 evidence-based similarities, citing [P#]"],
  "differences": ["2-4 evidence-based differences, citing [P#]"],
  "methodology_observations": ["2-4 observations about methods/datasets/results"]
}}

Rules:
- Cite labels such as [P1] for each claim.
- Compare only the DATA; do not add external papers or metrics.
- If a field says 'Not stated in the available text.', say that evidence is unavailable rather than guessing.
"""


COMPARISON_PROMPT_VERSION = "comparison-v1"
