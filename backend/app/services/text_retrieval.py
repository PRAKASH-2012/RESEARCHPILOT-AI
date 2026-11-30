"""Deterministic text retrieval, sentence selection and overlap scoring.

No external NLP dependency is required.  The same primitives power grounded
paper chat, recommendations, similarity checks and the deterministic review
fallback.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from typing import Iterable

WORD_RE = re.compile(r"[A-Za-z0-9\u0B80-\u0BFF][A-Za-z0-9\u0B80-\u0BFF'\-]*")

STOPWORDS = {
    "a", "about", "above", "after", "again", "against", "all", "also", "am", "an", "and",
    "any", "are", "aren't", "as", "at", "be", "because", "been", "before", "being", "below",
    "between", "both", "but", "by", "can", "cannot", "could", "did", "do", "does", "doing",
    "don't", "down", "during", "each", "few", "for", "from", "further", "had", "has", "have",
    "having", "he", "her", "here", "hers", "herself", "him", "himself", "his", "how", "i",
    "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more", "most", "my",
    "myself", "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or", "other",
    "our", "ours", "ourselves", "out", "over", "own", "same", "she", "should", "so", "some",
    "such", "than", "that", "the", "their", "theirs", "them", "themselves", "then", "there",
    "these", "they", "this", "those", "through", "to", "too", "under", "until", "up", "very",
    "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom", "why",
    "will", "with", "would", "you", "your", "yours", "yourself", "yourselves",
    # Tamil function words commonly found in prompts
    "என்ன", "எப்படி", "ஏன்", "எது", "எவை", "எந்த", "இந்த", "அந்த", "ஒரு", "மற்றும்",
    "ஆகும்", "உள்ள", "உள்ளது", "என்று", "என்பது", "பற்றி", "விளக்கு", "சொல்லுங்கள்",
}


def normalize_text(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\x00", " ")).strip()


def tokenize(text: str | None) -> list[str]:
    tokens: list[str] = []
    for raw in WORD_RE.findall((text or "").lower()):
        token = raw.strip("'-")
        if len(token) < 2:
            continue
        if token in STOPWORDS:
            continue
        # A very light plural normalization improves matching without a stemmer.
        if len(token) > 4 and token.endswith("s") and not token.endswith("ss"):
            token = token[:-1]
        tokens.append(token)
    return tokens


def terms(text: str | None) -> list[str]:
    """Unique content terms in first-seen order."""
    return list(dict.fromkeys(tokenize(text)))


def split_sentences(text: str | None, *, min_chars: int = 20, max_sentences: int = 400) -> list[str]:
    text = normalize_text(text)
    if not text:
        return []
    parts = re.split(r"(?<=[.!?])\s+|\n{2,}", text)
    sentences: list[str] = []
    for part in parts:
        cleaned = part.strip(" -•\t")
        if len(cleaned) < min_chars:
            continue
        # PDF extraction often drops sentence punctuation.  Very long blocks
        # are split into sentence-sized windows so retrieval and similarity
        # excerpts stay readable and comparable.
        if len(cleaned) > 600:
            words = cleaned.split()
            window: list[str] = []
            for word in words:
                window.append(word)
                if len(" ".join(window)) >= 420:
                    sentences.append(" ".join(window))
                    window = []
                    if len(sentences) >= max_sentences:
                        return sentences
            if window:
                sentences.append(" ".join(window))
        else:
            sentences.append(cleaned)
        if len(sentences) >= max_sentences:
            break
    if not sentences and text:
        sentences = [text[:1000]]
    return sentences


def word_count(text: str | None) -> int:
    return len(WORD_RE.findall(text or ""))


def chunk_page_text(
    pages: Iterable[str],
    *,
    size: int = 1100,
    overlap: int = 150,
    max_chunks: int = 120,
) -> list[dict]:
    """Split page texts into sentence-aware chunks retaining page numbers."""
    chunks: list[dict] = []
    for page_number, page_text in enumerate(pages, start=1):
        text = normalize_text(page_text)
        if len(text) < 20:
            continue
        sentences = split_sentences(text)
        if not sentences:
            continue
        buffer = ""
        for sentence in sentences:
            if len(sentence) > size:
                # Hard-split unusually long sentences.
                if buffer:
                    chunks.append({"page": page_number, "text": buffer.strip()})
                    buffer = ""
                for start in range(0, len(sentence), size - overlap):
                    piece = sentence[start : start + size].strip()
                    if len(piece) >= 20:
                        chunks.append({"page": page_number, "text": piece})
                    if len(chunks) >= max_chunks:
                        return chunks
                continue
            candidate = f"{buffer} {sentence}".strip()
            if len(candidate) > size and buffer:
                chunks.append({"page": page_number, "text": buffer.strip()})
                # Overlap by retaining the tail of the previous chunk.
                tail = buffer[-overlap:] if overlap else ""
                buffer = f"{tail} {sentence}".strip()
            else:
                buffer = candidate
            if len(chunks) >= max_chunks:
                return chunks
        if len(buffer) >= 20:
            chunks.append({"page": page_number, "text": buffer.strip()})
        if len(chunks) >= max_chunks:
            break
    return chunks[:max_chunks]


def bm25_rank(query: str, documents: list[str], *, k1: float = 1.4, b: float = 0.75) -> list[dict]:
    """Rank documents with BM25 plus a phrase and coverage bonus."""
    query_terms = terms(query)
    if not query_terms or not documents:
        return [
            {"index": index, "score": 0.0, "coverage": 0.0, "matched_terms": []}
            for index in range(len(documents))
        ]
    tokenized = [tokenize(document) for document in documents]
    lengths = [len(tokens) for tokens in tokenized]
    avg_length = sum(lengths) / max(1, len(lengths))
    document_frequency: Counter[str] = Counter()
    for tokens in tokenized:
        document_frequency.update(set(tokens))
    total_documents = len(documents)
    query_set = set(query_terms)
    phrase = normalize_text(query).lower()

    results: list[dict] = []
    for index, tokens in enumerate(tokenized):
        frequencies = Counter(tokens)
        score = 0.0
        for term in query_terms:
            frequency = frequencies.get(term, 0)
            if not frequency:
                continue
            df = document_frequency.get(term, 0)
            idf = math.log(1 + (total_documents - df + 0.5) / (df + 0.5))
            denominator = frequency + k1 * (1 - b + b * (lengths[index] / max(1.0, avg_length)))
            score += idf * (frequency * (k1 + 1)) / denominator
        matched = sorted(query_set.intersection(tokens))
        coverage = len(matched) / max(1, len(query_set))
        if phrase and len(phrase) > 8 and phrase in normalize_text(documents[index]).lower():
            score += 1.8
        score += coverage * 1.2
        results.append(
            {
                "index": index,
                "score": round(score, 4),
                "coverage": round(coverage, 4),
                "matched_terms": matched,
            }
        )
    return results


def best_sentences(text: str, query: str, *, limit: int = 3, min_overlap: int = 1) -> list[str]:
    query_terms = set(terms(query))
    if not query_terms:
        return split_sentences(text)[:limit]
    candidates = split_sentences(text)
    scored: list[tuple[float, int, str]] = []
    for index, sentence in enumerate(candidates):
        sentence_terms = set(tokenize(sentence))
        overlap = query_terms.intersection(sentence_terms)
        if len(overlap) < min_overlap:
            continue
        score = len(overlap) * 2.0
        if normalize_text(query).lower() in sentence.lower():
            score += 3.0
        # Prefer compact, informative sentences over huge blocks.
        if 40 <= len(sentence) <= 420:
            score += 0.5
        scored.append((score, -index, sentence))
    scored.sort(reverse=True)
    selected: list[str] = []
    seen: set[str] = set()
    for _, _, sentence in scored:
        key = sentence[:120].lower()
        if key in seen:
            continue
        seen.add(key)
        selected.append(sentence)
        if len(selected) >= limit:
            break
    return selected


def make_excerpt(text: str, query: str = "", *, max_chars: int = 420) -> str:
    text = normalize_text(text)
    if not text:
        return ""
    if len(text) <= max_chars:
        return text
    lower = text.lower()
    position = -1
    for term in terms(query):
        position = lower.find(term)
        if position >= 0:
            break
    if position < 0:
        return text[:max_chars].rstrip() + "…"
    start = max(0, position - max_chars // 3)
    end = min(len(text), start + max_chars)
    excerpt = text[start:end].strip()
    if start > 0:
        excerpt = "…" + excerpt
    if end < len(text):
        excerpt = excerpt.rstrip() + "…"
    return excerpt


def shingles(tokens: list[str], size: int = 5) -> set[str]:
    if len(tokens) < size:
        return {" ".join(tokens)} if tokens else set()
    return {" ".join(tokens[index : index + size]) for index in range(len(tokens) - size + 1)}


def jaccard(left: set[str], right: set[str]) -> float:
    if not left or not right:
        return 0.0
    return len(left & right) / len(left | right)


def containment(left: set[str], right: set[str]) -> float:
    if not left:
        return 0.0
    return len(left & right) / len(left)


def overlap_score(source: str, target: str) -> dict:
    """Combined 5-word shingle containment + Jaccard score in [0, 1]."""
    source_tokens = tokenize(source)
    target_tokens = tokenize(target)
    if len(source_tokens) < 5 or len(target_tokens) < 5:
        source_set = set(source_tokens)
        target_set = set(target_tokens)
        score = jaccard(source_set, target_set)
        return {
            "score": round(score, 4),
            "containment": round(score, 4),
            "jaccard": round(score, 4),
            "shared_shingles": len(source_set & target_set),
        }
    source_shingles = shingles(source_tokens)
    target_shingles = shingles(target_tokens)
    contain = containment(source_shingles, target_shingles)
    jac = jaccard(source_shingles, target_shingles)
    combined = 0.72 * contain + 0.28 * jac
    return {
        "score": round(combined, 4),
        "containment": round(contain, 4),
        "jaccard": round(jac, 4),
        "shared_shingles": len(source_shingles & target_shingles),
    }


def top_terms(texts: Iterable[str], *, limit: int = 20, min_count: int = 1) -> list[tuple[str, int]]:
    counter: Counter[str] = Counter()
    for text in texts:
        counter.update(tokenize(text))
    return [(term, count) for term, count in counter.most_common(limit) if count >= min_count]


def coverage_score(query: str, text: str) -> float:
    query_terms = set(terms(query))
    if not query_terms:
        return 0.0
    return len(query_terms.intersection(set(tokenize(text)))) / len(query_terms)
