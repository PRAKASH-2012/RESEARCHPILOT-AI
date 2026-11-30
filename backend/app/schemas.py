"""Shared Pydantic request/response schemas."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


# ----------------------------- Auth -----------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=120)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict[str, Any]


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    citation_format: Literal["APA", "IEEE"] | None = None
    notification_prefs: dict[str, bool] | None = None


# -------------------------- Research ----------------------------
class ProjectCreate(BaseModel):
    topic: str = Field(min_length=3, max_length=500)
    domain: str = Field(default="General", max_length=120)
    keywords: list[str] | str = Field(default_factory=list)
    year_from: int = Field(default=2020, ge=1900, le=2100)
    year_to: int = Field(default=2026, ge=1900, le=2100)
    target_papers: int = Field(default=10, ge=1, le=30)
    objective: str = Field(default="", max_length=4000)
    citation_format: Literal["APA", "IEEE"] = "APA"
    auto_start: bool = True

    @field_validator("keywords", mode="before")
    @classmethod
    def split_keywords(cls, value: Any) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            parts = [p.strip() for p in value.replace(";", ",").split(",")]
            return [p for p in parts if p][:15]
        if isinstance(value, list):
            return [str(p).strip() for p in value if str(p).strip()][:15]
        return []

    @field_validator("year_to")
    @classmethod
    def validate_range(cls, value: int, info) -> int:
        start = info.data.get("year_from")
        if start and value < start:
            raise ValueError("year_to must be greater than or equal to year_from")
        return value

    @field_validator("domain", "objective", mode="before")
    @classmethod
    def strip_text(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class UploadAnalysisIn(BaseModel):
    project_id: str | None = None
    title: str | None = Field(default=None, max_length=1000)


class SavePaperIn(BaseModel):
    saved: bool = True


# --------------------------- Analysis ---------------------------
class NoteCreate(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    content: str = Field(min_length=1, max_length=20000)
    project_id: str | None = None
    paper_id: str | None = None
    tags: list[str] = Field(default_factory=list)


class NoteUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    content: str | None = Field(default=None, min_length=1, max_length=20000)
    tags: list[str] | None = None


# --------------------------- Citations --------------------------
class CitationCreate(BaseModel):
    paper_id: str
    project_id: str | None = None
    format: Literal["APA", "IEEE"] | None = None


# --------------------------- Deadlines --------------------------
class DeadlineCreate(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    description: str = Field(default="", max_length=2000)
    due_at: datetime
    reminder_minutes: int = Field(default=1440, ge=0, le=60 * 24 * 30)
    project_id: str | None = None


class DeadlineUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    description: str | None = Field(default=None, max_length=2000)
    due_at: datetime | None = None
    reminder_minutes: int | None = Field(default=None, ge=0, le=60 * 24 * 30)
    status: Literal["active", "completed"] | None = None


# ---------------------------- Monitors --------------------------
class MonitorCreate(BaseModel):
    topic: str = Field(min_length=3, max_length=400)
    keywords: list[str] | str = Field(default_factory=list)
    domain: str = Field(default="General", max_length=120)
    year_from: int = Field(default=2024, ge=1900, le=2100)
    year_to: int = Field(default=2026, ge=1900, le=2100)
    interval_minutes: int = Field(default=60, ge=15, le=10080)

    @field_validator("keywords", mode="before")
    @classmethod
    def split_keywords(cls, value: Any) -> list[str]:
        if isinstance(value, str):
            return [p.strip() for p in value.replace(";", ",").split(",") if p.strip()][:15]
        if isinstance(value, list):
            return [str(p).strip() for p in value if str(p).strip()][:15]
        return []

    @field_validator("year_to")
    @classmethod
    def validate_monitor_range(cls, value: int, info) -> int:
        start = info.data.get("year_from")
        if start and value < start:
            raise ValueError("year_to must be greater than or equal to year_from")
        return value


class MonitorUpdate(BaseModel):
    active: bool | None = None
    interval_minutes: int | None = Field(default=None, ge=15, le=10080)


# ---------------------------- Reports ---------------------------
class ReportGenerateIn(BaseModel):
    project_id: str


# -------------------------- Notifications -----------------------
class NotificationReadIn(BaseModel):
    ids: list[str] | None = None
    mark_all: bool = False


# ---------------------- Advanced research suite -----------------
Language = Literal["en", "ta"]


class ChatIndexIn(BaseModel):
    project_id: str | None = None
    paper_ids: list[str] = Field(default_factory=list, max_length=50)
    force: bool = False


class ChatSessionCreate(BaseModel):
    project_id: str | None = None
    paper_ids: list[str] = Field(default_factory=list, max_length=50)
    title: str | None = Field(default=None, max_length=300)
    language: Language = "en"


class ChatAskIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    language: Language | None = None


class AssistantAskIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    project_id: str | None = None
    paper_ids: list[str] = Field(default_factory=list, max_length=50)
    language: Language = "en"
    mode: Literal["text", "voice"] = "text"

    @field_validator("question", mode="before")
    @classmethod
    def clean_question(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class ReviewGenerateIn(BaseModel):
    project_id: str
    focus: str = Field(default="", max_length=1000)
    include_trends: bool = True


class PresentationGenerateIn(BaseModel):
    project_id: str
    title: str | None = Field(default=None, max_length=400)
    theme: Literal["midnight", "ivory"] = "midnight"
    slide_limit: int = Field(default=12, ge=6, le=18)


class DiagramGenerateIn(BaseModel):
    project_id: str | None = None
    paper_id: str | None = None
    title: str | None = Field(default=None, max_length=400)


class ExperimentGenerateIn(BaseModel):
    project_id: str
    gap_id: str | None = None
    focus: str = Field(default="", max_length=1000)
    constraints: str = Field(default="", max_length=2000)


class ExperimentUpdateIn(BaseModel):
    status: Literal["draft", "planned", "running", "completed", "archived"] | None = None
    notes: str | None = Field(default=None, max_length=5000)


class TeamCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str = Field(default="", max_length=2000)


class TeamMemberIn(BaseModel):
    email: EmailStr
    role: Literal["admin", "member"] = "member"


class ProjectShareIn(BaseModel):
    project_id: str
    permission: Literal["view", "comment"] = "comment"


class CommentCreateIn(BaseModel):
    team_id: str | None = None
    project_id: str | None = None
    paper_id: str | None = None
    report_id: str | None = None
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body", mode="before")
    @classmethod
    def clean_body(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class RecommendationFeedbackIn(BaseModel):
    action: Literal["save", "dismiss"]


class SimilarityCheckIn(BaseModel):
    text: str = Field(default="", max_length=120_000)
    paper_id: str | None = None
    project_id: str | None = None

    @field_validator("text", mode="before")
    @classmethod
    def clean_text_value(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class ConferenceSearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    year_from: int | None = Field(default=None, ge=1990, le=2100)
    year_to: int | None = Field(default=None, ge=1990, le=2100)
    limit: int = Field(default=12, ge=1, le=30)
    refresh: bool = False

    @field_validator("query", mode="before")
    @classmethod
    def clean_query(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("year_to")
    @classmethod
    def validate_range(cls, value: int | None, info) -> int | None:
        start = info.data.get("year_from")
        if value is not None and start is not None and value < start:
            raise ValueError("year_to must be greater than or equal to year_from.")
        return value
