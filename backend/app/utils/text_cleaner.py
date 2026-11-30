"""Text cleaning and evidence-safe utilities."""
from __future__ import annotations

import re
import unicodedata
from collections import Counter

CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
WHITESPACE = re.compile(r"\s+")
TAG_RE = re.compile(r"<[^>]+>")

STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "if", "then", "than", "that", "this", "these", "those",
    "is", "are", "was", "were", "be", "been", "being", "to", "of", "in", "on", "for", "with", "by",
    "as", "at", "from", "into", "about", "over", "under", "between", "through", "during", "we",
    "our", "their", "it", "its", "can", "could", "may", "might", "will", "would", "should", "has",
    "have", "had", "do", "does", "did", "using", "used", "use", "based", "study", "paper", "research",
    "results", "approach", "method", "methods", "propose", "proposed", "also", "however", "which",
    "more", "most", "not", "all", "such", "other", "new", "one", "two", "three", "both", "each",
}


def clean_text(text: str | None, max_chars: int = 60_000) -> str:
    """Remove control characters/HTML and normalize whitespace.

    Extracted PDF text is untrusted data. It is only ever embedded inside a
    delimited DATA block in prompts, never interpreted as instructions.
    """
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", str(text))
    text = TAG_RE.sub(" ", text)
    text = CONTROL_CHARS.sub(" ", text)
    text = text.replace("\u00ad", "")
    text = WHITESPACE.sub(" ", text).strip()
    return text[:max_chars]


def strip_jats(text: str | None) -> str:
    if not text:
        return ""
    text = re.sub(r"<jats:[^>]+>", " ", text)
    return clean_text(text)


def truncate(text: str, limit: int, suffix: str = "…") -> str:
    text = (text or "").strip()
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(" ,.;:") + suffix


def tokenize(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-zA-Z][a-zA-Z0-9\-]{2,}", (text or "").lower()) if w not in STOPWORDS]


def keywords_from_text(text: str, limit: int = 8) -> list[str]:
    counts = Counter(tokenize(text))
    return [word for word, _ in counts.most_common(limit)]


def sentence_split(text: str) -> list[str]:
    if not text:
        return []
    protected = re.sub(r"\b(e\.g|i\.e|et al|vs|Dr|Fig|Eq)\.", r"\1<DOT>", text)
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", protected)
    return [p.replace("<DOT>", ".").strip() for p in parts if len(p.strip()) > 20]


def find_sentences(text: str, cues: tuple[str, ...], limit: int = 3) -> list[str]:
    hits: list[str] = []
    for sentence in sentence_split(text):
        lowered = sentence.lower()
        if any(cue in lowered for cue in cues):
            hits.append(truncate(sentence, 700))
        if len(hits) >= limit:
            break
    return hits


def dedupe_keep_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        key = item.strip().lower()
        if key and key not in seen:
            seen.add(key)
            result.append(item.strip())
    return result
