import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  FlaskConical,
  GitCompareArrows,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
} from "lucide-react";
import api, { downloadFile, getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import AgentStatus from "../components/AgentStatus";
import { Spinner } from "../components/LoadingAnimation";
import {
  cn,
  formatDate,
  formatDateTime,
  pluralize,
  statusMeta,
  timeAgo,
  truncate,
} from "../utils/format";

const RUNNING = new Set(["queued", "running", "planning", "discovering", "analyzing", "comparing", "gapping", "reporting"]);

const EMPTY_FORM = {
  topic: "",
  domain: "Artificial Intelligence",
  keywords: "",
  year_from: 2020,
  year_to: new Date().getFullYear(),
  target_papers: 10,
  objective: "",
  citation_format: "APA",
};

const TABS = [
  { id: "overview", label: "Evidence", icon: BookOpen },
  { id: "comparison", label: "Comparison", icon: GitCompareArrows },
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "reports", label: "Reports", icon: FileText },
];

function ProjectRow({ project, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-xl border p-3 text-left transition",
        active
          ? "border-gold-500/35 bg-gold-500/[0.08]"
          : "border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cn("line-clamp-2 text-xs font-semibold leading-5", active ? "text-gold-100" : "text-white/80")}>
          {project.title}
        </p>
        <StatusBadge status={project.status} className="shrink-0 scale-90" />
      </div>
      <div className="mt-2 flex items-center gap-2 text-[9.5px] text-white/25">
        <span>{project.counts?.papers ?? 0} papers</span>
        <span>·</span>
        <span>{project.counts?.gaps ?? 0} gaps</span>
        <span className="ml-auto">{timeAgo(project.created_at)}</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            project.status === "completed" ? "bg-emerald-400/70" : "bg-gradient-to-r from-gold-600 to-gold-300",
          )}
          style={{ width: `${Math.max(2, project.progress || 0)}%` }}
        />
      </div>
    </button>
  );
}

function NewResearchForm({ open, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/research/start", {
        ...form,
        topic: form.topic.trim(),
        keywords: form.keywords,
        year_from: Number(form.year_from),
        year_to: Number(form.year_to),
        target_papers: Number(form.target_papers),
        auto_start: true,
      });
      toast.success("Research started", "The orchestrator is planning and discovering papers now.");
      onCreated(data.project);
      setForm(EMPTY_FORM);
      onClose();
    } catch (err) {
      setError(getApiError(err, "Could not start the research workflow."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start autonomous research"
      description="The planner, discovery, analyzer, comparison, gap and report agents will run against real academic sources."
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="new-research-form" className="btn-gold" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            {busy ? "Starting…" : "Start research"}
          </button>
        </>
      }
    >
      <form id="new-research-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="topic">Research topic *</label>
          <input
            id="topic"
            className="input"
            value={form.topic}
            onChange={(event) => update("topic", event.target.value)}
            placeholder="e.g. Retrieval-augmented generation for scientific literature review"
            minLength={3}
            maxLength={500}
            required
            autoFocus
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="domain">Domain</label>
            <input
              id="domain"
              className="input"
              value={form.domain}
              onChange={(event) => update("domain", event.target.value)}
              placeholder="Artificial Intelligence"
              maxLength={120}
            />
          </div>
          <div>
            <label className="label" htmlFor="keywords">Keywords (comma separated)</label>
            <input
              id="keywords"
              className="input"
              value={form.keywords}
              onChange={(event) => update("keywords", event.target.value)}
              placeholder="RAG, LLM, literature review"
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="label" htmlFor="year_from">From year</label>
            <input
              id="year_from"
              type="number"
              className="input"
              value={form.year_from}
              onChange={(event) => update("year_from", event.target.value)}
              min={1900}
              max={2100}
            />
          </div>
          <div>
            <label className="label" htmlFor="year_to">To year</label>
            <input
              id="year_to"
              type="number"
              className="input"
              value={form.year_to}
              onChange={(event) => update("year_to", event.target.value)}
              min={1900}
              max={2100}
            />
          </div>
          <div>
            <label className="label" htmlFor="target_papers">Target papers</label>
            <input
              id="target_papers"
              type="number"
              className="input"
              value={form.target_papers}
              onChange={(event) => update("target_papers", event.target.value)}
              min={1}
              max={30}
            />
          </div>
          <div>
            <label className="label" htmlFor="citation_format">Citation style</label>
            <select
              id="citation_format"
              className="select"
              value={form.citation_format}
              onChange={(event) => update("citation_format", event.target.value)}
            >
              <option value="APA">APA</option>
              <option value="IEEE">IEEE</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="objective">Objective (optional)</label>
          <textarea
            id="objective"
            className="textarea"
            value={form.objective}
            onChange={(event) => update("objective", event.target.value)}
            placeholder="What should this review answer? e.g. Compare evaluation practices and identify under-explored limitations."
            maxLength={4000}
          />
        </div>
        {error ? <ErrorBanner message={error} /> : null}
        <p className="text-[10.5px] leading-5 text-white/30">
          Retrieval uses arXiv, Semantic Scholar and Crossref. Up to 8 papers are analyzed with Gemini when configured;
          without a key, every paper is analyzed extractively and the report is labeled deterministic.
        </p>
      </form>
    </Modal>
  );
}

function NotesPanel({ projectId }) {
  const toast = useToast();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ title: "", content: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/notes", { params: { project_id: projectId } });
      setNotes(data.items || []);
    } catch (err) {
      setError(getApiError(err, "Could not load notes."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.content.trim()) return;
    setBusy(true);
    try {
      if (editing) {
        const { data } = await api.put(`/notes/${editing}`, {
          title: form.title.trim(),
          content: form.content.trim(),
        });
        setNotes((current) => current.map((note) => (note.id === editing ? data : note)));
        toast.success("Note updated");
      } else {
        const { data } = await api.post("/notes", {
          title: form.title.trim(),
          content: form.content.trim(),
          project_id: projectId,
        });
        setNotes((current) => [data, ...current]);
        toast.success("Note saved");
      }
      setForm({ title: "", content: "" });
      setEditing(null);
    } catch (err) {
      toast.error("Could not save note", getApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const edit = (note) => {
    setEditing(note.id);
    setForm({ title: note.title, content: note.content });
  };

  const remove = async (note) => {
    try {
      await api.delete(`/notes/${note.id}`);
      setNotes((current) => current.filter((item) => item.id !== note.id));
      if (editing === note.id) {
        setEditing(null);
        setForm({ title: "", content: "" });
      }
      toast.success("Note deleted");
    } catch (err) {
      toast.error("Could not delete note", getApiError(err));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <form onSubmit={submit} className="glass p-5">
        <div className="flex items-center gap-2">
          <StickyNote size={15} className="text-gold-300" />
          <h3 className="font-display text-sm font-semibold text-white">{editing ? "Edit note" : "Add a research note"}</h3>
        </div>
        <div className="mt-4 space-y-3">
          <input
            className="input"
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="Note title"
            maxLength={300}
            required
          />
          <textarea
            className="textarea min-h-[150px]"
            value={form.content}
            onChange={(event) => setForm({ ...form, content: event.target.value })}
            placeholder="Record an observation, a decision, or a hypothesis to validate later…"
            maxLength={20000}
            required
          />
          <div className="flex gap-2">
            <button type="submit" className="btn-gold btn-sm" disabled={busy}>
              {busy ? <Spinner size={13} /> : <Plus size={13} />} {editing ? "Update note" : "Save note"}
            </button>
            {editing ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  setEditing(null);
                  setForm({ title: "", content: "" });
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      </form>

      <div className="space-y-2.5">
        <ErrorBanner message={error} onRetry={load} />
        {loading ? (
          <div className="glass flex items-center justify-center py-14 text-white/30">
            <Spinner />
          </div>
        ) : notes.length === 0 ? (
          <EmptyState
            icon={StickyNote}
            title="No notes for this project"
            description="Notes are stored against the project and can capture decisions the agents cannot infer."
            className="py-12"
          />
        ) : (
          notes.map((note) => (
            <article key={note.id} className="glass p-4">
              <div className="flex items-start justify-between gap-3">
                <h4 className="text-xs font-semibold text-white/85">{note.title}</h4>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => edit(note)} className="btn-subtle btn-sm">
                    Edit
                  </button>
                  <button type="button" onClick={() => remove(note)} className="btn-subtle btn-sm text-white/30 hover:text-red-300">
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-[11.5px] leading-6 text-white/45">{note.content}</p>
              <p className="mt-2 text-[9.5px] uppercase tracking-wider text-white/20">Updated {timeAgo(note.updated_at)}</p>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

function GapCard({ gap }) {
  return (
    <article className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-xs font-semibold leading-5 text-white/85">{gap.title}</h4>
        <span className="shrink-0 rounded-full border border-gold-500/25 bg-gold-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-gold-300">
          Suggested
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-5 text-white/45">{gap.description}</p>
      {gap.evidence?.length ? (
        <div className="mt-2.5 space-y-1">
          {gap.evidence.slice(0, 4).map((item, index) => (
            <div key={`${item.paper_id}-${index}`} className="flex gap-2 text-[10.5px] leading-4 text-white/35">
              <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
              <span>
                <span className="text-white/55">{truncate(item.title, 100)}</span>
                {item.limitation ? ` — ${truncate(item.limitation, 130)}` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {gap.suggested_direction ? (
        <p className="mt-2.5 rounded-lg bg-gold-500/[0.05] px-2.5 py-2 text-[10.5px] leading-5 text-gold-100/70">
          <span className="font-semibold text-gold-200">Direction: </span>
          {gap.suggested_direction}
        </p>
      ) : null}
      <p className="mt-2 text-[9px] uppercase tracking-wider text-white/20">
        Evidence-linked suggestion · not a verified novelty claim
      </p>
    </article>
  );
}

function ComparisonPanel({ comparison }) {
  const rows = comparison?.rows || [];
  const hasContent =
    rows.length ||
    comparison?.narrative ||
    comparison?.similarities?.length ||
    comparison?.differences?.length ||
    comparison?.methodology_observations?.length;
  if (!hasContent) {
    return (
      <EmptyState
        icon={GitCompareArrows}
        title="No comparison available"
        description="The comparison agent runs after papers are analyzed. If discovery returned no papers, this step is skipped."
        className="py-12"
      />
    );
  }
  return (
    <div className="space-y-4">
      {comparison.narrative ? (
        <div className="glass p-5">
          <div className="flex items-center gap-2">
            <GitCompareArrows size={15} className="text-gold-300" />
            <h3 className="font-display text-sm font-semibold text-white">Cross-paper synthesis</h3>
            <span className="ml-auto text-[9.5px] uppercase tracking-wider text-white/25">
              {comparison.generated_by || "deterministic"}
            </span>
          </div>
          <p className="mt-2 text-[11.5px] leading-6 text-white/50">{comparison.narrative}</p>
        </div>
      ) : null}
      {rows.length ? (
        <div className="table-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th>Paper</th>
                <th>Year</th>
                <th>Methodology</th>
                <th>Dataset</th>
                <th>Results</th>
                <th>Limitations</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.label}-${index}`}>
                  <td className="max-w-[220px] text-white/70">
                    <span className="font-mono text-[10px] text-gold-400">{row.label}</span> {truncate(row.title, 110)}
                  </td>
                  <td>{row.year || "—"}</td>
                  <td className="max-w-[200px]">{truncate(row.methodology, 160)}</td>
                  <td className="max-w-[160px]">{truncate(row.dataset, 140)}</td>
                  <td className="max-w-[200px]">{truncate(row.results, 160)}</td>
                  <td className="max-w-[180px]">{truncate(row.limitations, 160)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["Similarities", comparison.similarities],
          ["Differences", comparison.differences],
          ["Methodology observations", comparison.methodology_observations],
        ].map(([title, items]) =>
          items?.length ? (
            <div key={title} className="glass p-4">
              <p className="eyebrow">{title}</p>
              <ul className="mt-2 space-y-1.5">
                {items.map((item, index) => (
                  <li key={index} className="flex gap-2 text-[11px] leading-5 text-white/45">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

export default function Workspace() {
  useDocumentTitle("Research Workspace");
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("project");
  const showNew = searchParams.get("new") === "1";

  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [tab, setTab] = useState("overview");
  const [busy, setBusy] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError("");
    try {
      const { data } = await api.get("/research", { params: { limit: 50 } });
      if (!mounted.current) return;
      setProjects(data.items || []);
      return data.items || [];
    } catch (err) {
      if (mounted.current) setProjectsError(getApiError(err, "Could not load research projects."));
      return [];
    } finally {
      if (mounted.current) setProjectsLoading(false);
    }
  }, []);

  const loadDetail = useCallback(
    async (projectId, { silent = false } = {}) => {
      if (!projectId) return;
      if (!silent) setDetailLoading(true);
      setDetailError("");
      try {
        const { data } = await api.get(`/research/${projectId}`);
        if (!mounted.current) return;
        setDetail(data);
        if (data.project?.status === "completed") {
          loadProjects();
        }
      } catch (err) {
        if (!mounted.current) return;
        setDetailError(getApiError(err, "Could not load this research project."));
        if (!silent) setDetail(null);
      } finally {
        if (mounted.current && !silent) setDetailLoading(false);
      }
    },
    [loadProjects],
  );

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setTab("overview");
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const isRunning = detail?.project?.status ? RUNNING.has(detail.project.status) : false;

  useEffect(() => {
    if (!selectedId || !isRunning) return undefined;
    const timer = window.setInterval(() => loadDetail(selectedId, { silent: true }), 4000);
    return () => window.clearInterval(timer);
  }, [selectedId, isRunning, loadDetail]);

  const setProject = (id) => {
    setSearchParams({ project: id });
  };

  const closeNew = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next);
  };

  const openNew = () => {
    setSearchParams({ new: "1" });
  };

  const onCreated = (project) => {
    setProjects((current) => [project, ...current]);
    setProject(project.id);
  };

  const generateReport = async () => {
    if (!selectedId) return;
    setBusy("report");
    try {
      const { data } = await api.post("/reports/generate", { project_id: selectedId });
      toast.success("Report generated", `${data.citations_count} references · PDF and DOCX prepared.`);
      await loadDetail(selectedId, { silent: true });
      await loadProjects();
      navigate(`/reports?report=${data.id}`);
    } catch (err) {
      toast.error("Report generation failed", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const deleteProject = async () => {
    if (!selectedId) return;
    setBusy("delete");
    try {
      await api.delete(`/research/${selectedId}`);
      toast.success("Project deleted", "Papers, gaps and generated files were removed.");
      setConfirmDelete(false);
      setDetail(null);
      setSearchParams({});
      await loadProjects();
    } catch (err) {
      toast.error("Could not delete project", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const downloadReport = async (report, format) => {
    setBusy(`download-${report.id}-${format}`);
    try {
      await downloadFile(
        `/reports/${report.id}/download?format=${format}`,
        `ResearchPilot_Report_${report.id.slice(0, 8)}.${format}`,
      );
    } catch (err) {
      toast.error("Download failed", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const plan = detail?.project?.plan || {};
  const comparison = detail?.project?.comparison || {};
  const papers = detail?.papers || [];
  const gaps = detail?.gaps || [];
  const tasks = detail?.tasks || [];
  const reports = detail?.reports || [];
  const sources = detail?.project?.sources_status || {};

  const sourceEntries = useMemo(() => Object.entries(sources), [sources]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Multi-agent lab"
        title="Research Workspace"
        subtitle="Launch a topic, watch each specialist agent work, and inspect the evidence behind every output."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                loadProjects();
                if (selectedId) loadDetail(selectedId);
              }}
              className="btn-ghost"
              disabled={projectsLoading}
            >
              <RefreshCw size={14} className={projectsLoading ? "animate-spin" : ""} /> Refresh
            </button>
            <button type="button" onClick={openNew} className="btn-gold">
              <Plus size={15} /> New research
            </button>
          </>
        }
      />

      <ErrorBanner message={projectsError} onRetry={loadProjects} className="mb-5" />

      <div className="grid gap-4 xl:grid-cols-[310px_1fr]">
        <aside className="glass h-fit p-3.5">
          <div className="flex items-center justify-between px-1 pb-3">
            <div>
              <p className="eyebrow">Projects</p>
              <p className="mt-0.5 text-[10px] text-white/30">{pluralize(projects.length, "research run")}</p>
            </div>
            <button type="button" onClick={openNew} className="icon-btn" title="New research">
              <Plus size={16} />
            </button>
          </div>
          <div className="max-h-[calc(100vh-280px)] space-y-2 overflow-y-auto pr-0.5">
            {projectsLoading && projects.length === 0 ? (
              <div className="space-y-2">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="skeleton h-24 w-full" />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <div className="px-2 py-8 text-center">
                <FlaskConical size={22} className="mx-auto text-white/20" />
                <p className="mt-2 text-[11px] leading-5 text-white/35">No projects yet. Start your first research run.</p>
                <button type="button" onClick={openNew} className="btn-gold btn-sm mt-3">
                  <Plus size={12} /> Start
                </button>
              </div>
            ) : (
              projects.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  active={project.id === selectedId}
                  onClick={() => setProject(project.id)}
                />
              ))
            )}
          </div>
        </aside>

        <section className="min-w-0">
          {!selectedId ? (
            <div className="glass p-8">
              <div className="mx-auto max-w-xl text-center">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.07] text-gold-300">
                  <FlaskConical size={28} />
                </span>
                <h2 className="mt-5 font-display text-xl font-semibold text-white">Select a project or start a new run</h2>
                <p className="mt-2 text-sm leading-6 text-white/40">
                  Each run persists its plan, source telemetry, papers, analyses, comparison, gaps and report. Nothing is
                  simulated; failures and missing evidence remain visible.
                </p>
                <div className="mt-6 flex justify-center gap-2">
                  <button type="button" onClick={openNew} className="btn-gold">
                    <Sparkles size={15} /> Start research
                  </button>
                  {projects.length ? (
                    <button type="button" onClick={() => setProject(projects[0].id)} className="btn-ghost">
                      Open latest project
                    </button>
                  ) : null}
                </div>
              </div>

              {projects.length ? (
                <div className="mx-auto mt-8 grid max-w-3xl gap-2 sm:grid-cols-2">
                  {projects.slice(0, 4).map((project) => (
                    <ProjectRow key={project.id} project={project} onClick={() => setProject(project.id)} />
                  ))}
                </div>
              ) : null}
            </div>
          ) : detailLoading && !detail ? (
            <div className="glass space-y-3 p-6">
              <div className="skeleton h-4 w-32" />
              <div className="skeleton h-7 w-2/3" />
              <div className="skeleton h-2 w-full" />
              <div className="skeleton h-40 w-full" />
            </div>
          ) : detailError && !detail ? (
            <ErrorBanner message={detailError} onRetry={() => loadDetail(selectedId)} />
          ) : detail ? (
            <div className="space-y-4">
              <div className="glass relative overflow-hidden p-5">
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/50 to-transparent" />
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={detail.project.status} />
                      <span className="chip">{detail.project.domain}</span>
                      <span className="chip">
                        {detail.project.year_from}–{detail.project.year_to}
                      </span>
                      <span className="chip">{detail.project.citation_format}</span>
                    </div>
                    <h2 className="mt-3 font-display text-xl font-semibold leading-8 text-white sm:text-2xl">
                      {detail.project.title}
                    </h2>
                    <p className="mt-1.5 max-w-3xl text-xs leading-5 text-white/40">
                      {detail.project.objective || "No separate objective supplied; the review is framed by the topic and planner questions."}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-white/25">
                      <span>Created {formatDate(detail.project.created_at)}</span>
                      <span>Updated {timeAgo(detail.project.updated_at)}</span>
                      <span>{pluralize(papers.length, "paper")}</span>
                      <span>{pluralize(detail.analyses?.length || 0, "analysis", "analyses")}</span>
                      <span>{pluralize(gaps.length, "gap")}</span>
                      <span>{pluralize(reports.length, "report")}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/insights?project=${detail.project.id}`)}
                      className="btn-ghost btn-sm"
                    >
                      <Lightbulb size={13} /> Insights
                    </button>
                    <button
                      type="button"
                      onClick={generateReport}
                      className="btn-ghost btn-sm"
                      disabled={isRunning || busy === "report"}
                    >
                      {busy === "report" ? <Spinner size={13} /> : <FileText size={13} />}
                      {busy === "report" ? "Generating…" : "Generate report"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="btn-subtle btn-sm text-white/30 hover:text-red-300"
                      disabled={isRunning}
                      title="Delete project"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.12em] text-white/30">
                    <span>{statusMeta(detail.project.status).label}</span>
                    <span className="text-gold-300">{detail.project.progress || 0}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-700",
                        detail.project.status === "failed"
                          ? "bg-red-400/70"
                          : detail.project.status === "completed"
                            ? "bg-gradient-to-r from-emerald-600 to-emerald-300"
                            : "bg-gradient-to-r from-gold-600 via-gold-400 to-gold-200",
                      )}
                      style={{ width: `${Math.max(2, detail.project.progress || 0)}%` }}
                    />
                  </div>
                </div>
              </div>

              {detail.project.error || detail.project.errors?.length ? (
                <ErrorBanner
                  message={
                    detail.project.error ||
                    detail.project.errors.slice(-3).join(" · ")
                  }
                  onRetry={isRunning ? undefined : () => loadDetail(selectedId)}
                />
              ) : null}

              {sourceEntries.length ? (
                <div className="glass p-4">
                  <button
                    type="button"
                    onClick={() => setSourceOpen((value) => !value)}
                    className="flex w-full items-center justify-between gap-2 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <Search size={14} className="text-gold-300" />
                      <span className="text-xs font-semibold text-white/75">Discovery source telemetry</span>
                      <span className="text-[10px] text-white/25">{sourceEntries.length} sources</span>
                    </div>
                    <ChevronRight size={14} className={cn("text-white/30 transition", sourceOpen && "rotate-90")} />
                  </button>
                  {sourceOpen ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      {sourceEntries.map(([name, info]) => {
                        const ok = info?.status === "ok";
                        return (
                          <div key={name} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-amber-400"}`} />
                              <p className="text-[10.5px] font-semibold text-white/65">{name}</p>
                              <span className="ml-auto text-[9.5px] text-white/30">{info?.count ?? 0}</span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-[9.5px] leading-4 text-white/25">
                              {info?.error || (ok ? "Retrieved successfully" : "Partial or unavailable")}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                <div className="glass p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <p className="eyebrow">Workflow</p>
                      <h3 className="mt-1 font-display text-sm font-semibold text-white">Agent pipeline</h3>
                    </div>
                    {isRunning ? (
                      <span className="inline-flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-gold-300">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold-300" /> Live
                      </span>
                    ) : (
                      <span className="text-[9.5px] uppercase tracking-wider text-white/25">{tasks.length} steps</span>
                    )}
                  </div>
                  <AgentStatus tasks={tasks} emptyMessage="Agent tasks are created when the workflow starts." />
                </div>

                <div className="glass p-5">
                  <div className="flex items-center gap-2">
                    <ClipboardList size={14} className="text-gold-300" />
                    <p className="eyebrow">Research plan</p>
                    {plan.generated_by ? (
                      <span className="ml-auto rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-white/30">
                        {plan.generated_by}
                      </span>
                    ) : null}
                  </div>
                  {plan.research_questions?.length ? (
                    <div className="mt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30">Questions</p>
                      <ul className="mt-1.5 space-y-1">
                        {plan.research_questions.slice(0, 5).map((question, index) => (
                          <li key={index} className="flex gap-2 text-[11px] leading-5 text-white/45">
                            <span className="font-mono text-[9px] text-gold-400/70">Q{index + 1}</span>
                            {question}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="mt-3 text-[11px] leading-5 text-white/30">The planner has not produced a plan yet.</p>
                  )}
                  {plan.search_queries?.length ? (
                    <div className="mt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30">Queries</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {plan.search_queries.map((query) => (
                          <span key={query} className="chip max-w-full truncate">{query}</span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {plan.strategy ? (
                    <p className="mt-3 border-t border-white/[0.06] pt-3 text-[10.5px] leading-5 text-white/30">
                      {plan.strategy}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1">
                {TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition",
                      tab === item.id ? "bg-white/[0.08] text-white" : "text-white/35 hover:text-white/70",
                    )}
                  >
                    <item.icon size={13} />
                    {item.label}
                    {item.id === "notes" ? <span className="text-white/20">·</span> : null}
                    {item.id === "reports" && reports.length ? (
                      <span className="rounded bg-gold-500/15 px-1 text-[9px] text-gold-300">{reports.length}</span>
                    ) : null}
                  </button>
                ))}
              </div>

              {tab === "overview" ? (
                <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <p className="eyebrow">Retrieved evidence · {papers.length}</p>
                      <button type="button" onClick={() => navigate(`/library?project=${detail.project.id}`)} className="text-[10px] font-semibold uppercase tracking-wider text-gold-300/80 hover:text-gold-200">
                        Open library
                      </button>
                    </div>
                    {papers.length === 0 ? (
                      <EmptyState
                        icon={BookOpen}
                        title={isRunning ? "Discovery in progress" : "No papers retrieved"}
                        description={
                          isRunning
                            ? "The discovery agent is querying arXiv, Semantic Scholar and Crossref. Papers will appear here."
                            : "This run did not return usable papers. Check the source telemetry and error notes; no findings are fabricated."
                        }
                        className="py-10"
                      />
                    ) : (
                      <div className="space-y-2">
                        {papers.map((paper, index) => (
                          <button
                            key={paper.id}
                            type="button"
                            onClick={() => navigate(`/library?paper=${paper.id}`)}
                            className="glass glass-hover flex w-full items-start gap-3 p-3.5 text-left"
                          >
                            <span className="mt-0.5 font-mono text-[10px] text-gold-500/70">P{index + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 block text-[11.5px] font-semibold leading-5 text-white/80">
                                {paper.title}
                              </span>
                              <span className="mt-1 flex flex-wrap items-center gap-2 text-[9.5px] text-white/25">
                                <span className="uppercase tracking-wider">{paper.source}</span>
                                <span>{paper.year || "—"}</span>
                                <span>{paper.citation_count} cites</span>
                                {paper.is_analyzed ? <span className="text-emerald-400/80">analyzed</span> : null}
                                <span className="ml-auto">{(paper.authors || [])[0] || "Authors unavailable"}</span>
                              </span>
                            </span>
                            <ChevronRight size={13} className="mt-1 shrink-0 text-white/20" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center gap-2 px-1">
                      <p className="eyebrow">Evidence-linked gaps</p>
                      <span className="rounded bg-gold-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-gold-300">{gaps.length}</span>
                    </div>
                    {gaps.length === 0 ? (
                      <EmptyState
                        icon={Lightbulb}
                        title="No gaps proposed"
                        description="Gaps require analyzed papers with reported limitations. None were generated from this set."
                        className="py-10"
                      />
                    ) : (
                      gaps.map((gap) => <GapCard key={gap.id} gap={gap} />)
                    )}
                    <p className="px-1 text-[9.5px] leading-4 text-white/20">
                      Gaps are suggestions derived from cited author-reported limitations. They are not proof of novelty.
                    </p>
                  </div>
                </div>
              ) : null}

              {tab === "comparison" ? <ComparisonPanel comparison={comparison} /> : null}
              {tab === "notes" ? <NotesPanel projectId={detail.project.id} /> : null}

              {tab === "reports" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <p className="eyebrow">Generated deliverables</p>
                    <button
                      type="button"
                      onClick={generateReport}
                      className="btn-gold btn-sm"
                      disabled={isRunning || busy === "report"}
                    >
                      {busy === "report" ? <Spinner size={12} /> : <Plus size={12} />} Generate report
                    </button>
                  </div>
                  {reports.length === 0 ? (
                    <EmptyState
                      icon={FileText}
                      title="No reports yet"
                      description="Generate a citation-backed literature review as PDF and DOCX. Report composition uses stored evidence only."
                      action={
                        <button type="button" onClick={generateReport} className="btn-gold btn-sm" disabled={isRunning}>
                          <FileText size={12} /> Generate report
                        </button>
                      }
                      className="py-12"
                    />
                  ) : (
                    reports.map((report) => (
                      <article key={report.id} className="glass flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/20 bg-gold-500/[0.07] text-gold-300">
                          <FileText size={17} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-white/85">{report.title}</p>
                          <p className="mt-0.5 line-clamp-1 text-[10.5px] text-white/35">{report.summary}</p>
                          <p className="mt-1 text-[9.5px] uppercase tracking-wider text-white/20">{formatDateTime(report.created_at)}</p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/reports?report=${report.id}`)}
                            className="btn-ghost btn-sm"
                          >
                            Read
                          </button>
                          {report.has_pdf ? (
                            <button
                              type="button"
                              onClick={() => downloadReport(report, "pdf")}
                              disabled={busy === `download-${report.id}-pdf`}
                              className="btn-ghost btn-sm"
                            >
                              {busy === `download-${report.id}-pdf` ? <Spinner size={12} /> : <Download size={12} />} PDF
                            </button>
                          ) : null}
                          {report.has_docx ? (
                            <button
                              type="button"
                              onClick={() => downloadReport(report, "docx")}
                              disabled={busy === `download-${report.id}-docx`}
                              className="btn-ghost btn-sm"
                            >
                              {busy === `download-${report.id}-docx` ? <Spinner size={12} /> : <Download size={12} />} DOCX
                            </button>
                          ) : null}
                        </div>
                      </article>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      <NewResearchForm open={showNew} onClose={closeNew} onCreated={onCreated} />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={deleteProject}
        title="Delete this research project?"
        description={detail?.project?.title}
        confirmLabel="Delete project"
        busy={busy === "delete"}
      />
    </div>
  );
}
