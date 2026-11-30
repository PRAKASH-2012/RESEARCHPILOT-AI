"""Evidence-based extractive analysis used when Gemini is unavailable or fails.

Every field is derived from sentences that actually exist in the available
text. Missing fields say so explicitly; nothing is fabricated.
"""
from __future__ import annotations

import re

from app.utils.text_cleaner import (
    clean_text,
    dedupe_keep_order,
    find_sentences,
    sentence_split,
    truncate,
)

NOT_STATED = "Not stated in the available text."

TECH_TERMS = [
    "machine learning", "deep learning", "neural network", "convolutional", "cnn", "lstm", "transformer",
    "bert", "gpt", "large language model", "llm", "retrieval augmented generation", "rag",
    "federated learning", "reinforcement learning", "random forest", "xgboost", "svm", "support vector",
    "natural language processing", "computer vision", "knowledge graph", "attention mechanism",
    "generative adversarial", "autoencoder", "diffusion model", "vision transformer", "graph neural",
    "blockchain", "iot", "digital twin", "explainable ai", "transfer learning", "self-supervised",
]

CUES = {
    "objective": ("aim", "objective", "purpose", "this study", "we investigate", "this paper examines", "goal"),
    "problem": ("problem", "challenge", "however", "gap", "lack of", "remains", "difficult", "barrier"),
    "methodology": ("we propose", "we present", "method", "approach", "framework", "algorithm", "experiment", "model"),
    "dataset": ("dataset", "data set", "benchmark", "corpus", "samples", "participants", "cohort"),
    "results": ("results", "accuracy", "performance", "outperform", "improve", "f1", "auc", "precision", "recall"),
    "limitations": ("limitation", "constraint", "shortcoming", "future work", "did not", "cannot", "small sample"),
    "future": ("future work", "future research", "next step", "should be explored", "further study", "open question"),
    "contributions": ("contribution", "we introduce", "we present", "this paper proposes", "novel"),
}


def detect_technologies(text: str) -> list[str]:
    lowered = text.lower()
    found = [term for term in TECH_TERMS if re.search(rf"\b{re.escape(term)}\b", lowered)]
    return dedupe_keep_order([term.upper() if len(term) <= 4 else term.title() for term in found])[:10]


def _best(cues: tuple[str, ...], text: str, limit: int = 2) -> str:
    sentences = find_sentences(text, cues, limit=limit)
    if not sentences:
        return NOT_STATED
    return truncate(" ".join(sentences), 900)


def extractive_analysis(
    title: str, abstract: str, full_text: str | None = None, evidence_scope: str = "abstract"
) -> dict:
    abstract = clean_text(abstract, 20_000)
    full_text = clean_text(full_text, 120_000) if full_text else ""
    combined = (full_text + "\n\n" + abstract).strip() if full_text else abstract
    if not combined:
        return {
            "objective": NOT_STATED,
            "problem_statement": NOT_STATED,
            "methodology": NOT_STATED,
            "technologies": [],
            "dataset": NOT_STATED,
            "results": NOT_STATED,
            "limitations": [NOT_STATED],
            "future_scope": NOT_STATED,
            "summary": NOT_STATED,
            "key_contributions": [],
            "evidence_scope": evidence_scope,
            "analysis_method": "extractive",
            "chunks_used": 0,
        }

    summary_source = abstract if abstract else full_text
    summary_sentences = sentence_split(summary_source)[:3]
    summary = truncate(" ".join(summary_sentences), 1100) if summary_sentences else NOT_STATED

    limitations = find_sentences(combined, CUES["limitations"], limit=4)
    if not limitations:
        limitations = [NOT_STATED]

    contributions = find_sentences(combined, CUES["contributions"], limit=3)
    contributions = [truncate(s, 400) for s in contributions]

    return {
        "objective": _best(CUES["objective"], combined),
        "problem_statement": _best(CUES["problem"], combined),
        "methodology": _best(CUES["methodology"], combined, limit=3),
        "technologies": detect_technologies(combined),
        "dataset": _best(CUES["dataset"], combined),
        "results": _best(CUES["results"], combined, limit=3),
        "limitations": dedupe_keep_order([truncate(s, 500) for s in limitations])[:4],
        "future_scope": _best(CUES["future"], combined),
        "summary": summary,
        "key_contributions": contributions,
        "evidence_scope": evidence_scope,
        "analysis_method": "extractive",
        "chunks_used": 0,
    }
