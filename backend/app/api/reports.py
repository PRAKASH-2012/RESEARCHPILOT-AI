"""Report generation, listing and PDF/DOCX download."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.agents.report_agent import generate_report_for_project
from app.api.deps import get_current_user
from app.config import REPORT_DIR
from app.database.connection import get_db
from app.database.models import Report, ResearchProject, User
from app.schemas import ReportGenerateIn
from app.services.ai_service import gemini
from app.services.notification_service import notify
from app.utils.serializers import report_out

router = APIRouter(prefix="/reports", tags=["Reports"])

RUNNING = {"queued", "running", "planning", "discovering", "analyzing", "comparing", "gapping", "reporting"}


def _owned_report(db: Session, report_id: str, user: User) -> Report:
    report = db.query(Report).filter(Report.id == report_id, Report.user_id == user.id).first()
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    return report


@router.post("/generate", summary="Generate a structured research report with PDF and DOCX")
async def generate_report(
    payload: ReportGenerateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = (
        db.query(ResearchProject)
        .filter(ResearchProject.id == payload.project_id, ResearchProject.user_id == user.id)
        .first()
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    if project.status in RUNNING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The research workflow is still running. Wait for it to complete before generating a report.",
        )
    try:
        report = await generate_report_for_project(db, project, gemini)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Report generation failed: {exc}",
        ) from exc
    notify(
        db,
        user.id,
        "Report ready",
        f"“{report.title}” was generated with {report.citations_count} references.",
        notification_type="report",
        link=f"/reports?report={report.id}",
    )
    return report_out(report, include_content=True)


@router.get("", summary="List generated reports")
def list_reports(
    project_id: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Report).filter(Report.user_id == user.id)
    if project_id:
        query = query.filter(Report.project_id == project_id)
    reports = query.order_by(Report.created_at.desc()).all()
    projects = {
        project.id: project.title
        for project in db.query(ResearchProject).filter(ResearchProject.user_id == user.id).all()
    }
    return {
        "items": [
            {**report_out(report), "project_title": projects.get(report.project_id, "Unknown project")}
            for report in reports
        ],
        "total": len(reports),
    }


@router.get("/{report_id}", summary="Get a report with full markdown content")
def get_report(
    report_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    report = _owned_report(db, report_id, user)
    project = db.query(ResearchProject).filter(ResearchProject.id == report.project_id).first()
    return {
        "report": report_out(report, include_content=True),
        "project": {"id": project.id, "title": project.title} if project else None,
    }


@router.get("/{report_id}/download", summary="Download a report as PDF or DOCX")
def download_report(
    report_id: str,
    format: str = Query(default="pdf", pattern="^(pdf|docx)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    report = _owned_report(db, report_id, user)
    raw_path = report.pdf_path if format == "pdf" else report.docx_path
    if not raw_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"This report has no {format.upper()} file. Generate the report again.",
        )
    path = Path(raw_path)
    try:
        safe = path.resolve().is_relative_to(REPORT_DIR.resolve())
    except (OSError, ValueError):
        safe = False
    if not safe or not path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The generated file is missing from storage. Please regenerate the report.",
        )
    filename = f"ResearchPilot_Report_{report.id[:8]}.{format}"
    media_type = "application/pdf" if format == "pdf" else (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    return FileResponse(str(path), media_type=media_type, filename=filename)


@router.delete("/{report_id}", summary="Delete a generated report")
def delete_report(
    report_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    report = _owned_report(db, report_id, user)
    for raw_path in (report.pdf_path, report.docx_path):
        if raw_path:
            path = Path(raw_path)
            try:
                if path.resolve().is_relative_to(REPORT_DIR.resolve()):
                    path.unlink(missing_ok=True)
            except (OSError, ValueError):
                pass
    db.delete(report)
    db.commit()
    return {"deleted": True, "id": report_id}
