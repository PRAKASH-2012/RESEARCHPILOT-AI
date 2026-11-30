import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Radio,
  RefreshCw,
  Workflow,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDateTime, timeAgo, truncate } from "../utils/format";

const LEVEL_TONES = { info: "blue", success: "green", warning: "amber", error: "red" };

export default function LiveMonitoring() {
  useDocumentTitle("Live Agent Monitoring");
  const [overview, setOverview] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await api.get("/monitoring/overview");
      setOverview(data);
      setLastUpdated(new Date());
      setSelectedId((current) => {
        if (current && data.runs?.some((run) => run.id === current)) return current;
        return data.runs?.[0]?.id || "";
      });
      setError("");
    } catch (err) {
      if (!silent) setError(getApiError(err, "Could not load agent telemetry."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (projectId, silent = false) => {
    if (!projectId) {
      setDetail(null);
      return;
    }
    if (!silent) setDetailLoading(true);
    try {
      const { data } = await api.get(`/monitoring/runs/${projectId}`);
      setDetail(data);
      setError("");
    } catch (err) {
      if (!silent) setError(getApiError(err, "Could not load this run."));
    } finally {
      if (!silent) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadOverview(true);
        if (selectedId) loadDetail(selectedId, true);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadOverview, loadDetail, selectedId]);

  const runs = overview?.runs || [];
  const run = detail?.run || runs.find((item) => item.id === selectedId);
  const tasks = detail?.tasks || [];
  const events = detail?.events || overview?.events || [];

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · live telemetry"
        title="Live Agent Monitoring"
        subtitle="Watch LangGraph research runs, per-agent tasks and persisted events. Telemetry refreshes every five seconds while this tab is visible."
        actions={
          <button type="button" onClick={() => loadOverview()} className="btn-ghost" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={error} onRetry={() => loadOverview()} className="mb-4" />

      {loading && !overview ? (
        <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
      ) : !runs.length ? (
        <EmptyState
          icon={Workflow}
          title="No agent runs yet"
          description="Start a research project to see planner, discovery, analysis, gap and reporting agents working in sequence."
          action={<Link to="/workspace?new=1" className="btn-gold">Start research</Link>}
        />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Active runs" value={overview?.active_runs ?? 0} hint="Process-wide orchestrator count" accent />
            <MiniStat label="Visible runs" value={runs.length} hint="Your latest projects" />
            <MiniStat label="Running tasks" value={runs.reduce((sum, item) => sum + (item.task_counts?.running || 0), 0)} hint="Across visible runs" />
            <MiniStat label="Server time" value={overview?.server_time ? new Date(overview.server_time).toLocaleTimeString() : "—"} hint={lastUpdated ? `UI sync ${lastUpdated.toLocaleTimeString()}` : "Waiting for sync"} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <Panel eyebrow="Runs" title="Research projects" actions={<span className="chip">{runs.length}</span>} bodyClassName="p-2">
              <div className="max-h-[640px] overflow-y-auto">
                {runs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "w-full rounded-lg px-3 py-3 text-left transition",
                      selectedId === item.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={cn("min-w-0 flex-1 text-[11.5px] font-medium leading-5", selectedId === item.id ? "text-gold-200" : "text-white/65")}>
                        {truncate(item.title, 72)}
                      </span>
                      <StatusBadge status={item.status} />
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                        <div className="h-full rounded-full bg-gradient-to-r from-gold-600 to-gold-300" style={{ width: `${Math.min(100, item.progress || 0)}%` }} />
                      </div>
                      <span className="text-[9px] text-white/30">{item.progress || 0}%</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] uppercase tracking-wider text-white/25">
                      <span>{item.paper_count} papers</span>
                      <span>{item.analysis_count} analyses</span>
                      <span>{item.task_counts?.completed || 0}/{item.task_counts?.total || 0} tasks</span>
                    </div>
                    {item.last_event ? (
                      <p className="mt-1 truncate text-[9.5px] text-white/25">{truncate(item.last_event.message, 72)}</p>
                    ) : null}
                  </button>
                ))}
              </div>
            </Panel>

            <div className="space-y-4">
              {run ? (
                <>
                  <Panel
                    eyebrow="Selected run"
                    title={run.title}
                    actions={<StatusBadge status={run.status} />}
                  >
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <MiniStat label="Progress" value={`${run.progress || 0}%`} hint="Orchestrator reported" accent />
                      <MiniStat label="Papers" value={run.paper_count} hint="Discovered / uploaded" />
                      <MiniStat label="Analyses" value={run.analysis_count} hint="Structured records" />
                      <MiniStat label="Tasks" value={`${run.task_counts?.completed || 0}/${run.task_counts?.total || 0}`} hint={`${run.task_counts?.failed || 0} failed`} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] text-white/30">
                      <span className="inline-flex items-center gap-1"><Clock size={11} /> Created {formatDateTime(run.created_at)}</span>
                      <span className="inline-flex items-center gap-1"><Radio size={11} className={run.is_running ? "animate-pulse text-emerald-400" : "text-white/25"} /> {run.is_running ? "Live" : "Idle"}</span>
                      <span className="inline-flex items-center gap-1"><Activity size={11} /> Updated {timeAgo(run.updated_at)}</span>
                    </div>
                  </Panel>

                  <Panel eyebrow="Task timeline" title="Agent execution" actions={<span className="chip">{tasks.length} tasks</span>} bodyClassName="p-4">
                    {detailLoading && !tasks.length ? (
                      <div className="flex justify-center py-8"><Spinner /></div>
                    ) : tasks.length ? (
                      <div className="space-y-2">
                        {tasks.map((task, index) => (
                          <div key={task.id} className="flex gap-3">
                            <div className="flex flex-col items-center">
                              <span className={cn(
                                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                                task.status === "completed" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" :
                                task.status === "running" ? "border-gold-500/35 bg-gold-500/10 text-gold-300" :
                                task.status === "failed" ? "border-red-500/30 bg-red-500/10 text-red-300" :
                                "border-white/10 bg-white/[0.03] text-white/35",
                              )}>
                                {task.status === "completed" ? <CheckCircle2 size={13} /> : task.status === "failed" ? <AlertTriangle size={13} /> : index + 1}
                              </span>
                              {index < tasks.length - 1 ? <span className="my-1 w-px flex-1 bg-white/[0.07]" /> : null}
                            </div>
                            <div className="min-w-0 flex-1 pb-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11.5px] font-semibold text-white/70">{task.agent_name}</span>
                                <StatusBadge status={task.status} />
                                <span className="text-[9px] text-white/25">{task.progress || 0}%</span>
                              </div>
                              {task.message ? <p className="mt-1 text-[10.5px] leading-5 text-white/40">{task.message}</p> : null}
                              {task.error ? <p className="mt-1 rounded border border-red-500/20 bg-red-500/[0.06] px-2 py-1 text-[10px] leading-4 text-red-200/75">{task.error}</p> : null}
                              <div className="mt-1 flex flex-wrap gap-2 text-[9px] uppercase tracking-wider text-white/20">
                                {task.started_at ? <span>started {timeAgo(task.started_at)}</span> : null}
                                {task.finished_at ? <span>finished {timeAgo(task.finished_at)}</span> : null}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="py-4 text-center text-[11px] text-white/30">No agent tasks were recorded for this run.</p>
                    )}
                  </Panel>

                  <Panel eyebrow="Event log" title="Latest telemetry" actions={<span className="chip">{events.length}</span>} bodyClassName="p-0">
                    <div className="max-h-[360px] overflow-y-auto">
                      {events.length ? (
                        events.map((event) => (
                          <div key={event.id} className="flex gap-3 border-b border-white/[0.04] px-4 py-2.5 last:border-0">
                            <Cpu size={13} className="mt-0.5 shrink-0 text-white/25" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/45">{event.agent_name}</span>
                                <Tag tone={LEVEL_TONES[event.level] || "slate"}>{event.level}</Tag>
                                <span className="text-[9px] text-white/20">{timeAgo(event.created_at)}</span>
                              </div>
                              <p className="mt-0.5 text-[10.5px] leading-5 text-white/40">{event.message}</p>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="px-4 py-8 text-center text-[11px] text-white/30">No events recorded yet.</p>
                      )}
                    </div>
                  </Panel>
                </>
              ) : (
                <div className="glass flex min-h-[360px] items-center justify-center"><Spinner /></div>
              )}
            </div>
          </div>

          <Notice tone="info" className="mt-4" title="Telemetry scope">
            Events are persisted by the orchestrator and task tracker. A run marked complete may still have background scheduler activity elsewhere; this page reports the stored project state, not a live process inspector.
          </Notice>
        </>
      )}
    </div>
  );
}
