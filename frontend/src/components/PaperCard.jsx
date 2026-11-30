import {
  Bookmark,
  BookmarkCheck,
  Download,
  ExternalLink,
  FileText,
  Quote,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatDate, truncate } from "../utils/format";

const SOURCE_TONES = {
  arXiv: "border-red-500/20 bg-red-500/10 text-red-300",
  "Semantic Scholar": "border-sky-500/20 bg-sky-500/10 text-sky-300",
  Crossref: "border-violet-500/20 bg-violet-500/10 text-violet-300",
  upload: "border-gold-500/25 bg-gold-500/10 text-gold-300",
};

export default function PaperCard({
  paper,
  onSave,
  onDetails,
  onDownload,
  onAnalyze,
  onCite,
  onRemove,
  busy = false,
}) {
  if (!paper) return null;
  const sourceTone = SOURCE_TONES[paper.source] || "border-white/10 bg-white/5 text-white/50";
  const authors = (paper.authors || []).join(", ");
  const relevance = Math.round((paper.relevance_score || 0) * 100);

  return (
    <article className="glass glass-hover flex h-full flex-col p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${sourceTone}`}>
            {paper.source || "unknown"}
          </span>
          <span className="text-[11px] text-white/35">{paper.year || "Year unknown"}</span>
          {paper.is_analyzed ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              <Sparkles size={10} /> Analyzed
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => onSave?.(paper)}
          disabled={busy}
          className={`rounded-lg p-1.5 transition ${
            paper.is_saved ? "text-gold-300 hover:bg-gold-500/10" : "text-white/25 hover:bg-white/5 hover:text-gold-300"
          }`}
          title={paper.is_saved ? "Remove from saved" : "Save paper"}
          aria-label={paper.is_saved ? "Remove from saved" : "Save paper"}
        >
          {paper.is_saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
        </button>
      </div>

      <button type="button" onClick={() => onDetails?.(paper)} className="mt-3 text-left">
        <h3 className="line-clamp-2 font-display text-[15px] font-semibold leading-6 text-white transition group-hover:text-gold-100 hover:text-gold-200">
          {paper.title}
        </h3>
      </button>
      <p className="mt-1.5 line-clamp-1 text-[11px] text-white/35">
        {authors || "Authors unavailable"}
        {paper.venue ? ` · ${paper.venue}` : ""}
      </p>

      <p className="mt-3 line-clamp-3 flex-1 text-xs leading-5 text-white/45">
        {paper.abstract ? truncate(paper.abstract, 300) : "No abstract supplied by the source. Open the record for metadata and links."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-white/30">
        <span className="inline-flex items-center gap-1">
          <Quote size={11} /> {paper.citation_count || 0} citations
        </span>
        <span className="inline-flex items-center gap-1">
          <FileText size={11} /> {paper.has_pdf ? "PDF available" : "No PDF"}
        </span>
        {paper.doi ? <span className="truncate">DOI {paper.doi}</span> : null}
        <span className="ml-auto">{formatDate(paper.created_at)}</span>
      </div>

      <div className="mt-3">
        <div className="flex items-center justify-between text-[9.5px] uppercase tracking-wider text-white/25">
          <span>Relevance</span>
          <span>{relevance}%</span>
        </div>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-gradient-to-r from-gold-600 to-gold-300" style={{ width: `${Math.max(3, relevance)}%` }} />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
        <button type="button" onClick={() => onDetails?.(paper)} className="btn-ghost btn-sm">
          Details
        </button>
        <button
          type="button"
          onClick={() => onAnalyze?.(paper)}
          disabled={busy}
          className="btn-ghost btn-sm"
          title="Analyze this paper with the analyzer agent"
        >
          <Sparkles size={12} /> Analyze
        </button>
        <button type="button" onClick={() => onCite?.(paper)} className="btn-ghost btn-sm" title="Copy citation">
          <Quote size={12} /> Cite
        </button>
        {paper.url ? (
          <a href={paper.url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm" title="Open original paper">
            <ExternalLink size={12} /> Open
          </a>
        ) : null}
        {paper.has_pdf ? (
          <button type="button" onClick={() => onDownload?.(paper)} disabled={busy} className="btn-ghost btn-sm" title="Download PDF">
            <Download size={12} /> PDF
          </button>
        ) : null}
        {onRemove ? (
          <button
            type="button"
            onClick={() => onRemove(paper)}
            disabled={busy}
            className="btn-subtle btn-sm ml-auto text-white/30 hover:text-red-300"
            title="Remove paper"
          >
            <Trash2 size={12} />
          </button>
        ) : null}
      </div>
    </article>
  );
}
