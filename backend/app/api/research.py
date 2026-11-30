"""Research project endpoints and live workflow status."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.agents.orchestrator import active_run_count, launch_research
from app.agents.task_tracker import create_agent_tasks
from app.api.deps import get_current_user
from app.config import REPORT_DIR
from app.database.connection import get_db
from app.database.models import (
    AgentTask,
    Citation,
    Paper,
    PaperAnalysis,
    Report,
    ResearchGap,
    ResearchNote,
    ResearchProject,
    User,
)
from app.schemas import ProjectCreate
from app.utils.serializers import analysis_out, gap_out, iso, paper_out, project_out, task_out

router = APIRouter(prefix="/research", tags=["Research"])

RUNNING_STATUSES = {"queued", "running", "planning", "discovering", "analyzing", "comparing", "gapping", "reporting"}


def _owned_project(db: Session, project_id: str, user: User) -> ResearchProject:
    project = (
        db.query(ResearchProject)
        .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
        .first()
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    return project


def _counts(db: Session, project: ResearchProject) -> dict:
    return {
        "papers": db.query(Paper).filter(Paper.project_id == project.id).count(),
        "analyzed": db.query(Paper)
        .filter(Paper.project_id == project.id, Paper.is_analyzed.is_(True))
        .count(),
        "gaps": db.query(ResearchGap).filter(ResearchGap.project_id == project.id).count(),
        "reports": db.query(Report).filter(Report.project_id == project.id).count(),
        "notes": db.query(ResearchNote).filter(ResearchNote.project_id == project.id).count(),
    }


@router.get("", summary="List the current user's research projects")
def list_projects(
    limit: int = 20,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    limit = max(1, min(limit, 100))
    projects = (
        db.query(ResearchProject)
        .filter(ResearchProject.user_id == user.id)
        .order_by(ResearchProject.created_at.desc())
        .limit(limit)
        .all()
    )
    return {"items": [project_out(p, _counts(db, p)) for p in projects], "total": len(projects)}


@router.post("/start", status_code=status.HTTP_201_CREATED, summary="Start an autonomous research workflow")
async def start_research(
    payload: ProjectCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = ResearchProject(
        user_id=user.id,
        title=payload.topic.strip(),
        topic=payload.topic.strip(),
        domain=payload.domain.strip() or "General",
        keywords=payload.keywords,
        year_from=payload.year_from,
        year_to=payload.year_to,
        target_papers=payload.target_papers,
        objective=payload.objective.strip(),
        citation_format=payload.citation_format,
        status="queued",
        progress=0,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    create_agent_tasks(db, project)

    launched = False
    if payload.auto_start:
        launched = launch_research(project.id)
        if not launched:
            project.status = "running"
            db.commit()

    return {
        "project": project_out(project, _counts(db, project)),
        "launched": launched,
        "message": "Research workflow started." if launched else "Project created; workflow already active.",
    }


@router.get("/{project_id}", summary="Get a research project with agents, papers, gaps and reports")
def get_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = _owned_project(db, project_id, user)
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.project_id == project.id)
        .order_by(AgentTask.sequence)
        .all()
    )
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.relevance_score.desc())
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([p.id for p in papers]))
        .all()
        if papers
        else []
    )
    gaps = (
        db.query(ResearchGap)
        .filter(ResearchGap.project_id == project.id)
        .order_by(ResearchGap.created_at)
        .all()
    )
    reports = (
        db.query(Report)
        .filter(Report.project_id == project.id)
        .order_by(Report.created_at.desc())
        .all()
    )
    return {
        "project": project_out(project, _counts(db, project)),
        "tasks": [task_out(t) for t in tasks],
        "papers": [paper_out(p) for p in papers],
        "analyses": [analysis_out(a) for a in analyses],
        "gaps": [gap_out(g) for g in gaps],
        "reports": [
            {
                "id": r.id,
                "title": r.title,
                "summary": r.summary,
                "has_pdf": bool(r.pdf_path),
                "has_docx": bool(r.docx_path),
                "created_at": iso(r.created_at),
            }
            for r in reports
        ],
        "active_runs": active_run_count(),
    }


@router.get("/{project_id}/status", summary="Poll live multi-agent workflow status")
def get_status(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = _owned_project(db, project_id, user)
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.project_id == project.id)
        .order_by(AgentTask.sequence)
        .all()
    )
    counts = _counts(db, project)
    report = (
        db.query(Report)
        .filter(Report.project_id == project.id)
        .order_by(Report.created_at.desc())
        .first()
    )
    return {
        "id": project.id,
        "status": project.status,
        "progress": project.progress,
        "error": project.error,
        "errors": project.errors or [],
        "sources_status": project.sources_status or {},
        "plan": project.plan or {},
        "comparison": project.comparison or {},
        "counts": counts,
        "tasks": [task_out(t) for t in tasks],
        "is_running": project.status in RUNNING_STATUSES,
        "report_id": report.id if report else None,
        "updated_at": iso(project.updated_at),
    }


@router.delete("/{project_id}", summary="Delete a research project and its generated files")
def delete_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = _owned_project(db, project_id, user)
    if project.status in RUNNING_STATUSES:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot delete a running project.")
    reports = db.query(Report).filter(Report.project_id == project.id).all()
    for report in reports:
        for raw_path in (report.pdf_path, report.docx_path):
            if raw_path:
                path = Path(raw_path)
                try:
                    if path.resolve().is_relative_to(REPORT_DIR.resolve()):
                        path.unlink(missing_ok=True)
                except (OSError, ValueError):
                    pass
    for paper in db.query(Paper).filter(Paper.project_id == project.id).all():
        if paper.pdf_path:
            path = Path(paper.pdf_path)
            try:
                if path.exists():
                    path.unlink(missing_ok=True)
            except OSError:
                pass
    db.query(Citation).filter(Citation.project_id == project.id).delete()
    db.delete(project)
    db.commit()
    return {"deleted": True, "id": project_id}
