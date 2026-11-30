import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Languages,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import MarkdownView from "../components/MarkdownView";
import EvidenceCitations from "../components/EvidenceCitations";
import { Notice, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, timeAgo, truncate } from "../utils/format";

export default function ChatWithPapers() {
  useDocumentTitle("Chat with Papers");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [papers, setPapers] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState([]);
  const [language, setLanguage] = useState("en");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const bottomRef = useRef(null);

  const loadSources = useCallback(async () => {
    if (!projectId) {
      setPapers([]);
      setSessions([]);
      setActiveId("");
      setMessages([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [paperResponse, sessionResponse] = await Promise.all([
        api.get("/chat/papers", { params: { project_id: projectId } }),
        api.get("/chat/sessions", { params: { project_id: projectId } }),
      ]);
      const paperItems = paperResponse.data.items || [];
      const sessionItems = sessionResponse.data.items || [];
      setPapers(paperItems);
      setSessions(sessionItems);
      setSelectedIds((current) => {
        const available = current.filter((id) => paperItems.some((paper) => paper.id === id));
        if (available.length) return available;
        const indexed = paperItems.filter((paper) => paper.indexed).map((paper) => paper.id);
        return (indexed.length ? indexed : paperItems.map((paper) => paper.id)).slice(0, 8);
      });
      setActiveId((current) => {
        if (current && sessionItems.some((session) => session.id === current)) return current;
        return sessionItems[0]?.id || "";
      });
    } catch (err) {
      setError(getApiError(err, "Could not load chat sources."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .get(`/chat/sessions/${activeId}`)
      .then(({ data }) => {
        if (!cancelled) {
          setMessages(data.messages || []);
          setLanguage(data.session?.language || "en");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load this chat session."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  async function indexPapers() {
    if (!projectId) return;
    setIndexing(true);
    setError("");
    try {
      const { data } = await api.post("/chat/index", { project_id: projectId, force: true });
      toast.success("Paper index updated", `${data.indexed || 0} indexed · ${data.skipped || 0} skipped`);
      await loadSources();
    } catch (err) {
      setError(getApiError(err, "Could not index the project papers."));
    } finally {
      setIndexing(false);
    }
  }

  async function startSession() {
    if (!projectId) return;
    if (!selectedIds.length) {
      toast.warning("Select at least one paper", "Choose the evidence sources for this conversation.");
      return;
    }
    setError("");
    try {
      const { data } = await api.post("/chat/sessions", {
        project_id: projectId,
        paper_ids: selectedIds,
        language,
      });
      setSessions((current) => [data, ...current.filter((session) => session.id !== data.id)]);
      setActiveId(data.id);
      setMessages([]);
      toast.success("Grounded chat created", `${selectedIds.length} paper(s) in scope.`);
    } catch (err) {
      setError(getApiError(err, "Could not create the chat session."));
    }
  }

  async function ask(event) {
    event?.preventDefault();
    const text = question.trim();
    if (!activeId || !text || sending) return;
    setSending(true);
    setError("");
    try {
      const { data } = await api.post(`/chat/sessions/${activeId}/messages`, { question: text, language });
      setMessages((current) => [...current, data.question, data.message]);
      setQuestion("");
      if (data.result?.refused) {
        toast.warning("Not supported by the selected papers", data.result.refusal_reason || "The evidence was insufficient.");
      }
      const sessionsResponse = await api.get("/chat/sessions", { params: { project_id: projectId } });
      setSessions(sessionsResponse.data.items || []);
    } catch (err) {
      setError(getApiError(err, "The grounded answer could not be generated."));
    } finally {
      setSending(false);
    }
  }

  async function deleteSession() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/chat/sessions/${deleteTarget.id}`);
      setSessions((current) => current.filter((session) => session.id !== deleteTarget.id));
      if (activeId === deleteTarget.id) {
        setActiveId("");
        setMessages([]);
      }
      toast.success("Chat deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete chat", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  const activeSession = sessions.find((session) => session.id === activeId);
  const indexedCount = papers.filter((paper) => paper.indexed).length;

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · grounded evidence"
        title="Chat with Papers"
        subtitle="Ask questions inside your selected documents. Answers are limited to retrieved passages with page references; unsupported questions are refused rather than guessed."
        actions={
          <>
            <button type="button" onClick={loadSources} className="btn-ghost" disabled={!projectId || loading}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button type="button" onClick={indexPapers} className="btn-gold" disabled={!projectId || indexing}>
              {indexing ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Index PDFs
            </button>
          </>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadSources} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={MessageSquare}
          title="No research projects yet"
          description="Create a project and add papers before starting a grounded conversation."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="sm:max-w-md sm:flex-1" />
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-white/35">
              <Tag tone="gold">{papers.length} papers</Tag>
              <Tag tone={indexedCount ? "green" : "amber"}>{indexedCount} indexed</Tag>
              <Tag tone="blue"><Languages size={10} /> EN / தமிழ்</Tag>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[330px_minmax(0,1fr)]">
            <div className="space-y-4">
              <section className="glass overflow-hidden">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                  <div>
                    <p className="eyebrow">Evidence sources</p>
                    <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Select papers</h2>
                  </div>
                  <span className="chip">{selectedIds.length} selected</span>
                </div>
                <div className="max-h-[300px] overflow-y-auto p-2">
                  {loading && !papers.length ? (
                    <div className="flex items-center justify-center py-8 text-white/35"><Spinner /></div>
                  ) : papers.length ? (
                    papers.map((paper) => (
                      <label
                        key={paper.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 transition hover:bg-white/[0.03]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(paper.id)}
                          onChange={() =>
                            setSelectedIds((current) =>
                              current.includes(paper.id) ? current.filter((id) => id !== paper.id) : [...current, paper.id],
                            )
                          }
                          className="mt-0.5 h-3.5 w-3.5 rounded border-white/20 bg-ink-900 accent-gold-500"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11px] leading-4 text-white/65">{truncate(paper.title, 95)}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-white/25">
                            {paper.indexed ? (
                              <><CheckCircle2 size={9} className="text-emerald-400" /> indexed · {paper.chunk_count} chunks</>
                            ) : (
                              <><AlertTriangle size={9} className="text-amber-400" /> abstract only</>
                            )}
                          </span>
                        </span>
                      </label>
                    ))
                  ) : (
                    <p className="px-3 py-6 text-center text-[11px] text-white/30">No papers in this project. Add them in the Library.</p>
                  )}
                </div>
                <div className="border-t border-white/[0.06] p-3">
                  <button type="button" onClick={startSession} className="btn-gold w-full" disabled={!papers.length}>
                    <Plus size={14} /> Start grounded chat
                  </button>
                </div>
              </section>

              <section className="glass overflow-hidden">
                <div className="border-b border-white/[0.06] px-4 py-3">
                  <p className="eyebrow">History</p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-white">Chat sessions</h2>
                </div>
                <div className="max-h-[330px] overflow-y-auto p-2">
                  {sessions.length ? (
                    sessions.map((session) => (
                      <div
                        key={session.id}
                        className={cn(
                          "group flex items-start gap-2 rounded-lg px-2.5 py-2 transition",
                          activeId === session.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                        )}
                      >
                        <button type="button" onClick={() => setActiveId(session.id)} className="min-w-0 flex-1 text-left">
                          <span className={cn("block truncate text-[11px] font-medium", activeId === session.id ? "text-gold-200" : "text-white/65")}>
                            {truncate(session.title, 60)}
                          </span>
                          <span className="mt-0.5 block text-[9px] uppercase tracking-wider text-white/25">
                            {session.message_count || 0} messages · {timeAgo(session.updated_at)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(session)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete chat session"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-6 text-center text-[11px] text-white/30">No chat sessions yet.</p>
                  )}
                </div>
              </section>
            </div>

            <section className="glass flex min-h-[620px] flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
                <div className="min-w-0">
                  <p className="eyebrow">Grounded conversation</p>
                  <h2 className="mt-0.5 truncate font-display text-sm font-semibold text-white">
                    {activeSession?.title || "No session selected"}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <select value={language} onChange={(event) => setLanguage(event.target.value)} className="select w-auto py-1.5 text-[11px]">
                    <option value="en">English</option>
                    <option value="ta">தமிழ்</option>
                  </select>
                  {activeId ? (
                    <button type="button" onClick={() => setDeleteTarget(activeSession)} className="icon-btn h-8 w-8" aria-label="Delete session">
                      <Trash2 size={14} />
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
                {!activeId ? (
                  <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.06] text-gold-300">
                      <MessageSquare size={24} />
                    </span>
                    <h3 className="mt-4 font-display text-base font-semibold text-white">Select papers, then start a chat</h3>
                    <p className="mt-2 max-w-md text-xs leading-6 text-white/40">
                      The assistant retrieves page-level passages from the selected PDFs and refuses questions the documents do not support.
                    </p>
                  </div>
                ) : loading && !messages.length ? (
                  <div className="flex h-full items-center justify-center"><Spinner /></div>
                ) : messages.length ? (
                  <div className="space-y-5">
                    {messages.map((message) => (
                      <div key={message.id} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}>
                        <div className={cn("max-w-[92%] sm:max-w-[84%]", message.role === "user" ? "rounded-2xl rounded-br-md border border-gold-500/20 bg-gold-500/[0.08] px-4 py-3" : "w-full")}>
                          {message.role === "user" ? (
                            <p className="text-[12.5px] leading-6 text-gold-50/90">{message.content}</p>
                          ) : (
                            <div className="rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.025] p-4">
                              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                <Tag tone={message.refused ? "amber" : "green"}>
                                  {message.refused ? "Refused · unsupported" : message.grounded ? "Grounded answer" : "Answer"}
                                </Tag>
                                {message.mode ? <Tag tone="slate">{message.mode}</Tag> : null}
                                {message.created_at ? <span className="text-[9px] text-white/20">{timeAgo(message.created_at)}</span> : null}
                              </div>
                              <MarkdownView content={message.content} />
                              {message.refused ? (
                                <Notice tone="warning" className="mt-3" title="No supporting evidence">
                                  The selected documents did not contain enough evidence. Try selecting more papers, indexing the PDFs, or asking a narrower question.
                                </Notice>
                              ) : null}
                              {message.citations?.length ? <EvidenceCitations citations={message.citations} className="mt-3" /> : null}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    <div ref={bottomRef} />
                  </div>
                ) : (
                  <div className="flex h-full min-h-[340px] flex-col items-center justify-center text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.06] text-gold-300">
                      <FileText size={20} />
                    </span>
                    <h3 className="mt-3 font-display text-sm font-semibold text-white">Ask about the selected papers</h3>
                    <p className="mt-2 max-w-md text-xs leading-6 text-white/40">
                      For example: “Which benchmark and metrics did the authors use?” Every claim should cite a page-level excerpt.
                    </p>
                  </div>
                )}
              </div>

              <form onSubmit={ask} className="border-t border-white/[0.06] p-3 sm:p-4">
                <div className="flex items-end gap-2">
                  <textarea
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        ask(event);
                      }
                    }}
                    placeholder={activeId ? "Ask a question supported by these documents…" : "Start a session to ask a question…"}
                    className="textarea min-h-[52px] flex-1 py-3"
                    rows={2}
                    maxLength={2000}
                    disabled={!activeId || sending}
                  />
                  <button type="submit" className="btn-gold h-[52px] px-4" disabled={!activeId || !question.trim() || sending}>
                    {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                    <span className="hidden sm:inline">{sending ? "Answering" : "Send"}</span>
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-white/25">
                  <span>Answers are extractive or Gemini-generated from retrieved passages only.</span>
                  <span>{question.length}/2000</span>
                </div>
              </form>
            </section>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={deleteSession}
        busy={deleting}
        title="Delete this chat?"
        description={deleteTarget ? `“${truncate(deleteTarget.title, 80)}” and its messages will be removed.` : ""}
      />
    </div>
  );
}
