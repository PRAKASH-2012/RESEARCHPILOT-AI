import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDownToLine,
  Bookmark,
  ChevronDown,
  Copy,
  ExternalLink,
  FileSearch,
  FileText,
  Filter,
  Loader2,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import api, { downloadFile, getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useDebounce } from "../hooks/useDebounce";
import PageHeader from "../components/PageHeader";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import SearchBar from "../components/SearchBar";
import PaperCard from "../components/PaperCard";
import ProjectSelector from "../components/ProjectSelector";
import StatusBadge from "../components/StatusBadge";
import { PaperSkeleton, Spinner } from "../components/LoadingAnimation";
import { cn, formatDate, formatDateTime, pluralize, timeAgo, truncate } from "../utils/format";

function UploadModal({ open, onClose, projects, defaultProject, onUploaded }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(defaultProject || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setProjectId(defaultProject || "");
      setError("");
    }
  }, [open, defaultProject]);

  const pick = (selected) => {
    setError("");
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".pdf")) {
      setError("Only PDF files can be uploaded.");
      return;
    }
    if (selected.size > 25 * 1024 * 1024) {
      setError("The PDF is larger than the 25 MB upload limit.");
      return;
    }
    setFile(selected);
    if (!title) setTitle(selected.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 300));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!file) {
      setError("Choose a PDF file first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (projectId) formData.append("project_id", projectId);
      if (title.trim()) formData.append("title", title.trim());
      const { data } = await api.post("/papers/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast.success("PDF uploaded and analyzed", `Extracted ${data.pages || "?"} pages of text.`);
      onUploaded(data);
      setFile(null);
      setTitle("");
      onClose();
    } catch (err) {
      setError(getApiError(err, "The PDF could not be uploaded."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload a research PDF"
      description="Text is extracted locally with PyMuPDF, then analyzed by the analyzer agent. Scanned PDFs without a text layer are rejected clearly."
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="upload-form" className="btn-gold" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
            {busy ? "Extracting & analyzing…" : "Upload & analyze"}
          </button>
        </>
      }
    >
      <form id="upload-form" onSubmit={submit} className="space-y-4">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            pick(event.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-5 py-9 text-center transition",
            file
              ? "border-gold-500/40 bg-gold-500/[0.06]"
              : "border-white/15 bg-white/[0.02] hover:border-gold-500/30 hover:bg-white/[0.035]",
          )}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-gold-500/20 bg-gold-500/[0.08] text-gold-300">
            <UploadCloud size={22} />
          </span>
          <span className="mt-3 text-sm font-semibold text-white/80">
            {file ? file.name : "Drop a PDF here or click to browse"}
          </span>
          <span className="mt-1 text-[10.5px] text-white/30">
            {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · ready to upload` : "PDF only · max 25 MB · text layer required"}
          </span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(event) => pick(event.target.files?.[0])}
        />
        <div>
          <label className="label" htmlFor="upload-title">Title (optional)</label>
          <input
            id="upload-title"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Defaults to the PDF metadata or filename"
            maxLength={1000}
          />
        </div>
        <ProjectSelector
          projects={projects}
          value={projectId}
          onChange={setProjectId}
          label="Attach to project (optional)"
        />
        {error ? <ErrorBanner message={error} /> : null}
      </form>
    </Modal>
  );
}

function PaperDetail({ paperId, onClose, onChanged }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [citation, setCitation] = useState(null);
  const [note, setNote] = useState({ title: "", content: "" });
  const [showNote, setShowNote] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: payload } = await api.get(`/papers/${paperId}`);
      setData(payload);
      setCitation(payload.citation);
    } catch (err) {
      setError(getApiError(err, "Could not load this paper."));
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    if (paperId) load();
  }, [paperId, load]);

  const paper = data?.paper;
  const analysis = data?.analysis;

  const save = async () => {
    if (!paper) return;
    setBusy("save");
    try {
      const { data: updated } = await api.post(`/papers/${paper.id}/save`, { saved: !paper.is_saved });
      setData((current) => ({ ...current, paper: updated }));
      onChanged?.(updated);
      toast.success(updated.is_saved ? "Saved to your library" : "Removed from saved");
    } catch (err) {
      toast.error("Could not update saved state", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const analyze = async () => {
    if (!paper) return;
    setBusy("analyze");
    try {
      const { data: result } = await api.post(`/analysis/${paper.id}`, null, { params: { allow_download: true } });
      setData((current) => ({ ...current, paper: result.paper, analysis: result.analysis }));
      onChanged?.(result.paper);
      toast.success("Analysis complete", result.message);
    } catch (err) {
      toast.error("Analysis failed", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const getCitation = async (format) => {
    if (!paper) return;
    setBusy(`cite-${format}`);
    try {
      const { data: payload } = await api.get(`/papers/${paper.id}/citation`, { params: { format } });
      setCitation(payload);
      await navigator.clipboard.writeText(payload.text);
      toast.success(`${format} citation copied`);
    } catch (err) {
      toast.error("Could not create citation", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const copy = async () => {
    if (!citation?.text) return;
    try {
      await navigator.clipboard.writeText(citation.text);
      toast.success("Citation copied");
    } catch {
      toast.error("Clipboard unavailable", "Select the citation text and copy it manually.");
    }
  };

  const download = async () => {
    if (!paper) return;
    setBusy("download");
    try {
      await downloadFile(`/papers/${paper.id}/pdf`, `${paper.title.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 90)}.pdf`);
    } catch (err) {
      toast.error("PDF download failed", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const addNote = async (event) => {
    event.preventDefault();
    if (!note.title.trim() || !note.content.trim()) return;
    setBusy("note");
    try {
      const { data: created } = await api.post("/notes", {
        title: note.title.trim(),
        content: note.content.trim(),
        paper_id: paper.id,
        project_id: paper.project_id,
      });
      setData((current) => ({ ...current, notes: [created, ...(current.notes || [])] }));
      setNote({ title: "", content: "" });
      setShowNote(false);
      toast.success("Note added to paper");
    } catch (err) {
      toast.error("Could not add note", getApiError(err));
    } finally {
      setBusy("");
    }
  };

  const deleteNote = async (id) => {
    try {
      await api.delete(`/notes/${id}`);
      setData((current) => ({ ...current, notes: (current.notes || []).filter((item) => item.id !== id) }));
    } catch (err) {
      toast.error("Could not delete note", getApiError(err));
    }
  };

  return (
    <Modal
      open={Boolean(paperId)}
      onClose={onClose}
      title={paper?.title || "Paper details"}
      description={paper ? `${paper.source} · ${paper.year || "Year unknown"} · ${paper.venue || "Venue not supplied"}` : undefined}
      size="xl"
      footer={
        paper ? (
          <>
            <button type="button" onClick={save} className="btn-ghost" disabled={Boolean(busy)}>
              {busy === "save" ? <Spinner size={14} /> : <Bookmark size={14} />}
              {paper.is_saved ? "Saved" : "Save paper"}
            </button>
            {paper.has_pdf ? (
              <button type="button" onClick={download} className="btn-ghost" disabled={Boolean(busy)}>
                {busy === "download" ? <Spinner size={14} /> : <ArrowDownToLine size={14} />} PDF
              </button>
            ) : null}
            <button type="button" onClick={analyze} className="btn-gold" disabled={Boolean(busy)}>
              {busy === "analyze" ? <Spinner size={14} /> : <Sparkles size={14} />}
              {busy === "analyze" ? "Analyzing…" : analysis ? "Re-analyze" : "Analyze paper"}
            </button>
          </>
        ) : null
      }
    >
      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size={24} />
        </div>
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : paper ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip-gold uppercase tracking-wider">{paper.source}</span>
            <span className="chip">{paper.year || "Year unknown"}</span>
            <span className="chip">{paper.citation_count} citations</span>
            {paper.is_analyzed ? <StatusBadge status="completed" label="Analyzed" /> : <span className="chip">Not analyzed</span>}
            {paper.is_saved ? <StatusBadge status="active" label="Saved" /> : null}
            {paper.project_id ? (
              <Link to={`/workspace?project=${paper.project_id}`} className="chip hover:text-gold-200">
                Project · {data.project?.title ? truncate(data.project.title, 40) : "open"}
              </Link>
            ) : null}
            {paper.doi ? <span className="chip">DOI {paper.doi}</span> : null}
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/30">Authors</p>
            <p className="mt-1 text-xs leading-6 text-white/55">
              {(paper.authors || []).length ? paper.authors.join(", ") : "Authors unavailable from the source."}
            </p>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/30">Abstract</p>
            <p className="mt-1 whitespace-pre-wrap text-[11.5px] leading-6 text-white/50">
              {paper.abstract || "No abstract was supplied by the source. Analyze the PDF or open the source record for details."}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {paper.url ? (
              <a href={paper.url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <ExternalLink size={12} /> Source record
              </a>
            ) : null}
            {paper.pdf_url ? (
              <a href={paper.pdf_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <FileText size={12} /> Open-access PDF
              </a>
            ) : null}
            <button type="button" onClick={() => getCitation("APA")} className="btn-ghost btn-sm" disabled={Boolean(busy)}>
              {busy === "cite-APA" ? <Spinner size={12} /> : <Quote size={12} />} APA citation
            </button>
            <button type="button" onClick={() => getCitation("IEEE")} className="btn-ghost btn-sm" disabled={Boolean(busy)}>
              {busy === "cite-IEEE" ? <Spinner size={12} /> : <Quote size={12} />} IEEE citation
            </button>
          </div>

          {citation?.text ? (
            <div className="rounded-xl border border-white/[0.08] bg-ink-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[9.5px] font-semibold uppercase tracking-wider text-gold-400/80">
                  {citation.format} citation
                </p>
                <button type="button" onClick={copy} className="btn-subtle btn-sm">
                  <Copy size={11} /> Copy
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-6 text-white/55">{citation.text}</p>
            </div>
          ) : null}

          <div className="border-t border-white/[0.07] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSearch size={15} className="text-gold-300" />
                <h3 className="font-display text-sm font-semibold text-white">Structured analysis</h3>
                {analysis ? (
                  <>
                    <span className="chip">{analysis.evidence_scope?.replace("_", " ") || "scope unknown"}</span>
                    <span className="chip">{analysis.analysis_method || "method unknown"}</span>
                    {analysis.model ? <span className="chip">{analysis.model}</span> : null}
                  </>
                ) : null}
              </div>
              {analysis ? <span className="text-[9.5px] text-white/20">{analysis.chunks_used || 0} chunks</span> : null}
            </div>

            {!analysis ? (
              <div className="mt-3 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                <p className="text-xs text-white/40">This paper has not been analyzed yet.</p>
                <p className="mt-1 text-[10.5px] text-white/25">
                  Run analysis to download the open-access PDF (when available) or analyze the abstract.
                </p>
                <button type="button" onClick={analyze} className="btn-gold btn-sm mt-3" disabled={Boolean(busy)}>
                  <Sparkles size={12} /> Analyze now
                </button>
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {[
                  ["Summary", analysis.summary],
                  ["Problem statement", analysis.problem_statement],
                  ["Methodology", analysis.methodology],
                  ["Dataset", analysis.dataset],
                  ["Results", analysis.results],
                  ["Future scope", analysis.future_scope],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/30">{label}</p>
                    <p className="mt-1 text-[11px] leading-5 text-white/55">{value || "Not stated in the available text."}</p>
                  </div>
                ))}
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/30">Technologies</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {(analysis.technologies || []).length ? (
                      analysis.technologies.map((tech) => <span key={tech} className="chip">{tech}</span>)
                    ) : (
                      <span className="text-[11px] text-white/40">Not stated in the available text.</span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/30">Limitations</p>
                  <ul className="mt-1.5 space-y-1">
                    {(analysis.limitations || []).length ? (
                      analysis.limitations.map((item, index) => (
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
                {(analysis.key_contributions || []).length ? (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:col-span-2">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/30">Stated contributions</p>
                    <ul className="mt-1.5 space-y-1">
                      {analysis.key_contributions.map((item, index) => (
                        <li key={index} className="flex gap-1.5 text-[11px] leading-5 text-white/50">
                          <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gold-500/60" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="border-t border-white/[0.07] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Quote size={14} className="text-gold-300" />
                <h3 className="font-display text-sm font-semibold text-white">Paper notes</h3>
                <span className="text-[10px] text-white/25">{data.notes?.length || 0}</span>
              </div>
              <button type="button" onClick={() => setShowNote((value) => !value)} className="btn-ghost btn-sm">
                <Plus size={12} /> Add note
              </button>
            </div>
            {showNote ? (
              <form onSubmit={addNote} className="mt-3 space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                <input
                  className="input"
                  value={note.title}
                  onChange={(event) => setNote({ ...note, title: event.target.value })}
                  placeholder="Note title"
                  required
                  maxLength={300}
                />
                <textarea
                  className="textarea min-h-[90px]"
                  value={note.content}
                  onChange={(event) => setNote({ ...note, content: event.target.value })}
                  placeholder="Observation, critique or follow-up…"
                  required
                  maxLength={20000}
                />
                <button type="submit" className="btn-gold btn-sm" disabled={busy === "note"}>
                  {busy === "note" ? <Spinner size={12} /> : <Plus size={12} />} Save note
                </button>
              </form>
            ) : null}
            <div className="mt-2 space-y-2">
              {(data.notes || []).length === 0 ? (
                <p className="py-3 text-[11px] text-white/30">No notes for this paper yet.</p>
              ) : (
                data.notes.map((item) => (
                  <div key={item.id} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11.5px] font-semibold text-white/75">{item.title}</p>
                      <button type="button" onClick={() => deleteNote(item.id)} className="btn-subtle btn-sm text-white/25 hover:text-red-300">
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-white/45">{item.content}</p>
                    <p className="mt-1 text-[9px] uppercase tracking-wider text-white/20">{timeAgo(item.updated_at)}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <p className="text-[9.5px] leading-4 text-white/20">
            Record created {formatDateTime(paper.created_at)}. Analysis fields labeled “Not stated in the available text”
            were absent from the accessible abstract or PDF; they were not inferred.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}

export default function Library() {
  useDocumentTitle("Paper Library");
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const [query, setQuery] = useState(initialQuery);
  const debouncedQuery = useDebounce(query, 450);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("recent");
  const [savedOnly, setSavedOnly] = useState(searchParams.get("saved") === "1");
  const [analyzedOnly, setAnalyzedOnly] = useState(false);
  const [papers, setPapers] = useState([]);
  const [facets, setFacets] = useState({ sources: [], years: [] });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const detailId = searchParams.get("paper");
  const monitorId = searchParams.get("monitor") || "";
  const limit = 24;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    api
      .get("/research", { params: { limit: 100 } })
      .then(({ data }) => setProjects(data.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (searchParams.get("q") !== null) setQuery(searchParams.get("q") || "");
  }, [searchParams]);

  const params = useMemo(
    () => ({
      q: debouncedQuery.trim() || undefined,
      project_id: projectId || undefined,
      monitor_id: monitorId || undefined,
      source: source || undefined,
      saved: savedOnly ? true : undefined,
      analyzed: analyzedOnly ? true : undefined,
      sort,
    }),
    [debouncedQuery, projectId, monitorId, source, savedOnly, analyzedOnly, sort],
  );

  const load = useCallback(
    async (offset = 0) => {
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      setError("");
      try {
        const { data } = await api.get("/papers", { params: { ...params, limit, offset } });
        if (!mounted.current) return;
        setPapers((current) => (offset === 0 ? data.items || [] : [...current, ...(data.items || [])]));
        setTotal(data.total || 0);
        setFacets(data.facets || { sources: [], years: [] });
      } catch (err) {
        if (mounted.current) setError(getApiError(err, "Could not load the paper library."));
      } finally {
        if (mounted.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [params],
  );

  useEffect(() => {
    load(0);
  }, [load]);

  const refresh = useCallback(() => load(0), [load]);

  const setParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const openPaper = (paper) => setParam("paper", paper.id);
  const closePaper = () => setParam("paper", "");

  const onChanged = useCallback(
    (updated) => {
      setPapers((current) => current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
    },
    [],
  );

  const toggleSave = async (paper) => {
    setBusyId(paper.id);
    try {
      const { data } = await api.post(`/papers/${paper.id}/save`, { saved: !paper.is_saved });
      onChanged(data);
      toast.success(data.is_saved ? "Paper saved" : "Paper removed from saved");
    } catch (err) {
      toast.error("Could not update saved state", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const analyze = async (paper) => {
    setBusyId(paper.id);
    try {
      const { data } = await api.post(`/analysis/${paper.id}`, null, { params: { allow_download: true } });
      onChanged(data.paper);
      toast.success("Analysis complete", data.message);
    } catch (err) {
      toast.error("Analysis failed", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const cite = async (paper) => {
    setBusyId(paper.id);
    try {
      const { data } = await api.get(`/papers/${paper.id}/citation`);
      await navigator.clipboard.writeText(data.text);
      toast.success(`${data.format} citation copied`, truncate(data.text, 110));
    } catch (err) {
      toast.error("Could not copy citation", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const download = async (paper) => {
    setBusyId(paper.id);
    try {
      await downloadFile(
        `/papers/${paper.id}/pdf`,
        `${paper.title.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 90)}.pdf`,
      );
    } catch (err) {
      toast.error("PDF download failed", getApiError(err));
    } finally {
      setBusyId("");
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/papers/${deleteTarget.id}`);
      setPapers((current) => current.filter((item) => item.id !== deleteTarget.id));
      setTotal((current) => Math.max(0, current - 1));
      if (detailId === deleteTarget.id) closePaper();
      toast.success("Paper removed");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not remove paper", getApiError(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const onUploaded = (payload) => {
    setPapers((current) => [payload.paper, ...current]);
    setTotal((current) => current + 1);
    setParam("paper", payload.paper.id);
  };

  const activeFilters = [projectId, source, savedOnly, analyzedOnly, monitorId, debouncedQuery.trim()].filter(Boolean).length;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Evidence library"
        title="Paper Library"
        subtitle="Every paper retrieved by the agents, plus your uploads. Filter, analyze, cite and download real source records."
        actions={
          <>
            <button type="button" onClick={refresh} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button type="button" onClick={() => setUploadOpen(true)} className="btn-gold">
              <UploadCloud size={15} /> Upload PDF
            </button>
          </>
        }
      />

      <div className="glass mb-4 p-4">
        <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr_0.8fr_0.8fr]">
          <div>
            <label className="label">Search</label>
            <SearchBar
              defaultValue={query}
              onChange={setQuery}
              onSearch={(value) => setParam("q", value)}
              placeholder="Title, abstract, author or venue…"
            />
          </div>
          <ProjectSelector projects={projects} value={projectId} onChange={setProjectId} label="Project" allowAll />
          <div>
            <label className="label">Source</label>
            <select className="select" value={source} onChange={(event) => setSource(event.target.value)}>
              <option value="">All sources</option>
              {(facets.sources || []).map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Sort</label>
            <select className="select" value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="recent">Recently added</option>
              <option value="relevance">Relevance</option>
              <option value="year">Publication year</option>
              <option value="citations">Citations</option>
              <option value="title">Title A–Z</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSavedOnly((value) => !value)}
            className={cn("chip transition", savedOnly && "border-gold-500/35 bg-gold-500/15 text-gold-200")}
          >
            <Bookmark size={11} /> Saved only
          </button>
          <button
            type="button"
            onClick={() => setAnalyzedOnly((value) => !value)}
            className={cn("chip transition", analyzedOnly && "border-gold-500/35 bg-gold-500/15 text-gold-200")}
          >
            <FileSearch size={11} /> Analyzed only
          </button>
          {monitorId ? (
            <Link to="/schedule" className="chip border-sky-500/25 bg-sky-500/10 text-sky-300">
              Monitor results <X size={10} />
            </Link>
          ) : null}
          {activeFilters ? (
            <button
              type="button"
              onClick={() => {
                setProjectId("");
                setSource("");
                setSavedOnly(false);
                setAnalyzedOnly(false);
                setQuery("");
                setSearchParams({});
              }}
              className="chip text-white/40 hover:text-white"
            >
              <X size={10} /> Clear {activeFilters} filter{activeFilters === 1 ? "" : "s"}
            </button>
          ) : null}
          <span className="ml-auto text-[10px] uppercase tracking-wider text-white/25">
            {loading ? "Loading…" : `${total} result${total === 1 ? "" : "s"}`}
          </span>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={refresh} className="mb-4" />

      {loading ? (
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <PaperSkeleton key={index} />
          ))}
        </div>
      ) : papers.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No papers match these filters"
          description="Run a research project, start a publication monitor, or upload a PDF to populate the library."
          action={
            <div className="flex gap-2">
              <Link to="/workspace?new=1" className="btn-gold btn-sm">
                <Sparkles size={12} /> Start research
              </Link>
              <button type="button" onClick={() => setUploadOpen(true)} className="btn-ghost btn-sm">
                <UploadCloud size={12} /> Upload PDF
              </button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {papers.map((paper) => (
              <PaperCard
                key={paper.id}
                paper={paper}
                busy={busyId === paper.id}
                onSave={toggleSave}
                onDetails={openPaper}
                onAnalyze={analyze}
                onCite={cite}
                onDownload={download}
                onRemove={setDeleteTarget}
              />
            ))}
          </div>
          {papers.length < total ? (
            <div className="mt-5 flex justify-center">
              <button type="button" onClick={() => load(papers.length)} className="btn-ghost" disabled={loadingMore}>
                {loadingMore ? <Spinner size={14} /> : <ArrowDownToLine size={14} />}
                {loadingMore ? "Loading…" : `Load ${Math.min(limit, total - papers.length)} more`}
              </button>
            </div>
          ) : null}
        </>
      )}

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        projects={projects}
        defaultProject={projectId}
        onUploaded={onUploaded}
      />

      {detailId ? <PaperDetail paperId={detailId} onClose={closePaper} onChanged={onChanged} /> : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
        title="Remove this paper?"
        description={deleteTarget?.title}
        confirmLabel="Remove paper"
        busy={deleteBusy}
      />
    </div>
  );
}
