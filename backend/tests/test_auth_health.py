"""Health, authentication and authorization tests."""
from __future__ import annotations

from app.config import Settings


def test_health_is_ok(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"]["connected"] is True
    assert body["gemini"]["configured"] is False


def test_generic_postgres_is_not_reported_as_supabase():
    settings = Settings(database_url="postgresql://user:pass@db.example/app")

    assert settings.database_label == "PostgreSQL"
    assert settings.using_supabase is False


def test_supabase_postgres_is_reported_as_supabase():
    settings = Settings(
        database_url="postgresql://user:pass@db.example/app",
        supabase_url="https://project.supabase.co",
    )

    assert settings.database_label == "Supabase PostgreSQL"
    assert settings.using_supabase is True


def test_protected_route_requires_token(client):
    response = client.get("/api/notes")
    assert response.status_code == 401


def test_demo_login_and_me(client):
    login = client.post("/api/auth/demo")
    assert login.status_code == 200
    token = login.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "demo@researchpilot.ai"


def test_register_rejects_duplicate_email(client):
    payload = {"email": "duplicate@example.com", "password": "strongpass123", "full_name": "Duplicate"}
    first = client.post("/api/auth/register", json=payload)
    assert first.status_code == 200
    second = client.post("/api/auth/register", json=payload)
    assert second.status_code == 409


def test_user_data_isolation(client, auth):
    other = client.post(
        "/api/auth/register",
        json={"email": "other@example.com", "password": "strongpass123", "full_name": "Other Researcher"},
    )
    other_headers = {"Authorization": f"Bearer {other.json()['access_token']}"}

    created = client.post(
        "/api/notes",
        headers=auth,
        json={"title": "Private note", "content": "Only the demo user should see this."},
    )
    assert created.status_code == 201
    note_id = created.json()["id"]

    demo_list = client.get("/api/notes", headers=auth)
    assert any(item["id"] == note_id for item in demo_list.json()["items"])

    other_list = client.get("/api/notes", headers=other_headers)
    assert other_list.status_code == 200
    assert all(item["id"] != note_id for item in other_list.json()["items"])

    client.delete(f"/api/notes/{note_id}", headers=auth)
