import { useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Globe2,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Timer,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import { Field, MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { formatDate, truncate } from "../utils/format";

const SUGGESTIONS = ["machine learning", "natural language processing", "computer vision", "human computer interaction", "data science"];

export default function ConferenceFinder() {
  useDocumentTitle("Conference Finder");
  const currentYear = new Date().getFullYear();
  const [query, setQuery] = useState("");
  const [yearFrom, setYearFrom] = useState(currentYear);
  const [yearTo, setYearTo] = useState(currentYear + 2);
  const [limit, setLimit] = useState(12);
  const [refresh, setRefresh] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function search(event, overrideQuery) {
    event?.preventDefault();
    const text = (overrideQuery ?? query).trim();
    if (text.length < 2) {
      setError("Enter at least two characters to search WikiCFP.");
      return;
    }
    if (overrideQuery) setQuery(overrideQuery);
    setLoading(true);
    setError("");
    try {
      const { data: response } = await api.post("/conferences/search", {
        query: text,
        year_from: Number(yearFrom),
        year_to: Number(yearTo),
        limit: Number(limit),
        refresh,
      });
      setData(response);
    } catch (err) {
      setError(getApiError(err, "Conference search failed. WikiCFP may be temporarily unavailable."));
    } finally {
      setLoading(false);
    }
  }

  const items = data?.items || [];

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · discovery"
        title="Conference Finder"
        subtitle="Search WikiCFP, cross-check event detail pages and cache the result. Always confirm dates, deadlines and venue details on the official conference site before submitting."
        actions={
          data ? (
            <button type="button" onClick={(event) => search(event)} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Search again
            </button>
          ) : null
        }
      />

      <ErrorBanner message={error} onRetry={(event) => search(event)} className="mb-4" />

      <div className="glass mb-4 p-4">
        <form onSubmit={search} className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_110px_110px_110px_auto] lg:items-end">
          <Field label="Topic or conference keyword">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/25" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="input pl-9"
                maxLength={300}
                placeholder="e.g. retrieval augmented generation"
              />
            </div>
          </Field>
          <Field label="From year">
            <input type="number" min={1990} max={2100} value={yearFrom} onChange={(event) => setYearFrom(event.target.value)} className="input" />
          </Field>
          <Field label="To year">
            <input type="number" min={1990} max={2100} value={yearTo} onChange={(event) => setYearTo(event.target.value)} className="input" />
          </Field>
          <Field label="Limit">
            <input type="number" min={1} max={30} value={limit} onChange={(event) => setLimit(event.target.value)} className="input" />
          </Field>
          <div className="flex items-center gap-2">
            <label className="flex h-[42px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.02] px-3 text-[10.5px] text-white/45">
              <input type="checkbox" checked={refresh} onChange={(event) => setRefresh(event.target.checked)} className="h-3.5 w-3.5 accent-gold-500" />
              Refresh cache
            </label>
            <button type="submit" className="btn-gold h-[42px]" disabled={loading || query.trim().length < 2}>
              {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              {loading ? "Searching…" : "Search"}
            </button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[9.5px] uppercase tracking-wider text-white/25">Try</span>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={(event) => search(event, suggestion)}
              className="chip hover:border-gold-500/30 hover:text-gold-200"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="glass flex min-h-[360px] items-center justify-center"><Spinner /></div>
      ) : data ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat label="Results" value={items.length} hint={`for “${truncate(data.query, 40)}”`} accent />
            <MiniStat label="Source" value={data.source || "WikiCFP"} hint={data.cached ? "Served from cache" : "Fresh search"} />
            <MiniStat label="Year range" value={`${data.year_from}–${data.year_to}`} hint="Start-year filter" />
            <MiniStat label="Cache" value={data.cached ? "Hit" : "Miss"} hint={data.fetched_at ? formatDate(data.fetched_at) : "—"} />
          </div>

          {items.length ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {items.map((item) => (
                <article key={item.event_id} className="glass glass-hover p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Tag tone="gold">{item.acronym}</Tag>
                        {item.days_until_deadline !== null && item.days_until_deadline !== undefined ? (
                          <Tag tone={item.days_until_deadline < 0 ? "slate" : item.days_until_deadline <= 30 ? "red" : item.days_until_deadline <= 90 ? "amber" : "green"}>
                            {item.days_until_deadline < 0 ? "Deadline passed" : `${item.days_until_deadline}d to deadline`}
                          </Tag>
                        ) : null}
                      </div>
                      <h3 className="mt-1.5 font-display text-[14px] font-semibold leading-6 text-white">{item.name}</h3>
                    </div>
                    <Tag tone="blue">{item.source}</Tag>
                  </div>

                  <div className="mt-2.5 grid gap-1.5 text-[10.5px] leading-5 text-white/45">
                    <span className="inline-flex items-center gap-1.5"><CalendarDays size={11} className="text-gold-400/60" /> {item.when || `${item.start_date || "—"} – ${item.end_date || "—"}`}</span>
                    <span className="inline-flex items-center gap-1.5"><MapPin size={11} className="text-gold-400/60" /> {item.location || "Location not stated"}</span>
                    <span className="inline-flex items-center gap-1.5"><Timer size={11} className="text-gold-400/60" /> Submission deadline: {item.submission_deadline ? formatDate(item.submission_deadline) : "not stated"}</span>
                    {item.notification_due ? <span className="pl-[18px] text-white/30">Notification due {formatDate(item.notification_due)}</span> : null}
                    {item.final_version_due ? <span className="pl-[18px] text-white/30">Final version due {formatDate(item.final_version_due)}</span> : null}
                  </div>

                  {item.categories?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.categories.slice(0, 5).map((category) => <Tag key={category} tone="slate">{truncate(category, 34)}</Tag>)}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-emerald-500/15 bg-emerald-500/[0.04] px-2.5 py-2">
                    <ShieldCheck size={12} className="mt-0.5 shrink-0 text-emerald-300/80" />
                    <p className="text-[9.5px] leading-4 text-emerald-100/55">{item.verification}</p>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.official_url ? (
                      <a href={item.official_url} target="_blank" rel="noreferrer" className="btn-gold btn-sm">
                        <Globe2 size={11} /> Official site <ExternalLink size={10} />
                      </a>
                    ) : null}
                    <a href={item.wikicfp_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                      WikiCFP <ExternalLink size={10} />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No conferences matched"
              description="Try a broader keyword, a wider year range, or refresh the cache."
              action={<button type="button" onClick={(event) => search(event, query || "machine learning")} className="btn-ghost">Try a broader search</button>}
            />
          )}

          <Notice tone="warning" className="mt-4" title="Verify before submitting">
            {data.disclaimer}
            <ul className="mt-2 list-disc space-y-1 pl-4">
              {(data.notes || []).map((note, index) => <li key={index}>{note}</li>)}
            </ul>
          </Notice>
        </>
      ) : (
        <EmptyState
          icon={Globe2}
          title="Find a venue for your next paper"
          description="Search WikiCFP by topic. The finder cross-checks each event's detail page and caches results for a day."
          action={<button type="button" onClick={(event) => search(event, "machine learning")} className="btn-gold">Search machine learning</button>}
        />
      )}
    </div>
  );
}
