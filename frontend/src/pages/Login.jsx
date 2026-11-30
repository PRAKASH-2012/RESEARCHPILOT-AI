import { useState } from "react";
import {
  ArrowRight,
  BookOpenCheck,
  Compass,
  FileSearch,
  GitCompareArrows,
  Lightbulb,
  Loader2,
  LockKeyhole,
  Mail,
  Search,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getApiError } from "../services/api";

const AGENTS = [
  { icon: Search, name: "Discovery", detail: "arXiv · Semantic Scholar · Crossref" },
  { icon: FileSearch, name: "Analyzer", detail: "PDF text → structured evidence" },
  { icon: GitCompareArrows, name: "Comparison", detail: "Methods, datasets, results" },
  { icon: Lightbulb, name: "Gap analysis", detail: "Limitations → cited suggestions" },
  { icon: BookOpenCheck, name: "Report", detail: "PDF + DOCX literature review" },
];

export default function Login() {
  const { login, register, demoLogin } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "register") {
        await register(form.full_name, form.email, form.password);
        toast.success("Account created", "Your research workspace is ready.");
      } else {
        await login(form.email, form.password);
        toast.success("Welcome back", "Your workspace has been restored.");
      }
    } catch (err) {
      setError(getApiError(err, "Authentication failed."));
    } finally {
      setBusy(false);
    }
  };

  const enterDemo = async () => {
    setDemoBusy(true);
    setError("");
    try {
      await demoLogin();
      toast.success("Demo workspace", "Signed in with the seeded demo account.");
    } catch (err) {
      setError(getApiError(err, "Could not open the demo workspace."));
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute -left-40 top-0 h-[500px] w-[500px] rounded-full bg-gold-500/[0.07] blur-3xl" />
      <div className="pointer-events-none absolute -right-32 bottom-0 h-[460px] w-[460px] rounded-full bg-gold-600/[0.05] blur-3xl" />

      <div className="relative mx-auto grid min-h-screen w-full max-w-[1400px] items-center gap-10 px-5 py-10 lg:grid-cols-[1.05fr_0.95fr] lg:px-12">
        <section className="hidden lg:block">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-gold-400/30 bg-gradient-to-br from-gold-300 to-gold-600 text-ink-950 shadow-glow">
              <Compass size={24} strokeWidth={2.2} />
            </span>
            <div>
              <p className="font-display text-sm font-semibold tracking-[0.16em] text-white">RESEARCHPILOT</p>
              <p className="text-[10px] font-semibold tracking-[0.42em] text-gold-400/80">AI · RESEARCH AGENT</p>
            </div>
          </div>

          <p className="eyebrow mt-14">Autonomous research, grounded in evidence</p>
          <h1 className="mt-4 max-w-xl font-display text-[44px] font-semibold leading-[1.08] tracking-tight text-white xl:text-[52px]">
            From a research question to a <span className="gold-text">cited literature review</span>.
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-white/45">
            Seven specialist agents plan the search, retrieve real papers, read PDFs, compare methods,
            propose evidence-linked gaps and compose downloadable reports — while showing exactly which
            paper supports every claim.
          </p>

          <div className="mt-10 grid max-w-xl gap-2.5">
            {AGENTS.map((agent, index) => (
              <div
                key={agent.name}
                className="flex items-center gap-3.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 backdrop-blur"
                style={{ marginLeft: `${index * 14}px` }}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-gold-500/20 bg-gold-500/[0.08] text-gold-300">
                  <agent.icon size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11.5px] font-semibold text-white/80">{agent.name} agent</p>
                  <p className="truncate text-[10.5px] text-white/30">{agent.detail}</p>
                </div>
                <span className="ml-auto text-[9px] font-mono text-white/15">0{index + 1}</span>
              </div>
            ))}
          </div>

          <p className="mt-8 flex items-center gap-2 text-[10.5px] text-white/25">
            <LockKeyhole size={12} /> Local-first workspace · keys stay server-side · no fabricated results
          </p>
        </section>

        <section className="mx-auto w-full max-w-[440px]">
          <div className="glass-strong relative overflow-hidden p-6 sm:p-8">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/60 to-transparent" />
            <div className="mb-6 flex items-center gap-3 lg:hidden">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold-400/30 bg-gradient-to-br from-gold-300 to-gold-600 text-ink-950">
                <Compass size={20} />
              </span>
              <div>
                <p className="font-display text-xs font-semibold tracking-[0.14em] text-white">RESEARCHPILOT AI</p>
                <p className="text-[9px] tracking-[0.3em] text-gold-400/70">RESEARCH AGENT</p>
              </div>
            </div>

            <div className="flex rounded-xl border border-white/[0.08] bg-ink-950/60 p-1">
              {[
                { id: "login", label: "Sign in" },
                { id: "register", label: "Create account" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setError("");
                  }}
                  className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                    mode === tab.id ? "bg-white/[0.08] text-white shadow-sm" : "text-white/35 hover:text-white/70"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="mt-6">
              <p className="eyebrow">{mode === "login" ? "Welcome back" : "Start researching"}</p>
              <h2 className="mt-1.5 font-display text-[22px] font-semibold text-white">
                {mode === "login" ? "Sign in to your workspace" : "Create your research workspace"}
              </h2>
              <p className="mt-1.5 text-xs leading-5 text-white/35">
                {mode === "login"
                  ? "Use the demo account for an instant tour, or your own credentials."
                  : "Accounts are local to this ResearchPilot instance."}
              </p>
            </div>

            <form onSubmit={submit} className="mt-5 space-y-3.5">
              {mode === "register" ? (
                <div>
                  <label className="label" htmlFor="full_name">Full name</label>
                  <div className="relative">
                    <UserRound size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/25" />
                    <input
                      id="full_name"
                      className="input pl-9"
                      value={form.full_name}
                      onChange={(event) => setForm({ ...form, full_name: event.target.value })}
                      placeholder="Dr. Ada Lovelace"
                      minLength={2}
                      required
                      autoComplete="name"
                    />
                  </div>
                </div>
              ) : null}
              <div>
                <label className="label" htmlFor="email">Email</label>
                <div className="relative">
                  <Mail size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/25" />
                  <input
                    id="email"
                    type="email"
                    className="input pl-9"
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    placeholder="you@university.edu"
                    required
                    autoComplete="email"
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="password">Password</label>
                <div className="relative">
                  <LockKeyhole size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/25" />
                  <input
                    id="password"
                    type="password"
                    className="input pl-9"
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                    placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
                    minLength={mode === "register" ? 8 : 1}
                    required
                    autoComplete={mode === "register" ? "new-password" : "current-password"}
                  />
                </div>
              </div>

              {error ? (
                <div className="rounded-lg border border-red-500/25 bg-red-500/[0.07] px-3 py-2 text-[11.5px] leading-5 text-red-200">
                  {error}
                </div>
              ) : null}

              <button type="submit" className="btn-gold w-full" disabled={busy}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                {busy ? "Signing in…" : mode === "login" ? "Sign in" : "Create workspace"}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-white/[0.08]" />
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-white/20">or</span>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <button type="button" onClick={enterDemo} className="btn-ghost w-full" disabled={demoBusy}>
              {demoBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} className="text-gold-300" />}
              {demoBusy ? "Opening demo…" : "Explore the demo workspace"}
            </button>
            <p className="mt-3 text-center text-[10px] leading-4 text-white/25">
              Demo account: <span className="text-white/45">demo@researchpilot.ai</span> ·{" "}
              <span className="text-white/45">demo1234</span>
            </p>
          </div>

          <p className="mt-4 text-center text-[10px] leading-5 text-white/20">
            ResearchPilot AI surfaces real source records. Always verify AI-generated analysis and gaps against the
            original publications.
          </p>
        </section>
      </div>
    </div>
  );
}
