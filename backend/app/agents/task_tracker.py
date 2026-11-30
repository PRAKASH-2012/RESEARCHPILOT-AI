"""Agent task tracking shared by the orchestrator and API endpoints."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from app.database.models import AgentEvent, AgentTask, ResearchProject

AGENT_STEPS: list[tuple[str, str, int]] = [
    # (stored name, project status while running, progress target)
    ("Orchestrator", "running", 3),
    ("Research Planner", "planning", 10),
    ("Paper Discovery", "discovering", 38),
    ("Research Analyzer", "analyzing", 72),
    ("Comparison", "comparing", 80),
    ("Research Gap", "gapping", 88),
    ("Report Generation", "reporting", 97),
]

TASK_PROGRESS = {name: progress for name, _, progress in AGENT_STEPS}


def _event(
    db: Session,
    project: ResearchProject,
    agent_name: str,
    level: str,
    message: str,
    *,
    task_id: str | None = None,
    payload: dict | None = None,
) -> None:
    db.add(
        AgentEvent(
            user_id=project.user_id,
            project_id=project.id,
            task_id=task_id,
            agent_name=agent_name,
            level=level,
            message=message,
            payload=payload or {},
        )
    )


def create_agent_tasks(db: Session, project: ResearchProject) -> None:
    for index, (name, _, progress) in enumerate(AGENT_STEPS, start=1):
        db.add(
            AgentTask(
                user_id=project.user_id,
                project_id=project.id,
                agent_name=name,
                sequence=index,
                progress=progress,
                status="queued",
                message="Waiting for upstream agents.",
            )
        )
    _event(
        db,
        project,
        "Orchestrator",
        "info",
        f"Workflow queued with {len(AGENT_STEPS)} agent steps.",
        payload={"steps": [name for name, _, _ in AGENT_STEPS]},
    )
    db.commit()


def get_task(db: Session, project_id: str, agent_name: str) -> AgentTask | None:
    return (
        db.query(AgentTask)
        .filter(AgentTask.project_id == project_id, AgentTask.agent_name == agent_name)
        .first()
    )


def begin_task(db: Session, project: ResearchProject, agent_name: str, message: str) -> AgentTask:
    task = get_task(db, project.id, agent_name)
    if task is None:
        task = AgentTask(
            user_id=project.user_id,
            project_id=project.id,
            agent_name=agent_name,
            sequence=len(AGENT_STEPS) + 1,
            progress=TASK_PROGRESS.get(agent_name, 50),
        )
        db.add(task)
    task.status = "running"
    task.started_at = task.started_at or datetime.utcnow()
    task.message = message
    task.progress = max(task.progress or 0, TASK_PROGRESS.get(agent_name, 50))
    task.error = None
    status = next((status for name, status, _ in AGENT_STEPS if name == agent_name), "running")
    project.status = status
    project.progress = max(project.progress or 0, task.progress - 6)
    db.flush()
    _event(db, project, agent_name, "info", message, task_id=task.id, payload={"status": "running"})
    db.commit()
    db.refresh(task)
    return task


def update_task(
    db: Session,
    project: ResearchProject,
    agent_name: str,
    *,
    message: str | None = None,
    output: dict | None = None,
    progress: int | None = None,
) -> None:
    task = get_task(db, project.id, agent_name)
    if task is None:
        return
    if message is not None:
        task.message = message
    if output is not None:
        task.output = output
    if progress is not None:
        task.progress = max(task.progress or 0, min(progress, 99))
    if message:
        _event(db, project, agent_name, "info", message, task_id=task.id, payload={"progress": task.progress})
    db.commit()


def complete_task(
    db: Session,
    project: ResearchProject,
    agent_name: str,
    message: str,
    output: dict | None = None,
) -> None:
    task = get_task(db, project.id, agent_name)
    if task is not None:
        task.status = "completed"
        task.message = message
        task.output = output or {}
        task.progress = TASK_PROGRESS.get(agent_name, task.progress or 100)
        task.finished_at = datetime.utcnow()
    target = TASK_PROGRESS.get(agent_name, project.progress or 0)
    project.progress = max(project.progress or 0, target)
    _event(
        db,
        project,
        agent_name,
        "success",
        message,
        task_id=task.id if task is not None else None,
        payload={"output_keys": sorted((output or {}).keys())},
    )
    db.commit()


def fail_task(
    db: Session,
    project: ResearchProject,
    agent_name: str,
    message: str,
    error: str | None = None,
) -> None:
    task = get_task(db, project.id, agent_name)
    if task is not None:
        task.status = "failed"
        task.message = message
        task.error = error
        task.finished_at = datetime.utcnow()
    project.status = "failed"
    project.error = message
    project.errors = list(project.errors or []) + ([error] if error else [])
    _event(
        db,
        project,
        agent_name,
        "error",
        message,
        task_id=task.id if task is not None else None,
        payload={"error": error} if error else {},
    )
    db.commit()


def skip_task(db: Session, project: ResearchProject, agent_name: str, message: str) -> None:
    task = get_task(db, project.id, agent_name)
    if task is not None:
        task.status = "skipped"
        task.message = message
        task.finished_at = datetime.utcnow()
    _event(
        db,
        project,
        agent_name,
        "warning",
        message,
        task_id=task.id if task is not None else None,
        payload={"status": "skipped"},
    )
    db.commit()
