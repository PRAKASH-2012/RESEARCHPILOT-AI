import { statusMeta } from "../utils/format";

const TONES = {
  gold: "border-gold-500/25 bg-gold-500/10 text-gold-200",
  emerald: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
  red: "border-red-500/25 bg-red-500/10 text-red-300",
  blue: "border-sky-500/25 bg-sky-500/10 text-sky-300",
  slate: "border-white/10 bg-white/5 text-white/55",
};

export default function StatusBadge({ status, label, tone, dot = true, className = "" }) {
  const meta = statusMeta(status);
  const resolvedTone = tone || meta.tone;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${TONES[resolvedTone] || TONES.slate} ${className}`}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {label || meta.label}
    </span>
  );
}
