"""JSON serializers. Datetimes are emitted as explicit UTC ISO strings."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.database import models


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def user_out(user: models.User) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "citation_format": user.citation_format,
        "notification_prefs": user.notification_prefs or {},
        "created_at": iso(user.created_at),
    }


def project_out(project: models.ResearchProject, counts: dict | None = None) -> dict[str, Any]:
    data = {
        "id": project.id,
        "title": project.title,
        "topic": project.topic,
        "domain": project.domain,
        "keywords": project.keywords or [],
        "year_from": project.year_from,
        "year_to": project.year_to,
        "target_papers": project.target_papers,
        "objective": project.objective,
        "citation_format": project.citation_format,
        "status": project.status,
        "progress": project.progress,
        "plan": project.plan or {},
        "comparison": project.comparison or {},
        "sources_status": project.sources_status or {},
        "errors": project.errors or [],
        "error": project.error,
        "created_at": iso(project.created_at),
        "updated_at": iso(project.updated_at),
    }
    if counts is not None:
        data["counts"] = counts
    return data


def paper_out(paper: models.Paper, include_analysis: bool = False) -> dict[str, Any]:
    data = {
        "id": paper.id,
        "project_id": paper.project_id,
        "monitor_id": paper.monitor_id,
        "title": paper.title,
        "authors": paper.authors or [],
        "abstract": paper.abstract or "",
        "year": paper.year,
        "source": paper.source,
        "external_id": paper.external_id,
        "doi": paper.doi,
        "url": paper.url,
        "pdf_url": paper.pdf_url,
        "has_pdf": bool(paper.pdf_url or paper.pdf_path),
        "venue": paper.venue,
        "citation_count": paper.citation_count or 0,
        "relevance_score": round(float(paper.relevance_score or 0.0), 4),
        "is_saved": bool(paper.is_saved),
        "is_analyzed": bool(paper.is_analyzed),
        "created_at": iso(paper.created_at),
    }
    return data


def analysis_out(analysis: models.PaperAnalysis) -> dict[str, Any]:
    return {
        "id": analysis.id,
        "paper_id": analysis.paper_id,
        "objective": analysis.objective,
        "problem_statement": analysis.problem_statement,
        "methodology": analysis.methodology,
        "technologies": analysis.technologies or [],
        "dataset": analysis.dataset,
        "results": analysis.results,
        "limitations": analysis.limitations or [],
        "future_scope": analysis.future_scope,
        "summary": analysis.summary,
        "key_contributions": analysis.key_contributions or [],
        "evidence_scope": analysis.evidence_scope,
        "analysis_method": analysis.analysis_method,
        "model": analysis.model,
        "chunks_used": analysis.chunks_used,
        "created_at": iso(analysis.created_at),
        "updated_at": iso(analysis.updated_at),
    }


def task_out(task: models.AgentTask) -> dict[str, Any]:
    return {
        "id": task.id,
        "project_id": task.project_id,
        "agent_name": task.agent_name,
        "status": task.status,
        "progress": task.progress,
        "message": task.message,
        "output": task.output or {},
        "error": task.error,
        "sequence": task.sequence,
        "started_at": iso(task.started_at),
        "finished_at": iso(task.finished_at),
    }


def gap_out(gap: models.ResearchGap) -> dict[str, Any]:
    return {
        "id": gap.id,
        "project_id": gap.project_id,
        "title": gap.title,
        "description": gap.description,
        "evidence": gap.evidence or [],
        "supporting_limitations": gap.supporting_limitations or [],
        "suggested_direction": gap.suggested_direction,
        "confidence": gap.confidence,
        "created_at": iso(gap.created_at),
    }


def note_out(note: models.ResearchNote) -> dict[str, Any]:
    return {
        "id": note.id,
        "project_id": note.project_id,
        "paper_id": note.paper_id,
        "title": note.title,
        "content": note.content,
        "tags": note.tags or [],
        "created_at": iso(note.created_at),
        "updated_at": iso(note.updated_at),
    }


def deadline_out(deadline: models.Deadline, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.utcnow()
    seconds = (deadline.due_at - now).total_seconds()
    return {
        "id": deadline.id,
        "project_id": deadline.project_id,
        "title": deadline.title,
        "description": deadline.description,
        "due_at": iso(deadline.due_at),
        "reminder_minutes": deadline.reminder_minutes,
        "status": deadline.status,
        "notified_at": iso(deadline.notified_at),
        "created_at": iso(deadline.created_at),
        "is_overdue": seconds < 0 and deadline.status == "active",
        "is_upcoming": 0 <= seconds <= 7 * 86400,
    }


def notification_out(notification: models.Notification) -> dict[str, Any]:
    return {
        "id": notification.id,
        "type": notification.type,
        "title": notification.title,
        "message": notification.message,
        "link": notification.link,
        "is_read": bool(notification.is_read),
        "created_at": iso(notification.created_at),
    }


def monitor_out(monitor: models.ResearchMonitor) -> dict[str, Any]:
    return {
        "id": monitor.id,
        "topic": monitor.topic,
        "keywords": monitor.keywords or [],
        "domain": monitor.domain,
        "year_from": monitor.year_from,
        "year_to": monitor.year_to,
        "active": bool(monitor.active),
        "interval_minutes": monitor.interval_minutes,
        "last_checked_at": iso(monitor.last_checked_at),
        "created_at": iso(monitor.created_at),
    }


def report_out(report: models.Report, include_content: bool = False) -> dict[str, Any]:
    data = {
        "id": report.id,
        "project_id": report.project_id,
        "title": report.title,
        "summary": report.summary,
        "citations_count": report.citations_count,
        "has_pdf": bool(report.pdf_path),
        "has_docx": bool(report.docx_path),
        "downloads": {
            "pdf": f"/api/reports/{report.id}/download?format=pdf" if report.pdf_path else None,
            "docx": f"/api/reports/{report.id}/download?format=docx" if report.docx_path else None,
        },
        "created_at": iso(report.created_at),
    }
    if include_content:
        data["content_markdown"] = report.content_markdown
    return data


def citation_out(citation: models.Citation) -> dict[str, Any]:
    return {
        "id": citation.id,
        "paper_id": citation.paper_id,
        "project_id": citation.project_id,
        "format": citation.format,
        "text": citation.text,
        "created_at": iso(citation.created_at),
    }


def chat_session_out(session: models.ChatSession, message_count: int = 0, last_message: str = "") -> dict[str, Any]:
    return {
        "id": session.id,
        "project_id": session.project_id,
        "title": session.title,
        "paper_ids": session.paper_ids or [],
        "language": session.language,
        "message_count": message_count,
        "last_message": last_message,
        "created_at": iso(session.created_at),
        "updated_at": iso(session.updated_at),
    }


def chat_message_out(message: models.ChatMessage) -> dict[str, Any]:
    return {
        "id": message.id,
        "session_id": message.session_id,
        "role": message.role,
        "content": message.content,
        "citations": message.citations or [],
        "grounded": bool(message.grounded),
        "refused": bool(message.refused),
        "mode": message.mode,
        "created_at": iso(message.created_at),
    }


def review_out(review: models.LiteratureReview, include_content: bool = False) -> dict[str, Any]:
    data = {
        "id": review.id,
        "project_id": review.project_id,
        "title": review.title,
        "focus": review.focus,
        "summary": review.summary,
        "themes": review.themes or [],
        "citations_count": review.citations_count,
        "generated_by": review.generated_by,
        "has_pdf": bool(review.pdf_path),
        "has_docx": bool(review.docx_path),
        "created_at": iso(review.created_at),
    }
    if include_content:
        data["content_markdown"] = review.content_markdown
    return data


def presentation_out(presentation: models.Presentation, include_outline: bool = False) -> dict[str, Any]:
    data = {
        "id": presentation.id,
        "project_id": presentation.project_id,
        "title": presentation.title,
        "theme": presentation.theme,
        "slide_count": presentation.slide_count,
        "generated_by": presentation.generated_by,
        "has_pptx": bool(presentation.pptx_path),
        "created_at": iso(presentation.created_at),
    }
    if include_outline:
        data["outline"] = presentation.outline or []
    return data


def similarity_out(report: models.SimilarityReport, include_matches: bool = True) -> dict[str, Any]:
    data = {
        "id": report.id,
        "project_id": report.project_id,
        "source_name": report.source_name,
        "source_chars": report.source_chars,
        "score": round(float(report.score or 0.0), 2),
        "method": report.method,
        "disclaimer": report.disclaimer,
        "created_at": iso(report.created_at),
    }
    if include_matches:
        data["matches"] = report.matches or []
    return data


def diagram_out(diagram: models.MethodologyDiagram, include_steps: bool = False) -> dict[str, Any]:
    data = {
        "id": diagram.id,
        "project_id": diagram.project_id,
        "paper_id": diagram.paper_id,
        "title": diagram.title,
        "step_count": len(diagram.steps or []),
        "generated_by": diagram.generated_by,
        "has_svg": bool(diagram.svg_path),
        "has_png": bool(diagram.png_path),
        "created_at": iso(diagram.created_at),
    }
    if include_steps:
        data["steps"] = diagram.steps or []
    return data


def experiment_out(plan: models.ExperimentPlan, include_details: bool = True) -> dict[str, Any]:
    data = {
        "id": plan.id,
        "project_id": plan.project_id,
        "gap_id": plan.gap_id,
        "title": plan.title,
        "hypothesis": plan.hypothesis,
        "objective": plan.objective,
        "variables": plan.variables or {},
        "datasets": plan.datasets or [],
        "baselines": plan.baselines or [],
        "metrics": plan.metrics or [],
        "procedure": plan.procedure or [],
        "risks": plan.risks or [],
        "timeline": plan.timeline or [],
        "sample_size_note": plan.sample_size_note,
        "constraints": plan.constraints,
        "generated_by": plan.generated_by,
        "status": plan.status,
        "notes": plan.notes,
        "suggestion_label": "AI-generated experiment suggestion — not a validated protocol",
        "disclaimer": (
            "This plan is a planning aid generated from stored papers and gaps, not a validated protocol. "
            "Review feasibility, ethics, sample size and statistical power with your supervisor or "
            "institutional review board before use."
        ),
        "created_at": iso(plan.created_at),
        "updated_at": iso(plan.updated_at),
    }
    if not include_details:
        data.pop("procedure", None)
        data.pop("risks", None)
        data.pop("timeline", None)
    return data


def team_out(team: models.Team, role: str, member_count: int = 0, project_count: int = 0) -> dict[str, Any]:
    return {
        "id": team.id,
        "name": team.name,
        "description": team.description,
        "owner_id": team.owner_id,
        "role": role,
        "member_count": member_count,
        "project_count": project_count,
        "created_at": iso(team.created_at),
    }


def comment_out(comment: models.Comment, author: models.User | None = None) -> dict[str, Any]:
    return {
        "id": comment.id,
        "team_id": comment.team_id,
        "project_id": comment.project_id,
        "paper_id": comment.paper_id,
        "report_id": comment.report_id,
        "body": comment.body,
        "author": {
            "id": author.id,
            "full_name": author.full_name,
            "email": author.email,
        }
        if author
        else None,
        "created_at": iso(comment.created_at),
    }


def agent_event_out(event: models.AgentEvent) -> dict[str, Any]:
    return {
        "id": event.id,
        "project_id": event.project_id,
        "task_id": event.task_id,
        "agent_name": event.agent_name,
        "level": event.level,
        "message": event.message,
        "payload": event.payload or {},
        "created_at": iso(event.created_at),
    }
