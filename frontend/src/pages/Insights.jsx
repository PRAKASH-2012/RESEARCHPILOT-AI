import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  FileSearch,
  FileText,
  GitCompareArrows,
  Info,
  Lightbulb,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import { PapersByYearChart, SourceDonutChart } from "../components/ResearchChart";
import { Spinner } from "../components/LoadingAnimation";
import { cn, pluralize, timeAgo, truncate } from "../utils/format";

function EvidenceMetric({ label, value, hint, accent = false }) {
  return (
    <div className={cn("rounded-xl border p-3.5", accent ? "border-gold-500/20 bg-gold-500/[0.06]" : "border-white/[0.06] bg-white/[0.02]")}>
      <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/30">{label}</p>
      <p className="mt-1 font-display text-xl font-semibold text-white">{value}</p>
      <p className="mt-0.5 text-[9.5px] leading-4 text-white/25">{hint}</p>
    </div>
  );
}

function GapCard({ gap }) {
  return (
    <article className="glass p-4">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-xs font-semibold leading-5 text-white/85">{gap.title}</h4>
        <span className="shrink-0 rounded-full border border-gold-500/25 bg-gold-500/10 px-2 py-0.5 text-[8.5px] font-semibold uppercase tracking-wider text-gold-300">
          Suggested · validate
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-5 text-white/45">{gap.description}</p>
      {gap.evidence?.length ? (
        <div className="mt-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/25">Cited evidence</p>
          <div className="mt-1.5 space-y-1.5">
            {gap.evidence.map((item, index) => (
              <Link
                key={`${item.paper_id}-${index}`}
                to={`/library?paper=${item.paper_id}`}
                className="flex gap-2 rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-2 text-[10.5px] leading-4 text-white/40 transition hover:border-gold-500/20 hover:text-white/65"
              >
                <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                <span>
                  <span className="text-white/60">{truncate(item.title, 110)}</span>
                  {item.limitation ? <span className="block text-white/30">{truncate(item.limitation, 160)}</span> : null}
                </span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
      {gap.supporting_limitations?.length ? (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {gap.supporting_limitations.slice(0, 4).map((limitation, index) => (
            <span key={index} className="chip max-w-full truncate" title={limitation}>
              {truncate(limitation, 70)}
            </span>
          ))}
        </div>
      ) : null}
      {gap.suggested_direction ? (
        <p className="mt-2.5 rounded-lg bg-gold-500/[0.05] px-2.5 py-2 text-[10.5px] leading-5 text-gold-100/70">
          <span className="font-semibold text-gold-200">Suggested direction: </span>
          {gap.suggested_direction}
        </p>
      ) : null}
      <p className="mt-2 text-[9px] uppercase tracking-wider text-white/20">Not a verified novelty claim · requires expert review</p>
    </article>
  );
}

export default function Insights() {
  useDocumentTitle("AI Insights");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/research", { params: { limit: 100 } })
      .then(({ data: payload }) => {
        const items = payload.items || [];
        setProjects(items);
        setProjectId((current) => current || items[0]?.id || "");
      })
      .catch((err) => setError(getApiError(err, "Could not load projects.")));
  }, []);

  const load = async (id) => {
    if (!id) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data: payload } = await api.get(`/insights/${id}`);
      setData(payload);
    } catch (err) {
      setError(getApiError(err, "Could not load insights for this project."));
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(projectId);
  }, [projectId]);

  const chooseProject = (value) => {
    setProjectId(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set("project", value);
    else next.delete("project");
    setSearchParams(next);
  };

  const evidence = data?.evidence_base;
  const trends = data?.trends;
  const comparison = data?.methodology_comparison;
  const gaps = data?.gaps || [];
  const disclosures = data?.disclosure;

  const authorDirections = useMemo(
    () => (data?.future_directions || []).filter((item) => item.label !== "suggestion"),
    [data],
  );
  const suggestedDirections = useMemo(
    () => (data?.future_directions || []).filter((item) => item.label === "suggestion"),
    [data],
  );

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Analytical layer"
        title="AI Insights"
        subtitle="Evidence-linked trends, method comparisons, recurring limitations and candidate research gaps — with explicit provenance."
        actions={
          <>
            <button type="button" onClick={() => load(projectId)} className="btn-ghost" disabled={loading || !projectId}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            {projectId ? (
              <button type="button" onClick={() => navigate(`/workspace?project=${projectId}`)} className="btn-gold">
                <FileText size={15} /> Open project
              </button>
            ) : null}
          </>
        }
      />

      <div className="glass mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <ProjectSelector
          projects={projects}
          value={projectId}
          onChange={chooseProject}
          label="Research project"
          className="w-full sm:max-w-md"
        />
        {data?.project ? (
          <div className="flex flex-wrap items-center gap-2 pb-1 sm:ml-auto">
            <StatusBadge status={data.project.status} />
            <span className="chip">{data.project.domain}</span>
            <span className="chip">{data.project.year_from}–{data.project.year_to}</span>
            <span className="text-[9.5px] uppercase tracking-wider text-white/20">Updated {timeAgo(data.project.updated_at)}</span>
          </div>
        ) : null}
      </div>

      <ErrorBanner message={error} onRetry={() => load(projectId)} className="mb-4" />

      {!projectId ? (
        <EmptyState
          icon={Lightbulb}
          title="Choose a research project"
          description="Insights are computed from stored papers, analyses, comparisons and gaps for a specific project."
          action={
            <Link to="/workspace?new=1" className="btn-gold btn-sm">
              <Sparkles size={12} /> Start a project
            </Link>
          }
        />
      ) : loading && !data ? (
        <div className="glass flex items-center justify-center py-24">
          <Spinner size={26} />
        </div>
      ) : data ? (
        <div className="space-y-4">
          {disclosures ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="flex gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-4">
                <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-300" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">Evidence-based</p>
                  <p className="mt-1 text-[11px] leading-5 text-emerald-100/60">{disclosures.evidence_based}</p>
                </div>
              </div>
              <div className="flex gap-3 rounded-xl border border-gold-500/20 bg-gold-500/[0.05] p-4">
                <Sparkles size={17} className="mt-0.5 shrink-0 text-gold-300" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-300/80">AI / extractive suggestions</p>
                  <p className="mt-1 text-[11px] leading-5 text-gold-100/60">{disclosures.ai_generated}</p>
                </div>
              </div>
            </div>
          ) : null}

          {disclosures?.empty_state ? (
            <div className="flex gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4 text-amber-100/70">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-300" />
              <div>
                <p className="text-xs font-semibold text-amber-200">{disclosures.empty_state}</p>
                <p className="mt-1 text-[11px] leading-5">
                  The project may still be running, may have returned no papers, or may need analysis from the library.
                </p>
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <EvidenceMetric label="Retrieved" value={evidence?.retrieved_papers ?? 0} hint="Source records" accent />
            <EvidenceMetric label="Analyzed" value={evidence?.analyzed_papers ?? 0} hint="Structured analyses" />
            <EvidenceMetric label="Full text" value={evidence?.full_text_analyses ?? 0} hint="Accessible PDFs" />
            <EvidenceMetric label="Abstract only" value={evidence?.abstract_only_analyses ?? 0} hint="Labelled limitation" />
            <EvidenceMetric label="Gemini" value={evidence?.gemini_analyses ?? 0} hint="AI-assisted analyses" />
            <EvidenceMetric label="Extractive" value={evidence?.extractive_analyses ?? 0} hint="Deterministic fallback" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="glass p-5 lg:col-span-2">
              <div className="mb-3 flex items-center gap-2">
                <BarChart3 size={15} className="text-gold-300" />
                <div>
                  <p className="eyebrow">Temporal distribution</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Papers by publication year</h2>
                </div>
              </div>
              <PapersByYearChart data={trends?.by_year || []} height={220} />
            </section>
            <section className="glass p-5">
              <div className="mb-3">
                <p className="eyebrow">Retrieval mix</p>
                <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Sources</h2>
              </div>
              <SourceDonutChart data={trends?.by_source || []} height={190} />
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="glass p-5 lg:col-span-2">
              <div className="flex items-center gap-2">
                <GitCompareArrows size={15} className="text-gold-300" />
                <div>
                  <p className="eyebrow">Cross-paper comparison</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Methodology comparison</h2>
                </div>
                {comparison?.generated_by ? (
                  <span className="ml-auto chip">{comparison.generated_by}</span>
                ) : null}
              </div>
              {comparison?.narrative ? (
                <p className="mt-3 text-[11.5px] leading-6 text-white/50">{comparison.narrative}</p>
              ) : null}
              {comparison?.table?.length ? (
                <div className="table-shell mt-3">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Paper</th>
                        <th>Method</th>
                        <th>Dataset</th>
                        <th>Results</th>
                        <th>Limitations</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.table.map((row, index) => (
                        <tr key={`${row.label}-${index}`}>
                          <td className="max-w-[200px] text-white/70">
                            <span className="font-mono text-[10px] text-gold-400">{row.label}</span> {truncate(row.title, 95)}
                          </td>
                          <td className="max-w-[170px]">{truncate(row.methodology, 130)}</td>
                          <td className="max-w-[130px]">{truncate(row.dataset, 100)}</td>
                          <td className="max-w-[170px]">{truncate(row.results, 130)}</td>
                          <td className="max-w-[150px]">{truncate(row.limitations, 120)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-[11px] text-white/30">No comparison table was generated for this project.</p>
              )}
              {comparison?.observations?.length ? (
                <ul className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
                  {comparison.observations.map((item, index) => (
                    <li key={index} className="flex gap-2 text-[10.5px] leading-5 text-white/40">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className="glass p-5">
              <div className="flex items-center gap-2">
                <TrendingUp size={15} className="text-gold-300" />
                <div>
                  <p className="eyebrow">Recurring</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Technologies</h2>
                </div>
              </div>
              {trends?.technologies?.length ? (
                <div className="mt-3 space-y-2">
                  {trends.technologies.map((item) => (
                    <div key={item.term} className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-2">
                      <span className="min-w-0 flex-1 truncate text-[10.5px] text-white/60">{item.term}</span>
                      <div className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-gold-600 to-gold-300"
                          style={{ width: `${Math.min(100, (item.count / Math.max(1, evidence?.analyzed_papers || 1)) * 100)}%` }}
                        />
                      </div>
                      <span className="w-8 text-right text-[9.5px] text-white/30">{item.papers.join(", ")}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[11px] leading-5 text-white/30">
                  No explicit, comparable technology names were extracted from the accessible text.
                </p>
              )}

              {evidence?.most_cited?.length ? (
                <div className="mt-4 border-t border-white/[0.06] pt-3">
                  <p className="eyebrow">Most cited in set</p>
                  <div className="mt-2 space-y-1.5">
                    {evidence.most_cited.map((paper) => (
                      <Link
                        key={paper.id}
                        to={`/library?paper=${paper.id}`}
                        className="flex items-center gap-2 text-[10.5px] text-white/40 transition hover:text-gold-200"
                      >
                        <span className="font-mono text-[9px] text-gold-500/70">{paper.label}</span>
                        <span className="min-w-0 flex-1 truncate">{paper.title}</span>
                        <span className="shrink-0 text-white/25">{paper.citation_count}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="glass p-5">
              <div className="flex items-center gap-2">
                <Info size={15} className="text-gold-300" />
                <div>
                  <p className="eyebrow">Author-reported</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Common limitations</h2>
                </div>
                <span className="ml-auto text-[10px] text-white/25">{data.common_limitations?.length || 0}</span>
              </div>
              {data.common_limitations?.length ? (
                <div className="mt-3 space-y-2">
                  {data.common_limitations.map((item, index) => (
                    <div key={index} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-2.5">
                      <p className="text-[10.5px] leading-5 text-white/55">{item.text}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {item.papers.map((paper) => (
                          <Link
                            key={`${paper.paper_id}-${paper.label}`}
                            to={`/library?paper=${paper.paper_id}`}
                            className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[8.5px] text-gold-400/80 hover:text-gold-200"
                          >
                            {paper.label}
                          </Link>
                        ))}
                        <span className="ml-auto text-[8.5px] uppercase tracking-wider text-white/20">
                          {item.count} paper{item.count === 1 ? "" : "s"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[11px] leading-5 text-white/30">
                  No explicit limitations were extracted from the accessible text.
                </p>
              )}
            </section>

            <section className="glass p-5">
              <div className="flex items-center gap-2">
                <Lightbulb size={15} className="text-gold-300" />
                <div>
                  <p className="eyebrow">Future work</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Directions & suggestions</h2>
                </div>
              </div>
              <div className="mt-3 space-y-2">
                {authorDirections.length ? (
                  authorDirections.map((item, index) => (
                    <div key={`${item.paper_id}-${index}`} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-emerald-300">
                          Author-stated
                        </span>
                        <span className="font-mono text-[9px] text-white/25">{item.label}</span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-5 text-white/50">{item.text}</p>
                    </div>
                  ))
                ) : (
                  <p className="text-[11px] text-white/30">No explicit future-work statements were extracted.</p>
                )}
                {suggestedDirections.map((item, index) => (
                  <div key={`suggested-${index}`} className="rounded-lg border border-gold-500/15 bg-gold-500/[0.04] p-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded border border-gold-500/25 bg-gold-500/10 px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-gold-300">
                        Gap-agent suggestion
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-5 text-gold-100/60">{item.text}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section>
            <div className="mb-3 flex items-center gap-2 px-1">
              <Lightbulb size={16} className="text-gold-300" />
              <div>
                <p className="eyebrow">Candidate directions</p>
                <h2 className="mt-0.5 font-display text-base font-semibold text-white">
                  Evidence-linked research gaps
                </h2>
              </div>
              <span className="ml-auto chip-gold">{gaps.length} suggested</span>
            </div>
            <div className="mb-3 flex gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] px-3.5 py-2.5 text-[10.5px] leading-5 text-amber-100/60">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" />
              These are possibilities inferred from cited author-reported limitations. They have not been checked against
              the full literature and must not be presented as confirmed novelty.
            </div>
            {gaps.length ? (
              <div className="grid gap-3 lg:grid-cols-2">
                {gaps.map((gap) => (
                  <GapCard key={gap.id} gap={gap} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Lightbulb}
                title="No evidence-linked gaps were proposed"
                description="Gap generation needs analyzed papers with reported limitations or future scope. None were available in this set."
                className="py-10"
              />
            )}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <p className="text-[10.5px] text-white/30">
              {pluralize(evidence?.retrieved_papers || 0, "paper")} retrieved ·{" "}
              {pluralize(evidence?.analyzed_papers || 0, "analysis", "analyses")} · {pluralize(gaps.length, "suggested gap")}
            </p>
            <div className="flex gap-2">
              <Link to={`/library?project=${projectId}`} className="btn-ghost btn-sm">
                <BookOpen size={12} /> View evidence
              </Link>
              <Link to={`/workspace?project=${projectId}`} className="btn-ghost btn-sm">
                <FileSearch size={12} /> Open workflow
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
