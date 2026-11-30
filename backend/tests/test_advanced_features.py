"""Advanced research suite end-to-end API tests.

Each workflow is exercised against the real FastAPI app and a throwaway SQLite
database.  External conference calls are replaced with captured-shape HTML so
the parser and cache are still tested without depending on WikiCFP uptime.
"""
from __future__ import annotations

import io
import zipfile
from xml.etree import ElementTree

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.database.connection import SessionLocal
from app.database.models import Paper, ResearchProject

BODY = (
    "This study evaluates retrieval augmented generation systems using the BEIR benchmark. "
    "We compare dense and sparse retrievers across three datasets and report recall at ten. "
    "The proposed reranker improves recall from 0.61 to 0.68 on the held-out split. "
    "Ablation results show that the cross-encoder contributes most of the gain. "
    "The evaluation is limited to English documents and four domains. "
    "Future work should study multilingual retrieval, efficiency and larger corpora. "
    "We release the evaluation scripts and random seeds for reproducibility. "
    "The method uses a transformer encoder, hard negatives and a pairwise ranking loss. "
    "Statistical significance is tested with a paired bootstrap over 1000 resamples. "
    "Human reviewers judged 200 sampled answers for faithfulness and relevance."
)


def make_pdf(title: str, body: str, pages: int = 2) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    pdf.setTitle(title)
    for page_index in range(pages):
        pdf.setFont("Helvetica-Bold", 14)
        pdf.drawString(50, height - 60, title if page_index == 0 else f"{title} (continued)")
        pdf.setFont("Helvetica", 10)
        y = height - 90
        for line in body.split(". "):
            if not line.strip():
                continue
            for chunk_start in range(0, len(line), 95):
                pdf.drawString(50, y, line[chunk_start : chunk_start + 95])
                y -= 14
                if y < 60:
                    break
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def create_project(client, auth, monkeypatch, topic: str) -> str:
    monkeypatch.setattr("app.api.research.launch_research", lambda _project_id: True)
    response = client.post(
        "/api/research/start",
        headers=auth,
        json={
            "topic": topic,
            "domain": "Artificial Intelligence",
            "keywords": "retrieval augmented generation, evaluation",
            "year_from": 2021,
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


def upload_paper(client, auth, project_id: str, title: str, body: str = BODY) -> dict:
    response = client.post(
        "/api/papers/upload",
        headers=auth,
        data={"project_id": project_id, "title": title},
        files={"file": (f"{title[:20].replace(' ', '-').lower()}.pdf", make_pdf(title, body), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    return response.json()["paper"]


def test_chat_review_monitoring_graph_trends_and_citations(client, auth, monkeypatch):
    project_id = create_project(client, auth, monkeypatch, "Grounded retrieval evaluation")
    paper = upload_paper(client, auth, project_id, "Grounded Retrieval Evaluation")

    indexed = client.post(
        "/api/chat/index",
        headers=auth,
        json={"project_id": project_id, "force": True},
    )
    assert indexed.status_code == 200, indexed.text
    assert indexed.json()["indexed"] >= 1

    papers = client.get(f"/api/chat/papers?project_id={project_id}", headers=auth)
    assert papers.status_code == 200
    assert any(item["id"] == paper["id"] and item["indexed"] for item in papers.json()["items"])

    session = client.post(
        "/api/chat/sessions",
        headers=auth,
        json={"project_id": project_id, "paper_ids": [paper["id"]], "language": "en"},
    )
    assert session.status_code == 201, session.text
    session_id = session.json()["id"]

    answer = client.post(
        f"/api/chat/sessions/{session_id}/messages",
        headers=auth,
        json={"question": "Which benchmark and metrics did the authors use?"},
    )
    assert answer.status_code == 200, answer.text
    result = answer.json()["result"]
    assert result["grounded"] is True
    assert result["citations"]
    assert any(citation["page"] == 1 for citation in result["citations"])
    assert result["citations"][0]["excerpt"]

    unsupported = client.post(
        f"/api/chat/sessions/{session_id}/messages",
        headers=auth,
        json={"question": "What is the population of the planet Mars?"},
    )
    assert unsupported.status_code == 200
    assert unsupported.json()["result"]["refused"] is True

    assistant = client.post(
        "/api/assistant/ask",
        headers=auth,
        json={
            "question": "இந்த ஆய்வில் எந்த தரவுத்தொகுப்பு பயன்படுத்தப்பட்டது?",
            "project_id": project_id,
            "paper_ids": [paper["id"]],
            "language": "ta",
            "mode": "voice",
        },
    )
    assert assistant.status_code == 200, assistant.text
    assert assistant.json()["language"] == "ta"
    assert "voice" in assistant.json()["voice_note"].lower()
    assert assistant.json()["suggested_prompts"]

    review = client.post(
        "/api/reviews/generate",
        headers=auth,
        json={"project_id": project_id, "focus": "evaluation methodology"},
    )
    assert review.status_code == 201, review.text
    review_body = review.json()
    assert "References" in review_body["content_markdown"]
    assert review_body["themes"]
    assert review_body["has_pdf"] and review_body["has_docx"]
    pdf = client.get(f"/api/reviews/{review_body['id']}/download?format=pdf", headers=auth)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    docx = client.get(f"/api/reviews/{review_body['id']}/download?format=docx", headers=auth)
    assert docx.status_code == 200 and docx.content.startswith(b"PK")

    monitoring = client.get("/api/monitoring/overview", headers=auth)
    assert monitoring.status_code == 200
    assert any(run["id"] == project_id for run in monitoring.json()["runs"])
    detail = client.get(f"/api/monitoring/runs/{project_id}", headers=auth)
    assert detail.status_code == 200
    assert detail.json()["run"]["task_counts"]["total"] >= 7
    assert detail.json()["events"]

    graph = client.get(f"/api/graph/{project_id}", headers=auth)
    assert graph.status_code == 200, graph.text
    assert graph.json()["nodes"]
    assert graph.json()["stats"]["nodes"] >= 2
    assert "not a verified citation" in graph.json()["disclaimer"]

    trends = client.get(f"/api/trends/{project_id}", headers=auth)
    assert trends.status_code == 200
    assert trends.json()["forecast"]["label"] == "estimate"
    assert "estimate" in trends.json()["disclaimer"].lower()

    citations = client.get(f"/api/citations/intelligence/{project_id}", headers=auth)
    assert citations.status_code == 200, citations.text
    assert citations.json()["papers"]
    assert "not a verified citation" in citations.json()["disclaimer"]

    assert client.delete(f"/api/chat/sessions/{session_id}", headers=auth).status_code == 200
    assert client.delete(f"/api/reviews/{review_body['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/papers/{paper['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/research/{project_id}", headers=auth).status_code == 200


def test_similarity_diagram_presentation_and_experiment_workflows(client, auth, monkeypatch):
    project_id = create_project(client, auth, monkeypatch, "Methodology and experiment planning")
    paper = upload_paper(client, auth, project_id, "Reproducible Retrieval Experiments")
    assert client.post("/api/chat/index", headers=auth, json={"project_id": project_id}).status_code == 200

    similarity = client.post(
        "/api/similarity/check",
        headers=auth,
        json={"project_id": project_id, "text": BODY},
    )
    assert similarity.status_code == 201, similarity.text
    report = similarity.json()["report"]
    assert report["score"] >= 0
    assert "not a plagiarism detector" in similarity.json()["disclaimer"]
    assert report["matches"]
    assert report["matches"][0]["excerpts"]
    assert client.get(f"/api/similarity/{report['id']}", headers=auth).status_code == 200

    diagram = client.post(
        "/api/diagrams/generate",
        headers=auth,
        json={"project_id": project_id, "paper_id": paper["id"]},
    )
    assert diagram.status_code == 201, diagram.text
    diagram_body = diagram.json()
    assert diagram_body["steps"]
    assert diagram_body["has_svg"] is True
    svg = client.get(f"/api/diagrams/{diagram_body['id']}/image?format=svg", headers=auth)
    assert svg.status_code == 200
    assert b"<svg" in svg.content
    if diagram_body["has_png"]:
        png = client.get(f"/api/diagrams/{diagram_body['id']}/image?format=png", headers=auth)
        assert png.status_code == 200
        assert png.content.startswith(b"\x89PNG")

    presentation = client.post(
        "/api/presentations/generate",
        headers=auth,
        json={"project_id": project_id, "theme": "midnight", "slide_limit": 10},
    )
    assert presentation.status_code == 201, presentation.text
    presentation_body = presentation.json()
    assert presentation_body["slide_count"] >= 6
    assert presentation_body["outline"]
    pptx = client.get(f"/api/presentations/{presentation_body['id']}/download", headers=auth)
    assert pptx.status_code == 200
    assert pptx.content.startswith(b"PK")
    with zipfile.ZipFile(io.BytesIO(pptx.content)) as archive:
        names = archive.namelist()
        assert "ppt/presentation.xml" in names
        assert "[Content_Types].xml" in names
        assert any(name.startswith("ppt/slides/slide") for name in names)
        for name in names:
            if name.endswith(".xml") or name.endswith(".rels"):
                ElementTree.fromstring(archive.read(name))

    experiment = client.post(
        "/api/experiments/generate",
        headers=auth,
        json={"project_id": project_id, "focus": "cross-encoder reranking"},
    )
    assert experiment.status_code == 201, experiment.text
    plan = experiment.json()
    assert plan["procedure"] and plan["timeline"]
    assert "suggestion" in plan["suggestion_label"].lower()
    assert "not a validated protocol" in plan["disclaimer"]
    updated = client.patch(
        f"/api/experiments/{plan['id']}",
        headers=auth,
        json={"status": "planned", "notes": "Review with supervisor."},
    )
    assert updated.status_code == 200 and updated.json()["status"] == "planned"

    assert client.delete(f"/api/experiments/{plan['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/presentations/{presentation_body['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/diagrams/{diagram_body['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/similarity/{report['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/papers/{paper['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/research/{project_id}", headers=auth).status_code == 200


def test_recommendations_and_team_collaboration(client, auth, monkeypatch):
    project_id = create_project(client, auth, monkeypatch, "Recommendation source project")
    paper = upload_paper(client, auth, project_id, "Recommendation Source Paper")

    other_project_id = create_project(client, auth, monkeypatch, "Recommendation candidate project")
    candidate = upload_paper(
        client,
        auth,
        other_project_id,
        "Cross Encoder Reranking for Retrieval",
        BODY + " Cross encoder reranking improves ranking quality in retrieval augmented generation.",
    )

    recommendations = client.get(
        f"/api/recommendations?project_id={project_id}&include_external=false",
        headers=auth,
    )
    assert recommendations.status_code == 200, recommendations.text
    body = recommendations.json()
    assert any(item["paper_id"] == candidate["id"] for item in body["items"])
    assert "not quality" in body["disclaimer"].lower()
    feedback = client.post(
        f"/api/recommendations/{candidate['id']}/feedback",
        headers=auth,
        json={"action": "dismiss"},
    )
    assert feedback.status_code == 200
    after = client.get(f"/api/recommendations?project_id={project_id}", headers=auth)
    assert all(item["paper_id"] != candidate["id"] for item in after.json()["items"])
    assert client.delete(f"/api/recommendations/feedback/{candidate['id']}", headers=auth).status_code == 200

    email = "collaborator-advanced@example.com"
    registered = client.post(
        "/api/auth/register",
        json={"email": email, "password": "collabpass123", "full_name": "Collaborator"},
    )
    assert registered.status_code in {200, 201, 409}, registered.text
    login = client.post("/api/auth/login", json={"email": email, "password": "collabpass123"})
    assert login.status_code == 200, login.text
    member_auth = {"Authorization": f"Bearer {login.json()['access_token']}"}

    team = client.post(
        "/api/collaboration/teams",
        headers=auth,
        json={"name": "Advanced Research Team", "description": "Shared evaluation work"},
    )
    assert team.status_code == 201, team.text
    team_id = team.json()["id"]
    added = client.post(
        f"/api/collaboration/teams/{team_id}/members",
        headers=auth,
        json={"email": email, "role": "member"},
    )
    assert added.status_code == 201, added.text
    shared = client.post(
        f"/api/collaboration/teams/{team_id}/projects",
        headers=auth,
        json={"project_id": project_id, "permission": "comment"},
    )
    assert shared.status_code == 201, shared.text

    shared_view = client.get(f"/api/collaboration/projects/{project_id}", headers=member_auth)
    assert shared_view.status_code == 200, shared_view.text
    assert shared_view.json()["project"]["permission"] == "comment"
    assert shared_view.json()["can_comment"] is True

    comment = client.post(
        "/api/collaboration/comments",
        headers=member_auth,
        json={"project_id": project_id, "team_id": team_id, "body": "Please check the recall baseline."},
    )
    assert comment.status_code == 201, comment.text
    listed = client.get(f"/api/collaboration/comments?project_id={project_id}", headers=auth)
    assert listed.status_code == 200
    assert any(item["body"].startswith("Please check") for item in listed.json()["items"])
    assert client.delete(f"/api/collaboration/comments/{comment.json()['id']}", headers=member_auth).status_code == 200

    unshared = client.delete(
        f"/api/collaboration/teams/{team_id}/projects/{project_id}", headers=auth
    )
    assert unshared.status_code == 200
    assert client.get(f"/api/collaboration/projects/{project_id}", headers=member_auth).status_code == 404

    assert client.delete(f"/api/collaboration/teams/{team_id}", headers=auth).status_code in {200, 404, 405}
    assert client.delete(f"/api/papers/{candidate['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/research/{other_project_id}", headers=auth).status_code == 200
    assert client.delete(f"/api/papers/{paper['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/research/{project_id}", headers=auth).status_code == 200


SEARCH_HTML = """
<html><body><table>
<tr><td rowspan="2" align="left"><a href="/cfp/servlet/event.showcfp?eventid=9991&amp;copyownerid=42">ICML 2026</a></td>
<td align="left" colspan="3">International Conference on Machine Learning</td></tr>
<tr><td align="left">Jul 1, 2026 - Jul 5, 2026</td><td align="left">Vienna, Austria</td><td align="left">Feb 1, 2026</td></tr>
</table></body></html>
"""

DETAIL_HTML = """
<html><body><table><tr><td>
When Jul 1, 2026 - Jul 5, 2026 Where Vienna, Austria Submission Deadline Feb 1, 2026
Notification Due Apr 1, 2026 Final Version Due May 1, 2026
Link: https://icml.example.org
</td></tr></table></body></html>
"""


def test_conference_finder_parses_and_caches(client, auth, monkeypatch):
    async def fake_get(_client, url):
        if "tool.search" in url:
            return SEARCH_HTML
        return DETAIL_HTML

    monkeypatch.setattr("app.services.conference_service._get", fake_get)
    first = client.post(
        "/api/conferences/search",
        headers=auth,
        json={"query": "machine learning", "year_from": 2026, "year_to": 2026, "refresh": True},
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["items"], body
    item = body["items"][0]
    assert item["acronym"] == "ICML 2026"
    assert item["start_date"] == "2026-07-01"
    assert item["submission_deadline"] == "2026-02-01"
    assert item["official_url"] == "https://icml.example.org"
    assert "Cross-checked" in item["verification"]
    assert "confirm on the official" in body["disclaimer"].lower()

    cached = client.post(
        "/api/conferences/search",
        headers=auth,
        json={"query": "machine learning", "year_from": 2026, "year_to": 2026},
    )
    assert cached.status_code == 200
    assert cached.json()["cached"] is True
