"""ResearchPilot AI FastAPI application."""
from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.agents.orchestrator import active_run_count
from app.api import (
    analysis,
    assistant,
    auth,
    chat,
    citations,
    collaboration,
    conferences,
    dashboard,
    deadlines,
    diagrams,
    experiments,
    graph,
    insights,
    monitors,
    monitoring,
    notes,
    notifications,
    papers,
    presentations,
    recommendations,
    reports,
    research,
    reviews,
    settings as settings_api,
    similarity,
    trends,
)
from app.automation.deadline_scheduler import check_due_deadlines
from app.automation.paper_monitor import scan_all_monitors
from app.config import DIAGRAM_DIR, PRESENTATION_DIR, REPORT_DIR, STORAGE_DIR, UPLOAD_DIR, settings
from app.database.connection import check_database, init_db
from app.services.ai_service import gemini

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
)
logger = logging.getLogger("researchpilot")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    scheduler: AsyncIOScheduler | None = None
    app.state.scheduler = None
    if settings.scheduler_enabled:
        scheduler = AsyncIOScheduler(timezone="UTC")
        scheduler.add_job(
            check_due_deadlines,
            "interval",
            minutes=max(1, settings.deadline_check_interval_minutes),
            id="deadline_reminders",
            replace_existing=True,
            next_run_time=datetime.utcnow() + timedelta(seconds=20),
        )
        scheduler.add_job(
            scan_all_monitors,
            "interval",
            minutes=max(1, settings.monitor_scan_interval_minutes),
            id="publication_monitors",
            replace_existing=True,
            next_run_time=datetime.utcnow() + timedelta(minutes=2),
        )
        scheduler.start()
        app.state.scheduler = scheduler
        logger.info(
            "APScheduler started (deadline checks every %s min, monitor scans every %s min).",
            settings.deadline_check_interval_minutes,
            settings.monitor_scan_interval_minutes,
        )
    else:
        logger.info("APScheduler disabled via SCHEDULER_ENABLED=false.")
    logger.info("ResearchPilot AI %s ready. DB=%s Gemini=%s",
                settings.app_version, settings.database_label,
                "configured" if settings.gemini_configured else "extractive mode")
    try:
        yield
    finally:
        if scheduler is not None and scheduler.running:
            scheduler.shutdown(wait=False)
            logger.info("APScheduler stopped.")


app = FastAPI(
    title="ResearchPilot AI API",
    description=(
        "Autonomous research and study agent. Discovers real papers from arXiv, Semantic Scholar and "
        "Crossref, analyzes PDFs, compares methods, proposes evidence-linked research gaps and generates "
        "PDF/DOCX literature reviews. Interactive docs are available below."
    ),
    version=settings.app_version,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def request_logging(request: Request, call_next):
    request_id = uuid.uuid4().hex[:8]
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled error [%s] %s %s", request_id, request.method, request.url.path)
        raise
    duration = (time.perf_counter() - start) * 1000
    response.headers["X-Request-ID"] = request_id
    if request.url.path.startswith(settings.api_prefix):
        logger.info("[%s] %s %s -> %s (%.0f ms)", request_id, request.method, request.url.path,
                    response.status_code, duration)
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "An unexpected server error occurred. Check the backend logs for the request ID.",
            "error_type": exc.__class__.__name__,
        },
    )


api = settings.api_prefix
for router in (
    auth.router,
    research.router,
    papers.router,
    analysis.router,
    insights.router,
    reports.router,
    notes.router,
    deadlines.router,
    notifications.router,
    monitors.router,
    dashboard.router,
    settings_api.router,
    chat.router,
    assistant.router,
    reviews.router,
    monitoring.router,
    graph.router,
    trends.router,
    citations.router,
    presentations.router,
    experiments.router,
    recommendations.router,
    similarity.router,
    diagrams.router,
    conferences.router,
    collaboration.router,
):
    app.include_router(router, prefix=api)


@app.get("/", tags=["Health"], summary="Service information")
def root() -> dict:
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "status": "ok",
        "docs": "/docs",
        "api": api,
        "frontend": settings.frontend_origin,
    }


@app.get(f"{api}/health", tags=["Health"], summary="Health and integration status")
def health(request: Request) -> dict:
    scheduler = getattr(request.app.state, "scheduler", None)
    return {
        "status": "ok" if check_database() else "degraded",
        "version": settings.app_version,
        "database": {"label": settings.database_label, "connected": check_database()},
        "gemini": {
            "configured": settings.gemini_configured,
            "model": settings.gemini_model,
            "mode": "gemini" if settings.gemini_configured else "extractive",
        },
        "supabase": {"configured": settings.supabase_configured, "in_use": settings.using_supabase},
        "scheduler": {"running": bool(scheduler and scheduler.running)},
        "active_research_runs": active_run_count(),
        "storage": {
            "root": str(STORAGE_DIR),
            "uploads": str(UPLOAD_DIR),
            "reports": str(REPORT_DIR),
            "presentations": str(PRESENTATION_DIR),
            "diagrams": str(DIAGRAM_DIR),
        },
    }
