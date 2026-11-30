"""Deterministic unit tests for agent helpers and citation formatting."""
from __future__ import annotations

from types import SimpleNamespace

from app.agents.discovery_agent import dedupe_papers, rank_papers
from app.agents.gap_agent import gap_title
from app.services.arxiv_service import build_arxiv_query
from app.services.citation_service import format_citation
from app.services.extractive import NOT_STATED, extractive_analysis


def test_dedupe_merges_title_and_keeps_richer_metadata():
    papers = [
        {
            "title": "Retrieval-Augmented Generation for Science",
            "abstract": "short",
            "authors": ["A. Author"],
            "citation_count": 2,
            "doi": "10.1000/xyz",
            "source": "Crossref",
        },
        {
            "title": "Retrieval augmented generation for science",
            "abstract": "a much longer abstract with more detail",
            "authors": ["A. Author", "B. Author"],
            "citation_count": 15,
            "doi": "10.1000/xyz",
            "pdf_url": "https://example.org/paper.pdf",
            "source": "Semantic Scholar",
        },
    ]
    deduped = dedupe_papers(papers)
    assert len(deduped) == 1
    merged = deduped[0]
    assert merged["citation_count"] == 15
    assert len(merged["authors"]) == 2
    assert merged["abstract"].startswith("a much longer")
    assert merged["pdf_url"].endswith("paper.pdf")


def test_rank_prefers_keyword_relevance_and_recency():
    papers = [
        {"title": "Unrelated zoology study", "abstract": "", "year": 2025, "citation_count": 1},
        {
            "title": "Retrieval augmented generation evaluation",
            "abstract": "We evaluate retrieval augmented generation benchmarks.",
            "year": 2024,
            "citation_count": 50,
        },
    ]
    ranked = rank_papers(papers, ["retrieval", "evaluation"], "retrieval augmented generation", 2020, 2026, 10)
    assert ranked[0]["title"].startswith("Retrieval augmented")
    assert ranked[0]["relevance_score"] > ranked[1]["relevance_score"]


def test_extractive_analysis_marks_missing_fields_without_inventing():
    analysis = extractive_analysis("A title", "")
    assert analysis["analysis_method"] == "extractive"
    assert analysis["summary"] == NOT_STATED
    assert analysis["limitations"] == [NOT_STATED]
    assert analysis["technologies"] == []


def test_extractive_analysis_extracts_real_sentences_and_technologies():
    abstract = (
        "This study evaluates retrieval augmented generation systems using a benchmark dataset. "
        "We compare LLM retrievers and report improved accuracy. "
        "The main limitation is the small English-only dataset. "
        "Future work should study multilingual retrieval."
    )
    analysis = extractive_analysis("Evaluation of RAG", abstract)
    assert analysis["analysis_method"] == "extractive"
    assert "LLM" in analysis["technologies"] or "RAG" in analysis["technologies"]
    assert analysis["summary"] != NOT_STATED
    assert any("limitation" in item.lower() for item in analysis["limitations"])


def test_arxiv_query_avoids_quoting_the_whole_topic():
    query = build_arxiv_query("Retrieval augmented generation evaluation for scientific literature")
    assert query == "all:retrieval AND all:augmented AND all:generation AND all:evaluation AND all:scientific"
    assert " AND " in query
    assert not query.startswith('all:"')


def test_gap_title_strips_labels_and_keeps_one_sentence():
    title = gap_title(
        'Limitations: Intro: you mention "challenging aspects" that a benchmark should cover. '
        "The evaluation is small."
    )
    assert title.startswith("Reported limitation:")
    assert "Limitations:" not in title
    assert "Intro:" not in title
    assert "The evaluation is small." not in title
    assert len(title) <= 200


def test_gap_title_strips_numbered_limitation_headings():
    title = gap_title("7 Limitations • Four documents, single domain")
    assert title == "Reported limitation: Four documents, single domain"


def test_gap_title_handles_empty_text():
    assert gap_title("") == "Reported limitation in the analyzed papers"


def test_apa_and_ieee_citation_shapes():
    paper = SimpleNamespace(
        authors=["Ada Lovelace", "Alan Turing"],
        title="Computing Machinery and Retrieval",
        year=2024,
        venue="Journal of Research Systems",
        doi="10.1000/example",
        url="https://example.org/paper",
    )
    apa = format_citation(paper, "APA")
    assert "Lovelace, A." in apa
    assert "Turing, A." in apa
    assert "(2024)" in apa
    assert "https://doi.org/10.1000/example" in apa

    ieee = format_citation(paper, "IEEE", index=3)
    assert ieee.startswith("[3] A. Lovelace and A. Turing")
    assert '"Computing Machinery and Retrieval,"' in ieee
