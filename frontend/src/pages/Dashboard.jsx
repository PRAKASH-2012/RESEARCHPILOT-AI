import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Bookmark,
  CalendarClock,
  FileSearch,
  FileText,
  FlaskConical,
  FolderKanban,
  Library,
  Lightbulb,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import MetricCard from "../components/MetricCard";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import AgentStatus from "../components/AgentStatus";
import { DiscoveriesAreaChart, PapersByYearChart, SourceDonutChart } from "../components/ResearchChart";
import { PageSkeleton } from "../components/LoadingAnimation";
import { countdown, formatNumber, timeAgo } from "../utils/format";

const ACTIVITY_ICONS = {
  agent: Sparkles,
  project: FlaskConical,
  report: FileText,
  paper: Library,
};

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function Dashboard() {
  useDocumentTitle("Dashboard");
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error, run } = useAsync(
    () => api.get("/dashboard").then((response) => response.data),
    [],
  );

  const metrics = data?.metrics;
  const charts = data?.charts || {};
  const firstName = useMemo(() => (user?.full_name || "Researcher").split(" ")[0], [user]);

  if (loading && !data) return <PageSkeleton />;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Command center"
        title={`${greeting()}, ${firstName}`}
        subtitle="A live view of your autonomous research pipeline, discovered evidence and generated deliverables."
        actions={
          <>
            <button type="button" onClick={() => run()} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button type="button" onClick={() => navigate("/workspace?new=1")} className="btn-gold">
              <Plus size={15} /> New research
            </button>
          </>
        }
      />

      <ErrorBanner message={error ? getApiError(error) : ""} onRetry={() => run()} className="mb-5" />

      {data?.active_runs > 0 ? (
        <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-gold-500/25 bg-gold-500/[0.07] px-4 py-3 text-xs text-gold-100">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-gold-300" />
          </span>
          {data.active_runs} research workflow{data.active_runs === 1 ? " is" : "s are"} running now.
          <Link to="/workspace" className="ml-auto inline-flex items-center gap-1 font-semibold text-gold-200 hover:text-white">
            Open workspace <ArrowRight size={12} />
          </Link>
        </div>
      ) : null}

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <MetricCard
          icon={FolderKanban}
          label="Research projects"
          value={formatNumber(metrics?.total_projects)}
          hint="Autonomous research runs"
          accent
          onClick={() => navigate("/workspace")}
        />
        <MetricCard
          icon={Library}
          label="Papers discovered"
          value={formatNumber(metrics?.papers_discovered)}
          hint="Real source records"
          onClick={() => navigate("/library")}
        />
        <MetricCard
          icon={FileSearch}
          label="Papers analyzed"
          value={formatNumber(metrics?.papers_analyzed)}
          hint="PDF or abstract evidence"
          onClick={() => navigate("/analysis")}
        />
        <MetricCard
          icon={Lightbulb}
          label="Research gaps"
          value={formatNumber(metrics?.research_gaps)}
          hint="Evidence-linked suggestions"
          onClick={() => navigate("/insights")}
        />
        <MetricCard
          icon={FileText}
          label="Reports generated"
          value={formatNumber(metrics?.reports_generated)}
          hint="PDF & DOCX deliverables"
          onClick={() => navigate("/reports")}
        />
        <MetricCard
          icon={Bookmark}
          label="Saved papers"
          value={formatNumber(metrics?.saved_papers)}
          hint="Your curated reading list"
          onClick={() => navigate("/library?saved=1")}
        />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <section className="glass p-5 lg:col-span-2">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Discovery velocity</p>
              <h2 className="mt-1 font-display text-base font-semibold text-white">Papers added over time</h2>
            </div>
            <span className="chip-gold">
              <TrendingUp size={11} /> {formatNumber(metrics?.papers_discovered)} total
            </span>
          </div>
          <DiscoveriesAreaChart data={charts.discoveries_by_month || []} />
        </section>

        <section className="glass p-5">
          <div className="mb-4">
            <p className="eyebrow">Source mix</p>
            <h2 className="mt-1 font-display text-base font-semibold text-white">Where evidence comes from</h2>
          </div>
          <SourceDonutChart data={charts.papers_by_source || []} />
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="glass p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">Portfolio</p>
              <h2 className="mt-1 font-display text-base font-semibold text-white">Recent research</h2>
            </div>
            <Link to="/workspace" className="text-[10.5px] font-semibold uppercase tracking-wider text-gold-300/80 hover:text-gold-200">
              View all
            </Link>
          </div>
          {data?.recent_projects?.length ? (
            <div className="space-y-2.5">
              {data.recent_projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => navigate(`/workspace?project=${project.id}`)}
                  className="w-full rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left transition hover:border-gold-500/25 hover:bg-white/[0.04]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-1 text-xs font-semibold text-white/85">{project.title}</p>
                    <StatusBadge status={project.status} className="shrink-0 scale-90" />
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[10px] text-white/30">
                    <span>{project.counts?.papers ?? 0} papers</span>
                    <span>{project.counts?.analyzed ?? 0} analyzed</span>
                    <span>{project.counts?.gaps ?? 0} gaps</span>
                    <span className="ml-auto">{timeAgo(project.created_at)}</span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-gold-600 to-gold-300 transition-all"
                      style={{ width: `${Math.max(2, project.progress || 0)}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={FlaskConical}
              title="No research projects yet"
              description="Start with a topic. The orchestrator will plan queries, retrieve papers and run the full evidence pipeline."
              action={
                <button type="button" onClick={() => navigate("/workspace?new=1")} className="btn-gold btn-sm">
                  <Plus size={13} /> Start research
                </button>
              }
              className="border-0 bg-transparent py-7"
            />
          )}
        </section>

        <section className="glass p-5">
          <div className="mb-4">
            <p className="eyebrow">Live pipeline</p>
            <h2 className="mt-1 font-display text-base font-semibold text-white">Agent activity</h2>
          </div>
          <AgentStatus
            tasks={data?.agent_status || []}
            compact
            emptyMessage="Run a research project to see the multi-agent pipeline in action."
          />
        </section>

        <section className="glass p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">Schedule</p>
              <h2 className="mt-1 font-display text-base font-semibold text-white">Upcoming deadlines</h2>
            </div>
            <Link to="/schedule" className="text-[10.5px] font-semibold uppercase tracking-wider text-gold-300/80 hover:text-gold-200">
              Manage
            </Link>
          </div>
          {data?.upcoming_deadlines?.length ? (
            <div className="space-y-2">
              {data.upcoming_deadlines.map((deadline) => (
                <Link
                  key={deadline.id}
                  to="/schedule"
                  className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 transition hover:border-gold-500/25"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-300">
                    <CalendarClock size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1 block text-[11.5px] font-medium text-white/80">{deadline.title}</span>
                    <span className="block text-[10px] text-white/30">{timeAgo(deadline.due_at)}</span>
                  </span>
                  <span className="shrink-0 text-[10px] font-semibold text-gold-300">{countdown(deadline.due_at)}</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
              <CalendarClock size={20} className="mx-auto text-white/20" />
              <p className="mt-2 text-[11px] text-white/35">No active deadlines.</p>
              <Link to="/schedule" className="mt-2 inline-block text-[10.5px] font-semibold text-gold-300/80 hover:text-gold-200">
                Add a deadline
              </Link>
            </div>
          )}

          <div className="mt-5">
            <p className="eyebrow">By publication year</p>
            <div className="mt-2">
              <PapersByYearChart data={charts.papers_by_year || []} height={150} />
            </div>
          </div>
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="glass p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">Audit trail</p>
              <h2 className="mt-1 font-display text-base font-semibold text-white">Recent activity</h2>
            </div>
            <Activity size={15} className="text-white/20" />
          </div>
          {data?.recent_activity?.length ? (
            <div className="space-y-0.5">
              {data.recent_activity.map((item, index) => {
                const Icon = ACTIVITY_ICONS[item.type] || Activity;
                return (
                  <Link
                    key={`${item.title}-${index}`}
                    to={item.link || "/"}
                    className="group flex items-start gap-3 rounded-lg px-2 py-2 transition hover:bg-white/[0.03]"
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-white/40 group-hover:text-gold-300">
                      <Icon size={12.5} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-medium text-white/70 group-hover:text-white">
                        {item.title}
                      </span>
                      <span className="line-clamp-1 block text-[10.5px] text-white/30">{item.detail}</span>
                    </span>
                    <span className="shrink-0 text-[9.5px] uppercase tracking-wider text-white/20">{timeAgo(item.timestamp)}</span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-white/30">Activity appears as agents and monitors run.</p>
          )}
        </section>

        <section className="glass p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">Evidence</p>
              <h2 className="mt-1 font-display text-base font-semibold text-white">Recently discovered</h2>
            </div>
            <Link to="/library" className="text-[10.5px] font-semibold uppercase tracking-wider text-gold-300/80 hover:text-gold-200">
              Library
            </Link>
          </div>
          {data?.recent_papers?.length ? (
            <div className="space-y-2">
              {data.recent_papers.map((paper) => (
                <Link
                  key={paper.id}
                  to={`/library?paper=${paper.id}`}
                  className="block rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:border-gold-500/25 hover:bg-white/[0.04]"
                >
                  <p className="line-clamp-2 text-[11.5px] font-medium leading-5 text-white/75">{paper.title}</p>
                  <div className="mt-1.5 flex items-center gap-2 text-[9.5px] text-white/25">
                    <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 uppercase tracking-wider">
                      {paper.source}
                    </span>
                    <span>{paper.year || "—"}</span>
                    {paper.is_analyzed ? <span className="text-emerald-400/80">analyzed</span> : null}
                    <span className="ml-auto">{paper.citation_count} cites</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
              <Library size={20} className="mx-auto text-white/20" />
              <p className="mt-2 text-[11px] text-white/35">No papers discovered yet.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
