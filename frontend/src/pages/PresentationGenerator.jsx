import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Download,
  FileDown,
  LayoutTemplate,
  Loader2,
  Presentation,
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
import { Field, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDate, timeAgo, truncate } from "../utils/format";

const THEMES = [
  { id: "midnight", label: "Midnight", description: "Dark editorial deck with gold accents", swatch: ["#0B0F14", "#D3A63F", "#6FA8DC"] },
  { id: "ivory", label: "Ivory", description: "Light academic deck for printing", swatch: ["#F7F3EA", "#A67C2E", "#3B6E8F"] },
];

export default function PresentationGenerator() {
  useDocumentTitle("AI Presentation Generator");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [presentations, setPresentations] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [presentation, setPresentation] = useState(null);
  const [title, setTitle] = useState("");
  const [theme, setTheme] = useState("midnight");
  const [slideLimit, setSlideLimit] = useState(12);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadPresentations = useCallback(async () => {
    if (!projectId) {
      setPresentations([]);
      setSelectedId("");
      setPresentation(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/presentations", { params: { project_id: projectId } });
      const items = data.items || [];
      setPresentations(items);
      setSelectedId((current) => (current && items.some((item) => item.id === current) ? current : items[0]?.id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not load presentations."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadPresentations();
  }, [loadPresentations]);

  useEffect(() => {
    if (!selectedId) {
      setPresentation(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .get(`/presentations/${selectedId}`)
      .then(({ data }) => {
        if (!cancelled) setPresentation(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load the presentation outline."));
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
      const { data } = await api.post("/presentations/generate", {
        project_id: projectId,
        title: title.trim() || null,
        theme,
        slide_limit: Number(slideLimit),
      });
      setPresentation(data);
      setSelectedId(data.id);
      setPresentations((current) => [data, ...current.filter((item) => item.id !== data.id)]);
      toast.success("Presentation generated", `${data.slide_count} slides · ${data.theme} theme`);
    } catch (err) {
      setError(getApiError(err, "Could not generate the presentation."));
    } finally {
      setGenerating(false);
    }
  }

  async function download() {
    if (!presentation) return;
    setDownloading(true);
    try {
      await downloadFile(`/presentations/${presentation.id}/download`, `ResearchPilot_Presentation_${presentation.id.slice(0, 8)}.pptx`);
      toast.success("PPTX downloaded");
    } catch (err) {
      toast.error("Download failed", getApiError(err));
    } finally {
      setDownloading(false);
    }
  }

  async function removePresentation() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/presentations/${deleteTarget.id}`);
      setPresentations((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        setSelectedId("");
        setPresentation(null);
      }
      toast.success("Presentation deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete presentation", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · communication"
        title="AI Presentation Generator"
        subtitle="Turn the project corpus into an evidence-linked PowerPoint deck. Every slide is generated from stored papers, analyses, gaps and trend estimates."
        actions={
          <button type="button" onClick={loadPresentations} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadPresentations} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={Presentation}
          title="No research projects yet"
          description="Generate a deck from a project with stored papers and analyses."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[370px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel eyebrow="Generate" title="New deck">
                <form onSubmit={generate} className="space-y-3">
                  <Field label="Deck title (optional)">
                    <input
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      className="input"
                      maxLength={400}
                      placeholder="e.g. Evidence review for the group meeting"
                    />
                  </Field>
                  <div>
                    <span className="label">Theme</span>
                    <div className="grid grid-cols-2 gap-2">
                      {THEMES.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTheme(item.id)}
                          className={cn(
                            "rounded-xl border p-2.5 text-left transition",
                            theme === item.id ? "border-gold-500/40 bg-gold-500/[0.08]" : "border-white/10 bg-white/[0.02] hover:border-white/20",
                          )}
                        >
                          <span className="flex gap-1">
                            {item.swatch.map((color) => <span key={color} className="h-3 w-3 rounded-full border border-white/10" style={{ backgroundColor: color }} />)}
                          </span>
                          <span className="mt-1.5 block text-[11px] font-semibold text-white/70">{item.label}</span>
                          <span className="mt-0.5 block text-[9px] leading-4 text-white/30">{item.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <Field label={`Slide limit · ${slideLimit}`} hint="The generator keeps title and references slides while trimming the middle.">
                    <input
                      type="range"
                      min={6}
                      max={18}
                      value={slideLimit}
                      onChange={(event) => setSlideLimit(event.target.value)}
                      className="w-full accent-gold-500"
                    />
                  </Field>
                  <button type="submit" className="btn-gold w-full" disabled={!projectId || generating}>
                    {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {generating ? "Building deck…" : "Generate PPTX"}
                  </button>
                </form>
              </Panel>

              <Panel eyebrow="Archive" title="Generated decks" actions={<span className="chip">{presentations.length}</span>} bodyClassName="p-2">
                <div className="max-h-[400px] overflow-y-auto">
                  {loading && !presentations.length ? (
                    <div className="flex justify-center py-8"><Spinner /></div>
                  ) : presentations.length ? (
                    presentations.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-start gap-2 rounded-lg px-2.5 py-2.5 transition",
                          selectedId === item.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                        )}
                      >
                        <button type="button" onClick={() => setSelectedId(item.id)} className="min-w-0 flex-1 text-left">
                          <span className={cn("block text-[11.5px] font-medium leading-5", selectedId === item.id ? "text-gold-200" : "text-white/65")}>
                            {truncate(item.title, 72)}
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1.5 text-[9px] uppercase tracking-wider text-white/25">
                            <span>{item.slide_count} slides</span>
                            <span>·</span>
                            <span>{item.theme}</span>
                            <span>·</span>
                            <span>{timeAgo(item.created_at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete presentation"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-[11px] text-white/30">No presentations generated yet.</p>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              {detailLoading && !presentation ? (
                <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
              ) : presentation ? (
                <>
                  <Panel
                    eyebrow="Outline preview"
                    title={presentation.title}
                    actions={
                      <>
                        <Tag tone="gold">{presentation.slide_count} slides</Tag>
                        <button type="button" onClick={download} className="btn-gold btn-sm" disabled={!presentation.has_pptx || downloading}>
                          {downloading ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Download PPTX
                        </button>
                      </>
                    }
                  >
                    <div className="mb-3 flex flex-wrap items-center gap-1.5">
                      <Tag tone="slate">{presentation.theme}</Tag>
                      <Tag tone="blue">{presentation.generated_by}</Tag>
                      <Tag tone="green">{formatDate(presentation.created_at)}</Tag>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(presentation.outline || []).map((slide, index) => (
                        <article
                          key={`${slide.title}-${index}`}
                          className={cn(
                            "overflow-hidden rounded-xl border p-3.5",
                            slide.kind === "title" ? "border-gold-500/25 bg-gradient-to-br from-gold-500/[0.12] to-white/[0.02]" : "border-white/[0.07] bg-white/[0.02]",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[9px] text-gold-400/70">SLIDE {index + 1}</span>
                            {slide.kind === "title" ? <Tag tone="gold">Title</Tag> : null}
                          </div>
                          <h3 className="mt-1.5 font-display text-[13px] font-semibold leading-5 text-white">{slide.title}</h3>
                          {slide.subtitle ? <p className="mt-1 text-[10px] leading-4 text-white/40">{slide.subtitle}</p> : null}
                          <ul className="mt-2 space-y-1">
                            {(slide.bullets || []).slice(0, 5).map((bullet, bulletIndex) => (
                              <li key={bulletIndex} className="flex gap-1.5 text-[10px] leading-4 text-white/50">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                                <span>{bullet}</span>
                              </li>
                            ))}
                          </ul>
                          {slide.footnote ? <p className="mt-2 border-t border-white/[0.05] pt-1.5 text-[9px] leading-4 text-white/25">{slide.footnote}</p> : null}
                        </article>
                      ))}
                    </div>
                  </Panel>
                  <Notice tone="warning" title="Generated narrative">
                    Slides are assembled from stored analyses and deterministic extraction. The trend slide is a labeled estimate, and gaps are suggestions rather than verified novelty claims. Check every figure and citation before presenting.
                  </Notice>
                </>
              ) : (
                <EmptyState
                  icon={LayoutTemplate}
                  title="No deck selected"
                  description="Generate a presentation from this project or select an existing deck."
                  action={
                    <button type="button" onClick={generate} className="btn-gold" disabled={!projectId || generating}>
                      <FileDown size={14} /> Generate from project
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
        onConfirm={removePresentation}
        busy={deleting}
        title="Delete this presentation?"
        description={deleteTarget ? `“${truncate(deleteTarget.title, 90)}” and its PPTX file will be removed.` : ""}
      />
    </div>
  );
}
