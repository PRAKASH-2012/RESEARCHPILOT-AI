"""PDF upload, analysis, citation, research lifecycle and report rendering tests."""
from __future__ import annotations

import io

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.database.connection import SessionLocal
from app.database.models import ResearchProject


def make_pdf(title: str, body: str) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    pdf.setTitle(title)
    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(50, height - 60, title)
    pdf.setFont("Helvetica", 10)
    y = height - 90
    for line in body.split(". "):
        if not line.strip():
            continue
        for chunk_start in range(0, len(line), 95):
            pdf.drawString(50, y, line[chunk_start : chunk_start + 95])
            y -= 14
            if y < 60:
                pdf.showPage()
                pdf.setFont("Helvetica", 10)
                y = height - 60
    pdf.save()
    return buffer.getvalue()


def create_completed_project(client, auth, monkeypatch, topic: str) -> str:
    monkeypatch.setattr("app.api.research.launch_research", lambda _project_id: True)
    response = client.post(
        "/api/research/start",
        headers=auth,
        json={
            "topic": topic,
            "domain": "Artificial Intelligence",
            "keywords": "retrieval, evaluation",
            "year_from": 2020,
            "year_to": 2026,
            "target_papers": 5,
            "auto_start": True,
        },
    )
    assert response.status_code == 201, response.text
    project_id = response.json()["project"]["id"]
    db = SessionLocal()
    try:
        project = db.get(ResearchProject, project_id)
        project.status = "completed"
        project.progress = 100
        db.commit()
    finally:
        db.close()
    return project_id


def test_pdf_upload_analysis_citation_and_download(client, auth, monkeypatch):
    project_id = create_completed_project(
        client, auth, monkeypatch, "Evaluation practices for retrieval systems"
    )
    pdf_bytes = make_pdf(
        "Evaluation Practices for Retrieval Systems",
        "This study evaluates retrieval augmented generation systems using a new benchmark. "
        "We compare dense and sparse retrievers across three datasets. "
        "Results show improved recall but the evaluation is limited to English documents. "
        "Future work should study multilingual retrieval and larger corpora.",
    )
    upload = client.post(
        "/api/papers/upload",
        headers=auth,
        data={"project_id": project_id, "title": "Evaluation Practices for Retrieval Systems"},
        files={"file": ("evaluation-practices.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload.status_code == 201, upload.text
    payload = upload.json()
    paper = payload["paper"]
    analysis = payload["analysis"]
    assert paper["source"] == "upload"
    assert analysis["evidence_scope"] == "full_text"
    assert analysis["analysis_method"] == "extractive"
    assert analysis["summary"]

    detail = client.get(f"/api/papers/{paper['id']}", headers=auth)
    assert detail.status_code == 200
    assert detail.json()["analysis"]["paper_id"] == paper["id"]
    assert detail.json()["citation"]["text"]

    citation = client.get(f"/api/papers/{paper['id']}/citation?format=IEEE", headers=auth)
    assert citation.status_code == 200
    assert citation.json()["format"] == "IEEE"

    saved = client.post(f"/api/papers/{paper['id']}/save", headers=auth, json={"saved": False})
    assert saved.status_code == 200
    assert saved.json()["is_saved"] is False

    downloaded = client.get(f"/api/papers/{paper['id']}/pdf", headers=auth)
    assert downloaded.status_code == 200
    assert downloaded.content.startswith(b"%PDF")

    report = client.post("/api/reports/generate", headers=auth, json={"project_id": project_id})
    assert report.status_code == 200, report.text
    report_body = report.json()
    assert report_body["has_pdf"] is True
    assert report_body["has_docx"] is True
    assert report_body["citations_count"] >= 1
    assert "References" in report_body["content_markdown"]

    pdf_download = client.get(f"/api/reports/{report_body['id']}/download?format=pdf", headers=auth)
    assert pdf_download.status_code == 200
    assert pdf_download.content.startswith(b"%PDF")

    docx_download = client.get(f"/api/reports/{report_body['id']}/download?format=docx", headers=auth)
    assert docx_download.status_code == 200
    assert docx_download.content.startswith(b"PK")

    assert client.delete(f"/api/reports/{report_body['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/papers/{paper['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/research/{project_id}", headers=auth).status_code == 200


def test_research_start_creates_tracked_agents(client, auth, monkeypatch):
    project_id = create_completed_project(
        client, auth, monkeypatch, "Temporary agent tracking project"
    )
    status = client.get(f"/api/research/{project_id}/status", headers=auth)
    assert status.status_code == 200
    body = status.json()
    assert body["status"] == "completed"
    assert len(body["tasks"]) == 7
    assert body["is_running"] is False

    project = client.get(f"/api/research/{project_id}", headers=auth)
    assert project.status_code == 200
    assert project.json()["project"]["id"] == project_id

    assert client.delete(f"/api/research/{project_id}", headers=auth).status_code == 200
