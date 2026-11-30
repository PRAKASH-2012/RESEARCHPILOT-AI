"""Test configuration.

A throwaway SQLite database is configured *before* the application is
imported so the developer's local database is never touched.
"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

TEST_ROOT = Path(tempfile.mkdtemp(prefix="researchpilot-tests-"))
os.environ["SQLITE_PATH"] = str(TEST_ROOT / "test.db")
os.environ["DATABASE_URL"] = ""
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["SECRET_KEY"] = "test-only-secret-key-not-for-production"
os.environ["GEMINI_API_KEY"] = ""
os.environ["SEMANTIC_SCHOLAR_API_KEY"] = ""
os.environ["CROSSREF_MAILTO"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def auth(client):
    response = client.post("/api/auth/demo")
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
