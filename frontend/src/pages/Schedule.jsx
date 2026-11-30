import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import ProjectSelector from "../components/ProjectSelector";
import { Spinner } from "../components/LoadingAnimation";
import {
  cn,
  countdown,
  formatDateTime,
  pluralize,
  timeAgo,
  toLocalInputValue,
} from "../utils/format";

const REMINDER_OPTIONS = [
  { value: 0, label: "At due time" },
  { value: 60, label: "1 hour before" },
  { value: 360, label: "6 hours before" },
  { value: 1440, label: "1 day before" },
  { value: 2880, label: "2 days before" },
  { value: 10080, label: "1 week before" },
];

const INTERVAL_OPTIONS = [
  { value: 15, label: "Every 15 minutes" },
  { value: 60, label: "Every hour" },
  { value: 180, label: "Every 3 hours" },
  { value: 720, label: "Every 12 hours" },
  { value: 1440, label: "Every day" },
  { value: 10080, label: "Every week" },
];

function DeadlineModal({ open, onClose, projects, deadline, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    title: "",
    description: "",
    due_at: toLocalInputValue(new Date(Date.now() + 7 * 86400000)),
    reminder_minutes: 1440,
    project_id: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    if (deadline) {
      setForm({
        title: deadline.title,
        description: deadline.description || "",
        due_at: toLocalInputValue(deadline.due_at),
        reminder_minutes: deadline.reminder_minutes ?? 1440,
        project_id: deadline.project_id || "",
      });
    } else {
      setForm({
        title: "",
        description: "",
        due_at: toLocalInputValue(new Date(Date.now() + 7 * 86400000)),
        reminder_minutes: 1440,
        project_id: "",
      });
    }
  }, [open, deadline]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        due_at: new Date(form.due_at).toISOString(),
        reminder_minutes: Number(form.reminder_minutes),
        project_id: form.project_id || null,
      };
      if (deadline) {
        const { data } = await api.put(`/deadlines/${deadline.id}`, payload);
        toast.success("Deadline updated");
        onSaved(data, true);
      } else {
        const { data } = await api.post("/deadlines", payload);
        toast.success("Deadline created", "An in-app reminder has been scheduled.");
        onSaved(data, false);
      }
      onClose();
    } catch (err) {
      setError(getApiError(err, "Could not save this deadline."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={deadline ? "Edit deadline" : "Add a research deadline"}
      description="Reminders are in-app notifications and fire only while the FastAPI backend is running."
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="deadline-form" className="btn-gold" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <CalendarClock size={15} />}
            {busy ? "Saving…" : deadline ? "Save changes" : "Add deadline"}
          </button>
        </>
      }
    >
      <form id="deadline-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="deadline-title">Title *</label>
          <input
            id="deadline-title"
            className="input"
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="e.g. Submit systematic review draft"
            minLength={2}
            maxLength={300}
            required
            autoFocus
          />
        </div>
        <div>
          <label className="label" htmlFor="deadline-description">Description</label>
          <textarea
            id="deadline-description"
            className="textarea min-h-[80px]"
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="What needs to be done?"
            maxLength={2000}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="deadline-due">Due date & time (local)</label>
            <input
              id="deadline-due"
              type="datetime-local"
              className="input"
              value={form.due_at}
              onChange={(event) => setForm({ ...form, due_at: event.target.value })}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="deadline-reminder">Reminder</label>
            <select
              id="deadline-reminder"
              className="select"
              value={form.reminder_minutes}
              onChange={(event) => setForm({ ...form, reminder_minutes: event.target.value })}
            >
              {REMINDER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>
        <ProjectSelector
          projects={projects}
          value={form.project_id}
          onChange={(value) => setForm({ ...form, project_id: value })}
          label="Related project (optional)"
        />
        {error ? <ErrorBanner message={error} /> : null}
      </form>
    </Modal>
  );
}

function MonitorModal({ open, onClose, monitor, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    topic: "",
    keywords: "",
    domain: "General",
    year_from: new Date().getFullYear() - 2,
    year_to: new Date().getFullYear(),
    interval_minutes: 60,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm({
      topic: monitor?.topic || "",
      keywords: (monitor?.keywords || []).join(", "),
      domain: monitor?.domain || "General",
      year_from: monitor?.year_from || new Date().getFullYear() - 2,
      year_to: monitor?.year_to || new Date().getFullYear(),
      interval_minutes: monitor?.interval_minutes || 60,
    });
  }, [open, monitor]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/monitors", {
        topic: form.topic.trim(),
        keywords: form.keywords,
        domain: form.domain.trim() || "General",
        year_from: Number(form.year_from),
        year_to: Number(form.year_to),
        interval_minutes: Number(form.interval_minutes),
      });
      toast.success("Monitor created", "Run a check now or wait for the background scanner.");
      onSaved(data);
      onClose();
    } catch (err) {
      setError(getApiError(err, "Could not create the monitor."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Monitor a research topic"
      description="The backend periodically searches arXiv, Semantic Scholar and Crossref, then stores genuinely new papers in your library."
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="monitor-form" className="btn-gold" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <BellRing size={15} />}
            {busy ? "Creating…" : "Create monitor"}
          </button>
        </>
      }
    >
      <form id="monitor-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="monitor-topic">Topic *</label>
          <input
            id="monitor-topic"
            className="input"
            value={form.topic}
            onChange={(event) => setForm({ ...form, topic: event.target.value })}
            placeholder="e.g. Graph neural networks for drug discovery"
            minLength={3}
            maxLength={400}
            required
            autoFocus
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="monitor-keywords">Keywords</label>
            <input
              id="monitor-keywords"
              className="input"
              value={form.keywords}
              onChange={(event) => setForm({ ...form, keywords: event.target.value })}
              placeholder="GNN, molecular, ADMET"
            />
          </div>
          <div>
            <label className="label" htmlFor="monitor-domain">Domain</label>
            <input
              id="monitor-domain"
              className="input"
              value={form.domain}
              onChange={(event) => setForm({ ...form, domain: event.target.value })}
              placeholder="General"
              maxLength={120}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="monitor-from">From year</label>
            <input
              id="monitor-from"
              type="number"
              className="input"
              value={form.year_from}
              onChange={(event) => setForm({ ...form, year_from: event.target.value })}
              min={1900}
              max={2100}
            />
          </div>
          <div>
            <label className="label" htmlFor="monitor-to">To year</label>
            <input
              id="monitor-to"
              type="number"
              className="input"
              value={form.year_to}
              onChange={(event) => setForm({ ...form, year_to: event.target.value })}
              min={1900}
              max={2100}
            />
          </div>
          <div>
            <label className="label" htmlFor="monitor-interval">Check interval</label>
            <select
              id="monitor-interval"
              className="select"
              value={form.interval_minutes}
              onChange={(event) => setForm({ ...form, interval_minutes: event.target.value })}
            >
              {INTERVAL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>
        {error ? <ErrorBanner message={error} /> : null}
        <p className="text-[10px] leading-5 text-white/25">
          The scheduler scans every 15 minutes but respects each monitor's interval (minimum 15 minutes). Checks only
          run while the backend process is alive.
        </p>
      </form>
    </Modal>
  );
}

export default function Schedule() {
  useDocumentTitle("Schedule");
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState("deadlines");
  const [projects, setProjects] = useState([]);
  const [deadlines, setDeadlines] = useState([]);
  const [deadlineStats, setDeadlineStats] = useState({ upcoming: 0, overdue: 0 });
  const [monitors, setMonitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deadlineModal, setDeadlineModal] = useState({ open: false, deadline: null });
  const [monitorModal, setMonitorModal] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [{ data: deadlinesData }, { data: monitorsData }, { data: projectsData }] = await Promise.all([
        api.get("/deadlines"),
        api.get("/monitors"),
        api.get("/research", { params: { limit: 100 } }),
      ]);
      setDeadlines(deadlinesData.items || []);
      setDeadlineStats({ upcoming: deadlinesData.upcoming || 0, overdue: deadlinesData.overdue || 0 });
      setMonitors(monitorsData.items || []);
      setProjects(projectsData.items || []);
    } catch (err) {
      setError(getApiError(err, "Could not load your schedule."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      api
        .get("/monitors")
        .then(({ data }) => setMonitors(data.items || []))
        .catch(() => {});
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const activeDeadlines = useMemo(
    () => deadlines.filter((item) => item.status === "active"),
    [deadlines],
  );
  const completedDeadlines = useMemo(
    () => deadlines.filter((item) => item.status === "completed"),
    [deadlines],
  );

  const toggleDeadline = async (deadline) => {
    setBusyId(deadline.id);
    try {
      const { data } = await api.put(`/deadlines/${deadline.id}`, {
        status: deadline.status === "completed" ? "active" : "completed",
      });
      setDeadlines((current) => current.map((item) => (item.id === data.id ? data : item)));
      setDeadlineStats((current) => ({
        ...current,
        upcoming: data.status === "completed" ? Math.max(0, current.upcoming - 1) : current.upcoming,
      }));
      toast.success(data.status === "completed" ? "Deadline completed" : "Deadline reopened");
    } catch (err) {
      toast.error("Could not update deadline", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const toggleMonitor = async (monitor) => {
    setBusyId(monitor.id);
    try {
      const { data } = await api.put(`/monitors/${monitor.id}`, { active: !monitor.active });
      setMonitors((current) => current.map((item) => (item.id === data.id ? data : item)));
      toast.success(data.active ? "Monitor resumed" : "Monitor paused");
    } catch (err) {
      toast.error("Could not update monitor", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const checkMonitor = async (monitor) => {
    setBusyId(monitor.id);
    try {
      const { data } = await api.post(`/monitors/${monitor.id}/check`);
      setMonitors((current) => current.map((item) => (item.id === data.monitor.id ? data.monitor : item)));
      if (data.new_papers > 0) {
        toast.success(
          `${pluralize(data.new_papers, "new paper")} found`,
          data.papers?.map((paper) => paper.title).slice(0, 2).join(" · "),
        );
      } else {
        toast.info("No new papers", data.errors?.length ? data.errors.join(" · ") : "All retrieved records were already in your library.");
      }
    } catch (err) {
      toast.error("Monitor check failed", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const removeDeadline = async () => {
    if (!deleteTarget || deleteTarget.kind !== "deadline") return;
    setBusyId("delete");
    try {
      await api.delete(`/deadlines/${deleteTarget.item.id}`);
      setDeadlines((current) => current.filter((item) => item.id !== deleteTarget.item.id));
      toast.success("Deadline deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete deadline", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const removeMonitor = async () => {
    if (!deleteTarget || deleteTarget.kind !== "monitor") return;
    setBusyId("delete");
    try {
      await api.delete(`/monitors/${deleteTarget.item.id}`);
      setMonitors((current) => current.filter((item) => item.id !== deleteTarget.item.id));
      toast.success("Monitor deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete monitor", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const onDeadlineSaved = (deadline, isEdit) => {
    setDeadlines((current) =>
      isEdit ? current.map((item) => (item.id === deadline.id ? deadline : item)) : [deadline, ...current],
    );
    if (!isEdit) setDeadlineStats((current) => ({ ...current, upcoming: current.upcoming + 1 }));
  };

  const onMonitorSaved = (monitor) => {
    setMonitors((current) => [monitor, ...current]);
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Research operations"
        title="Schedule & Monitoring"
        subtitle="Keep deadlines visible and let the backend watch publication sources for genuinely new work."
        actions={
          <>
            <button type="button" onClick={load} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => (tab === "deadlines" ? setDeadlineModal({ open: true, deadline: null }) : setMonitorModal(true))}
              className="btn-gold"
            >
              <Plus size={15} /> {tab === "deadlines" ? "Add deadline" : "New monitor"}
            </button>
          </>
        }
      />

      <ErrorBanner message={error} onRetry={load} className="mb-4" />

      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1">
        <button
          type="button"
          onClick={() => setTab("deadlines")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition",
            tab === "deadlines" ? "bg-white/[0.08] text-white" : "text-white/35 hover:text-white/70",
          )}
        >
          <CalendarClock size={13} /> Deadlines
          <span className="rounded bg-white/[0.06] px-1.5 text-[9px] text-white/40">{activeDeadlines.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("monitors")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition",
            tab === "monitors" ? "bg-white/[0.08] text-white" : "text-white/35 hover:text-white/70",
          )}
        >
          <BellRing size={13} /> Publication monitors
          <span className="rounded bg-white/[0.06] px-1.5 text-[9px] text-white/40">{monitors.length}</span>
        </button>
      </div>

      {loading ? (
        <div className="glass flex items-center justify-center py-24">
          <Spinner size={26} />
        </div>
      ) : tab === "deadlines" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="glass p-4">
              <p className="stat-label">Active</p>
              <p className="stat-value mt-1.5 text-2xl">{activeDeadlines.length}</p>
              <p className="mt-1 text-[10px] text-white/30">{deadlineStats.overdue} overdue</p>
            </div>
            <div className="glass p-4">
              <p className="stat-label">Due within 7 days</p>
              <p className="stat-value mt-1.5 text-2xl">{deadlineStats.upcoming}</p>
              <p className="mt-1 text-[10px] text-white/30">In-app reminders enabled</p>
            </div>
            <div className="glass p-4">
              <p className="stat-label">Completed</p>
              <p className="stat-value mt-1.5 text-2xl">{completedDeadlines.length}</p>
              <p className="mt-1 text-[10px] text-white/30">Kept for your record</p>
            </div>
          </div>

          {deadlines.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No deadlines yet"
              description="Add conference submissions, review milestones or reading targets. Reminders appear in the notification panel while the backend runs."
              action={
                <button type="button" onClick={() => setDeadlineModal({ open: true, deadline: null })} className="btn-gold btn-sm">
                  <Plus size={12} /> Add deadline
                </button>
              }
            />
          ) : (
            <div className="space-y-2">
              {deadlines.map((deadline) => {
                const completed = deadline.status === "completed";
                return (
                  <article
                    key={deadline.id}
                    className={cn(
                      "glass flex flex-col gap-3 p-4 sm:flex-row sm:items-center",
                      completed && "opacity-60",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                        completed
                          ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
                          : deadline.is_overdue
                            ? "border-red-500/25 bg-red-500/10 text-red-300"
                            : "border-amber-500/20 bg-amber-500/10 text-amber-300",
                      )}
                    >
                      {completed ? <CheckCircle2 size={17} /> : <Clock size={17} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={cn("text-xs font-semibold", completed ? "text-white/50 line-through" : "text-white/85")}>
                          {deadline.title}
                        </p>
                        {completed ? <StatusBadge status="completed" /> : deadline.is_overdue ? <StatusBadge status="failed" label="Overdue" /> : null}
                        {deadline.project_id ? (
                          <Link to={`/workspace?project=${deadline.project_id}`} className="chip hover:text-gold-200">
                            Project
                          </Link>
                        ) : null}
                      </div>
                      {deadline.description ? (
                        <p className="mt-1 line-clamp-2 text-[10.5px] leading-5 text-white/35">{deadline.description}</p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] text-white/25">
                        <span>Due {formatDateTime(deadline.due_at)}</span>
                        <span>·</span>
                        <span>{countdown(deadline.due_at)}</span>
                        <span>·</span>
                        <span>Reminder {deadline.reminder_minutes === 0 ? "at due time" : `${deadline.reminder_minutes} min before`}</span>
                        {deadline.notified_at ? <span className="text-gold-400/60">· reminder sent</span> : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleDeadline(deadline)}
                        className={cn("btn-ghost btn-sm", completed && "text-emerald-300")}
                        disabled={busyId === deadline.id}
                      >
                        {busyId === deadline.id ? (
                          <Spinner size={12} />
                        ) : completed ? (
                          <RotateCcw size={12} />
                        ) : (
                          <Check size={12} />
                        )}
                        {completed ? "Reopen" : "Complete"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeadlineModal({ open: true, deadline })}
                        className="btn-ghost btn-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: "deadline", item: deadline })}
                        className="btn-subtle btn-sm text-white/25 hover:text-red-300"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-[10px] leading-5 text-white/25">
            <BellRing size={11} className="mr-1 inline text-gold-400/70" />
            Reminders are in-app notifications generated by APScheduler while the backend is running. If the backend is
            stopped, overdue reminders are delivered on the next start.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {monitors.length === 0 ? (
            <EmptyState
              icon={BellRing}
              title="No publication monitors"
              description="Subscribe to a topic and the backend will periodically check arXiv, Semantic Scholar and Crossref for new papers, deduplicating against your library."
              action={
                <button type="button" onClick={() => setMonitorModal(true)} className="btn-gold btn-sm">
                  <Plus size={12} /> Create monitor
                </button>
              }
            />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {monitors.map((monitor) => (
                <article key={monitor.id} className="glass p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="line-clamp-2 text-xs font-semibold leading-5 text-white/85">{monitor.topic}</h3>
                        <StatusBadge status={monitor.active ? "active" : "skipped"} label={monitor.active ? "Active" : "Paused"} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px] text-white/25">
                        <span>{monitor.domain}</span>
                        <span>·</span>
                        <span>{monitor.year_from}–{monitor.year_to}</span>
                        <span>·</span>
                        <span>
                          {INTERVAL_OPTIONS.find((option) => option.value === monitor.interval_minutes)?.label ||
                            `Every ${monitor.interval_minutes} min`}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleMonitor(monitor)}
                      className="icon-btn shrink-0"
                      title={monitor.active ? "Pause monitor" : "Resume monitor"}
                      disabled={busyId === monitor.id}
                    >
                      {busyId === monitor.id ? <Spinner size={14} /> : monitor.active ? <Pause size={15} /> : <Play size={15} />}
                    </button>
                  </div>
                  {monitor.keywords?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {monitor.keywords.map((keyword) => (
                        <span key={keyword} className="chip">{keyword}</span>
                      ))}
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                    <span className="text-[9.5px] text-white/25">
                      {monitor.last_checked_at ? `Checked ${timeAgo(monitor.last_checked_at)}` : "Never checked"}
                    </span>
                    <div className="ml-auto flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => checkMonitor(monitor)}
                        className="btn-ghost btn-sm"
                        disabled={busyId === monitor.id}
                      >
                        {busyId === monitor.id ? <Spinner size={12} /> : <Search size={12} />} Check now
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/library?monitor=${monitor.id}`)}
                        className="btn-ghost btn-sm"
                      >
                        Papers
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: "monitor", item: monitor })}
                        className="btn-subtle btn-sm text-white/25 hover:text-red-300"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-[10px] leading-5 text-white/25">
            <BellRing size={11} className="mr-1 inline text-gold-400/70" />
            Monitors run in the background only while the FastAPI backend is running. Each check stores only genuinely
            new records and sends an in-app notification when papers are found.
          </p>
        </div>
      )}

      <DeadlineModal
        open={deadlineModal.open}
        onClose={() => setDeadlineModal({ open: false, deadline: null })}
        projects={projects}
        deadline={deadlineModal.deadline}
        onSaved={onDeadlineSaved}
      />
      <MonitorModal
        open={monitorModal}
        onClose={() => setMonitorModal(false)}
        onSaved={onMonitorSaved}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={deleteTarget?.kind === "monitor" ? removeMonitor : removeDeadline}
        title={deleteTarget?.kind === "monitor" ? "Delete this publication monitor?" : "Delete this deadline?"}
        description={deleteTarget?.item?.title || deleteTarget?.item?.topic}
        confirmLabel="Delete"
        busy={busyId === "delete"}
      />
    </div>
  );
}
