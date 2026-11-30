import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDownToLine,
  BookOpen,
  Download,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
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
import SearchBar from "../components/SearchBar";
import MarkdownView from "../components/MarkdownView";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDateTime, timeAgo } from "../utils/format";

const RUNNING = new Set(["queued", "running", "planning", "discovering", "analyzing", "comparing", "gapping", "reporting"]);

function GenerateModal({ open, onClose, projects, onGenerated }) {
  const toast = useToast();
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setProjectId(projects.find((project) => !RUNNING.has(project.status))?.id || "");
      setError("");
    }
  }, [open, projects]);

  const selected = projects.find((project) => project.id === projectId);

  const submit = async (event) => {
    event.preventDefault();
    if (!projectId) {
      setError("Select a completed research project.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/reports/generate", { project_id: projectId });
      toast.success("Report generated", `${data.citations_count} references · PDF and DOCX available.`);
      onGenerated(data);
      onClose();
    } catch (err) {
      setError(getApiError(err, "Report generation failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate a research report"
      description="The report agent composes a structured literature review from stored papers, analyses, comparison and gaps. PDF and DOCX are generated server-side."
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="generate-report-form" className="btn-gold" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            {busy ? "Composing report…" : "Generate report"}
          </button>
        </>
      }
    >
      <form id="generate-report-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="report-project">Research project</label>
          <select
            id="report-project"
            className="select"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            required
          >
            <option value="">Select a project…</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id} disabled={RUNNING.has(project.status)}>
                {project.title} {RUNNING.has(project.status) ? `(${project.status} — wait)` : ""}
              </option>
            ))}
          </select>
        </div>
        {selected ? (
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center gap-2">
              <StatusBadge status={selected.status} />
              <span className="text-[10px] text-white/30">
                {selected.counts?.papers ?? 0} papers · {selected.counts?.analyzed ?? 0} analyzed ·{" "}
                {selected.counts?.gaps ?? 0} gaps
              </span>
            </div>
            <p className="mt-2 text-[10.5px] leading-5 text-white/35">
              {selected.objective || "No separate objective; the report uses the topic and planner questions."}
            </p>
          </div>
        ) : null}
        {busy ? (
          <div className="flex items-center gap-3 rounded-xl border border-gold-500/20 bg-gold-500/[0.05] p-3.5">
            <Spinner size={16} className="text-gold-300" />
            <p className="text-[11px] leading-5 text-gold-100/60">
              Composing markdown, formatting citations and rendering PDF/DOCX. This can take up to a minute.
            </p>
          </div>
        ) : null}
        {error ? <ErrorBanner message={error} /> : null}
        <p className="text-[10px] leading-5 text-white/25">
          Reports are based only on the retrieved evidence. If Gemini is not configured, the analytical synthesis is
          deterministic and labeled accordingly.
        </p>
      </form>
    </Modal>
  );
}

export default function Reports() {
  useDocumentTitle("Reports");
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [reports, setReports] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [generateOpen, setGenerateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(searchParams.get("report") || "");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [busy, setBusy] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [{ data: reportsData }, { data: projectsData }] = await Promise.all([
        api.get("/reports"),
        api.get("/research", { params: { limit: 100 } }),
      ]);
      setReports(reportsData.items || []);
      setProjects(projectsData.items || []);
      setSelectedId((current) => {
        if (current && (reportsData.items || []).some((item) => item.id === current)) return current;
        return reportsData.items?.[0]?.id || "";
      });
    } catch (err) {
      setError(getApiError(err, "Could not load reports."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    setDetailError("");
    try {
      const { data } = await api.get(`/reports/${id}`);
      setDetail(data);
    } catch (err) {
      setDetailError(getApiError(err, "Could not load this report."));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const select = (id) => {
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    if (id) next.set("report", id);
    else next.delete("report");
    setSearchParams(next);
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return reports;
    return reports.filter((report) =>
      `${report.title} ${report.summary} ${report.project_title || ""}`.toLowerCase().includes(needle),
    );
  }, [reports, query]);

  const generate = async () => {
    setGenerateOpen(true);
  };

  const onGenerated = (report) => {
    setReports((current) => [{ ...report, project_title: projects.find((p) => p.id === report.project_id)?.title || "Project" }, ...current]);
    select(report.id);
  };

  const download = async (report, format) => {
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

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy("delete");
    try {
      await api.delete(`/reports/${deleteTarget.id}`);
      setReports((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        select("");
        setDetail(null);
      }
      toast.success("Report deleted", "Generated files were removed from storage.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete report", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const current = detail?.report;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Deliverables"
        title="Reports"
        subtitle="Citation-backed literature reviews composed from stored evidence, downloadable as PDF and DOCX."
        actions={
          <>
            <button type="button" onClick={load} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button type="button" onClick={generate} className="btn-gold">
              <Plus size={15} /> Generate report
            </button>
          </>
        }
      />

      <ErrorBanner message={error} onRetry={load} className="mb-4" />

      {loading ? (
        <div className="glass flex items-center justify-center py-24">
          <Spinner size={26} />
        </div>
      ) : reports.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No reports generated yet"
          description="Finish a research project, then generate a structured review. PDF and DOCX files are created from the stored evidence."
          action={
            <button type="button" onClick={generate} className="btn-gold btn-sm">
              <Sparkles size={12} /> Generate report
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
          <aside className="glass h-fit p-3">
            <div className="px-1 pb-3">
              <div className="flex items-center justify-between">
                <p className="eyebrow">Library</p>
                <span className="text-[10px] text-white/25">{reports.length}</span>
              </div>
              <div className="mt-2">
                <SearchBar defaultValue={query} onChange={setQuery} placeholder="Search reports…" compact />
              </div>
            </div>
            <div className="max-h-[calc(100vh-280px)] space-y-2 overflow-y-auto pr-0.5">
              {filtered.length === 0 ? (
                <p className="px-2 py-6 text-center text-[11px] text-white/30">No reports match your search.</p>
              ) : (
                filtered.map((report) => (
                  <button
                    key={report.id}
                    type="button"
                    onClick={() => select(report.id)}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition",
                      selectedId === report.id
                        ? "border-gold-500/35 bg-gold-500/[0.07]"
                        : "border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]",
                    )}
                  >
                    <p className={cn("line-clamp-2 text-[11.5px] font-semibold leading-5", selectedId === report.id ? "text-gold-100" : "text-white/80")}>
                      {report.title}
                    </p>
                    <p className="mt-1 line-clamp-1 text-[10px] text-white/30">{report.project_title}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[9px] text-white/20">
                      <span>{report.citations_count} refs</span>
                      <span>·</span>
                      <span>{report.has_pdf ? "PDF" : "—"} / {report.has_docx ? "DOCX" : "—"}</span>
                      <span className="ml-auto">{timeAgo(report.created_at)}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="min-w-0">
            {detailLoading ? (
              <div className="glass flex items-center justify-center py-24">
                <Spinner size={26} />
              </div>
            ) : detailError ? (
              <ErrorBanner message={detailError} onRetry={() => loadDetail(selectedId)} />
            ) : current ? (
              <div className="space-y-4">
                <div className="glass p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip-gold">Literature review</span>
                        <span className="chip">{current.citations_count} references</span>
                        {current.has_pdf ? <span className="chip">PDF ready</span> : null}
                        {current.has_docx ? <span className="chip">DOCX ready</span> : null}
                      </div>
                      <h2 className="mt-3 font-display text-xl font-semibold leading-8 text-white">{current.title}</h2>
                      <p className="mt-1.5 text-[11.5px] leading-5 text-white/40">{current.summary}</p>
                      <p className="mt-2 text-[9.5px] uppercase tracking-wider text-white/20">
                        Generated {formatDateTime(current.created_at)}
                        {detail.project ? (
                          <>
                            {" · "}
                            <Link to={`/workspace?project=${detail.project.id}`} className="text-gold-400/70 hover:text-gold-200">
                              {detail.project.title}
                            </Link>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {current.has_pdf ? (
                        <button
                          type="button"
                          onClick={() => download(current, "pdf")}
                          className="btn-gold btn-sm"
                          disabled={busy === `download-${current.id}-pdf`}
                        >
                          {busy === `download-${current.id}-pdf` ? <Spinner size={12} /> : <Download size={12} />} PDF
                        </button>
                      ) : null}
                      {current.has_docx ? (
                        <button
                          type="button"
                          onClick={() => download(current, "docx")}
                          className="btn-ghost btn-sm"
                          disabled={busy === `download-${current.id}-docx`}
                        >
                          {busy === `download-${current.id}-docx` ? <Spinner size={12} /> : <Download size={12} />} DOCX
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(current)}
                        className="btn-subtle btn-sm text-white/30 hover:text-red-300"
                        title="Delete report"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="glass p-5 sm:p-6">
                  <MarkdownView content={current.content_markdown || "No markdown content stored for this report."} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
                  <p className="text-[10px] leading-4 text-white/25">
                    Verify every AI-generated or extractive claim against the linked source records before reuse.
                  </p>
                  <div className="flex gap-2">
                    <Link to="/library" className="btn-ghost btn-sm">
                      <BookOpen size={12} /> Evidence library
                    </Link>
                    <button type="button" onClick={generate} className="btn-ghost btn-sm">
                      <ArrowDownToLine size={12} /> New report
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState
                icon={FileText}
                title="Select a report"
                description="Choose a generated report to read, download or delete."
                className="py-16"
              />
            )}
          </section>
        </div>
      )}

      <GenerateModal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        projects={projects}
        onGenerated={onGenerated}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
        title="Delete this report?"
        description={deleteTarget?.title}
        confirmLabel="Delete report"
        busy={busy === "delete"}
      />
    </div>
  );
}
