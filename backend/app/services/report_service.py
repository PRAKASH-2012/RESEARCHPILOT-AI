"""Markdown to PDF/DOCX report rendering."""
from __future__ import annotations

import logging
import re
import zipfile
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.config import REPORT_DIR

logger = logging.getLogger(__name__)


def _safe_chars(text: str) -> str:
    replacements = {
        "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
        "\u2013": "-", "\u2014": "-", "\u2022": "-", "\u2026": "...",
        "\u00a0": " ", "\u2212": "-", "\u00d7": "x", "\u2192": "->",
    }
    for source, target in replacements.items():
        text = text.replace(source, target)
    return text.encode("latin-1", "replace").decode("latin-1")


def _inline(text: str) -> str:
    text = escape(_safe_chars(text))
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"<i>\1</i>", text)
    text = re.sub(r"`(.+?)`", r'<font name="Courier">\1</font>', text)
    text = re.sub(
        r"\[([^\]]+)\]\((https?://[^)]+)\)",
        r'<link href="\2" color="#8a6d1f">\1</link>',
        text,
    )
    return text


def _strip_inline(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", text)
    text = text.replace("**", "").replace("__", "").replace("`", "")
    return _safe_chars(text)


def _split_row(line: str) -> list[str]:
    row = line.strip()
    if row.startswith("|"):
        row = row[1:]
    if row.endswith("|"):
        row = row[:-1]
    return [cell.strip() for cell in row.split("|")]


def parse_markdown(markdown: str) -> list[tuple]:
    blocks: list[tuple] = []
    lines = (markdown or "").splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        stripped = line.strip()
        if not stripped:
            i += 1
            continue
        if stripped.startswith("```"):
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                i += 1
            i += 1
            continue
        if stripped.startswith("|") and stripped.count("|") >= 2:
            table_lines = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i])
                i += 1
            rows = [_split_row(row) for row in table_lines]
            rows = [row for row in rows if not all(re.fullmatch(r":?-{2,}:?", cell) for cell in row if cell)]
            if rows:
                width = max(len(row) for row in rows)
                rows = [row + [""] * (width - len(row)) for row in rows]
                blocks.append(("table", rows))
            continue
        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            blocks.append(("heading", len(heading.group(1)), heading.group(2).strip()))
            i += 1
            continue
        if re.match(r"^[-*+]\s+", stripped):
            blocks.append(("bullet", re.sub(r"^[-*+]\s+", "", stripped)))
            i += 1
            continue
        if re.match(r"^\d+[.)]\s+", stripped):
            blocks.append(("numbered", re.sub(r"^\d+[.)]\s+", "", stripped)))
            i += 1
            continue
        if re.fullmatch(r"-{3,}|\*{3,}", stripped):
            blocks.append(("rule",))
            i += 1
            continue
        if stripped.startswith(">"):
            blocks.append(("quote", stripped.lstrip("> ").strip()))
            i += 1
            continue
        paragraph = [stripped]
        i += 1
        while i < len(lines):
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt.startswith(("#", "|", ">", "```"))
                or re.match(r"^[-*+]\s+", nxt)
                or re.match(r"^\d+[.)]\s+", nxt)
                or re.fullmatch(r"-{3,}", nxt)
            ):
                break
            paragraph.append(nxt)
            i += 1
        blocks.append(("paragraph", " ".join(paragraph)))
    return blocks


def _pdf_styles():
    base = getSampleStyleSheet()
    return {
        "body": ParagraphStyle(
            "RPBody", parent=base["BodyText"], fontName="Helvetica", fontSize=9.6, leading=13.6,
            textColor=colors.HexColor("#222222"), alignment=TA_JUSTIFY, spaceAfter=5,
        ),
        "h1": ParagraphStyle(
            "RPH1", parent=base["Heading1"], fontName="Helvetica-Bold", fontSize=19, leading=24,
            textColor=colors.HexColor("#151515"), spaceAfter=8,
        ),
        "h2": ParagraphStyle(
            "RPH2", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=13, leading=17,
            textColor=colors.HexColor("#8a6d1f"), spaceBefore=13, spaceAfter=5,
        ),
        "h3": ParagraphStyle(
            "RPH3", parent=base["Heading3"], fontName="Helvetica-Bold", fontSize=10.8, leading=14,
            textColor=colors.HexColor("#222222"), spaceBefore=9, spaceAfter=3,
        ),
        "h4": ParagraphStyle(
            "RPH4", parent=base["Heading4"], fontName="Helvetica-Bold", fontSize=9.8, leading=13,
            textColor=colors.HexColor("#333333"), spaceBefore=6, spaceAfter=2,
        ),
        "bullet": ParagraphStyle(
            "RPBullet", parent=base["BodyText"], fontName="Helvetica", fontSize=9.4, leading=13,
            leftIndent=12, bulletIndent=2, spaceAfter=2.5, textColor=colors.HexColor("#2b2b2b"),
        ),
        "quote": ParagraphStyle(
            "RPQuote", parent=base["BodyText"], fontName="Helvetica-Oblique", fontSize=9, leading=13,
            textColor=colors.HexColor("#555555"), leftIndent=10, spaceBefore=3, spaceAfter=6,
        ),
        "table": ParagraphStyle(
            "RPTable", parent=base["BodyText"], fontName="Helvetica", fontSize=7, leading=9,
            textColor=colors.HexColor("#222222"),
        ),
        "table_head": ParagraphStyle(
            "RPTableHead", parent=base["BodyText"], fontName="Helvetica-Bold", fontSize=7, leading=9,
            textColor=colors.white,
        ),
    }


def _pdf_footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor("#d8d2c2"))
    canvas.setLineWidth(0.4)
    canvas.line(18 * mm, 14 * mm, A4[0] - 18 * mm, 14 * mm)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(colors.HexColor("#6b6b6b"))
    canvas.drawString(18 * mm, 9 * mm, "ResearchPilot AI - generated research report")
    canvas.drawRightString(A4[0] - 18 * mm, 9 * mm, f"Page {doc.page}")
    canvas.restoreState()


def markdown_to_pdf(markdown: str, path: Path, title: str) -> None:
    styles = _pdf_styles()
    document = SimpleDocTemplate(
        str(path),
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=20 * mm,
        title=_safe_chars(title)[:200],
        author="ResearchPilot AI",
        subject="AI-assisted literature review",
    )
    story = []
    usable_width = A4[0] - 36 * mm
    for block in parse_markdown(markdown):
        kind = block[0]
        if kind == "heading":
            level, text = block[1], block[2]
            style = styles["h1"] if level == 1 else styles["h2"] if level == 2 else styles["h3"] if level == 3 else styles["h4"]
            story.append(Paragraph(_inline(text), style))
            if level == 1:
                story.append(Spacer(1, 2))
        elif kind == "paragraph":
            story.append(Paragraph(_inline(block[1]), styles["body"]))
        elif kind == "bullet":
            story.append(Paragraph(_inline(block[1]), styles["bullet"], bulletText="•"))
        elif kind == "numbered":
            story.append(Paragraph(_inline(block[1]), styles["bullet"], bulletText="-"))
        elif kind == "quote":
            story.append(Paragraph(_inline(block[1]), styles["quote"]))
        elif kind == "rule":
            story.append(Spacer(1, 5))
        elif kind == "table":
            rows = block[1]
            if not rows:
                continue
            data = []
            for row_index, row in enumerate(rows):
                style = styles["table_head"] if row_index == 0 else styles["table"]
                data.append([Paragraph(_inline(cell), style) for cell in row])
            col_width = usable_width / max(1, len(rows[0]))
            table = Table(data, colWidths=[col_width] * len(rows[0]), repeatRows=1, splitByRow=1)
            table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1d1d1f")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cfc8b6")),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 4),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                        ("TOPPADDING", (0, 0), (-1, -1), 3),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f5ef")]),
                    ]
                )
            )
            story.append(table)
            story.append(Spacer(1, 8))
    if not story:
        story.append(Paragraph("No report content was generated.", styles["body"]))
    document.build(story, onFirstPage=_pdf_footer, onLaterPages=_pdf_footer)


# ---------------------------------------------------------------------------
# DOCX writer (pure Python / OOXML)
# Windows Application Control can block binary lxml builds required by
# python-docx, so this writer has no native dependencies and produces a valid
# WordprocessingML package directly.
# ---------------------------------------------------------------------------
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
CP_NS = "http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
DC_NS = "http://purl.org/dc/elements/1.1/"
DCTERMS_NS = "http://purl.org/dc/terms/"
XSI_NS = "http://www.w3.org/2001/XMLSchema-instance"


def _docx_markup_text(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", text or "")
    text = text.replace("`", "").replace("__", "")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    return text


def _docx_runs(text: str, *, bold_all: bool = False, size_half_points: int | None = None, color: str | None = None) -> str:
    cleaned = _docx_markup_text(text)
    parts = re.split(r"(\*\*.+?\*\*)", cleaned)
    runs: list[str] = []
    for part in parts:
        if not part:
            continue
        bold = bold_all
        value = part
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            value = part[2:-2]
            bold = True
        props = []
        if bold:
            props.append("<w:b/>")
        if size_half_points:
            props.append(f'<w:sz w:val="{size_half_points}"/><w:szCs w:val="{size_half_points}"/>')
        if color:
            props.append(f'<w:color w:val="{color}"/>')
        rpr = f"<w:rPr>{''.join(props)}</w:rPr>" if props else ""
        runs.append(f'<w:r>{rpr}<w:t xml:space="preserve">{escape(value)}</w:t></w:r>')
    return "".join(runs) or "<w:r><w:t xml:space=\"preserve\"></w:t></w:r>"


def _docx_paragraph(
    text: str,
    *,
    style: str | None = None,
    bullet: bool = False,
    numbered: int | None = None,
    quote: bool = False,
    size_half_points: int | None = None,
    color: str | None = None,
) -> str:
    prefix = "• " if bullet else (f"{numbered}. " if numbered is not None else "")
    ppr_parts = []
    if style:
        ppr_parts.append(f'<w:pStyle w:val="{style}"/>')
    if bullet or numbered is not None:
        ppr_parts.append('<w:ind w:left="420" w:hanging="220"/>')
    if quote:
        ppr_parts.append('<w:ind w:left="360"/><w:shd w:val="clear" w:fill="F7F5EF"/>')
    ppr = f"<w:pPr>{''.join(ppr_parts)}</w:pPr>" if ppr_parts else ""
    return f"<w:p>{ppr}{_docx_runs(prefix + text, size_half_points=size_half_points, color=color)}</w:p>"


def _docx_table(rows: list[list[str]]) -> str:
    if not rows:
        return ""
    cols = len(rows[0])
    width = max(1200, 9360 // max(1, cols))
    grid = "".join(f'<w:gridCol w:w="{width}"/>' for _ in range(cols))
    body = []
    for r_index, row in enumerate(rows):
        cells = []
        for cell in row:
            shading = '<w:shd w:val="clear" w:color="auto" w:fill="1D1D1F"/>' if r_index == 0 else ""
            tcpr = f'<w:tcPr><w:tcW w:w="{width}" w:type="dxa"/>{shading}</w:tcPr>'
            if r_index == 0:
                paragraph = _docx_paragraph(cell, size_half_points=15, color="FFFFFF", )
                paragraph = paragraph.replace("<w:rPr>", "<w:rPr><w:b/>", 1) if "<w:rPr>" in paragraph else paragraph
            else:
                paragraph = _docx_paragraph(cell, size_half_points=15)
            cells.append(f"<w:tc>{tcpr}{paragraph}</w:tc>")
        trpr = "<w:trPr><w:tblHeader/></w:trPr>" if r_index == 0 else ""
        body.append(f"<w:tr>{trpr}{''.join(cells)}</w:tr>")
    return (
        '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/>'
        f'<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{"".join(body)}</w:tbl>'
        '<w:p><w:pPr><w:spacing w:after="80"/></w:pPr></w:p>'
    )


def _styles_xml() -> str:
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="{W_NS}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="222222"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="180"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="38"/><w:szCs w:val="38"/><w:color w:val="151515"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/><w:color w:val="8A6D1F"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="222222"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="60"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:sz w:val="20"/><w:szCs w:val="20"/><w:color w:val="333333"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="666666"/></w:rPr></w:style>
  <w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CFC8B6"/></w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>"""


def markdown_to_docx(markdown: str, path: Path, title: str) -> None:
    body: list[str] = []
    for block in parse_markdown(markdown):
        kind = block[0]
        if kind == "heading":
            level = min(block[1], 4)
            body.append(_docx_paragraph(_docx_markup_text(block[2]), style=f"Heading{level}"))
        elif kind == "paragraph":
            body.append(_docx_paragraph(block[1]))
        elif kind == "bullet":
            body.append(_docx_paragraph(block[1], bullet=True))
        elif kind == "numbered":
            body.append(_docx_paragraph(block[1], numbered=1))
        elif kind == "quote":
            body.append(_docx_paragraph(block[1], style="Quote", quote=True))
        elif kind == "rule":
            body.append(_docx_paragraph("_" * 40))
        elif kind == "table":
            body.append(_docx_table(block[1]))
    if not body:
        body.append(_docx_paragraph("No report content was generated."))

    created = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    footer = (
        '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'
        '<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="777777"/></w:rPr>'
        f'<w:t xml:space="preserve">ResearchPilot AI  |  Generated {datetime.utcnow().strftime("%d %b %Y")}  |  Page </w:t></w:r>'
        '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
        '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r>'
        '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    )
    footer_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:ftr xmlns:w="{W_NS}" xmlns:r="{R_NS}">{footer}</w:ftr>'
    )
    sect_pr = (
        f'<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter1"/>'
        '<w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1134" w:right="1247" w:bottom="1134" w:left="1247" w:header="708" w:footer="708" w:gutter="0"/>'
        '</w:sectPr>'
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{W_NS}" xmlns:r="{R_NS}"><w:body>{"".join(body)}{sect_pr}</w:body></w:document>'
    )
    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>"""
    root_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>"""
    document_rels = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>"""
    core_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="{CP_NS}" xmlns:dc="{DC_NS}" xmlns:dcterms="{DCTERMS_NS}" xmlns:xsi="{XSI_NS}">
  <dc:title>{escape(_docx_markup_text(title)[:200])}</dc:title>
  <dc:creator>ResearchPilot AI</dc:creator>
  <cp:lastModifiedBy>ResearchPilot AI</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">{created}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">{created}</dcterms:modified>
</cp:coreProperties>"""
    app_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>ResearchPilot AI</Application>
</Properties>"""

    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", root_rels)
        archive.writestr("word/document.xml", document_xml)
        archive.writestr("word/styles.xml", _styles_xml())
        archive.writestr("word/footer1.xml", footer_xml)
        archive.writestr("word/_rels/document.xml.rels", document_rels)
        archive.writestr("docProps/core.xml", core_xml)
        archive.writestr("docProps/app.xml", app_xml)


def generate_report_files(report_id: str, markdown: str, title: str) -> tuple[str | None, str | None]:
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    pdf_path = REPORT_DIR / f"report_{report_id}.pdf"
    docx_path = REPORT_DIR / f"report_{report_id}.docx"
    pdf_result: str | None = None
    docx_result: str | None = None
    try:
        markdown_to_pdf(markdown, pdf_path, title)
        pdf_result = str(pdf_path)
    except Exception:
        logger.exception("PDF report generation failed for %s", report_id)
        if pdf_path.exists():
            pdf_path.unlink(missing_ok=True)
    try:
        markdown_to_docx(markdown, docx_path, title)
        docx_result = str(docx_path)
    except Exception:
        logger.exception("DOCX report generation failed for %s", report_id)
        if docx_path.exists():
            docx_path.unlink(missing_ok=True)
    return pdf_result, docx_result
