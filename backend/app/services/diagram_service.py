"""Methodology diagram generation (SVG + optional PNG).

The diagram is derived from the structured analysis already stored for a paper
(or the strongest analyzed paper in a project).  It is an assistive summary of
the reported method, not a verified reproduction of the authors' figure.
"""
from __future__ import annotations

import logging
import re
from pathlib import Path
from xml.sax.saxutils import escape

from sqlalchemy.orm import Session

from app.config import DIAGRAM_DIR
from app.database.models import MethodologyDiagram, Paper, PaperAnalysis, ResearchProject
from app.services.extractive import NOT_STATED
from app.utils.text_cleaner import clean_text, truncate

logger = logging.getLogger(__name__)

WIDTH = 1400
MARGIN = 90
BOX_H = 150
GAP = 52
HEADER_H = 170
COLORS = ["#D3A63F", "#6FA8DC", "#7FB685", "#C97B63", "#9B8AC4", "#6FBFB0"]


def _safe(value: object, limit: int = 300) -> str:
    text = clean_text(str(value or ""), limit * 3)
    if not text or text.lower().startswith("not stated"):
        return ""
    return truncate(text, limit)


def _wrap(text: str, width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) > width and current:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines[:4]


def _steps_for_paper(paper: Paper, analysis: PaperAnalysis | None) -> list[dict]:
    problem = _safe(analysis.problem_statement if analysis else "", 260) or _safe(paper.abstract, 260)
    method = _safe(analysis.methodology if analysis else "", 300)
    dataset = _safe(analysis.dataset if analysis else "", 220)
    technologies = ", ".join(_safe(item, 60) for item in (analysis.technologies or [])[:8]) if analysis else ""
    results = _safe(analysis.results if analysis else "", 260)
    limitations = "; ".join(_safe(item, 120) for item in (analysis.limitations or [])[:3]) if analysis else ""
    future = _safe(analysis.future_scope if analysis else "", 220)
    steps = [
        {
            "title": "Problem framing",
            "description": problem or "No problem statement was available in the stored analysis.",
            "evidence": "analysis.problem_statement" if analysis and problem else "paper abstract",
        },
        {
            "title": "Data and inputs",
            "description": dataset or "Dataset details were not stated in the available text.",
            "evidence": "analysis.dataset" if dataset else "not stated",
        },
        {
            "title": "Method and pipeline",
            "description": method or "Method details were not stated in the available text.",
            "evidence": "analysis.methodology" if method else "not stated",
        },
        {
            "title": "Techniques used",
            "description": technologies or "No techniques were extracted.",
            "evidence": "analysis.technologies" if technologies else "not stated",
        },
        {
            "title": "Evaluation and reported results",
            "description": results or "Reported results were not stated in the available text.",
            "evidence": "analysis.results" if results else "not stated",
        },
        {
            "title": "Limitations and next steps",
            "description": "Limitations: "
            + (limitations or "not stated in the available text.")
            + (" Future scope: " + future if future else ""),
            "evidence": "analysis.limitations + analysis.future_scope" if limitations or future else "not stated",
        },
    ]
    return steps


def _steps_for_project(project: ResearchProject, papers: list[Paper], analyses: list[PaperAnalysis]) -> list[dict]:
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}
    best = next((paper for paper in papers if paper.id in analysis_map), papers[0] if papers else None)
    if best is None:
        return [
            {
                "title": "Project scope",
                "description": f"{project.topic}. Add papers and run analysis to populate the methodology.",
                "evidence": "project metadata",
            }
        ]
    return _steps_for_paper(best, analysis_map.get(best.id))


def _svg(title: str, subtitle: str, steps: list[dict], disclaimer: str) -> str:
    height = HEADER_H + len(steps) * (BOX_H + GAP) + 100
    parts = [
        f'<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{height}" viewBox="0 0 {WIDTH} {height}" role="img" aria-label="{escape(title)}">',
        "<defs>",
        '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
        '<stop offset="0%" stop-color="#0B0F14"/><stop offset="100%" stop-color="#141A22"/>',
        "</linearGradient>",
        '<marker id="arrow" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto">',
        '<path d="M0,0 L12,6 L0,12 z" fill="#D3A63F"/>',
        "</marker>",
        "</defs>",
        f'<rect width="{WIDTH}" height="{height}" fill="url(#bg)"/>',
        f'<text x="{MARGIN}" y="72" fill="#FFFFFF" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="700">{escape(truncate(title, 92))}</text>',
        f'<text x="{MARGIN}" y="112" fill="#D3A63F" font-family="Segoe UI, Arial, sans-serif" font-size="18">{escape(subtitle)}</text>',
        f'<text x="{MARGIN}" y="142" fill="#8A94A3" font-family="Segoe UI, Arial, sans-serif" font-size="14">{escape(disclaimer)}</text>',
    ]
    y = HEADER_H
    box_w = WIDTH - 2 * MARGIN
    for index, step in enumerate(steps, start=1):
        color = COLORS[(index - 1) % len(COLORS)]
        parts.append(
            f'<rect x="{MARGIN}" y="{y}" width="{box_w}" height="{BOX_H}" rx="18" fill="#151B23" stroke="#2A3441" stroke-width="1.5"/>'
        )
        parts.append(
            f'<rect x="{MARGIN}" y="{y}" width="10" height="{BOX_H}" rx="5" fill="{color}"/>'
        )
        parts.append(
            f'<circle cx="{MARGIN + 54}" cy="{y + 44}" r="22" fill="{color}" opacity="0.16"/>'
        )
        parts.append(
            f'<text x="{MARGIN + 54}" y="{y + 51}" fill="{color}" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700" text-anchor="middle">{index}</text>'
        )
        parts.append(
            f'<text x="{MARGIN + 92}" y="{y + 52}" fill="#FFFFFF" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="700">{escape(step["title"])}</text>'
        )
        lines = _wrap(step["description"], 118)
        for line_index, line in enumerate(lines):
            parts.append(
                f'<text x="{MARGIN + 92}" y="{y + 86 + line_index * 24}" fill="#C3CAD4" font-family="Segoe UI, Arial, sans-serif" font-size="17">{escape(line)}</text>'
            )
        parts.append(
            f'<text x="{MARGIN + box_w - 24}" y="{y + BOX_H - 18}" fill="#66707D" font-family="Segoe UI, Arial, sans-serif" font-size="13" text-anchor="end">source: {escape(step["evidence"])}</text>'
        )
        if index < len(steps):
            parts.append(
                f'<line x1="{WIDTH // 2}" y1="{y + BOX_H + 8}" x2="{WIDTH // 2}" y2="{y + BOX_H + GAP - 10}" stroke="#D3A63F" stroke-width="3" marker-end="url(#arrow)"/>'
            )
        y += BOX_H + GAP
    parts.append("</svg>")
    return "".join(parts)


def _write_png(path: Path, title: str, steps: list[dict]) -> bool:
    try:
        from PIL import Image, ImageDraw, ImageFont
    except Exception:
        return False
    try:
        width = 1200
        height = HEADER_H + len(steps) * (BOX_H + GAP) + 60
        image = Image.new("RGB", (width, height), (11, 15, 20))
        draw = ImageDraw.Draw(image)
        try:
            font_title = ImageFont.truetype("segoeuib.ttf", 28)
            font_step = ImageFont.truetype("segoeuib.ttf", 20)
            font_body = ImageFont.truetype("segoeui.ttf", 15)
            font_small = ImageFont.truetype("segoeui.ttf", 12)
        except Exception:
            font_title = ImageFont.load_default()
            font_step = font_title
            font_body = font_title
            font_small = font_title
        draw.text((MARGIN, 40), truncate(title, 80), fill=(255, 255, 255), font=font_title)
        draw.text((MARGIN, 84), "Methodology flow · generated from stored analysis", fill=(211, 166, 63), font=font_body)
        y = HEADER_H
        box_w = width - 2 * MARGIN
        for index, step in enumerate(steps, start=1):
            color = COLORS[(index - 1) % len(COLORS)]
            rgb = tuple(int(color.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4))
            draw.rounded_rectangle(
                [MARGIN, y, MARGIN + box_w, y + BOX_H],
                radius=16,
                fill=(21, 27, 35),
                outline=(42, 52, 65),
                width=2,
            )
            draw.rounded_rectangle([MARGIN, y, MARGIN + 9, y + BOX_H], radius=4, fill=rgb)
            draw.text((MARGIN + 28, y + 18), f"{index}", fill=rgb, font=font_step)
            draw.text((MARGIN + 60, y + 18), step["title"], fill=(255, 255, 255), font=font_step)
            for line_index, line in enumerate(_wrap(step["description"], 96)):
                draw.text((MARGIN + 60, y + 52 + line_index * 21), line, fill=(195, 202, 212), font=font_body)
            draw.text((MARGIN + box_w - 16, y + BOX_H - 24), step["evidence"], fill=(102, 112, 125), font=font_small, anchor="ra")
            if index < len(steps):
                draw.line(
                    [(width // 2, y + BOX_H + 8), (width // 2, y + BOX_H + GAP - 12)],
                    fill=(211, 166, 63),
                    width=3,
                )
                draw.polygon(
                    [
                        (width // 2 - 7, y + BOX_H + GAP - 18),
                        (width // 2 + 7, y + BOX_H + GAP - 18),
                        (width // 2, y + BOX_H + GAP - 6),
                    ],
                    fill=(211, 166, 63),
                )
            y += BOX_H + GAP
        path.parent.mkdir(parents=True, exist_ok=True)
        image.save(path, "PNG")
        return True
    except Exception:
        logger.exception("PNG diagram rendering failed")
        return False


def generate_diagram(
    db: Session,
    user,
    *,
    project: ResearchProject | None = None,
    paper: Paper | None = None,
    title: str | None = None,
) -> MethodologyDiagram:
    if paper is not None:
        analysis = db.query(PaperAnalysis).filter(PaperAnalysis.paper_id == paper.id).first()
        steps = _steps_for_paper(paper, analysis)
        diagram_title = title or f"Methodology · {paper.title}"
        project_id = paper.project_id
        paper_id = paper.id
    elif project is not None:
        papers = (
            db.query(Paper)
            .filter(Paper.project_id == project.id)
            .order_by(Paper.relevance_score.desc())
            .limit(30)
            .all()
        )
        analyses = (
            db.query(PaperAnalysis)
            .filter(PaperAnalysis.paper_id.in_([item.id for item in papers]))
            .all()
            if papers
            else []
        )
        steps = _steps_for_project(project, papers, analyses)
        diagram_title = title or f"Methodology · {project.title}"
        project_id = project.id
        paper_id = None
    else:
        raise ValueError("A project or paper is required.")

    diagram = MethodologyDiagram(
        user_id=user.id,
        project_id=project_id,
        paper_id=paper_id,
        title=diagram_title[:400],
        steps=steps,
        generated_by="deterministic",
    )
    db.add(diagram)
    db.commit()
    db.refresh(diagram)
    svg = _svg(
        diagram.title,
        f"{len(steps)} stages · evidence-linked summary",
        steps,
        "Generated from stored analysis. Verify against the source paper before reuse.",
    )
    svg_path = DIAGRAM_DIR / f"diagram_{diagram.id}.svg"
    svg_path.write_text(svg, encoding="utf-8")
    diagram.svg_path = str(svg_path)
    png_path = DIAGRAM_DIR / f"diagram_{diagram.id}.png"
    if _write_png(png_path, diagram.title, steps):
        diagram.png_path = str(png_path)
    db.commit()
    db.refresh(diagram)
    return diagram
