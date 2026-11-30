"""Knowledge graph built from stored papers, analyses, topics and gaps."""
from __future__ import annotations

import re
from collections import Counter, defaultdict

from sqlalchemy.orm import Session

from app.database.models import Paper, PaperAnalysis, ResearchGap, ResearchProject
from app.services.extractive import NOT_STATED
from app.services.text_retrieval import terms
from app.utils.text_cleaner import clean_text, truncate

GENERIC_TOPICS = {
    "paper", "study", "research", "method", "methods", "result", "results", "approach",
    "propose", "proposed", "using", "based", "show", "shows", "data", "model", "models",
    "system", "systems", "performance", "analysis", "experiment", "experiments", "work",
    "article", "author", "authors", "abstract", "introduction", "conclusion", "future",
}


def _author_name(author) -> str:
    if isinstance(author, str):
        return clean_text(author, 160)
    if isinstance(author, dict):
        return clean_text(str(author.get("name") or author.get("full_name") or ""), 160)
    return ""


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:80] or "node"


def _add_node(nodes: dict[str, dict], node_id: str, label: str, node_type: str, **meta) -> None:
    if node_id not in nodes:
        nodes[node_id] = {
            "id": node_id,
            "label": truncate(clean_text(label, 180), 110),
            "type": node_type,
            "group": node_type,
            "weight": 1,
            "meta": meta,
        }
    else:
        nodes[node_id]["weight"] += 1


def _add_edge(edges: dict[tuple[str, str, str], dict], source: str, target: str, edge_type: str, label: str = "") -> None:
    if source == target:
        return
    key = (source, target, edge_type)
    if key in edges:
        edges[key]["weight"] += 1
    else:
        edges[key] = {
            "source": source,
            "target": target,
            "type": edge_type,
            "label": label,
            "weight": 1,
        }


def build_knowledge_graph(db: Session, project: ResearchProject) -> dict:
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.relevance_score.desc())
        .limit(60)
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([paper.id for paper in papers]))
        .all()
        if papers
        else []
    )
    gaps = (
        db.query(ResearchGap)
        .filter(ResearchGap.project_id == project.id)
        .order_by(ResearchGap.created_at)
        .limit(30)
        .all()
    )
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}
    nodes: dict[str, dict] = {}
    edges: dict[tuple[str, str, str], dict] = {}
    paper_node_ids: dict[str, str] = {}
    paper_terms: dict[str, set[str]] = {}
    paper_methods: dict[str, set[str]] = {}
    paper_datasets: dict[str, set[str]] = {}

    for index, paper in enumerate(papers, start=1):
        node_id = f"paper:{paper.id}"
        paper_node_ids[paper.id] = node_id
        _add_node(
            nodes,
            node_id,
            f"P{index} · {paper.title}",
            "paper",
            paper_id=paper.id,
            year=paper.year,
            citations=paper.citation_count,
            source=paper.source,
        )
        for author in (paper.authors or [])[:8]:
            name = _author_name(author)
            if not name:
                continue
            author_id = f"author:{_slug(name)}"
            _add_node(nodes, author_id, name, "author", name=name)
            _add_edge(edges, node_id, author_id, "authored_by", "authored by")

        analysis = analysis_map.get(paper.id)
        text = f"{paper.title} {paper.abstract or ''}"
        if analysis:
            text += " " + " ".join(analysis.technologies or [])
        topic_set = {
            term for term in terms(text) if len(term) > 2 and term not in GENERIC_TOPICS
        }
        paper_terms[paper.id] = topic_set
        for term in sorted(topic_set)[:10]:
            topic_id = f"topic:{_slug(term)}"
            _add_node(nodes, topic_id, term, "topic", term=term)
            _add_edge(edges, node_id, topic_id, "discusses", "topic")

        method_set: set[str] = set()
        if analysis:
            for technology in (analysis.technologies or [])[:10]:
                label = clean_text(str(technology), 120)
                if not label:
                    continue
                method_set.add(label.lower())
                method_id = f"method:{_slug(label)}"
                _add_node(nodes, method_id, label, "method", term=label)
                _add_edge(edges, node_id, method_id, "uses_method", "uses")
            dataset_text = clean_text(analysis.dataset, 500)
            if dataset_text and NOT_STATED.lower() not in dataset_text.lower():
                pieces = re.split(r"[;,]\s*|\s+and\s+", dataset_text)
                for piece in pieces[:4]:
                    label = clean_text(piece, 120).strip(" .")
                    if len(label) < 3:
                        continue
                    paper_datasets[paper.id] = paper_datasets.get(paper.id, set()) | {label.lower()}
                    dataset_id = f"dataset:{_slug(label)}"
                    _add_node(nodes, dataset_id, label, "dataset", term=label)
                    _add_edge(edges, node_id, dataset_id, "uses_dataset", "dataset")
        paper_methods[paper.id] = method_set

    for keyword in (project.keywords or [])[:15]:
        label = clean_text(str(keyword), 120)
        if not label:
            continue
        topic_id = f"topic:{_slug(label)}"
        _add_node(nodes, topic_id, label, "topic", term=label, project_keyword=True)
        for paper in papers:
            if label.lower() in f"{paper.title} {paper.abstract or ''}".lower():
                _add_edge(edges, paper_node_ids[paper.id], topic_id, "discusses", "project keyword")

    for gap in gaps:
        gap_id = f"gap:{gap.id}"
        _add_node(nodes, gap_id, gap.title, "gap", gap_id=gap.id, confidence=gap.confidence)
        for evidence in gap.evidence or []:
            paper_id = evidence.get("paper_id") if isinstance(evidence, dict) else None
            if paper_id in paper_node_ids:
                _add_edge(edges, gap_id, paper_node_ids[paper_id], "evidence_from", "evidence")

    # Paper-paper semantic coupling (not a verified citation).
    paper_ids = [paper.id for paper in papers]
    for left_index, left_id in enumerate(paper_ids):
        for right_id in paper_ids[left_index + 1 :]:
            shared_topics = paper_terms.get(left_id, set()) & paper_terms.get(right_id, set())
            shared_methods = paper_methods.get(left_id, set()) & paper_methods.get(right_id, set())
            shared_datasets = paper_datasets.get(left_id, set()) & paper_datasets.get(right_id, set())
            shared = len(shared_topics) + 2 * len(shared_methods) + 2 * len(shared_datasets)
            if shared < 2:
                continue
            _add_edge(
                edges,
                paper_node_ids[left_id],
                paper_node_ids[right_id],
                "coupling",
                f"{shared} shared signals",
            )
            if len(edges) > 500:
                break
        if len(edges) > 500:
            break

    degree: Counter[str] = Counter()
    for edge in edges.values():
        degree[edge["source"]] += 1
        degree[edge["target"]] += 1
    for node in nodes.values():
        node["degree"] = degree[node["id"]]
        node["size"] = min(30, 10 + degree[node["id"]] * 2)
        node["weight"] = max(1, node["weight"])

    node_types = Counter(node["type"] for node in nodes.values())
    edge_types = Counter(edge["type"] for edge in edges.values())
    return {
        "project_id": project.id,
        "project_title": project.title,
        "nodes": list(nodes.values()),
        "edges": list(edges.values()),
        "stats": {
            "nodes": len(nodes),
            "edges": len(edges),
            "node_types": dict(node_types),
            "edge_types": dict(edge_types),
        },
        "disclaimer": (
            "Edges are derived from stored metadata and text (authorship, methods, datasets, topics and "
            "semantic coupling). Coupling is not a verified citation or causal relationship."
        ),
    }
