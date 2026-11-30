"""Report Generation Agent: structured, citation-backed reports (PDF + DOCX)."""
from __future__ import annotations

import logging
from collections import Counter, defaultdict
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.database.models import (
    Citation,
    Paper,
    PaperAnalysis,
    Report,
    ResearchGap,
    ResearchProject,
)
from app.prompts.report_prompt import build_report_synthesis_prompt
from app.services.ai_service import GeminiService
from app.services.citation_service import format_citation
from app.services.extractive import NOT_STATED
from app.services.report_service import generate_report_files
from app.utils.text_cleaner import clean_text, dedupe_keep_order, truncate

logger = logging.getLogger(__name__)


def _md(text: Any) -> str:
    return clean_text(str(text or ""), 4000).replace("|", "/")


def _cell(text: Any, limit: int = 220) -> str:
    return truncate(_md(text), limit).replace("\n", " ")


def _authors(paper: Paper) -> str:
    names = [str(a) for a in (paper.authors or []) if str(a).strip()]
    if not names:
        return "Authors unavailable"
    if len(names) > 8:
        return ", ".join(names[:8]) + " et al."
    return ", ".join(names)


def _link(paper: Paper) -> str:
    if paper.doi:
        doi = paper.doi if paper.doi.startswith("http") else f"https://doi.org/{paper.doi}"
        return f"[{paper.doi}]({doi})"
    if paper.url:
        return f"[Source record]({paper.url})"
    return "No persistent link supplied"


def _top_terms(analyses: list[PaperAnalysis], labels: dict[str, str], field: str, limit: int = 6) -> list[tuple[str, list[str]]]:
    mapping: dict[str, set[str]] = defaultdict(set)
    for analysis in analyses:
        values = getattr(analysis, field, []) or []
        for value in values:
            text = clean_text(str(value), 80)
            if text and text != NOT_STATED:
                mapping[text].add(labels.get(analysis.paper_id, "?"))
    ordered = sorted(mapping.items(), key=lambda item: len(item[1]), reverse=True)[:limit]
    return [(term, sorted(labels_set)) for term, labels_set in ordered]


def _source_table(project: ResearchProject) -> str:
    statuses = project.sources_status or {}
    if not statuses:
        return "_No source telemetry was recorded for this run._"
    lines = ["| Source | Status | Results | Error |", "| --- | --- | --- | --- |"]
    for source, info in statuses.items():
        if not isinstance(info, dict):
            continue
        lines.append(
            f"| {_cell(source, 40)} | {_cell(info.get('status', 'unknown'), 20)} | "
            f"{info.get('count', 0)} | {_cell(info.get('error') or '—', 180)} |"
        )
    return "\n".join(lines)


def _deterministic_synthesis(
    project: ResearchProject, papers: list[Paper], analyses: list[PaperAnalysis], gaps: list[ResearchGap]
) -> tuple[str, str]:
    if not papers:
        return (
            "No papers were retrieved, so no evidence synthesis is possible. The report documents the "
            "attempted sources and the resulting limitation rather than inventing findings.",
            "Retrieval availability is the primary constraint for this run.",
        )
    tech = Counter()
    for analysis in analyses:
        for item in analysis.technologies or []:
            if item and item != NOT_STATED:
                tech[str(item)] += 1
    tech_text = ", ".join(f"{term} ({count})" for term, count in tech.most_common(5)) or "not consistently reported"
    limitations = [lim for gap in gaps for lim in (gap.supporting_limitations or [])]
    limitation_text = (
        f"{len(dedupe_keep_order([str(x) for x in limitations]))} distinct author-reported limitation(s) "
        "are recorded across the analyzed set"
        if limitations
        else "author-reported limitations were sparse in the accessible text"
    )
    synthesis = (
        f"This review retrieved {len(papers)} papers and analyzed {len(analyses)} of them. "
        f"Recurring technology or method mentions include {tech_text}. {limitation_text}. "
        f"{len(gaps)} possible gap(s) are proposed, each tied to specific paper evidence. "
        "The comparison is descriptive: differences in datasets, evaluation protocols and reporting "
        "quality mean the papers cannot be ranked by headline performance. Claims in this section are "
        "bounded by the retrieved set and the accessible evidence."
    )
    caveats = (
        "The search is not an exhaustive systematic review. Paywalled full texts and missing abstracts "
        "limit extraction. Gap statements are suggestions requiring expert validation."
    )
    return synthesis, caveats


def build_report_markdown(
    project: ResearchProject,
    papers: list[Paper],
    analyses: list[PaperAnalysis],
    gaps: list[ResearchGap],
    ai_synthesis: dict | None = None,
) -> tuple[str, str]:
    labels = {paper.id: f"P{i}" for i, paper in enumerate(papers, start=1)}
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}
    citation_format = project.citation_format or "APA"
    today = datetime.utcnow().strftime("%d %B %Y")
    source_status = project.sources_status or {}
    successful_sources = [s for s, info in source_status.items() if isinstance(info, dict) and info.get("status") == "ok"]
    full_text_count = sum(1 for a in analyses if a.evidence_scope == "full_text")
    gemini_count = sum(1 for a in analyses if a.analysis_method == "gemini")
    top_technologies = _top_terms(analyses, labels, "technologies", 6)
    years = [p.year for p in papers if isinstance(p.year, int)]

    lines: list[str] = []
    lines.append(f"# {_md(project.title)}")
    lines.append("")
    lines.append(
        f"**Research report generated by ResearchPilot AI** · {today}  \n"
        f"**Domain:** {_md(project.domain)} · **Year range:** {project.year_from}–{project.year_to} · "
        f"**Citation style:** {citation_format}  \n"
        f"**Evidence base:** {len(papers)} retrieved papers · {len(analyses)} analyzed · {len(gaps)} suggested gaps"
    )
    lines.append("")

    # Executive summary
    lines.append("## Executive Summary")
    if papers:
        actual_years = f" ({min(years)}–{max(years)})" if years else ""
        lines.append(
            f"This review covers **{len(papers)} papers**{actual_years} on **{_md(project.topic)}**, retrieved from "
            f"{', '.join(successful_sources) if successful_sources else 'the configured academic sources'}. "
            f"**{len(analyses)} papers** were analyzed; {full_text_count} with accessible full text and "
            f"{len(analyses) - full_text_count} from abstracts only. "
            f"{gemini_count} analyses used Gemini and {len(analyses) - gemini_count} used deterministic extraction."
        )
    else:
        lines.append(
            f"The discovery stage did not return usable papers for **{_md(project.topic)}**. "
            "No findings, comparisons or gaps are asserted. Source errors are documented in the appendix."
        )
    if top_technologies:
        tech_summary = "; ".join(f"{term} [{', '.join(ids)}]" for term, ids in top_technologies[:4])
        lines.append(f"Recurring method/technology mentions: {tech_summary}.")
    if gaps:
        lines.append(
            f"**{len(gaps)} possible research gaps** are proposed below. Each is linked to specific paper "
            "limitations and is framed as a suggestion, not a verified novelty claim."
        )
    if ai_synthesis:
        lines.append(
            "> **AI disclosure:** the section “Analytical Synthesis” is AI-assisted. All other sections are "
            "composed from stored metadata and extracted evidence. Verify AI-generated interpretation against sources."
        )
    else:
        lines.append(
            "> **AI disclosure:** no AI synthesis was used. Analysis and composition are deterministic/extractive "
            "because Gemini was unavailable or not configured."
        )
    if project.errors:
        lines.append("")
        lines.append("**Run notes:** " + "; ".join(_md(e) for e in project.errors[:5]))
    lines.append("")

    # Introduction
    lines.append("## 1. Introduction")
    plan = project.plan or {}
    lines.append(
        f"This report investigates **{_md(project.topic)}** within the domain of **{_md(project.domain)}**. "
        f"The review was scoped to publications from {project.year_from} to {project.year_to}, with a target "
        f"of {project.target_papers} papers and citation style {citation_format}."
    )
    if project.objective:
        lines.append(f"**User-defined objective:** {_md(project.objective)}")
    else:
        lines.append(
            "No separate objective was supplied by the user; the review is framed by the topic and the "
            "research questions generated during planning."
        )
    if plan.get("search_queries"):
        lines.append("**Discovery queries:** " + "; ".join(f"“{_md(q)}”" for q in plan["search_queries"][:4]) + ".")
    if plan.get("research_questions"):
        lines.append("**Research questions:**")
        for question in plan["research_questions"][:5]:
            lines.append(f"- {_md(question)}")
        # Keep the following paragraph out of the markdown list item.
        lines.append("")
    plan_mode = "Gemini" if plan.get("generated_by") == "gemini" else "a deterministic heuristic"
    lines.append(
        f"The research plan was generated by {plan_mode}. {_md(plan.get('scope_notes', ''))} "
        "This is a focused literature review of the retrieved set, not a claim of exhaustive coverage."
    )
    lines.append("")

    # Problem statement
    lines.append("## 2. Problem Statement")
    if project.objective:
        lines.append(_md(project.objective))
    problem_statements = [
        (analysis_map[p.id], p) for p in papers if p.id in analysis_map
        and analysis_map[p.id].problem_statement not in {"", NOT_STATED}
    ]
    if problem_statements:
        lines.append("The analyzed papers frame the underlying problem as follows:")
        for analysis, paper in problem_statements[:6]:
            lines.append(f"- **[{labels[paper.id]}]** {_md(analysis.problem_statement)}")
    elif not project.objective:
        lines.append(
            "No explicit problem statement was supplied and the analyzed papers did not report one in the "
            "accessible text. The review therefore treats the research topic itself as the framing problem."
        )
    lines.append("")

    # Literature review
    lines.append("## 3. Literature Review")
    if not papers:
        lines.append("No papers were available for review.")
    else:
        lines.append(
            "Each entry below is built from the source metadata and, where available, the stored analysis. "
            "Fields marked “Not stated in the available text” were absent from the accessible content."
        )
        for paper in papers:
            label = labels[paper.id]
            analysis = analysis_map.get(paper.id)
            lines.append("")
            lines.append(f"### [{label}] {_md(paper.title)}")
            lines.append(
                f"*Authors:* {_md(_authors(paper))}  \n"
                f"*Year:* {paper.year or 'Unknown'} · *Source:* {_md(paper.source)}"
                + (f" · *Venue:* {_md(paper.venue)}" if paper.venue else "")
                + f"  \n*Record:* {_link(paper)} · *Citations:* {paper.citation_count or 0}"
            )
            if analysis:
                lines.append(
                    f"**Summary ({analysis.evidence_scope.replace('_', ' ')}; "
                    f"{analysis.analysis_method}):** {_md(analysis.summary)}"
                )
                if analysis.key_contributions:
                    lines.append("**Stated contributions:**")
                    for contribution in analysis.key_contributions[:4]:
                        lines.append(f"- {_md(contribution)}")
            elif paper.abstract:
                lines.append(f"**Abstract:** {_md(truncate(paper.abstract, 1200))}")
            else:
                lines.append("**Abstract:** No abstract was supplied by the source.")
    lines.append("")

    # Analytical synthesis (AI-assisted or deterministic)
    synthesis, caveats = _deterministic_synthesis(project, papers, analyses, gaps)
    if ai_synthesis and ai_synthesis.get("synthesis"):
        synthesis = _md(ai_synthesis["synthesis"])
        caveats = _md(ai_synthesis.get("caveats", caveats))
        lines.append("## 4. Analytical Synthesis (AI-assisted — verify against sources)")
        lines.append(
            "> This section was written by Gemini from the stored evidence. It may contain interpretation errors; "
            "verify each claim against the cited paper labels."
        )
    else:
        lines.append("## 4. Evidence Synthesis")
        lines.append("> Deterministic synthesis composed from stored analyses; no external facts were added.")
    lines.append(synthesis)
    lines.append(f"**Caveats:** {caveats}")
    lines.append("")

    # Comparison
    lines.append("## 5. Paper Comparison")
    comparison = project.comparison or {}
    if comparison.get("narrative"):
        lines.append(_md(comparison["narrative"]))
        lines.append(
            f"*Comparison generated by: {comparison.get('generated_by', 'deterministic')}.*"
        )
    rows = comparison.get("rows") or []
    if rows:
        lines.append("| Paper | Year | Methodology | Dataset | Results | Limitations |")
        lines.append("| --- | --- | --- | --- | --- | --- |")
        for row in rows:
            lines.append(
                f"| {_cell(row.get('label'))} — {_cell(row.get('title'), 120)} | {row.get('year') or '—'} | "
                f"{_cell(row.get('methodology'))} | {_cell(row.get('dataset'))} | "
                f"{_cell(row.get('results'))} | {_cell(row.get('limitations'))} |"
            )
        lines.append("")
        lines.append(
            "_The table reflects extracted fields, not a controlled benchmark. Missing fields are not inferred._"
        )
    else:
        lines.append("No comparison table could be built because no papers were analyzed.")
    for key, heading in (("similarities", "Similarities"), ("differences", "Differences")):
        values = comparison.get(key) or []
        if values:
            lines.append(f"**{heading}:**")
            for value in values:
                lines.append(f"- {_md(value)}")
    lines.append("")

    # Methodology analysis
    lines.append("## 6. Methodology Analysis")
    if analyses:
        if top_technologies:
            lines.append("Technology and method mentions across analyzed papers:")
            for term, ids in top_technologies:
                lines.append(f"- **{_md(term)}** — cited in {', '.join(ids)}")
        else:
            lines.append(
                "The accessible text did not contain explicit, comparable technology names. "
                "No method labels were inferred."
            )
        lines.append("**Per-paper methodology:**")
        for paper in papers:
            analysis = analysis_map.get(paper.id)
            if analysis and analysis.methodology not in {"", NOT_STATED}:
                lines.append(f"- **[{labels[paper.id]}]** {_md(analysis.methodology)}")
        datasets = [
            (labels[p.id], a.dataset) for p in papers if (a := analysis_map.get(p.id))
            and a.dataset not in {"", NOT_STATED}
        ]
        if datasets:
            lines.append("**Datasets and evaluation material reported:**")
            for label, dataset in datasets:
                lines.append(f"- **[{label}]** {_md(dataset)}")
        lines.append(
            "Because datasets, splits and metrics differ across studies, this report does not assert that one "
            "method outperforms another."
        )
    else:
        lines.append("No methodology analysis is available because no papers were successfully analyzed.")
    lines.append("")

    # Gaps
    lines.append("## 7. Potential Research Gaps")
    lines.append(
        "> **Important:** these are evidence-linked suggestions, not verified novelty claims. A gap is listed only "
        "because one or more analyzed papers report a related limitation or future direction. Expert validation and "
        "a broader systematic search are required before treating any item as novel."
    )
    if gaps:
        for gap in gaps:
            lines.append("")
            lines.append(f"### {_md(gap.title)}")
            lines.append(_md(gap.description))
            if gap.evidence:
                lines.append("**Supporting evidence:**")
                for evidence in gap.evidence[:5]:
                    label = labels.get(evidence.get("paper_id"), "P?")
                    lines.append(
                        f"- **[{label}]** {_md(evidence.get('title'))}"
                        + (f" — {_md(evidence.get('limitation'))}" if evidence.get("limitation") else "")
                    )
            if gap.suggested_direction:
                lines.append(f"**Suggested direction:** {_md(gap.suggested_direction)}")
            lines.append("**Confidence:** suggested — requires validation.")
    else:
        lines.append("No evidence-linked gaps were generated from the analyzed set.")
    lines.append("")

    # Future scope
    lines.append("## 8. Future Scope")
    future_items: list[tuple[str, str]] = []
    for paper in papers:
        analysis = analysis_map.get(paper.id)
        if analysis and analysis.future_scope not in {"", NOT_STATED}:
            future_items.append((labels[paper.id], analysis.future_scope))
    if future_items:
        lines.append("Future work explicitly proposed by the analyzed papers:")
        for label, value in future_items:
            lines.append(f"- **[{label}]** {_md(value)}")
    if gaps:
        lines.append("Directions suggested by the gap analysis (suggestions, not findings):")
        for gap in gaps:
            if gap.suggested_direction:
                lines.append(f"- {_md(gap.suggested_direction)}")
    if not future_items and not gaps:
        lines.append("No future-work statements were found in the accessible text.")
    lines.append("")

    # References
    lines.append("## 9. References")
    lines.append(
        f"Formatted in {citation_format}. Internal labels [P1]…[P{len(papers)}] are retained for traceability."
    )
    if papers:
        for index, paper in enumerate(papers, start=1):
            lines.append(f"[P{index}] {format_citation(paper, citation_format, index=index)}")
    else:
        lines.append("No references were retrieved.")
    lines.append("")

    # Appendix
    lines.append("## Appendix: Data Sources & Reliability")
    lines.append("**Retrieval source status**")
    lines.append(_source_table(project))
    lines.append("")
    lines.append("**Analysis coverage**")
    lines.append(
        f"- Retrieved papers: {len(papers)}\n"
        f"- Analyzed papers: {len(analyses)}\n"
        f"- Full-text analyses: {full_text_count}\n"
        f"- Abstract-only analyses: {len(analyses) - full_text_count}\n"
        f"- Gemini analyses: {gemini_count}\n"
        f"- Extractive analyses: {len(analyses) - gemini_count}"
    )
    lines.append("")
    lines.append("**Known limitations of this report**")
    lines.append(
        "- Coverage is limited to the retrieved and accessible sources; paywalled PDFs may have been analyzed "
        "from abstracts only.\n"
        "- API outages or rate limits can reduce the candidate pool; see the source status table.\n"
        "- Extractive fields are quoted/condensed from available text and may omit context.\n"
        "- AI-assisted interpretation can be wrong; every claim should be checked against the cited paper.\n"
        "- Research-gap statements are possibilities supported by cited limitations, not proof of novelty.\n"
        "- This report is not a substitute for a registered systematic review protocol."
    )
    lines.append("")
    lines.append(f"_Report generated {today} UTC by ResearchPilot AI. Data source records are linked above._")

    markdown = "\n".join(lines)
    summary = (
        f"{len(papers)} papers retrieved, {len(analyses)} analyzed, {len(gaps)} evidence-linked gaps suggested "
        f"for “{project.topic}”."
    )
    return markdown, summary


async def generate_report_for_project(
    db: Session, project: ResearchProject, ai: GeminiService
) -> Report:
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id, Paper.user_id == project.user_id)
        .order_by(Paper.relevance_score.desc())
        .all()
    )
    paper_ids = [paper.id for paper in papers]
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.user_id == project.user_id, PaperAnalysis.paper_id.in_(paper_ids))
        .all()
        if paper_ids
        else []
    )
    gaps = (
        db.query(ResearchGap)
        .filter(ResearchGap.project_id == project.id, ResearchGap.user_id == project.user_id)
        .order_by(ResearchGap.created_at)
        .all()
    )
    labels = {paper.id: f"P{i}" for i, paper in enumerate(papers, start=1)}

    # Persist formatted citations so they appear in citation management.
    for paper in papers:
        existing = (
            db.query(Citation)
            .filter(
                Citation.user_id == project.user_id,
                Citation.paper_id == paper.id,
                Citation.format == (project.citation_format or "APA"),
            )
            .first()
        )
        if existing is None:
            db.add(
                Citation(
                    user_id=project.user_id,
                    paper_id=paper.id,
                    project_id=project.id,
                    format=(project.citation_format or "APA"),
                    text=format_citation(paper, project.citation_format or "APA"),
                )
            )
    db.commit()

    ai_synthesis = None
    if ai.configured and papers and analyses:
        context = {
            "topic": project.topic,
            "domain": project.domain,
            "objective": project.objective,
            "papers": [
                {
                    "label": labels[paper.id],
                    "title": truncate(paper.title, 220),
                    "year": paper.year,
                    "summary": truncate(next((a.summary for a in analyses if a.paper_id == paper.id), ""), 500),
                    "methodology": truncate(next((a.methodology for a in analyses if a.paper_id == paper.id), ""), 350),
                    "limitations": [
                        truncate(str(x), 250)
                        for x in (next((a.limitations for a in analyses if a.paper_id == paper.id), []) or [])[:3]
                    ],
                }
                for paper in papers[:10]
            ],
            "comparison": {
                "narrative": truncate((project.comparison or {}).get("narrative", ""), 1500),
                "observations": (project.comparison or {}).get("methodology_observations", [])[:4],
            },
            "gaps": [
                {
                    "title": truncate(gap.title, 200),
                    "description": truncate(gap.description, 500),
                    "evidence_labels": [
                        labels.get(e.get("paper_id"), "?") for e in (gap.evidence or [])
                    ],
                }
                for gap in gaps[:5]
            ],
        }
        try:
            payload = await ai.generate_json(
                build_report_synthesis_prompt(context), temperature=0.25, max_tokens=1800
            )
            if isinstance(payload, dict) and isinstance(payload.get("synthesis"), str):
                ai_synthesis = {
                    "synthesis": payload["synthesis"],
                    "caveats": payload.get("caveats") or "",
                }
        except Exception as exc:
            logger.warning("AI report synthesis failed; using deterministic synthesis: %s", exc)

    markdown, summary = build_report_markdown(project, papers, analyses, gaps, ai_synthesis)
    report = Report(
        user_id=project.user_id,
        project_id=project.id,
        title=f"Literature Review: {project.title}"[:400],
        summary=summary,
        content_markdown=markdown,
        citations_count=len(papers),
    )
    db.add(report)
    db.commit()
    db.refresh(report)

    pdf_path, docx_path = generate_report_files(report.id, markdown, report.title)
    report.pdf_path = pdf_path
    report.docx_path = docx_path
    db.commit()
    db.refresh(report)
    return report


class ReportAgent:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()

    async def run(self, state: dict) -> dict:
        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
            if project is None:
                raise RuntimeError("Research project disappeared before report generation.")
            report = await generate_report_for_project(db, project, self.ai)
            formats = [name.upper() for name, path in (("pdf", report.pdf_path), ("docx", report.docx_path)) if path]
            message = (
                f"Report “{truncate(report.title, 90)}” generated with {report.citations_count} references "
                f"({', '.join(formats) or 'markdown only'})."
            )
            return {
                "report_id": report.id,
                "task_message": message,
                "task_output": {
                    "report_id": report.id,
                    "citations": report.citations_count,
                    "formats": formats,
                },
            }
        finally:
            db.close()
