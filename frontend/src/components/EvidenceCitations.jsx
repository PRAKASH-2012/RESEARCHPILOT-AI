import { Link } from "react-router-dom";
import { ExternalLink, Quote } from "lucide-react";
import { cn, truncate } from "../utils/format";

export default function EvidenceCitations({ citations = [], compact = false, className = "" }) {
  if (!citations?.length) return null;
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-2">
        <Quote size={12} className="text-gold-400" />
        <p className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/35">
          Evidence · {citations.length} passage{citations.length === 1 ? "" : "s"}
        </p>
      </div>
      <div className={cn("grid gap-2", compact ? "" : "sm:grid-cols-2")}>
        {citations.map((citation, index) => (
          <div
            key={`${citation.paper_id}-${citation.page}-${index}`}
            className="rounded-xl border border-gold-500/15 bg-gold-500/[0.035] p-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-gold-500/25 bg-gold-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-gold-200">
                {citation.label}
              </span>
              <span className="chip px-1.5 py-0.5 text-[9px]">{citation.page_label || "Abstract"}</span>
              <span className="text-[9px] uppercase tracking-wider text-white/25">{citation.scope?.replace("_", " ")}</span>
            </div>
            <p className="mt-1.5 text-[10px] font-medium leading-4 text-white/55">
              {citation.paper_id ? (
                <Link to={`/library?paper=${citation.paper_id}`} className="hover:text-gold-200">
                  {truncate(citation.paper_title, 110)}
                </Link>
              ) : (
                truncate(citation.paper_title, 110)
              )}
            </p>
            <p className="mt-1.5 border-l border-gold-500/25 pl-2 text-[10.5px] leading-5 text-white/40">
              {citation.excerpt}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EvidenceLink({ href, children }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-[10.5px] text-gold-300/80 hover:text-gold-200"
    >
      {children || "Open source"} <ExternalLink size={10} />
    </a>
  );
}
