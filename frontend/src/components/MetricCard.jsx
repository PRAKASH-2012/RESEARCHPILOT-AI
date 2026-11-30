import { ArrowUpRight } from "lucide-react";

export default function MetricCard({ icon: Icon, label, value, hint, accent = false, onClick }) {
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`stat-card group text-left ${onClick ? "cursor-pointer" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="stat-label">{label}</p>
          <p className="stat-value mt-2">{value ?? "—"}</p>
        </div>
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
            accent
              ? "border-gold-400/30 bg-gold-500/15 text-gold-300"
              : "border-white/10 bg-white/[0.04] text-white/40 group-hover:text-gold-300"
          } transition`}
        >
          {Icon ? <Icon size={18} /> : null}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-[11px] leading-4 text-white/35">{hint}</p>
        {onClick ? <ArrowUpRight size={13} className="shrink-0 text-white/20 transition group-hover:text-gold-400" /> : null}
      </div>
    </Wrapper>
  );
}
