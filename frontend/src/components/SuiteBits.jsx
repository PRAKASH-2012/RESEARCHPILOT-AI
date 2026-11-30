import { AlertTriangle, Info, Sparkles } from "lucide-react";
import { cn } from "../utils/format";

export function Panel({ eyebrow, title, actions, children, className = "", bodyClassName = "" }) {
  return (
    <section className={cn("glass overflow-hidden", className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="min-w-0">
            {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
            {title ? <h2 className="mt-0.5 font-display text-sm font-semibold text-white">{title}</h2> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

const TONES = {
  info: {
    wrap: "border-sky-500/20 bg-sky-500/[0.05] text-sky-100/70",
    icon: "text-sky-300",
    Icon: Info,
  },
  gold: {
    wrap: "border-gold-500/20 bg-gold-500/[0.05] text-gold-100/65",
    icon: "text-gold-300",
    Icon: Sparkles,
  },
  warning: {
    wrap: "border-amber-500/25 bg-amber-500/[0.06] text-amber-100/70",
    icon: "text-amber-300",
    Icon: AlertTriangle,
  },
  danger: {
    wrap: "border-red-500/25 bg-red-500/[0.06] text-red-100/75",
    icon: "text-red-300",
    Icon: AlertTriangle,
  },
};

export function Notice({ tone = "info", title, children, icon: Icon, className = "" }) {
  const meta = TONES[tone] || TONES.info;
  const ResolvedIcon = Icon || meta.Icon;
  return (
    <div className={cn("flex gap-3 rounded-xl border p-3.5", meta.wrap, className)}>
      <ResolvedIcon size={16} className={cn("mt-0.5 shrink-0", meta.icon)} />
      <div className="min-w-0">
        {title ? <p className="text-[11px] font-semibold uppercase tracking-[0.12em]">{title}</p> : null}
        <div className={cn("text-[11.5px] leading-5", title && "mt-1")}>{children}</div>
      </div>
    </div>
  );
}

export function MiniStat({ label, value, hint, accent = false }) {
  return (
    <div className={cn("rounded-xl border p-3", accent ? "border-gold-500/25 bg-gold-500/[0.06]" : "border-white/[0.07] bg-white/[0.02]")}>
      <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/35">{label}</p>
      <p className={cn("mt-1 font-display text-xl font-semibold", accent ? "text-gold-200" : "text-white")}>{value ?? "—"}</p>
      {hint ? <p className="mt-0.5 text-[9.5px] leading-4 text-white/30">{hint}</p> : null}
    </div>
  );
}

export function Tag({ children, tone = "slate", className = "" }) {
  const tones = {
    slate: "border-white/10 bg-white/[0.04] text-white/55",
    gold: "border-gold-500/25 bg-gold-500/10 text-gold-200",
    green: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
    red: "border-red-500/25 bg-red-500/10 text-red-300",
    blue: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    amber: "border-amber-500/25 bg-amber-500/10 text-amber-200",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em]", tones[tone] || tones.slate, className)}>
      {children}
    </span>
  );
}

export function Field({ label, hint, children, className = "" }) {
  return (
    <label className={cn("block", className)}>
      {label ? <span className="label">{label}</span> : null}
      {children}
      {hint ? <span className="mt-1 block text-[10px] leading-4 text-white/30">{hint}</span> : null}
    </label>
  );
}

export function EmptyProject({ action }) {
  return (
    <div className="glass p-8 text-center">
      <p className="eyebrow">No research projects</p>
      <h2 className="mt-2 font-display text-xl font-semibold text-white">Create a project first</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-white/40">
        This workspace runs against a research project and its stored papers. Start a project, then return here.
      </p>
      <div className="mt-5 flex justify-center">{action}</div>
    </div>
  );
}
