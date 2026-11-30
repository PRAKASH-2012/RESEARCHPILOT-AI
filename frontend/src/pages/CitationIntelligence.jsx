import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  BookMarked,
  Link2,
  Loader2,
  Quote,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import { SourceDonutChart } from "../components/ResearchChart";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, truncate } from "../utils/format";

export default function CitationIntelligence() {
  useDocumentTitle("Citation Intelligence");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [error, setError] = useState("");
  const [selectedPaperId, setSelectedPaperId] = useState("");

  const loadData = useCallback(async () => {
    if (!projectId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data: response } = await api.get(`/citations/intelligence/${projectId}`);
      setData(response);
      setSelectedPaperId((current) => (current && response.papers?.some((paper) => paper.paper_id === current) ? current : response.papers?.[0]?.paper_id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not compute citation intelligence."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function enrich() {
    if (!projectId) return;
    setEnriching(true);
    setError("");
    try {
      const { data: response } = await api.post("/citations/enrich", { project_id: projectId });
      if (response.intelligence) setData(response.intelligence);
      if (response.updated) {
        toast.success("Citation profiles enriched", `${response.updated} updated · ${response.skipped} skipped`);
      } else {
        toast.warning("No profiles updated", (response.errors || [])[0] || "No DOI or arXiv IDs were available.");
      }
    } catch (err) {
      setError(getApiError(err, "Semantic Scholar enrichment failed. The internal analysis is still available."));
    } finally {
      setEnriching(false);
    }
  }

  const selectedPaper = useMemo(
    () => (data?.papers || []).find((paper) => paper.paper_id === selectedPaperId),
    [data, selectedPaperId],
  );
  const profile = selectedPaper?.profile;
  const sourceChart = useMemo(
    () => (data?.by_source || []).map((item) => ({ source: item.name, count: item.count })),
    [data],
  );

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · bibliometrics"
        title="Citation Intelligence"
        subtitle="Rank papers by influence signals, inspect citation velocity, semantic coupling and optional Semantic Scholar reference/citing-paper profiles."
        actions={
          <>
            <button type="button" onClick={loadData} className="btn-ghost" disabled={!projectId || loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button type="button" onClick={enrich} className="btn-gold" disabled={!projectId || enriching}>
              {enriching ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Enrich via S2
            </button>
          </>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadData} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={Quote}
          title="No research projects yet"
          description="Citation intelligence is computed from the papers stored in a project."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="sm:max-w-md sm:flex-1" />
            <div className="flex flex-wrap gap-1.5">
              <Tag tone="gold">{data?.metrics?.papers || 0} papers</Tag>
              <Tag tone="blue">{data?.metrics?.total_citations || 0} citations</Tag>
              <Tag tone={data?.metrics?.enriched_profiles ? "green" : "slate"}>{data?.metrics?.enriched_profiles || 0} enriched</Tag>
            </div>
          </div>

          {loading && !data ? (
            <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
          ) : data ? (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <MiniStat label="Papers" value={data.metrics?.papers ?? 0} hint="In the citation set" accent />
                <MiniStat label="Total citations" value={data.metrics?.total_citations ?? 0} hint="Source metadata" />
                <MiniStat label="Median" value={data.metrics?.median_citations ?? 0} hint="Per paper" />
                <MiniStat label="Average" value={data.metrics?.avg_citations ?? 0} hint="Per paper" />
                <MiniStat label="Enriched" value={data.metrics?.enriched_profiles ?? 0} hint={`${data.metrics?.profiles_with_errors || 0} profile errors`} />
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
                <div className="space-y-4">
                  <Panel eyebrow="Influence ranking" title="Paper-level metrics" actions={<span className="chip">{data.papers?.length || 0}</span>} bodyClassName="p-0">
                    <div className="table-shell border-0">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Paper</th>
                            <th>Year</th>
                            <th>Citations</th>
                            <th>Velocity</th>
                            <th>Influence</th>
                            <th>Profile</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(data.papers || []).map((paper) => (
                            <tr
                              key={paper.paper_id}
                              onClick={() => setSelectedPaperId(paper.paper_id)}
                              className={cn("cursor-pointer", selectedPaperId === paper.paper_id && "bg-gold-500/[0.05]")}
                            >
                              <td className="max-w-[340px]">
                                <span className="block text-[11px] font-medium leading-5 text-white/70">{truncate(paper.title, 120)}</span>
                                <span className="text-[9.5px] text-white/25">{paper.venue || paper.source}</span>
                              </td>
                              <td>{paper.year || "—"}</td>
                              <td className="font-mono text-gold-300/80">{paper.citation_count}</td>
                              <td>{paper.citation_velocity}</td>
                              <td>
                                <div className="flex items-center gap-2">
                                  <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.06]">
                                    <div className="h-full rounded-full bg-gradient-to-r from-gold-600 to-gold-300" style={{ width: `${Math.min(100, paper.influence_score)}%` }} />
                                  </div>
                                  <span className="text-[10px] text-white/40">{paper.influence_score}</span>
                                </div>
                              </td>
                              <td>
                                {paper.profile ? (
                                  <Tag tone={paper.profile.error ? "amber" : "green"}>{paper.profile.error ? "error" : paper.profile.source}</Tag>
                                ) : (
                                  <Tag tone="slate">internal</Tag>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <Panel eyebrow="Semantic coupling" title="Shared methods and terms" actions={<span className="chip">{data.coupling?.length || 0}</span>} bodyClassName="p-3">
                      <div className="max-h-[320px] space-y-2 overflow-y-auto">
                        {(data.coupling || []).map((edge, index) => (
                          <div key={`${edge.source}-${edge.target}-${index}`} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-2.5">
                            <div className="flex items-center gap-2">
                              <Link2 size={12} className="shrink-0 text-gold-400/70" />
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-gold-300/70">weight {edge.weight}</span>
                            </div>
                            <p className="mt-1 text-[10.5px] leading-4 text-white/55">{truncate(edge.source_title, 80)}</p>
                            <p className="text-[10.5px] leading-4 text-white/55">{truncate(edge.target_title, 80)}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {(edge.shared_methods || []).map((method) => <Tag key={method} tone="blue">{truncate(method, 26)}</Tag>)}
                              {(edge.shared_terms || []).slice(0, 4).map((term) => <Tag key={term} tone="slate">{term}</Tag>)}
                            </div>
                          </div>
                        ))}
                        {!data.coupling?.length ? <p className="py-6 text-center text-[10.5px] text-white/30">No strong semantic coupling was found.</p> : null}
                      </div>
                    </Panel>

                    <Panel eyebrow="Retrieval mix" title="Sources">
                      <SourceDonutChart data={sourceChart} height={200} />
                      <p className="mb-2 mt-4 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Venues</p>
                      <div className="space-y-1">
                        {(data.by_venue || []).slice(0, 8).map((item) => (
                          <div key={item.name} className="flex gap-2 text-[10px] text-white/40">
                            <span className="min-w-0 flex-1 truncate">{item.name}</span>
                            <span className="text-white/25">{item.count}</span>
                          </div>
                        ))}
                      </div>
                    </Panel>
                  </div>

                  {data.external_network?.nodes?.length ? (
                    <Panel eyebrow="Semantic Scholar" title="External reference and citation network" actions={<span className="chip">{data.external_network.nodes.length} nodes</span>} bodyClassName="p-3">
                      <div className="max-h-[300px] overflow-y-auto">
                        {(data.external_network.nodes || []).slice(0, 40).map((node) => (
                          <div key={node.id} className="flex items-center gap-2 border-b border-white/[0.04] px-1 py-1.5 last:border-0">
                            <Tag tone={node.type === "reference" ? "blue" : "green"}>{node.type}</Tag>
                            <span className="min-w-0 flex-1 truncate text-[10.5px] text-white/50">{node.label}</span>
                            <span className="text-[9px] text-white/25">{node.year || "—"} · {node.citation_count || 0}</span>
                          </div>
                        ))}
                      </div>
                    </Panel>
                  ) : null}
                </div>

                <div className="space-y-4">
                  <Panel eyebrow="Profile" title={selectedPaper ? truncate(selectedPaper.title, 70) : "Select a paper"}>
                    {selectedPaper ? (
                      <div>
                        <div className="flex flex-wrap gap-1.5">
                          <Tag tone="gold">influence {selectedPaper.influence_score}</Tag>
                          <Tag tone="blue">velocity {selectedPaper.citation_velocity}</Tag>
                          {selectedPaper.doi ? <Tag tone="slate">DOI</Tag> : null}
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <MiniStat label="Citations" value={selectedPaper.citation_count} />
                          <MiniStat label="Year" value={selectedPaper.year || "—"} />
                        </div>
                        {profile ? (
                          <>
                            <div className="mt-3 grid grid-cols-2 gap-2">
                              <MiniStat label="References" value={profile.reference_count ?? "—"} hint="Semantic Scholar" />
                              <MiniStat label="Influential" value={profile.influential_citation_count ?? "—"} hint="Citation count" />
                            </div>
                            {profile.error ? <Notice tone="warning" className="mt-3">{profile.error}</Notice> : null}
                            <p className="mb-1.5 mt-4 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">References</p>
                            <div className="max-h-[180px] space-y-1 overflow-y-auto">
                              {(profile.references || []).slice(0, 20).map((item, index) => (
                                <p key={`${item.title}-${index}`} className="text-[10px] leading-4 text-white/40">{truncate(item.title, 110)} <span className="text-white/20">· {item.year || "—"}</span></p>
                              ))}
                              {!profile.references?.length ? <p className="text-[10px] text-white/25">No reference records returned.</p> : null}
                            </div>
                            <p className="mb-1.5 mt-4 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Cited by</p>
                            <div className="max-h-[180px] space-y-1 overflow-y-auto">
                              {(profile.citations || []).slice(0, 20).map((item, index) => (
                                <p key={`${item.title}-${index}`} className="text-[10px] leading-4 text-white/40">{truncate(item.title, 110)} <span className="text-white/20">· {item.year || "—"}</span></p>
                              ))}
                              {!profile.citations?.length ? <p className="text-[10px] text-white/25">No citing-paper records returned.</p> : null}
                            </div>
                          </>
                        ) : (
                          <Notice tone="info" className="mt-3" title="No external profile yet">
                            Run “Enrich via S2” to fetch references and citing papers when a DOI or arXiv ID is available.
                          </Notice>
                        )}
                        <Link to={`/library?paper=${selectedPaper.paper_id}`} className="btn-ghost btn-sm mt-3 w-full">
                          Open paper <ArrowUpRight size={11} />
                        </Link>
                      </div>
                    ) : (
                      <p className="text-[11.5px] leading-6 text-white/35">Select a paper row to inspect its external profile.</p>
                    )}
                  </Panel>

                  <Panel eyebrow="Enrichment" title="Provider notes">
                    <div className="flex items-start gap-2 text-[10.5px] leading-5 text-white/40">
                      <BookMarked size={14} className="mt-0.5 shrink-0 text-gold-400/70" />
                      <p>Semantic Scholar is optional and rate-limited on the free tier. Enrichment updates stored profiles but never overwrites the source citation count used for internal ranking.</p>
                    </div>
                  </Panel>
                </div>
              </div>

              <Notice tone="warning" className="mt-4" title="Citation metadata is not impact">
                {data.disclaimer}
              </Notice>
            </>
          ) : (
            <EmptyState
              icon={Quote}
              title="No citation data available"
              description="Add papers with citation metadata to this project, then refresh."
              action={<Link to={`/library?project=${projectId}`} className="btn-ghost">Open library</Link>}
            />
          )}
        </>
      )}
    </div>
  );
}
