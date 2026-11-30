import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  BookOpen,
  BrainCircuit,
  ChevronRight,
  ExternalLink,
  FileSearch,
  FileText,
  GitCompareArrows,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import SearchBar from "../components/SearchBar";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDate, formatDateTime, truncate } from "../utils/format";

function AnalysisField({ label, value, wide = false }) {
  return (
    <div className={cn("rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5", wide && "sm:col-span-2")}>
      <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-white/30">{label}</p>
      <p className="mt-1.5 whitespace-pre-wrap text-[11.5px] leading-6 text-white/55">
        {value || "Not stated in the available text."}
      </p>
    </div>
  );
}

function AnalysisListItem({ item, active, onClick }) {
  const { paper, analysis } = item;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-xl border p-3.5 text-left transition",
        active
          ? "border-gold-500/35 bg-gold-500/[0.07]"
          : "border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]",
      )}
    >
      <p className={cn("line-clamp-2 text-[11.5px] font-semibold leading-5", active ? "text-gold-100" : "text-white/80")}>
        {paper.title}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[9px] text-white/25">
        <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 uppercase tracking-wider">{paper.source}</span>
        <span>{paper.year || "—"}</span>
        <span className="text-gold-400/70">{analysis.analysis_method}</span>
        <span className="text-white/20">·</span>
        <span>{analysis.evidence_scope?.replace("_", " ")}</span>
      </div>
      <p className="mt-2 line-clamp-2 text-[10.5px] leading-5 text-white/35">{truncate(analysis.summary, 150)}</p>
    </button>
  );
}

export default function Analysis() {
  useDocumentTitle("Paper Analysis");
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("");
  const [scope, setScope] = useState("");
  const [selectedId, setSelectedId] = useState(searchParams.get("analysis") || "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get("/research", { params: { limit: 100 } })
      .then(({ data }) => setProjects(data.items || []))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/analysis", { params: projectId ? { project_id: projectId } : {} });
      setItems(data.items || []);
      setTotal(data.total || 0);
      setSelectedId((current) => {
        if (current && (data.items || []).some((item) => item.paper.id === current)) return current;
        return data.items?.[0]?.paper.id || "";
      });
    } catch (err) {
      setError(getApiError(err, "Could not load analyses."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get("project") !== null) setProjectId(searchParams.get("project") || "");
  }, [searchParams]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (method && item.analysis.analysis_method !== method) return false;
      if (scope && item.analysis.evidence_scope !== scope) return false;
      if (!needle) return true;
      const haystack = `${item.paper.title} ${(item.paper.authors || []).join(" ")} ${item.analysis.summary}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, query, method, scope]);

  const selected = useMemo(
    () => filtered.find((item) => item.paper.id === selectedId) || filtered[0] || null,
    [filtered, selectedId],
  );

  const chooseProject = (value) => {
    setProjectId(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set("project", value);
    else next.delete("project");
    next.delete("analysis");
    setSearchParams(next);
  };

  const select = (id) => {
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    next.set("analysis", id);
    if (projectId) next.set("project", projectId);
    setSearchParams(next);
  };

  const reanalyze = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/analysis/${selected.paper.id}`, null, { params: { allow_download: true } });
      setItems((current) =>
        current.map((item) => (item.paper.id === selected.paper.id ? { paper: data.paper, analysis: data.analysis } : item)),
      );
      toast.success("Analysis refreshed", data.message);
    } catch (err) {
      toast.error("Re-analysis failed", getApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const methods = [...new Set(items.map((item) => item.analysis.analysis_method).filter(Boolean))];
  const scopes = [...new Set(items.map((item) => item.analysis.evidence_scope).filter(Boolean))];
  const geminiCount = items.filter((item) => item.analysis.analysis_method === "gemini").length;
  const fullTextCount = items.filter((item) => item.analysis.evidence_scope === "full_text").length;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Reading desk"
        title="Paper Analysis"
        subtitle="Structured, traceable extraction of problem, method, data, results, limitations and future scope from every analyzed paper."
        actions={
          <>
            <button type="button" onClick={load} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <Link to="/library?analyzed=1" className="btn-gold">
              <FileSearch size={15} /> Analyze more papers
            </Link>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass p-4">
          <p className="stat-label">Analyses</p>
          <p className="stat-value mt-1.5 text-2xl">{total}</p>
          <p className="mt-1 text-[10px] text-white/30">Stored structured analyses</p>
        </div>
        <div className="glass p-4">
          <p className="stat-label">Gemini-assisted</p>
          <p className="stat-value mt-1.5 text-2xl">{geminiCount}</p>
          <p className="mt-1 text-[10px] text-white/30">{items.length - geminiCount} extractive</p>
        </div>
        <div className="glass p-4">
          <p className="stat-label">Full-text</p>
          <p className="stat-value mt-1.5 text-2xl">{fullTextCount}</p>
          <p className="mt-1 text-[10px] text-white/30">{items.length - fullTextCount} abstract-only</p>
        </div>
        <div className="glass p-4">
          <p className="stat-label">Projects covered</p>
          <p className="stat-value mt-1.5 text-2xl">
            {new Set(items.map((item) => item.paper.project_id).filter(Boolean)).size}
          </p>
          <p className="mt-1 text-[10px] text-white/30">Uploads are project-optional</p>
        </div>
      </div>

      <div className="glass mb-4 p-4">
        <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr_0.8fr_0.8fr]">
          <div>
            <label className="label">Search analyses</label>
            <SearchBar defaultValue={query} onChange={setQuery} placeholder="Title, author or summary…" />
          </div>
          <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} label="Project" allowAll />
          <div>
            <label className="label">Method</label>
            <select className="select" value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="">All methods</option>
              {methods.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Evidence scope</label>
            <select className="select" value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="">All scopes</option>
              {scopes.map((item) => (
                <option key={item} value={item}>{item.replace("_", " ")}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={load} className="mb-4" />

      {loading ? (
        <div className="glass flex items-center justify-center py-20">
          <Spinner size={24} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BrainCircuit}
          title="No analyses yet"
          description="Start a research workflow, upload a PDF, or run analysis from the library. Each result stores its evidence scope and method."
          action={
            <Link to="/workspace?new=1" className="btn-gold btn-sm">
              <Sparkles size={12} /> Start research
            </Link>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No analyses match these filters"
          description="Clear the search or method filters to see the stored analyses."
          action={
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setQuery("");
                setMethod("");
                setScope("");
              }}
            >
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
          <aside className="glass h-fit p-3">
            <div className="flex items-center justify-between px-1.5 pb-3">
              <p className="eyebrow">Analyzed papers</p>
              <span className="text-[10px] text-white/25">{filtered.length}</span>
            </div>
            <div className="max-h-[calc(100vh-250px)] space-y-2 overflow-y-auto pr-0.5">
              {filtered.map((item) => (
                <AnalysisListItem
                  key={item.paper.id}
                  item={item}
                  active={selected?.paper.id === item.paper.id}
                  onClick={() => select(item.paper.id)}
                />
              ))}
            </div>
          </aside>

          {selected ? (
            <section className="min-w-0 space-y-4">
              <div className="glass p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip-gold uppercase tracking-wider">{selected.paper.source}</span>
                  <span className="chip">{selected.paper.year || "Year unknown"}</span>
                  <span className="chip">{selected.analysis.analysis_method}</span>
                  <span className="chip">{selected.analysis.evidence_scope?.replace("_", " ")}</span>
                  {selected.analysis.model ? <span className="chip">{selected.analysis.model}</span> : null}
                  <span className="ml-auto text-[9.5px] uppercase tracking-wider text-white/20">
                    Updated {formatDate(selected.analysis.updated_at)}
                  </span>
                </div>
                <h2 className="mt-3 font-display text-lg font-semibold leading-7 text-white">{selected.paper.title}</h2>
                <p className="mt-1.5 text-[11px] leading-5 text-white/35">
                  {(selected.paper.authors || []).join(", ") || "Authors unavailable"}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={reanalyze} className="btn-gold btn-sm" disabled={busy}>
                    {busy ? <Spinner size={12} /> : <Sparkles size={12} />}
                    {busy ? "Re-analyzing…" : "Re-analyze"}
                  </button>
                  <Link to={`/library?paper=${selected.paper.id}`} className="btn-ghost btn-sm">
                    <BookOpen size={12} /> Open in library
                  </Link>
                  {selected.paper.url ? (
                    <a href={selected.paper.url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                      <ExternalLink size={12} /> Source
                    </a>
                  ) : null}
                  {selected.paper.project_id ? (
                    <Link to={`/insights?project=${selected.paper.project_id}`} className="btn-ghost btn-sm">
                      <GitCompareArrows size={12} /> Project insights
                    </Link>
                  ) : null}
                </div>
              </div>

              <div className="glass p-5">
                <div className="flex items-center gap-2">
                  <BrainCircuit size={15} className="text-gold-300" />
                  <h3 className="font-display text-sm font-semibold text-white">Extracted evidence</h3>
                  <span className="ml-auto text-[9.5px] text-white/20">{selected.analysis.chunks_used || 0} chunks used</span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <AnalysisField label="Summary" value={selected.analysis.summary} wide />
                  <AnalysisField label="Problem statement" value={selected.analysis.problem_statement} />
                  <AnalysisField label="Methodology" value={selected.analysis.methodology} />
                  <AnalysisField label="Dataset / evaluation material" value={selected.analysis.dataset} />
                  <AnalysisField label="Reported results" value={selected.analysis.results} />
                  <AnalysisField label="Future scope stated by authors" value={selected.analysis.future_scope} wide />
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-white/30">Technologies</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(selected.analysis.technologies || []).length ? (
                        selected.analysis.technologies.map((tech) => <span key={tech} className="chip">{tech}</span>)
                      ) : (
                        <span className="text-[11px] text-white/40">Not stated in the available text.</span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-white/30">Limitations</p>
                    <ul className="mt-1.5 space-y-1">
                      {(selected.analysis.limitations || []).length ? (
                        selected.analysis.limitations.map((item, index) => (
                          <li key={index} className="flex gap-1.5 text-[11px] leading-5 text-white/50">
                            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                            {item}
                          </li>
                        ))
                      ) : (
                        <li className="text-[11px] text-white/40">Not stated in the available text.</li>
                      )}
                    </ul>
                  </div>
                  {(selected.analysis.key_contributions || []).length ? (
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 sm:col-span-2">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-white/30">Stated contributions</p>
                      <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
                        {selected.analysis.key_contributions.map((item, index) => (
                          <li key={index} className="flex gap-1.5 text-[11px] leading-5 text-white/50">
                            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>

                <p className="mt-4 border-t border-white/[0.06] pt-3 text-[9.5px] leading-4 text-white/20">
                  Analysis generated {formatDateTime(selected.analysis.created_at)}. Evidence scope is{" "}
                  {selected.analysis.evidence_scope === "full_text" ? "the accessible PDF full text" : "the abstract only"}.
                  Fields not present in the accessible text are explicitly marked; they are not inferred.
                </p>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
