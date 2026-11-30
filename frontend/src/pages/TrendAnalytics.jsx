import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, RefreshCw, TrendingUp } from "lucide-react";
import api, { getApiError } from "../services/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { truncate } from "../utils/format";

const TOOLTIP_STYLE = {
  backgroundColor: "#111216",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "10px",
  fontSize: "12px",
  color: "#fff",
};

function TrendChart({ data }) {
  if (!data.length) {
    return <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-white/30">No publication-year metadata</div>;
  }
  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart data={data} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}>
        <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
        <XAxis dataKey="year" tick={{ fill: "rgba(255,255,255,0.35)", fontSize: 10 }} axisLine={false} tickLine={false} dy={6} />
        <YAxis tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Bar dataKey="papers" name="Papers" fill="#b98a28" fillOpacity={0.55} radius={[4, 4, 0, 0]} maxBarSize={36} />
        <Line type="monotone" dataKey="actual" name="Actual" stroke="#e3bf68" strokeWidth={2.2} dot={{ r: 2.5, fill: "#0b0c0e", stroke: "#e3bf68" }} connectNulls={false} />
        <Line type="monotone" dataKey="estimate" name="Estimate" stroke="#6fa8dc" strokeWidth={2} strokeDasharray="6 5" dot={{ r: 3, fill: "#0b0c0e", stroke: "#6fa8dc" }} connectNulls={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export default function TrendAnalytics() {
  useDocumentTitle("Trend Analytics");
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadTrends = useCallback(async () => {
    if (!projectId) {
      setTrends(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get(`/trends/${projectId}`);
      setTrends(data);
    } catch (err) {
      setError(getApiError(err, "Could not compute trend analytics."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadTrends();
  }, [loadTrends]);

  const chartData = useMemo(() => {
    if (!trends) return [];
    const rows = (trends.by_year || []).map((row) => ({
      year: String(row.year),
      papers: row.papers,
      citations: row.citations,
      actual: row.papers,
      estimate: null,
    }));
    const forecastPoints = trends.forecast?.points || [];
    if (rows.length && forecastPoints.length) {
      rows[rows.length - 1].estimate = rows[rows.length - 1].papers;
    }
    forecastPoints.forEach((point) => {
      rows.push({
        year: String(point.year),
        papers: null,
        citations: null,
        actual: null,
        estimate: point.papers,
        forecast: true,
      });
    });
    return rows;
  }, [trends]);

  const forecast = trends?.forecast;

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · bibliometrics"
        title="Trend Analytics"
        subtitle="Publication volume, citation metadata, keyword frequency and a clearly labeled statistical forecast. All counts come from the papers stored in this project."
        actions={
          <button type="button" onClick={loadTrends} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadTrends} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={TrendingUp}
          title="No research projects yet"
          description="Trend analytics need a project with stored papers and publication metadata."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          {loading && !trends ? (
            <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
          ) : trends ? (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <MiniStat label="Papers" value={trends.corpus?.papers ?? 0} hint="In this project" accent />
                <MiniStat label="Analyzed" value={trends.corpus?.analyzed ?? 0} hint="Structured analyses" />
                <MiniStat label="Years covered" value={trends.corpus?.years_covered ?? 0} hint={`${trends.corpus?.year_from ?? "—"}–${trends.corpus?.year_to ?? "—"}`} />
                <MiniStat label="Avg citations" value={trends.corpus?.avg_citations ?? 0} hint="Source metadata" />
                <MiniStat label="Recent share" value={`${Math.round((trends.corpus?.recent_share || 0) * 100)}%`} hint="Last 2 years" />
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
                <div className="space-y-4">
                  <Panel
                    eyebrow="Temporal distribution"
                    title="Papers by year and labeled forecast"
                    actions={<Tag tone="blue">dashed = estimate</Tag>}
                  >
                    <TrendChart data={chartData} />
                    <div className="mt-3 flex flex-wrap gap-4 text-[9.5px] uppercase tracking-wider text-white/30">
                      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-gold-600" /> papers per year</span>
                      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 bg-gold-300" /> actual line</span>
                      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 border-t border-dashed border-sky-400" /> forecast estimate</span>
                    </div>
                  </Panel>

                  <Panel eyebrow="Keyword frequency" title="Terms across the corpus" actions={<span className="chip">{trends.keywords?.length || 0}</span>} bodyClassName="p-0">
                    <div className="table-shell border-0">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Term</th>
                            <th>Papers</th>
                            <th>Year distribution</th>
                            <th>Links</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(trends.keywords || []).map((item) => (
                            <tr key={item.term}>
                              <td className="font-medium text-white/70">{item.term}</td>
                              <td>{item.count}</td>
                              <td className="text-[10.5px] text-white/40">
                                {(item.by_year || []).map((row) => `${row.year}:${row.count}`).join(" · ") || "—"}
                              </td>
                              <td className="text-[10px] text-white/25">{item.paper_ids?.length || 0} paper IDs</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>
                </div>

                <div className="space-y-4">
                  <Panel eyebrow="Forecast" title="Statistical estimate">
                    {forecast?.available ? (
                      <>
                        <div className="mb-3 flex items-center justify-between">
                          <Tag tone="blue">ESTIMATE · OLS</Tag>
                          <span className="text-[10px] text-white/30">R² {forecast.r_squared}</span>
                        </div>
                        <div className="space-y-1.5">
                          {(forecast.points || []).map((point) => (
                            <div key={point.year} className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                              <span className="text-[11px] text-white/50">{point.year}</span>
                              <span className="font-display text-sm font-semibold text-sky-200">~{point.papers} papers</span>
                            </div>
                          ))}
                        </div>
                        <p className="mt-3 text-[10px] leading-5 text-white/30">{forecast.note}</p>
                        <p className="mt-1 text-[9.5px] leading-4 text-white/20">Method: {forecast.method}</p>
                      </>
                    ) : (
                      <p className="text-[11px] leading-5 text-white/35">{forecast?.reason || "Not enough year coverage for a forecast."}</p>
                    )}
                  </Panel>

                  <Panel eyebrow="Corpus" title="Sources and venues">
                    <p className="mb-2 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Sources</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(trends.sources || []).map((item) => (
                        <span key={item.name} className="chip">{item.name} <span className="text-white/25">{item.count}</span></span>
                      ))}
                    </div>
                    <p className="mb-2 mt-4 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/25">Venues</p>
                    <div className="space-y-1.5">
                      {(trends.venues || []).map((item) => (
                        <div key={item.name} className="flex items-center gap-2 text-[10.5px] text-white/40">
                          <span className="min-w-0 flex-1 truncate">{truncate(item.name, 80)}</span>
                          <span className="shrink-0 text-white/25">{item.count}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3">
                      <span className="text-[9.5px] uppercase tracking-wider text-white/25">Corpus growth</span>
                      <span className={`font-display text-sm font-semibold ${trends.growth_percent >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                        {trends.growth_percent >= 0 ? "+" : ""}{trends.growth_percent}%
                      </span>
                    </div>
                  </Panel>
                </div>
              </div>

              <Notice tone="warning" className="mt-4" title="Estimate, not a guarantee">
                {trends.disclaimer}
              </Notice>
            </>
          ) : (
            <EmptyState
              icon={BarChart3}
              title="No trend data available"
              description="This project may not have papers with publication years yet."
              action={<Link to={`/library?project=${projectId}`} className="btn-ghost">Open library</Link>}
            />
          )}
        </>
      )}
    </div>
  );
}
