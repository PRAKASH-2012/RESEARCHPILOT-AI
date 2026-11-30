"""Application configuration loaded from environment variables."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent
DEFAULT_STORAGE_DIR = Path("/tmp/researchpilot") if os.getenv("VERCEL") == "1" else ROOT_DIR / "storage"
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(DEFAULT_STORAGE_DIR)))
UPLOAD_DIR = STORAGE_DIR / "uploaded_papers"
REPORT_DIR = STORAGE_DIR / "generated_reports"
PRESENTATION_DIR = STORAGE_DIR / "generated_presentations"
DIAGRAM_DIR = STORAGE_DIR / "generated_diagrams"


class Settings(BaseSettings):
    app_name: str = "ResearchPilot AI"
    app_version: str = "1.1.0"
    environment: str = "development"
    api_prefix: str = "/api"

    secret_key: str = "researchpilot-local-development-secret-change-me"
    access_token_expire_minutes: int = 60 * 24 * 7

    # Database: leave empty for the SQLite fallback.
    database_url: str = ""
    sqlite_path: str = str(STORAGE_DIR / "researchpilot.db")

    # Supabase (optional)
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    # Gemini
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: int = 75

    # Research APIs
    semantic_scholar_api_key: str = ""
    crossref_mailto: str = ""

    # App
    frontend_origin: str = "http://localhost:5173"
    max_pdf_mb: int = 25
    scheduler_enabled: bool = True
    monitor_interval_minutes: int = 60
    monitor_scan_interval_minutes: int = 15
    deadline_check_interval_minutes: int = 5

    # Advanced research tools
    conference_cache_hours: int = 24
    wikicfp_base_url: str = "http://www.wikicfp.com"
    conference_request_timeout_seconds: int = 20

    # Demo account
    demo_email: str = "demo@researchpilot.ai"
    demo_password: str = "demo1234"

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_DIR / ".env"), str(ROOT_DIR / ".env")),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key.strip())

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url.strip())

    @property
    def using_supabase(self) -> bool:
        return self.supabase_configured and self.database_url.strip().lower().startswith(("postgres", "postgresql"))

    @property
    def database_label(self) -> str:
        if self.using_supabase:
            return "Supabase PostgreSQL"
        if self.database_url.strip().lower().startswith(("postgres", "postgresql")):
            return "PostgreSQL"
        if self.database_url.strip():
            return "Configured database"
        return "SQLite (local fallback)"

    @property
    def allowed_origins(self) -> list[str]:
        origins = {
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            self.frontend_origin.strip(),
        }
        return sorted(o for o in origins if o)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    PRESENTATION_DIR.mkdir(parents=True, exist_ok=True)
    DIAGRAM_DIR.mkdir(parents=True, exist_ok=True)
    return settings


settings = get_settings()
