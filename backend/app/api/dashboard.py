"""Dashboard aggregates sourced entirely from persisted data."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.agents.orchestrator import active_run_count
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import (
    AgentTask,
    Deadline,
    Notification,
    Paper,
    PaperAnalysis,
    Report,
    ResearchGap,
    ResearchNote,
    ResearchProject,
    User,
)
from app.utils.serializers import (
    deadline_out,
    iso,
    notification_out,
    paper_out,
    project_out,
    task_out,
)

router = APIRouter(tags=["Dashboard"])


@router.get("/dashboard", summary="Dashboard metrics, charts, activity and agent status")
def dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    now = datetime.utcnow()
    projects = (
        db.query(ResearchProject)
        .filter(ResearchProject.user_id == user.id)
        .order_by(ResearchProject.created_at.desc())
        .all()
    )
    papers = (
        db.query(Paper)
        .filter(Paper.user_id == user.id)
        .order_by(Paper.created_at.desc())
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.user_id == user.id)
        .order_by(PaperAnalysis.created_at.desc())
        .all()
    )
    gaps = db.query(ResearchGap).filter(ResearchGap.user_id == user.id).all()
    reports = (
        db.query(Report)
        .filter(Report.user_id == user.id)
        .order_by(Report.created_at.desc())
        .all()
    )
    notes = db.query(ResearchNote).filter(ResearchNote.user_id == user.id).all()

    metrics = {
        "total_projects": len(projects),
        "papers_discovered": len(papers),
        "papers_analyzed": sum(1 for paper in papers if paper.is_analyzed),
        "research_gaps": len(gaps),
        "reports_generated": len(reports),
        "saved_papers": sum(1 for paper in papers if paper.is_saved),
        "research_notes": len(notes),
        "analyses": len(analyses),
    }

    year_counts = Counter(paper.year for paper in papers if isinstance(paper.year, int))
    source_counts = Counter(paper.source for paper in papers)
    month_counts: Counter = Counter()
    for paper in papers:
        month_counts[paper.created_at.strftime("%Y-%m")] += 1
    months = []
    cursor = now.replace(day=1)
    for offset in range(5, -1, -1):
        year = cursor.year
        month = cursor.month - offset
        while month <= 0:
            month += 12
            year -= 1
        key = f"{year:04d}-{month:02d}"
        months.append({"month": key, "label": datetime(year, month, 1).strftime("%b"), "count": month_counts.get(key, 0)})

    project_titles = {project.id: project.title for project in projects}
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.user_id == user.id)
        .order_by(AgentTask.started_at.desc().nullslast(), AgentTask.sequence.desc())
        .limit(12)
        .all()
    )
    agent_status = [
        {
            **task_out(task),
            "project_title": project_titles.get(task.project_id, "Deleted project"),
        }
        for task in tasks
    ]

    activities: list[dict] = []
    for task in tasks[:8]:
        when = task.finished_at or task.started_at
        if when:
            activities.append(
                {
                    "type": "agent",
                    "title": f"{task.agent_name} · {task.status}",
                    "detail": task.message,
                    "timestamp": iso(when),
                    "datetime": when,
                    "link": f"/workspace?project={task.project_id}",
                }
            )
    for project in projects[:5]:
        activities.append(
            {
                "type": "project",
                "title": f"Research project: {project.title}",
                "detail": f"Status: {project.status} · {project.progress}%",
                "timestamp": iso(project.created_at),
                "datetime": project.created_at,
                "link": f"/workspace?project={project.id}",
            }
        )
    for report in reports[:4]:
        activities.append(
            {
                "type": "report",
                "title": "Report generated",
                "detail": report.title,
                "timestamp": iso(report.created_at),
                "datetime": report.created_at,
                "link": f"/reports?report={report.id}",
            }
        )
    for paper in papers[:5]:
        activities.append(
            {
                "type": "paper",
                "title": "Paper discovered",
                "detail": paper.title,
                "timestamp": iso(paper.created_at),
                "datetime": paper.created_at,
                "link": f"/library?paper={paper.id}",
            }
        )
    activities.sort(key=lambda item: item["datetime"], reverse=True)
    for activity in activities:
        activity.pop("datetime", None)

    upcoming_deadlines = (
        db.query(Deadline)
        .filter(Deadline.user_id == user.id, Deadline.status == "active", Deadline.due_at >= now)
        .order_by(Deadline.due_at.asc())
        .limit(5)
        .all()
    )
    notifications = (
        db.query(Notification)
        .filter(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(6)
        .all()
    )
    unread = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.is_read.is_(False))
        .count()
    )

    recent_projects = []
    for project in projects[:5]:
        counts = {
            "papers": sum(1 for paper in papers if paper.project_id == project.id),
            "analyzed": sum(1 for paper in papers if paper.project_id == project.id and paper.is_analyzed),
            "gaps": sum(1 for gap in gaps if gap.project_id == project.id),
            "reports": sum(1 for report in reports if report.project_id == project.id),
        }
        recent_projects.append(project_out(project, counts))

    return {
        "metrics": metrics,
        "charts": {
            "papers_by_year": [
                {"year": year, "count": count} for year, count in sorted(year_counts.items())
            ],
            "papers_by_source": [
                {"source": source, "count": count} for source, count in source_counts.most_common()
            ],
            "discoveries_by_month": months,
            "projects_by_status": [
                {"status": status, "count": count}
                for status, count in Counter(project.status for project in projects).most_common()
            ],
        },
        "recent_activity": activities[:10],
        "agent_status": agent_status,
        "upcoming_deadlines": [deadline_out(deadline, now) for deadline in upcoming_deadlines],
        "notifications": [notification_out(notification) for notification in notifications],
        "unread_notifications": unread,
        "recent_projects": recent_projects,
        "recent_papers": [paper_out(paper) for paper in papers[:5]],
        "active_runs": active_run_count(),
        "generated_at": iso(now),
    }
