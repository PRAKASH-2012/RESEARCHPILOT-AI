import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Download,
  GitBranch,
  Image,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import api, { downloadFile, getApiError } from "../services/api";
import { fetchBlobUrl, useProjectPapers } from "../hooks/useProjectPapers";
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
import { cn, timeAgo, truncate } from "../utils/format";

export default function MethodologyDiagrams() {
  useDocumentTitle("Methodology Diagrams");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const { papers } = useProjectPapers(projectId);
  const [diagrams, setDiagrams] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [diagram, setDiagram] = useState(null);
  const [paperId, setPaperId] = useState("");
  const [title, setTitle] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadDiagrams = useCallback(async () => {
    if (!projectId) {
      setDiagrams([]);
      setSelectedId("");
      setDiagram(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/diagrams", { params: { project_id: projectId } });
      const items = data.items || [];
      setDiagrams(items);
      setSelectedId((current) => (current && items.some((item) => item.id === current) ? current : items[0]?.id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not load methodology diagrams."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadDiagrams();
  }, [loadDiagrams]);

  useEffect(() => {
    if (!selectedId) {
      setDiagram(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .get(`/diagrams/${selectedId}`)
      .then(({ data }) => {
        if (!cancelled) setDiagram(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load the diagram."));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    if (!diagram?.has_svg) {
      setImageUrl("");
      return undefined;
    }
    let cancelled = false;
    let objectUrl = "";
    fetchBlobUrl(`/diagrams/${diagram.id}/image?format=svg`)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setImageUrl(url);
      })
      .catch(() => {
        if (!cancelled) setImageUrl("");
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [diagram?.id, diagram?.has_svg]);

  async function generate(event) {
    event?.preventDefault();
    if (!projectId) return;
    setGenerating(true);
    setError("");
    try {
      const { data } = await api.post("/diagrams/generate", {
        project_id: projectId,
        paper_id: paperId || null,
        title: title.trim() || null,
      });
      setDiagram(data);
      setSelectedId(data.id);
      setDiagrams((current) => [data, ...current.filter((item) => item.id !== data.id)]);
      toast.success("Methodology diagram generated", `${data.step_count} steps · ${data.has_png ? "SVG + PNG" : "SVG"}`);
    } catch (err) {
      setError(getApiError(err, "Could not generate the diagram."));
    } finally {
      setGenerating(false);
    }
  }

  async function download(format) {
    if (!diagram) return;
    setDownloading(format);
    try {
      await downloadFile(`/diagrams/${diagram.id}/image?format=${format}`, `ResearchPilot_Methodology_${diagram.id.slice(0, 8)}.${format}`);
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch (err) {
      toast.error("Download failed", getApiError(err));
    } finally {
      setDownloading("");
    }
  }

  async function removeDiagram() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/diagrams/${deleteTarget.id}`);
      setDiagrams((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        setSelectedId("");
        setDiagram(null);
      }
      toast.success("Diagram deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete diagram", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · methods"
        title="Methodology Diagrams"
        subtitle="Turn a stored paper analysis into a step-by-step methodology flow with evidence labels. The diagram summarizes reported methods; it is not a verified reproduction of the authors' figure."
        actions={
          <button type="button" onClick={loadDiagrams} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadDiagrams} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={GitBranch}
          title="No research projects yet"
          description="Methodology diagrams are generated from stored paper analyses in a project."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[350px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel eyebrow="Generate" title="New methodology flow">
                <form onSubmit={generate} className="space-y-3">
                  <Field label="Paper (optional)" hint="Without a paper, the strongest analyzed paper in the project is used.">
                    <select value={paperId} onChange={(event) => setPaperId(event.target.value)} className="select">
                      <option value="">Best available analysis</option>
                      {papers.map((paper) => <option key={paper.id} value={paper.id}>{truncate(paper.title, 80)}</option>)}
                    </select>
                  </Field>
                  <Field label="Diagram title (optional)">
                    <input
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      className="input"
                      maxLength={400}
                      placeholder="e.g. Retrieval and reranking pipeline"
                    />
                  </Field>
                  <button type="submit" className="btn-gold w-full" disabled={!projectId || generating}>
                    {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {generating ? "Drawing…" : "Generate diagram"}
                  </button>
                </form>
              </Panel>

              <Panel eyebrow="Archive" title="Generated diagrams" actions={<span className="chip">{diagrams.length}</span>} bodyClassName="p-2">
                <div className="max-h-[400px] overflow-y-auto">
                  {loading && !diagrams.length ? (
                    <div className="flex justify-center py-8"><Spinner /></div>
                  ) : diagrams.length ? (
                    diagrams.map((item) => (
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
                            <span>{item.step_count} steps</span>
                            <span>·</span>
                            <span>{item.has_png ? "SVG/PNG" : "SVG"}</span>
                            <span>·</span>
                            <span>{timeAgo(item.created_at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete diagram"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-[11px] text-white/30">No diagrams generated yet.</p>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              {detailLoading && !diagram ? (
                <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
              ) : diagram ? (
                <>
                  <Panel
                    eyebrow="Diagram"
                    title={diagram.title}
                    actions={
                      <>
                        <button type="button" onClick={() => download("svg")} className="btn-ghost btn-sm" disabled={!diagram.has_svg || downloading === "svg"}>
                          {downloading === "svg" ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />} SVG
                        </button>
                        <button type="button" onClick={() => download("png")} className="btn-ghost btn-sm" disabled={!diagram.has_png || downloading === "png"}>
                          {downloading === "png" ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />} PNG
                        </button>
                      </>
                    }
                  >
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      <Tag tone="gold">{diagram.step_count} steps</Tag>
                      <Tag tone="slate">{diagram.generated_by}</Tag>
                      {diagram.paper_id ? <Tag tone="blue">Paper-linked</Tag> : <Tag tone="blue">Project-level</Tag>}
                    </div>
                    {imageUrl ? (
                      <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-black/30">
                        <img src={imageUrl} alt={`Methodology diagram: ${diagram.title}`} className="h-auto w-full" />
                      </div>
                    ) : (
                      <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-white/10 text-white/30">
                        <Image size={22} />
                      </div>
                    )}
                  </Panel>

                  <Panel eyebrow="Evidence trace" title="Steps and provenance" actions={<span className="chip">{diagram.steps?.length || 0}</span>} bodyClassName="p-3">
                    <div className="space-y-2">
                      {(diagram.steps || []).map((step, index) => (
                        <div key={`${step.title}-${index}`} className="flex gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gold-500/25 bg-gold-500/10 font-mono text-[10px] font-semibold text-gold-300">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-[11.5px] font-semibold text-white/70">{step.title}</h3>
                              <Tag tone={step.evidence?.includes("not stated") ? "amber" : "green"}>{step.evidence || "analysis"}</Tag>
                            </div>
                            <p className="mt-1 text-[10.5px] leading-5 text-white/45">{step.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Panel>

                  <Notice tone="warning" title="Assistive summary">
                    The flow is extracted from the stored analysis for the selected paper. Missing details are marked “not stated” rather than invented. Verify the method against the original publication before reuse.
                  </Notice>
                </>
              ) : (
                <EmptyState
                  icon={GitBranch}
                  title="No diagram selected"
                  description="Choose a paper or use the best available analysis, then generate a methodology flow."
                  action={
                    <button type="button" onClick={generate} className="btn-gold" disabled={!projectId || generating}>
                      <Sparkles size={14} /> Generate diagram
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
        onConfirm={removeDiagram}
        busy={deleting}
        title="Delete this diagram?"
        description={deleteTarget ? `“${truncate(deleteTarget.title, 90)}” and its SVG/PNG files will be removed.` : ""}
      />
    </div>
  );
}
