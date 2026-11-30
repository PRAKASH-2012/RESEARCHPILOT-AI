import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  Loader2,
  RefreshCw,
  ScanSearch,
  Trash2,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import { useProjectPapers } from "../hooks/useProjectPapers";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import { Field, MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDate, timeAgo, truncate } from "../utils/format";

export default function SimilarityChecker() {
  useDocumentTitle("Similarity Checker");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const { papers } = useProjectPapers(projectId);
  const [text, setText] = useState("");
  const [paperId, setPaperId] = useState("");
  const [reports, setReports] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadReports = useCallback(async () => {
    if (!projectId) {
      setReports([]);
      setSelectedId("");
      setReport(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/similarity", { params: { project_id: projectId } });
      const items = data.items || [];
      setReports(items);
      setSelectedId((current) => (current && items.some((item) => item.id === current) ? current : items[0]?.id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not load similarity reports."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!selectedId) {
      setReport(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .get(`/similarity/${selectedId}`)
      .then(({ data }) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load the similarity report."));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function check(event) {
    event?.preventDefault();
    if (!projectId) return;
    if (!text.trim() && !paperId) {
      toast.warning("Add text or select a paper", "The checker needs at least 30 meaningful words.");
      return;
    }
    setChecking(true);
    setError("");
    try {
      const { data } = await api.post("/similarity/check", {
        project_id: projectId,
        text: text.trim(),
        paper_id: paperId || null,
      });
      const created = data.report;
      setReport(created);
      setSelectedId(created.id);
      setReports((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      toast.success("Comparison complete", `${created.matches?.length || 0} stored papers passed the overlap threshold.`);
    } catch (err) {
      setError(getApiError(err, "Could not run the similarity check."));
    } finally {
      setChecking(false);
    }
  }

  async function removeReport() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/similarity/${deleteTarget.id}`);
      setReports((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        setSelectedId("");
        setReport(null);
      }
      toast.success("Similarity report deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete report", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · integrity"
        title="Similarity Checker"
        subtitle="Compare draft text or a stored paper against your workspace corpus with deterministic 5-word shingle overlap and sentence-level excerpts."
        actions={
          <button type="button" onClick={loadReports} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadReports} className="mb-4" />

      <Notice tone="danger" className="mb-4" title="Not a plagiarism detector">
        This tool compares only against papers stored in your workspace. It does not search the web or proprietary databases and cannot certify originality. Verify every match and follow your institution's official integrity process.
      </Notice>

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={ScanSearch}
          title="No research projects yet"
          description="Create a project with stored papers to compare your draft against the workspace corpus."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[390px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel eyebrow="Compare" title="Draft text or paper">
                <form onSubmit={check} className="space-y-3">
                  <Field label="Select a stored paper (optional)">
                    <select value={paperId} onChange={(event) => setPaperId(event.target.value)} className="select">
                      <option value="">No paper · use pasted text</option>
                      {papers.map((paper) => <option key={paper.id} value={paper.id}>{truncate(paper.title, 80)}</option>)}
                    </select>
                  </Field>
                  <Field label="Text to compare" hint="At least 30 meaningful words. Leave blank when a paper is selected to use its indexed text.">
                    <textarea
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                      className="textarea min-h-[180px] font-mono text-[11px] leading-5"
                      maxLength={120000}
                      placeholder="Paste a paragraph, abstract or draft section…"
                    />
                  </Field>
                  <div className="flex items-center justify-between text-[9.5px] text-white/25">
                    <span>{wordCount} words</span>
                    <span>{text.length.toLocaleString()} / 120,000 chars</span>
                  </div>
                  <button type="submit" className="btn-gold w-full" disabled={!projectId || checking || (!text.trim() && !paperId)}>
                    {checking ? <Loader2 size={14} className="animate-spin" /> : <FileSearch size={14} />}
                    {checking ? "Comparing…" : "Run comparison"}
                  </button>
                </form>
              </Panel>

              <Panel eyebrow="Archive" title="Reports" actions={<span className="chip">{reports.length}</span>} bodyClassName="p-2">
                <div className="max-h-[360px] overflow-y-auto">
                  {loading && !reports.length ? (
                    <div className="flex justify-center py-8"><Spinner /></div>
                  ) : reports.length ? (
                    reports.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-start gap-2 rounded-lg px-2.5 py-2.5 transition",
                          selectedId === item.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                        )}
                      >
                        <button type="button" onClick={() => setSelectedId(item.id)} className="min-w-0 flex-1 text-left">
                          <span className={cn("block truncate text-[11.5px] font-medium", selectedId === item.id ? "text-gold-200" : "text-white/65")}>
                            {truncate(item.source_name, 64)}
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1.5 text-[9px] uppercase tracking-wider text-white/25">
                            <span>{item.score}% overlap</span>
                            <span>·</span>
                            <span>{item.source_chars.toLocaleString()} chars</span>
                            <span>·</span>
                            <span>{timeAgo(item.created_at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete report"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-[11px] text-white/30">No similarity reports yet.</p>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              {detailLoading && !report ? (
                <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
              ) : report ? (
                <>
                  <Panel
                    eyebrow="Comparison report"
                    title={report.source_name}
                    actions={
                      <>
                        <Tag tone={report.score >= 25 ? "amber" : "green"}>{report.score}% aggregate overlap</Tag>
                        <Tag tone="slate">{formatDate(report.created_at)}</Tag>
                      </>
                    }
                  >
                    <div className="mb-4 grid gap-3 sm:grid-cols-3">
                      <MiniStat label="Aggregate" value={`${report.score}%`} hint="Weighted top-3 corpus overlap" accent />
                      <MiniStat label="Source size" value={report.source_chars.toLocaleString()} hint="Characters compared" />
                      <MiniStat label="Matches" value={report.matches?.length || 0} hint="Papers above threshold" />
                    </div>
                    <div className="mb-4 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={cn("h-full rounded-full", report.score >= 50 ? "bg-red-400" : report.score >= 25 ? "bg-amber-400" : "bg-emerald-400")}
                        style={{ width: `${Math.min(100, report.score)}%` }}
                      />
                    </div>
                    <p className="text-[10px] leading-5 text-white/30">Method: {report.method}</p>
                    <div className="mt-3">
                      <Notice tone="warning">{report.disclaimer}</Notice>
                    </div>
                  </Panel>

                  <Panel eyebrow="Matched passages" title="Closest stored papers" actions={<span className="chip">{report.matches?.length || 0}</span>} bodyClassName="p-3">
                    <div className="space-y-3">
                      {(report.matches || []).map((match) => (
                        <article key={match.paper_id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Tag tone={match.score >= 25 ? "amber" : "slate"}>{match.score}% overlap</Tag>
                            <Tag tone="slate">{match.scope?.replace("_", " ")}</Tag>
                            <span className="text-[9.5px] text-white/25">containment {match.containment}% · {match.shared_shingles} shared shingles</span>
                          </div>
                          <Link to={`/library?paper=${match.paper_id}`} className="mt-1.5 block font-display text-[12px] font-semibold leading-5 text-white/75 hover:text-gold-200">
                            {match.paper_title}
                          </Link>
                          <p className="text-[9.5px] text-white/25">{match.year || "Year unknown"}</p>
                          {(match.excerpts || []).length ? (
                            <div className="mt-2.5 space-y-2">
                              {match.excerpts.map((excerpt, index) => (
                                <div key={index} className="rounded-lg border border-gold-500/15 bg-gold-500/[0.035] p-2.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Tag tone="gold">{excerpt.page_label}</Tag>
                                    <Tag tone="slate">{excerpt.similarity}% sentence similarity</Tag>
                                  </div>
                                  <p className="mt-1.5 text-[10px] leading-4 text-white/30">Your text</p>
                                  <p className="text-[10.5px] leading-5 text-white/55">{excerpt.source_text}</p>
                                  <p className="mt-1.5 text-[10px] leading-4 text-white/30">Stored paper</p>
                                  <p className="border-l border-gold-500/25 pl-2 text-[10.5px] leading-5 text-white/40">{excerpt.matched_text}</p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="mt-2 text-[10px] text-white/30">No sentence-level excerpt passed the threshold for this paper.</p>
                          )}
                        </article>
                      ))}
                      {!report.matches?.length ? (
                        <div className="flex flex-col items-center py-8 text-center">
                          <CheckCircle2 size={24} className="text-emerald-400/70" />
                          <p className="mt-2 text-[11px] text-white/40">No stored paper passed the overlap threshold.</p>
                          <p className="mt-1 text-[10px] text-white/25">That does not prove originality outside this workspace.</p>
                        </div>
                      ) : null}
                    </div>
                  </Panel>
                </>
              ) : (
                <EmptyState
                  icon={AlertTriangle}
                  title="No comparison selected"
                  description="Paste a draft or choose a stored paper, then run a comparison against the workspace corpus."
                />
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={removeReport}
        busy={deleting}
        title="Delete this similarity report?"
        description={deleteTarget ? `“${truncate(deleteTarget.source_name, 80)}” will be removed.` : ""}
      />
    </div>
  );
}
