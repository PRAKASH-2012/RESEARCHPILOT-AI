"""Publication and citation trend analytics with explicitly labeled forecasts."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime
from statistics import mean

from sqlalchemy.orm import Session

from app.database.models import Paper, PaperAnalysis, ResearchProject
from app.services.text_retrieval import terms

TREND_STOPWORDS = {
    "paper", "study", "research", "method", "methods", "result", "results", "approach",
    "propose", "proposed", "using", "based", "show", "shows", "data", "model", "models",
    "system", "systems", "performance", "analysis", "experiment", "experiments", "work",
    "article", "author", "authors", "abstract", "introduction", "conclusion", "future",
}


def _linear_forecast(points: list[tuple[int, int]], years_ahead: int = 2) -> dict:
    if len(points) < 2:
        return {
            "available": False,
            "label": "estimate",
            "reason": "At least two publication years are needed for a trend estimate.",
            "points": [],
        }
    xs = [float(year) for year, _ in points]
    ys = [float(count) for _, count in points]
    n = len(xs)
    x_mean = sum(xs) / n
    y_mean = sum(ys) / n
    denominator = sum((x - x_mean) ** 2 for x in xs)
    slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, ys)) / denominator if denominator else 0.0
    intercept = y_mean - slope * x_mean
    predicted = [max(0.0, slope * x + intercept) for x in xs]
    ss_res = sum((y - p) ** 2 for y, p in zip(ys, predicted))
    ss_tot = sum((y - y_mean) ** 2 for y in ys)
    r_squared = 1 - (ss_res / ss_tot) if ss_tot else 0.0
    last_year = int(max(xs))
    forecast_points = []
    for offset in range(1, years_ahead + 1):
        year = last_year + offset
        value = max(0.0, slope * year + intercept)
        forecast_points.append({"year": year, "papers": round(value, 2)})
    return {
        "available": True,
        "label": "estimate",
        "method": "ordinary least squares on stored publication counts",
        "slope": round(slope, 4),
        "r_squared": round(max(0.0, min(1.0, r_squared)), 4),
        "points": forecast_points,
        "note": "Forecast only; it is not a prediction of accepted papers or real-world impact.",
    }


def compute_trends(db: Session, project: ResearchProject) -> dict:
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.year.asc().nullslast())
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([paper.id for paper in papers]))
        .all()
        if papers
        else []
    )
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}

    by_year: dict[int, dict] = defaultdict(lambda: {"papers": 0, "citations": 0})
    for paper in papers:
        if paper.year is None:
            continue
        by_year[paper.year]["papers"] += 1
        by_year[paper.year]["citations"] += int(paper.citation_count or 0)
    year_rows = [
        {
            "year": year,
            "papers": values["papers"],
            "citations": values["citations"],
            "avg_citations": round(values["citations"] / max(1, values["papers"]), 2),
        }
        for year, values in sorted(by_year.items())
    ]
    forecast = _linear_forecast([(row["year"], row["papers"]) for row in year_rows])

    keyword_papers: dict[str, set[str]] = defaultdict(set)
    keyword_years: dict[str, Counter] = defaultdict(Counter)
    for paper in papers:
        text = f"{paper.title} {paper.abstract or ''}"
        analysis = analysis_map.get(paper.id)
        if analysis:
            text += " " + " ".join(analysis.technologies or [])
        paper_terms = {
            term
            for term in terms(text)
            if len(term) > 2 and term not in TREND_STOPWORDS
        }
        for term in list(paper_terms)[:80]:
            keyword_papers[term].add(paper.id)
            if paper.year:
                keyword_years[term][paper.year] += 1
    keywords = []
    for term, paper_ids in sorted(keyword_papers.items(), key=lambda item: len(item[1]), reverse=True)[:20]:
        keywords.append(
            {
                "term": term,
                "count": len(paper_ids),
                "paper_ids": sorted(paper_ids),
                "by_year": [{"year": year, "count": count} for year, count in sorted(keyword_years[term].items())],
            }
        )

    sources = Counter((paper.source or "unknown") for paper in papers)
    venues = Counter((paper.venue or "Venue unavailable") for paper in papers if paper.venue)
    years = [paper.year for paper in papers if paper.year]
    current_year = datetime.utcnow().year
    recent = sum(1 for year in years if year >= current_year - 2)
    first_year = min(years) if years else None
    last_year = max(years) if years else None
    first_count = by_year.get(first_year, {}).get("papers", 0) if first_year else 0
    last_count = by_year.get(last_year, {}).get("papers", 0) if last_year else 0
    growth = round(((last_count - first_count) / max(1, first_count)) * 100, 1) if first_year != last_year else 0.0

    return {
        "project_id": project.id,
        "corpus": {
            "papers": len(papers),
            "analyzed": len(analyses),
            "years_covered": len(year_rows),
            "year_from": first_year,
            "year_to": last_year,
            "recent_share": round(recent / max(1, len(years)), 4),
            "avg_citations": round(mean([int(paper.citation_count or 0) for paper in papers]), 2) if papers else 0,
        },
        "by_year": year_rows,
        "forecast": forecast,
        "keywords": keywords,
        "sources": [{"name": name, "count": count} for name, count in sources.most_common()],
        "venues": [{"name": name, "count": count} for name, count in venues.most_common(12)],
        "growth_percent": growth,
        "disclaimer": (
            "Trends are computed from the papers stored in this project. The forecast is a statistical "
            "estimate from those publication counts, not a guarantee or a measure of research quality."
        ),
    }
