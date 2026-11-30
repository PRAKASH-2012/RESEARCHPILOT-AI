"""Live multi-agent monitoring: runs, tasks and persisted event logs."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.agents.orchestrator import active_run_count
from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import AgentEvent, AgentTask, Paper, PaperAnalysis, ResearchProject, User
from app.utils.serializers import agent_event_out, iso, task_out

router = APIRouter(prefix="/monitoring", tags=["Live Agent Monitoring"])

RUNNING = {"queued", "running", "planning", "discovering", "analyzing", "comparing", "gapping", "reporting"}


def _run_summary(db: Session, project: ResearchProject) -> dict:
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.project_id == project.id)
        .order_by(AgentTask.sequence)
        .all()
    )
    last_event = (
        db.query(AgentEvent)
        .filter(AgentEvent.project_id == project.id)
        .order_by(AgentEvent.created_at.desc())
        .first()
    )
    completed = sum(1 for task in tasks if task.status == "completed")
    failed = sum(1 for task in tasks if task.status == "failed")
    running = sum(1 for task in tasks if task.status == "running")
    return {
        "id": project.id,
        "title": project.title,
        "topic": project.topic,
        "domain": project.domain,
        "status": project.status,
        "progress": project.progress or 0,
        "is_running": project.status in RUNNING,
        "paper_count": db.query(Paper).filter(Paper.project_id == project.id).count(),
        "analysis_count": db.query(PaperAnalysis)
        .join(Paper, Paper.id == PaperAnalysis.paper_id)
        .filter(Paper.project_id == project.id)
        .count(),
        "task_counts": {
            "total": len(tasks),
            "completed": completed,
            "failed": failed,
            "running": running,
        },
        "last_event": agent_event_out(last_event) if last_event else None,
        "created_at": iso(project.created_at),
        "updated_at": iso(project.updated_at),
    }


@router.get("/overview", summary="All runs with live task and event telemetry")
def overview(
    limit: int = Query(default=30, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    projects = (
        db.query(ResearchProject)
        .filter(ResearchProject.user_id == user.id)
        .order_by(ResearchProject.updated_at.desc())
        .limit(limit)
        .all()
    )
    events = (
        db.query(AgentEvent)
        .filter(AgentEvent.user_id == user.id)
        .order_by(AgentEvent.created_at.desc())
        .limit(30)
        .all()
    )
    runs = [_run_summary(db, project) for project in projects]
    return {
        "runs": runs,
        "events": [agent_event_out(event) for event in events],
        "active_runs": active_run_count(),
        "total": len(runs),
        "server_time": iso(__import__("datetime").datetime.utcnow()),
    }


@router.get("/runs/{project_id}", summary="Task timeline and event log for one run")
def run_detail(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, project_id, user)
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.project_id == project.id)
        .order_by(AgentTask.sequence)
        .all()
    )
    events = (
        db.query(AgentEvent)
        .filter(AgentEvent.project_id == project.id)
        .order_by(AgentEvent.created_at.desc())
        .limit(150)
        .all()
    )
    return {
        "run": _run_summary(db, project),
        "tasks": [task_out(task) for task in tasks],
        "events": [agent_event_out(event) for event in events],
    }


@router.get("/events", summary="Recent agent events across runs")
def events(
    project_id: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(AgentEvent).filter(AgentEvent.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(AgentEvent.project_id == project_id)
    rows = query.order_by(AgentEvent.created_at.desc()).limit(limit).all()
    return {"items": [agent_event_out(row) for row in rows], "total": len(rows)}
