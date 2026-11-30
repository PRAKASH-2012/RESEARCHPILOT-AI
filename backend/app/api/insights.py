"""Evidence-based insights for a research project."""
from __future__ import annotations

from collections import Counter, defaultdict

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import Paper, PaperAnalysis, ResearchGap, ResearchProject, User
from app.services.extractive import NOT_STATED
from app.utils.serializers import gap_out, project_out
from app.utils.text_cleaner import clean_text, dedupe_keep_order

router = APIRouter(prefix="/insights", tags=["Insights"])


@router.get("/{project_id}", summary="Trends, comparisons, limitations and evidence-linked gaps")
def get_insights(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = (
        db.query(ResearchProject)
        .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
        .first()
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")

    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.relevance_score.desc())
        .all()
    )
    paper_ids = [paper.id for paper in papers]
    labels = {paper.id: f"P{i}" for i, paper in enumerate(papers, start=1)}
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.user_id == user.id, PaperAnalysis.paper_id.in_(paper_ids))
        .all()
        if paper_ids
        else []
    )
    gaps = (
        db.query(ResearchGap)
        .filter(ResearchGap.project_id == project.id)
        .order_by(ResearchGap.created_at)
        .all()
    )

    year_counts = Counter(paper.year for paper in papers if isinstance(paper.year, int))
    source_counts = Counter(paper.source for paper in papers)
    tech_map: dict[str, set[str]] = defaultdict(set)
    limitation_map: dict[str, list[dict]] = defaultdict(list)
    future_items: list[dict] = []
    for analysis in analyses:
        for tech in analysis.technologies or []:
            text = clean_text(str(tech), 80)
            if text and text != NOT_STATED:
                tech_map[text].add(labels.get(analysis.paper_id, "?"))
        for limitation in analysis.limitations or []:
            text = clean_text(str(limitation), 500)
            if text and text != NOT_STATED and len(text) > 12:
                limitation_map[text].append(
                    {"label": labels.get(analysis.paper_id, "?"), "paper_id": analysis.paper_id}
                )
        if analysis.future_scope and analysis.future_scope != NOT_STATED:
            future_items.append(
                {
                    "label": labels.get(analysis.paper_id, "?"),
                    "paper_id": analysis.paper_id,
                    "text": analysis.future_scope,
                }
            )

    methodology = [
        {
            "label": labels.get(analysis.paper_id, "?"),
            "paper_id": analysis.paper_id,
            "title": next((p.title for p in papers if p.id == analysis.paper_id), ""),
            "methodology": analysis.methodology,
            "dataset": analysis.dataset,
            "results": analysis.results,
            "analysis_method": analysis.analysis_method,
            "evidence_scope": analysis.evidence_scope,
        }
        for analysis in analyses
    ]
    technologies = [
        {"term": term, "papers": sorted(ids), "count": len(ids)}
        for term, ids in sorted(tech_map.items(), key=lambda item: len(item[1]), reverse=True)
    ]
    limitations = [
        {"text": text, "papers": items, "count": len(items)}
        for text, items in sorted(limitation_map.items(), key=lambda item: len(item[1]), reverse=True)
    ]
    future_directions = []
    seen_directions: set[str] = set()
    for item in future_items:
        key = item["text"].lower()[:120]
        if key not in seen_directions:
            seen_directions.add(key)
            future_directions.append(item)
    for gap in gaps:
        if gap.suggested_direction:
            key = gap.suggested_direction.lower()[:120]
            if key not in seen_directions:
                seen_directions.add(key)
                future_directions.append(
                    {
                        "label": "suggestion",
                        "paper_id": None,
                        "text": gap.suggested_direction,
                        "source": "gap_agent",
                    }
                )

    analyzed_count = len(analyses)
    full_text_count = sum(1 for a in analyses if a.evidence_scope == "full_text")
    gemini_count = sum(1 for a in analyses if a.analysis_method == "gemini")
    cited = sorted(papers, key=lambda p: p.citation_count or 0, reverse=True)[:5]

    return {
        "project": project_out(project),
        "evidence_base": {
            "retrieved_papers": len(papers),
            "analyzed_papers": analyzed_count,
            "full_text_analyses": full_text_count,
            "abstract_only_analyses": analyzed_count - full_text_count,
            "gemini_analyses": gemini_count,
            "extractive_analyses": analyzed_count - gemini_count,
            "source_counts": [{"source": source, "count": count} for source, count in source_counts.most_common()],
            "year_counts": [
                {"year": year, "count": count} for year, count in sorted(year_counts.items())
            ],
            "most_cited": [
                {
                    "id": p.id,
                    "label": labels.get(p.id),
                    "title": p.title,
                    "citation_count": p.citation_count,
                    "year": p.year,
                }
                for p in cited
            ],
            "sources_status": project.sources_status or {},
        },
        "trends": {
            "by_year": [{"year": year, "count": count} for year, count in sorted(year_counts.items())],
            "by_source": [{"source": source, "count": count} for source, count in source_counts.most_common()],
            "technologies": technologies,
        },
        "methodology_comparison": {
            "table": (project.comparison or {}).get("rows", []),
            "narrative": (project.comparison or {}).get("narrative", ""),
            "generated_by": (project.comparison or {}).get("generated_by", "none"),
            "observations": (project.comparison or {}).get("methodology_observations", []),
            "papers": methodology,
        },
        "common_limitations": limitations,
        "gaps": [gap_out(gap) for gap in gaps],
        "future_directions": future_directions,
        "disclosure": {
            "evidence_based": (
                "Counts, technologies, limitations and paper metadata are derived directly from the retrieved "
                "records and stored analyses. Abstract-only analyses are labeled."
            ),
            "ai_generated": (
                "Research gaps and suggested directions are AI/extractive suggestions linked to cited papers. "
                "They are not verified novelty claims."
            ),
            "empty_state": (
                "No analyses yet." if not analyses else None
            ),
        },
    }
