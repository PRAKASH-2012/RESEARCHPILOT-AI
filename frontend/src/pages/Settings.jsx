import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Database,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import PageHeader from "../components/PageHeader";
import ErrorBanner from "../components/ErrorBanner";
import { Spinner } from "../components/LoadingAnimation";
import { cn, formatDate } from "../utils/format";

const apiBase = import.meta.env.VITE_API_URL || "";
const docsUrl = apiBase ? `${apiBase.replace(/\/api\/?$/, "")}/docs` : "http://localhost:8000/docs";

function StatusRow({ label, value, ok, hint }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.05] py-2.5 last:border-0">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-white/65">{label}</p>
        {hint ? <p className="mt-0.5 text-[9.5px] leading-4 text-white/25">{hint}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {typeof ok === "boolean" ? (
          ok ? <CheckCircle2 size={12} className="text-emerald-400" /> : <XCircle size={12} className="text-white/25" />
        ) : null}
        <span className={cn("text-[10.5px] font-medium", ok === false ? "text-white/30" : "text-white/60")}>{value}</span>
      </div>
    </div>
  );
}

export default function Settings() {
  useDocumentTitle("Settings");
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ full_name: "", citation_format: "APA" });
  const [prefs, setPrefs] = useState({ in_app: true, deadlines: true, new_papers: true });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState("");
  const [testResult, setTestResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/settings/status");
      setStatus(data);
      setForm({
        full_name: data.user?.full_name || user?.full_name || "",
        citation_format: data.user?.citation_format || "APA",
      });
      setPrefs({
        in_app: data.user?.notification_prefs?.in_app !== false,
        deadlines: data.user?.notification_prefs?.deadlines !== false,
        new_papers: data.user?.notification_prefs?.new_papers !== false,
      });
    } catch (err) {
      setError(getApiError(err, "Could not load settings."));
    } finally {
      setLoading(false);
    }
  }, [user?.full_name]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put("/settings/profile", {
        full_name: form.full_name.trim(),
        citation_format: form.citation_format,
        notification_prefs: prefs,
      });
      updateUser(data);
      setStatus((current) => (current ? { ...current, user: data } : current));
      toast.success("Profile updated", "Citation style and notification preferences are saved.");
    } catch (err) {
      toast.error("Could not save profile", getApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const test = async (kind) => {
    setTesting(kind);
    setTestResult(null);
    try {
      const { data } = await api.post(`/settings/test-${kind}`);
      setTestResult({ kind, ...data });
      if (data.ok) toast.success(kind === "gemini" ? "Gemini responded" : "Database is healthy", data.message);
      else toast.warning("Connection check failed", data.message);
    } catch (err) {
      const message = getApiError(err);
      setTestResult({ kind, ok: false, message });
      toast.error("Connection check failed", message);
    } finally {
      setTesting("");
    }
  };

  if (loading && !status) {
    return (
      <div className="glass flex items-center justify-center py-24">
        <Spinner size={26} />
      </div>
    );
  }

  const gemini = status?.gemini;
  const database = status?.database;
  const scheduler = status?.scheduler;
  const apis = status?.research_apis;
  const storage = status?.storage;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Workspace configuration"
        title="Settings"
        subtitle="Profile, citation style, integration health and background automation. Secrets are never returned to the browser."
        actions={
          <button type="button" onClick={load} className="btn-ghost" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh status
          </button>
        }
      />

      <ErrorBanner message={error} onRetry={load} className="mb-4" />

      <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-4">
          <form onSubmit={save} className="glass p-5">
            <div className="flex items-center gap-2">
              <SettingsIcon size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Researcher profile</h2>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="settings-name">Full name</label>
                <input
                  id="settings-name"
                  className="input"
                  value={form.full_name}
                  onChange={(event) => setForm({ ...form, full_name: event.target.value })}
                  minLength={2}
                  maxLength={120}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="settings-email">Email</label>
                <input id="settings-email" className="input opacity-60" value={status?.user?.email || user?.email || ""} disabled />
              </div>
              <div>
                <label className="label" htmlFor="settings-citation">Default citation style</label>
                <select
                  id="settings-citation"
                  className="select"
                  value={form.citation_format}
                  onChange={(event) => setForm({ ...form, citation_format: event.target.value })}
                >
                  <option value="APA">APA 7th</option>
                  <option value="IEEE">IEEE</option>
                </select>
              </div>
              <div className="flex items-end">
                <div className="w-full rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2">
                  <p className="text-[9px] uppercase tracking-wider text-white/25">Member since</p>
                  <p className="mt-0.5 text-[11px] text-white/55">{formatDate(status?.user?.created_at || user?.created_at)}</p>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <p className="label">In-app notification preferences</p>
              <div className="space-y-2">
                {[
                  ["in_app", "In-app notifications", "Show notifications in the bell panel"],
                  ["deadlines", "Deadline reminders", "Fire reminders before due dates while the backend runs"],
                  ["new_papers", "Publication monitor alerts", "Notify when a monitor finds genuinely new papers"],
                ].map(([key, label, hint]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 transition hover:border-white/15"
                  >
                    <span>
                      <span className="block text-[11px] font-medium text-white/70">{label}</span>
                      <span className="mt-0.5 block text-[9.5px] text-white/25">{hint}</span>
                    </span>
                    <span className="relative mt-0.5 shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(prefs[key])}
                        onChange={(event) => setPrefs({ ...prefs, [key]: event.target.checked })}
                        className="peer sr-only"
                      />
                      <span className="block h-5 w-9 rounded-full bg-white/10 transition peer-checked:bg-gold-500/70" />
                      <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition peer-checked:translate-x-4 peer-checked:bg-ink-950" />
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <button type="submit" className="btn-gold mt-5" disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? "Saving…" : "Save profile"}
            </button>
          </form>

          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <KeyRound size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Connection tests</h2>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-5 text-white/30">
              Tests make real server-side calls. API keys remain in the backend environment and are never exposed here.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => test("gemini")}
                className="btn-ghost btn-sm"
                disabled={Boolean(testing)}
              >
                {testing === "gemini" ? <Spinner size={12} /> : <Sparkles size={12} />} Test Gemini
              </button>
              <button
                type="button"
                onClick={() => test("database")}
                className="btn-ghost btn-sm"
                disabled={Boolean(testing)}
              >
                {testing === "database" ? <Spinner size={12} /> : <Database size={12} />} Test database
              </button>
            </div>
            {testResult ? (
              <div
                className={cn(
                  "mt-3 flex items-start gap-2.5 rounded-xl border px-3 py-2.5",
                  testResult.ok
                    ? "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200"
                    : "border-amber-500/20 bg-amber-500/[0.06] text-amber-100",
                )}
              >
                {testResult.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <Info size={14} className="mt-0.5 shrink-0" />}
                <div>
                  <p className="text-[11px] font-semibold">
                    {testResult.kind === "gemini" ? "Gemini" : "Database"} · {testResult.ok ? "healthy" : "not available"}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-4 opacity-70">
                    {testResult.message || (testResult.ok ? "Connection succeeded." : "See the backend logs for details.")}
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="space-y-4">
          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">AI provider</h2>
              <span
                className={cn(
                  "ml-auto rounded-full border px-2 py-0.5 text-[8.5px] font-semibold uppercase tracking-wider",
                  gemini?.configured
                    ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/25 bg-amber-500/10 text-amber-300",
                )}
              >
                {gemini?.configured ? "Configured" : "Extractive fallback"}
              </span>
            </div>
            <div className="mt-2">
              <StatusRow label="Mode" value={gemini?.mode || "—"} ok={Boolean(gemini?.configured)} />
              <StatusRow label="Model" value={gemini?.model || "—"} />
              <StatusRow
                label="API key"
                value={gemini?.configured ? "Present server-side" : "Not configured"}
                ok={Boolean(gemini?.configured)}
                hint="Set GEMINI_API_KEY in backend/.env and restart the API."
              />
            </div>
            {!gemini?.configured ? (
              <p className="mt-2 rounded-lg bg-amber-500/[0.06] px-2.5 py-2 text-[10px] leading-5 text-amber-100/60">
                Without a key, analysis and reports still work using deterministic extraction. AI synthesis is skipped and
                explicitly labeled.
              </p>
            ) : null}
          </div>

          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <Database size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Database</h2>
            </div>
            <div className="mt-2">
              <StatusRow label="Backend" value={database?.label || "—"} ok={database?.connected} />
              <StatusRow label="Connection" value={database?.connected ? "Healthy" : "Unavailable"} ok={database?.connected} />
              <StatusRow
                label="Supabase configured"
                value={database?.supabase_configured ? "Yes" : "No"}
                ok={Boolean(database?.supabase_configured)}
                hint="Optional. SQLite fallback is used until DATABASE_URL points at PostgreSQL."
              />
              <StatusRow label="Using Supabase" value={database?.using_supabase ? "Yes" : "No"} />
            </div>
          </div>

          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <Server size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Research sources</h2>
            </div>
            <div className="mt-2">
              <StatusRow label="arXiv" value="Public API" ok={apis?.arxiv?.configured} hint="No API key required" />
              <StatusRow
                label="Semantic Scholar"
                value={apis?.semantic_scholar?.api_key_configured ? "API key configured" : "Public rate limit"}
                ok={apis?.semantic_scholar?.configured}
              />
              <StatusRow
                label="Crossref"
                value={apis?.crossref?.mailto_configured ? "Polite pool mailto set" : "Public pool"}
                ok={apis?.crossref?.configured}
              />
            </div>
          </div>

          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <RefreshCw size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Automation</h2>
            </div>
            <div className="mt-2">
              <StatusRow label="Scheduler enabled" value={scheduler?.enabled ? "Yes" : "No"} ok={Boolean(scheduler?.enabled)} />
              <StatusRow label="Scheduler running" value={scheduler?.running ? "Yes" : "No"} ok={Boolean(scheduler?.running)} />
              <StatusRow label="Deadline check" value={`${scheduler?.deadline_check_interval_minutes ?? "—"} min`} />
              <StatusRow label="Monitor scan cadence" value={`${scheduler?.monitor_scan_interval_minutes ?? "—"} min`} />
              <StatusRow label="Default monitor interval" value={`${scheduler?.monitor_interval_minutes ?? "—"} min`} />
            </div>
            <p className="mt-2 text-[9.5px] leading-4 text-white/25">
              {scheduler?.note || "Scheduled tasks only run while the FastAPI backend is running."}
            </p>
          </div>

          <div className="glass p-5">
            <div className="flex items-center gap-2">
              <HardDrive size={15} className="text-gold-300" />
              <h2 className="font-display text-sm font-semibold text-white">Storage & API</h2>
            </div>
            <div className="mt-2">
              <StatusRow label="Upload limit" value={`${storage?.max_pdf_mb ?? "—"} MB`} />
              <StatusRow label="Version" value={status?.api?.version || "—"} />
              <StatusRow label="Uploads" value={storage?.uploads ? "Ready" : "—"} ok={Boolean(storage?.uploads)} />
              <StatusRow label="Generated reports" value={storage?.reports ? "Ready" : "—"} ok={Boolean(storage?.reports)} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={docsUrl} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <BookOpen size={12} /> Swagger API <ExternalLink size={10} />
              </a>
              <a href="/README.md" target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <Info size={12} /> Setup guide
              </a>
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-[9px] leading-4 text-white/20">
              <ShieldCheck size={11} className="mt-0.5 shrink-0" />
              Service-role keys and API secrets are server-only. The browser receives configuration status, never values.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
