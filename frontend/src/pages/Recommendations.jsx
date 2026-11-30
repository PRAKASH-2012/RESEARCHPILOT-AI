import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  ThumbsDown,
  Wand2,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, truncate } from "../utils/format";

export default function Recommendations() {
  useDocumentTitle("Personalized Recommendations");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [data, setData] = useState(null);
  const [includeExternal, setIncludeExternal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [savedIds, setSavedIds] = useState([]);

  const loadRecommendations = useCallback(async () => {
    if (!projectId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data: response } = await api.get("/recommendations", {
        params: { project_id: projectId, include_external: includeExternal, limit: 18 },
      });
      setData(response);
      setSavedIds((current) => current.filter((id) => response.items?.some((item) => item.paper_id === id)));
    } catch (err) {
      setError(getApiError(err, "Could not compute recommendations."));
    } finally {
      setLoading(false);
    }
  }, [projectId, includeExternal]);

  useEffect(() => {
    loadRecommendations();
  }, [loadRecommendations]);

  async function feedback(item, action) {
    if (!item.paper_id) return;
    setBusyId(item.paper_id);
    try {
      await api.post(`/recommendations/${item.paper_id}/feedback`, { action });
      if (action === "dismiss") {
        setData((current) => ({ ...current, items: (current.items || []).filter((entry) => entry.paper_id !== item.paper_id) }));
        toast.info("Recommendation dismissed", "It will not be suggested again.");
      } else {
        setSavedIds((current) => [...new Set([...current, item.paper_id])]);
        toast.success("Paper saved", "It is now marked as saved in your library.");
      }
    } catch (err) {
      toast.error("Could not save feedback", getApiError(err));
    } finally {
      setBusyId("");
    }
  }

  const items = data?.items || [];
  const externalCount = useMemo(() => items.filter((item) => item.kind === "external").length, [items]);

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · discovery"
        title="Personalized Recommendations"
        subtitle="Rank papers from your library (and optionally arXiv) against this project's terms, methods, recency and citation metadata. Relevance is a heuristic, not a quality judgment."
        actions={
          <button type="button" onClick={loadRecommendations} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadRecommendations} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={Wand2}
          title="No research projects yet"
          description="Recommendations are scored against a project profile built from its papers, analyses, keywords and saved items."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="sm:max-w-md sm:flex-1" />
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-[11px] text-white/50">
              <input
                type="checkbox"
                checked={includeExternal}
                onChange={(event) => setIncludeExternal(event.target.checked)}
                className="h-3.5 w-3.5 accent-gold-500"
              />
              Include arXiv discoveries
            </label>
          </div>

          {loading && !data ? (
            <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
          ) : data ? (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <MiniStat label="Recommendations" value={items.length} hint="Ranked candidates" accent />
                <MiniStat label="Library candidates" value={data.library_candidates || 0} hint="Across other projects" />
                <MiniStat label="arXiv candidates" value={data.external_candidates || 0} hint={includeExternal ? "External search enabled" : "Enable above"} />
                <MiniStat label="Dismissed" value={data.dismissed_count || 0} hint="Feedback remembered" />
              </div>

              {data.external_error ? (
                <ErrorBanner message={`arXiv discovery failed: ${data.external_error}. Library recommendations are still shown.`} className="mb-4" />
              ) : null}

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_310px]">
                <div className="space-y-3">
                  {items.length ? (
                    items.map((item) => (
                      <article key={`${item.kind}-${item.paper_id || item.title}`} className="glass glass-hover p-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Tag tone={item.kind === "external" ? "blue" : "gold"}>{item.kind === "external" ? "arXiv" : "Library"}</Tag>
                          <Tag tone="slate">{item.source || "unknown"}</Tag>
                          {item.year ? <Tag tone="slate">{item.year}</Tag> : null}
                          <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-gold-500/25 bg-gold-500/10 px-2.5 py-1 text-[10px] font-semibold text-gold-200">
                            <Sparkles size={10} /> {item.score}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-[14px] font-semibold leading-6 text-white">
                          {item.url ? (
                            <a href={item.url} target="_blank" rel="noreferrer" className="hover:text-gold-200">{item.title}</a>
                          ) : item.title}
                        </h3>
                        <p className="mt-1 text-[10.5px] text-white/30">
                          {(item.authors || []).slice(0, 4).join(", ") || "Authors unavailable"}
                          {item.venue ? ` · ${item.venue}` : ""}
                          {item.citation_count ? ` · ${item.citation_count} citations` : ""}
                        </p>
                        {item.abstract ? <p className="mt-2 text-[11px] leading-5 text-white/45">{truncate(item.abstract, 320)}</p> : null}
                        <div className="mt-2 rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-2">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/25">Why this was suggested</p>
                          <p className="mt-0.5 text-[10.5px] leading-5 text-white/45">{item.reason}</p>
                          {item.matched_terms?.length ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {item.matched_terms.map((term) => <Tag key={term} tone="slate">{term}</Tag>)}
                            </div>
                          ) : null}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {item.kind === "library" ? (
                            <>
                              <Link to={`/library?paper=${item.paper_id}`} className="btn-ghost btn-sm">
                                Open paper <ExternalLink size={10} />
                              </Link>
                              <button
                                type="button"
                                onClick={() => feedback(item, "save")}
                                className="btn-ghost btn-sm"
                                disabled={busyId === item.paper_id || savedIds.includes(item.paper_id)}
                              >
                                {busyId === item.paper_id ? <Loader2 size={11} className="animate-spin" /> : savedIds.includes(item.paper_id) ? <BookmarkCheck size={11} /> : <Bookmark size={11} />}
                                {savedIds.includes(item.paper_id) ? "Saved" : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => feedback(item, "dismiss")}
                                className="btn-subtle btn-sm text-white/40 hover:text-red-300"
                                disabled={busyId === item.paper_id}
                              >
                                <ThumbsDown size={11} /> Dismiss
                              </button>
                            </>
                          ) : (
                            <a href={item.url || item.pdf_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                              View on arXiv <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      </article>
                    ))
                  ) : (
                    <EmptyState
                      icon={Wand2}
                      title="No recommendations passed the relevance threshold"
                      description="Add more papers or analyses to this project, enable arXiv discovery, or clear dismissed feedback."
                      action={<Link to={`/library?project=${projectId}`} className="btn-ghost">Open library</Link>}
                    />
                  )}
                </div>

                <div className="space-y-4">
                  <Panel eyebrow="Project profile" title="Scoring signals">
                    <p className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Terms</p>
                    <div className="flex flex-wrap gap-1">
                      {(data.profile_terms || []).map((term) => <Tag key={term} tone="gold">{term}</Tag>)}
                    </div>
                    <p className="mb-1.5 mt-4 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Methods</p>
                    <div className="flex flex-wrap gap-1">
                      {(data.profile_methods || []).map((method) => <Tag key={method} tone="blue">{method}</Tag>)}
                    </div>
                    <p className="mt-4 text-[10px] leading-5 text-white/30">
                      Scores combine term coverage, recency, citation metadata and method overlap. They do not measure scientific quality or novelty.
                    </p>
                  </Panel>
                  <Panel eyebrow="Scope" title="Result mix">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[10.5px] text-white/45">
                        <span>Library</span><span className="font-mono text-gold-300/80">{items.length - externalCount}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-white/45">
                        <span>arXiv</span><span className="font-mono text-sky-300/80">{externalCount}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-white/45">
                        <span>Dismissed feedback</span><span className="font-mono text-white/40">{data.dismissed_count || 0}</span>
                      </div>
                    </div>
                    <button type="button" onClick={loadRecommendations} className="btn-subtle btn-sm mt-3 w-full" disabled={loading}>
                      <RefreshCw size={11} className={loading ? "animate-spin" : ""} /> Refresh ranking
                    </button>
                  </Panel>
                </div>
              </div>

              <Notice tone="warning" className="mt-4" title="Heuristic ranking, not quality">
                {data.disclaimer}
              </Notice>
            </>
          ) : (
            <EmptyState
              icon={Wand2}
              title="No recommendation data"
              description="Add papers to this project so a profile can be built."
              action={<Link to={`/library?project=${projectId}`} className="btn-ghost">Open library</Link>}
            />
          )}
        </>
      )}
    </div>
  );
}
