"""CRUD and configuration endpoint tests."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone


def test_notes_crud(client, auth):
    created = client.post(
        "/api/notes",
        headers=auth,
        json={"title": "Reading note", "content": "Check the evaluation protocol."},
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["title"] == "Reading note"

    listed = client.get("/api/notes", headers=auth)
    assert listed.status_code == 200
    assert any(item["id"] == note["id"] for item in listed.json()["items"])

    updated = client.put(
        f"/api/notes/{note['id']}",
        headers=auth,
        json={"title": "Updated reading note", "content": "Protocol checked."},
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Updated reading note"

    deleted = client.delete(f"/api/notes/{note['id']}", headers=auth)
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True


def test_deadline_crud_and_completion(client, auth):
    due = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    created = client.post(
        "/api/deadlines",
        headers=auth,
        json={
            "title": "Submit literature review",
            "description": "Internal deadline",
            "due_at": due,
            "reminder_minutes": 1440,
        },
    )
    assert created.status_code == 201, created.text
    deadline = created.json()
    assert deadline["status"] == "active"

    listed = client.get("/api/deadlines", headers=auth)
    assert listed.status_code == 200
    assert any(item["id"] == deadline["id"] for item in listed.json()["items"])

    completed = client.put(f"/api/deadlines/{deadline['id']}", headers=auth, json={"status": "completed"})
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"

    deleted = client.delete(f"/api/deadlines/{deadline['id']}", headers=auth)
    assert deleted.status_code == 200


def test_monitor_crud(client, auth):
    created = client.post(
        "/api/monitors",
        headers=auth,
        json={
            "topic": "Retrieval augmented generation evaluation",
            "keywords": "RAG, evaluation",
            "domain": "Artificial Intelligence",
            "year_from": 2023,
            "year_to": 2026,
            "interval_minutes": 60,
        },
    )
    assert created.status_code == 201, created.text
    monitor = created.json()
    assert monitor["active"] is True

    paused = client.put(f"/api/monitors/{monitor['id']}", headers=auth, json={"active": False})
    assert paused.status_code == 200
    assert paused.json()["active"] is False

    deleted = client.delete(f"/api/monitors/{monitor['id']}", headers=auth)
    assert deleted.status_code == 200


def test_monitor_rejects_inverted_year_range(client, auth):
    response = client.post(
        "/api/monitors",
        headers=auth,
        json={"topic": "Invalid range test", "year_from": 2026, "year_to": 2020},
    )
    assert response.status_code == 422


def test_settings_status_and_profile(client, auth):
    status = client.get("/api/settings/status", headers=auth)
    assert status.status_code == 200
    body = status.json()
    assert "gemini" in body and "database" in body
    assert "api_key" not in body["gemini"]
    assert body["scheduler"]["monitor_scan_interval_minutes"] == 15
    assert body["scheduler"]["monitor_interval_minutes"] == 60

    updated = client.put(
        "/api/settings/profile",
        headers=auth,
        json={"full_name": "Demo Researcher", "citation_format": "IEEE", "notification_prefs": {"deadlines": True}},
    )
    assert updated.status_code == 200
    assert updated.json()["citation_format"] == "IEEE"

    client.put(
        "/api/settings/profile",
        headers=auth,
        json={"citation_format": "APA"},
    )


def test_dashboard_and_empty_lists(client, auth):
    dashboard = client.get("/api/dashboard", headers=auth)
    assert dashboard.status_code == 200
    assert "metrics" in dashboard.json()

    for path in ("/api/research", "/api/papers", "/api/reports", "/api/notifications"):
        response = client.get(path, headers=auth)
        assert response.status_code == 200, path
