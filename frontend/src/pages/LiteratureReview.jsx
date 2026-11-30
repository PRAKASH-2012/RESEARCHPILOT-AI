import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import api, { downloadFile, getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import MarkdownView from "../components/MarkdownView";
import { Field, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDate, timeAgo, truncate } from "../utils/format";

export default function LiteratureReview() {
  useDocumentTitle("Smart Literature Review");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [reviews, setReviews] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [review, setReview] = useState(null);
  const [focus, setFocus] = useState("");
  const [includeTrends, setIncludeTrends] = useState(true);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState("");

  const loadReviews = useCallback(async () => {
    if (!projectId) {
      setReviews([]);
      setSelectedId("");
      setReview(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/reviews", { params: { project_id: projectId } });
      const items = data.items || [];
      setReviews(items);
      setSelectedId((current) => (current && items.some((item) => item.id === current) ? current : items[0]?.id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not load literature reviews."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  useEffect(() => {
    if (!selectedId) {
      setReview(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .get(`/reviews/${selectedId}`)
      .then(({ data }) => {
        if (!cancelled) setReview(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load this review."));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function generate(event) {
    event?.preventDefault();
    if (!projectId) return;
    setGenerating(true);
    setError("");
    try {
      const { data } = await api.post("/reviews/generate", {
        project_id: projectId,
        focus: focus.trim(),
        include_trends: includeTrends,
      });
      setReview(data);
      setSelectedId(data.id);
      setReviews((current) => [data, ...current.filter((item) => item.id !== data.id)]);
      toast.success("Literature review generated", `${data.citations_count} references · ${data.has_pdf ? "PDF ready" : "Markdown available"}`);
    } catch (err) {
      setError(getApiError(err, "Could not generate the literature review."));
    } finally {
      setGenerating(false);
    }
  }

  async function download(format) {
    if (!review) return;
    setDownloading(format);
    try {
      await downloadFile(`/reviews/${review.id}/download?format=${format}`, `ResearchPilot_Review_${review.id.slice(0, 8)}.${format}`);
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch (err) {
      toast.error("Download failed", getApiError(err));
    } finally {
      setDownloading("");
    }
  }

  async function removeReview() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/reviews/${deleteTarget.id}`);
      setReviews((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        setSelectedId("");
        setReview(null);
      }
      toast.success("Review deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete review", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · synthesis"
        title="Smart Literature Review"
        subtitle="Generate a thematic, citation-backed review from the project's stored analyses, gaps and trend metadata. Every section links back to the numbered references."
        actions={
          <button type="button" onClick={loadReviews} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadReviews} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={BookOpen}
          title="No research projects yet"
          description="Run a research project first so the review can synthesize stored papers, analyses and gaps."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel eyebrow="Generate" title="New review">
                <form onSubmit={generate} className="space-y-3">
                  <Field label="Focus (optional)" hint="Narrow the synthesis to a method, evaluation practice or debate.">
                    <textarea
                      value={focus}
                      onChange={(event) => setFocus(event.target.value)}
                      className="textarea min-h-[84px]"
                      maxLength={1000}
                      placeholder="e.g. evaluation methodology and reproducibility"
                    />
                  </Field>
                  <label className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                    <input
                      type="checkbox"
                      checked={includeTrends}
                      onChange={(event) => setIncludeTrends(event.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-gold-500"
                    />
                    <span>
                      <span className="block text-[11px] font-medium text-white/65">Include trend estimates</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-white/30">Adds a clearly labeled statistical estimate section.</span>
                    </span>
                  </label>
                  <button type="submit" className="btn-gold w-full" disabled={!projectId || generating}>
                    {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {generating ? "Synthesizing…" : "Generate review"}
                  </button>
                </form>
              </Panel>

              <Panel
                eyebrow="Archive"
                title="Generated reviews"
                actions={<span className="chip">{reviews.length}</span>}
                bodyClassName="p-2"
              >
                <div className="max-h-[460px] overflow-y-auto">
                  {loading && !reviews.length ? (
                    <div className="flex justify-center py-8"><Spinner /></div>
                  ) : reviews.length ? (
                    reviews.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-start gap-2 rounded-lg px-2.5 py-2.5 transition",
                          selectedId === item.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                        )}
                      >
                        <button type="button" onClick={() => setSelectedId(item.id)} className="min-w-0 flex-1 text-left">
                          <span className={cn("block text-[11.5px] font-medium leading-5", selectedId === item.id ? "text-gold-200" : "text-white/65")}>
                            {truncate(item.title, 78)}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px] uppercase tracking-wider text-white/25">
                            <span>{item.citations_count} refs</span>
                            <span>·</span>
                            <span>{item.generated_by}</span>
                            <span>·</span>
                            <span>{timeAgo(item.created_at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete review"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-[11px] text-white/30">No reviews generated yet.</p>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              {detailLoading && !review ? (
                <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
              ) : review ? (
                <>
                  <Panel
                    eyebrow={review.focus ? `Focus · ${review.focus}` : "Full review"}
                    title={review.title}
                    actions={
                      <>
                        <button type="button" onClick={() => download("pdf")} className="btn-ghost btn-sm" disabled={!review.has_pdf || downloading === "pdf"}>
                          {downloading === "pdf" ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} PDF
                        </button>
                        <button type="button" onClick={() => download("docx")} className="btn-ghost btn-sm" disabled={!review.has_docx || downloading === "docx"}>
                          {downloading === "docx" ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} DOCX
                        </button>
                      </>
                    }
                  >
                    <div className="mb-4 flex flex-wrap items-center gap-1.5">
                      <Tag tone="gold">{review.citations_count} references</Tag>
                      <Tag tone="slate">{review.generated_by}</Tag>
                      <Tag tone="blue">{formatDate(review.created_at)}</Tag>
                      {review.has_pdf ? <Tag tone="green">PDF</Tag> : null}
                      {review.has_docx ? <Tag tone="green">DOCX</Tag> : null}
                    </div>
                    {review.summary ? <p className="mb-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[12px] leading-6 text-white/55">{review.summary}</p> : null}
                    {review.themes?.length ? (
                      <div className="mb-4 flex flex-wrap gap-1.5">
                        {review.themes.map((theme) => (
                          <span key={theme.term} className="chip">
                            {theme.term} <span className="text-white/25">{theme.count}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <MarkdownView content={review.content_markdown || ""} />
                  </Panel>
                  <Notice tone="warning" title="Verify before citing">
                    The review is assembled from stored abstracts, full-text analyses and deterministic theme extraction. Coverage depends on the retrieval scope. Check every claim and reference in the source paper before submission.
                  </Notice>
                </>
              ) : (
                <EmptyState
                  icon={FileText}
                  title="Select or generate a review"
                  description="A generated review includes thematic synthesis, a methodology comparison table, evidence-linked gaps and formatted references."
                  action={
                    <button type="button" onClick={generate} className="btn-gold" disabled={!projectId || generating}>
                      <Sparkles size={14} /> Generate from project
                    </button>
                  }
                />
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={removeReview}
        busy={deleting}
        title="Delete this review?"
        description={deleteTarget ? `“${truncate(deleteTarget.title, 90)}” and its PDF/DOCX exports will be removed.` : ""}
      />
    </div>
  );
}
