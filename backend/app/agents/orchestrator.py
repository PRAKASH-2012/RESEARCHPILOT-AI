"""LangGraph orchestrator for the ResearchPilot multi-agent workflow.

The graph is real: nodes execute specialized agents, a conditional edge skips
analysis when discovery returns no papers, and every step is persisted in
``agent_tasks``. A sequential fallback with identical nodes is used only if
LangGraph is unavailable in the environment.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any, TypedDict

from app.agents.analyzer_agent import AnalyzerAgent
from app.agents.comparison_agent import ComparisonAgent
from app.agents.discovery_agent import DiscoveryAgent
from app.agents.gap_agent import GapAgent
from app.agents.planner_agent import PlannerAgent
from app.agents.report_agent import ReportAgent
from app.agents.task_tracker import begin_task, complete_task, fail_task, update_task
from app.database.connection import SessionLocal
from app.database.models import AgentTask, Paper, ResearchGap, ResearchProject
from app.services.ai_service import GeminiService
from app.services.notification_service import notify

logger = logging.getLogger(__name__)


class ResearchState(TypedDict, total=False):
    project_id: str
    user_id: str
    topic: str
    domain: str
    keywords: list[str]
    year_from: int
    year_to: int
    target_papers: int
    objective: str
    citation_format: str
    plan: dict
    papers: list[dict]
    analyses: list[dict]
    comparison: dict
    gaps: list[dict]
    report_id: str
    sources_status: dict
    errors: list[str]
    task_message: str
    task_output: dict


class Orchestrator:
    def __init__(self, ai: GeminiService | None = None):
        self.ai = ai or GeminiService()
        self.planner = PlannerAgent(self.ai)
        self.discovery = DiscoveryAgent(self.ai)
        self.analyzer = AnalyzerAgent(self.ai)
        self.comparison = ComparisonAgent(self.ai)
        self.gap = GapAgent(self.ai)
        self.report = ReportAgent(self.ai)
        self.graph = self._build_graph()

    # ------------------------------------------------------------------
    # Graph
    # ------------------------------------------------------------------
    def _node(self, agent_name: str, runner):
        async def wrapped(state: ResearchState) -> dict:
            db = SessionLocal()
            try:
                project = db.query(ResearchProject).filter(ResearchProject.id == state["project_id"]).first()
                if project is None:
                    raise RuntimeError("Research project no longer exists.")
                begin_task(db, project, agent_name, f"{agent_name} started.")
                project_id = project.id
            finally:
                db.close()

            attempts = 1 if agent_name == "Report Generation" else 2
            for attempt in range(1, attempts + 1):
                try:
                    updates = await runner(state)
                    updates = dict(updates or {})
                    message = updates.pop("task_message", f"{agent_name} completed.")
                    output = updates.pop("task_output", {})
                    db = SessionLocal()
                    try:
                        project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
                        if project is None:
                            raise RuntimeError("Research project no longer exists.")
                        complete_task(db, project, agent_name, message, output)
                    finally:
                        db.close()
                    return updates
                except Exception as exc:
                    logger.exception("%s failed on attempt %s/%s", agent_name, attempt, attempts)
                    if attempt < attempts:
                        db = SessionLocal()
                        try:
                            project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
                            if project:
                                update_task(
                                    db,
                                    project,
                                    agent_name,
                                    message=f"Transient failure; retrying ({attempt}/{attempts - 1})…",
                                )
                        finally:
                            db.close()
                        await asyncio.sleep(2)
                        continue
                    db = SessionLocal()
                    try:
                        project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
                        if project:
                            fail_task(
                                db,
                                project,
                                agent_name,
                                f"{agent_name} failed: {exc}",
                                error=f"{exc.__class__.__name__}: {exc}",
                            )
                    finally:
                        db.close()
                    raise

        return wrapped

    def _route_after_discovery(self, state: ResearchState) -> str:
        return "analyzer" if state.get("papers") else "report"

    def _build_graph(self):
        try:
            from langgraph.graph import END, StateGraph

            builder = StateGraph(ResearchState)
            builder.add_node("planner", self._node("Research Planner", self.planner.run))
            builder.add_node("discovery", self._node("Paper Discovery", self.discovery.run))
            builder.add_node("analyzer", self._node("Research Analyzer", self.analyzer.run))
            # Node IDs must not collide with state keys (``comparison``/``gaps``).
            builder.add_node("comparison_step", self._node("Comparison", self.comparison.run))
            builder.add_node("gap_step", self._node("Research Gap", self.gap.run))
            builder.add_node("report", self._node("Report Generation", self.report.run))
            builder.set_entry_point("planner")
            builder.add_edge("planner", "discovery")
            builder.add_conditional_edges(
                "discovery",
                self._route_after_discovery,
                {"analyzer": "analyzer", "report": "report"},
            )
            builder.add_edge("analyzer", "comparison_step")
            builder.add_edge("comparison_step", "gap_step")
            builder.add_edge("gap_step", "report")
            builder.add_edge("report", END)
            graph = builder.compile()
            logger.info("LangGraph research workflow compiled successfully.")
            return graph
        except Exception:
            logger.exception("LangGraph workflow could not be compiled; using the sequential fallback executor.")
            return None

    async def _run_sequential(self, state: ResearchState) -> ResearchState:
        state.update(await self._node("Research Planner", self.planner.run)(state))
        state.update(await self._node("Paper Discovery", self.discovery.run)(state))
        if state.get("papers"):
            state.update(await self._node("Research Analyzer", self.analyzer.run)(state))
            state.update(await self._node("Comparison", self.comparison.run)(state))
            state.update(await self._node("Research Gap", self.gap.run)(state))
        state.update(await self._node("Report Generation", self.report.run)(state))
        return state

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------
    async def run(self, project_id: str) -> None:
        db = SessionLocal()
        try:
            project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
            if project is None:
                logger.error("Cannot run research: project %s not found", project_id)
                return
            begin_task(db, project, "Orchestrator", "Orchestrator started the multi-agent workflow.")
            state: ResearchState = {
                "project_id": project.id,
                "user_id": project.user_id,
                "topic": project.topic,
                "domain": project.domain,
                "keywords": list(project.keywords or []),
                "year_from": project.year_from,
                "year_to": project.year_to,
                "target_papers": project.target_papers,
                "objective": project.objective,
                "citation_format": project.citation_format,
                "plan": {},
                "papers": [],
                "analyses": [],
                "comparison": {},
                "gaps": [],
                "errors": list(project.errors or []),
            }
        finally:
            db.close()

        try:
            if self.graph is not None:
                result: ResearchState = await self.graph.ainvoke(state)
            else:
                result = await self._run_sequential(state)

            db = SessionLocal()
            try:
                project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
                if project is None:
                    return
                queued = (
                    db.query(AgentTask)
                    .filter(AgentTask.project_id == project_id, AgentTask.status.in_(["queued", "running"]))
                    .all()
                )
                for task in queued:
                    if task.agent_name != "Orchestrator":
                        task.status = "skipped"
                        task.message = (
                            "Skipped because discovery returned no papers."
                            if not result.get("papers")
                            else "Skipped: workflow completed without this step."
                        )
                        task.finished_at = task.finished_at or __import__("datetime").datetime.utcnow()
                project.status = "completed"
                project.progress = 100
                project.error = None
                db.commit()

                paper_count = db.query(Paper).filter(Paper.project_id == project_id).count()
                analysis_count = db.query(Paper).filter(Paper.project_id == project_id, Paper.is_analyzed.is_(True)).count()
                gap_count = db.query(ResearchGap).filter(ResearchGap.project_id == project_id).count()
                complete_task(
                    db,
                    project,
                    "Orchestrator",
                    f"Workflow complete: {paper_count} papers, {analysis_count} analyzed, {gap_count} gaps, report ready.",
                    {
                        "papers": paper_count,
                        "analyzed": analysis_count,
                        "gaps": gap_count,
                        "report_id": result.get("report_id"),
                    },
                )
                notify(
                    db,
                    project.user_id,
                    "Research complete",
                    f"“{project.title}” finished with {paper_count} papers, {analysis_count} analyzed and "
                    f"{gap_count} evidence-linked gaps.",
                    notification_type="project",
                    link=f"/workspace?project={project.id}",
                )
            finally:
                db.close()
            logger.info("Research workflow completed for project %s", project_id)
        except Exception as exc:
            logger.exception("Research workflow failed for project %s", project_id)
            db = SessionLocal()
            try:
                project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
                if project is not None:
                    project.status = "failed"
                    project.error = f"{exc.__class__.__name__}: {exc}"
                    project.errors = list(project.errors or []) + [project.error]
                    task = (
                        db.query(AgentTask)
                        .filter(AgentTask.project_id == project_id, AgentTask.agent_name == "Orchestrator")
                        .first()
                    )
                    if task is not None and task.status not in {"failed", "completed"}:
                        task.status = "failed"
                        task.message = "The workflow stopped after an unrecoverable error."
                        task.error = project.error
                        task.finished_at = __import__("datetime").datetime.utcnow()
                    db.commit()
                    notify(
                        db,
                        project.user_id,
                        "Research run failed",
                        f"“{project.title}” stopped: {exc}. You can retry by starting a new run.",
                        notification_type="error",
                        link=f"/workspace?project={project.id}",
                    )
            finally:
                db.close()


_orchestrator: Orchestrator | None = None
_active_runs: dict[str, asyncio.Task] = {}


def get_orchestrator() -> Orchestrator:
    global _orchestrator
    if _orchestrator is None:
        _orchestrator = Orchestrator()
    return _orchestrator


def launch_research(project_id: str) -> bool:
    """Schedule a research workflow on the running event loop."""
    existing = _active_runs.get(project_id)
    if existing is not None and not existing.done():
        logger.info("Research project %s is already running", project_id)
        return False
    task = asyncio.create_task(get_orchestrator().run(project_id))
    _active_runs[project_id] = task

    def _cleanup(finished: asyncio.Task) -> None:
        _active_runs.pop(project_id, None)
        if finished.cancelled():
            logger.warning("Research task %s was cancelled", project_id)
        elif finished.exception():
            logger.error("Research task %s raised: %s", project_id, finished.exception())

    task.add_done_callback(_cleanup)
    return True


def active_run_count() -> int:
    return sum(1 for task in _active_runs.values() if not task.done())
