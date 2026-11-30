import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Languages,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import MarkdownView from "../components/MarkdownView";
import EvidenceCitations from "../components/EvidenceCitations";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, timeAgo, truncate } from "../utils/format";

const LANGUAGES = [
  { id: "en", label: "English", speech: "en-US" },
  { id: "ta", label: "தமிழ்", speech: "ta-IN" },
];

export default function MultilingualAssistant() {
  useDocumentTitle("Multilingual Voice Assistant");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [language, setLanguage] = useState("en");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [prompts, setPrompts] = useState([]);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);

  const SpeechRecognition =
    typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const speechSupported = Boolean(SpeechRecognition);
  const synthesisSupported = typeof window !== "undefined" && "speechSynthesis" in window;

  const loadPrompts = useCallback(async () => {
    try {
      const { data } = await api.get("/assistant/prompts", { params: { language } });
      setPrompts(data.items || []);
    } catch {
      setPrompts([]);
    }
  }, [language]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const { data } = await api.get("/assistant/history", { params: { project_id: projectId || undefined, limit: 12 } });
      setHistory(data.items || []);
    } catch (err) {
      setError(getApiError(err, "Could not load assistant history."));
    } finally {
      setLoadingHistory(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadPrompts();
  }, [loadPrompts]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop?.();
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function speak(text) {
    if (!synthesisSupported || !text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === "ta" ? "ta-IN" : "en-US";
    utterance.rate = 0.98;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  function toggleListening() {
    if (!speechSupported) {
      toast.warning("Voice input unavailable", "This browser does not expose the Web Speech API. You can still type your question.");
      return;
    }
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = language === "ta" ? "ta-IN" : "en-US";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((item) => item[0]?.transcript || "")
        .join(" ")
        .trim();
      if (transcript) setQuestion((current) => (current ? `${current} ${transcript}` : transcript));
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error !== "aborted" && event.error !== "no-speech") {
        toast.warning("Voice input stopped", `Browser speech recognition reported: ${event.error}`);
      }
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch (err) {
      setListening(false);
      toast.warning("Could not start microphone", String(err.message || err));
    }
  }

  async function ask(event, overrideQuestion) {
    event?.preventDefault();
    const text = (overrideQuestion ?? question).trim();
    if (!text || asking) return;
    if (overrideQuestion) setQuestion(overrideQuestion);
    setAsking(true);
    setError("");
    try {
      const { data } = await api.post("/assistant/ask", {
        question: text,
        project_id: projectId || null,
        language,
        mode: listening ? "voice" : "text",
      });
      setResult(data);
      if (data.refused) {
        toast.warning("Answer refused", data.refusal_reason || "The selected evidence did not support an answer.");
      }
      if (speakAnswers && data.answer) speak(data.answer);
      loadHistory();
    } catch (err) {
      setError(getApiError(err, "The assistant could not answer."));
    } finally {
      setAsking(false);
    }
  }

  async function clearHistory() {
    try {
      await api.delete("/assistant/history", { params: { project_id: projectId || undefined } });
      setHistory([]);
      toast.success("Assistant history cleared");
    } catch (err) {
      toast.error("Could not clear history", getApiError(err));
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · multilingual"
        title="Multilingual Voice Assistant"
        subtitle="Ask grounded questions in English or Tamil. Voice input uses the browser Web Speech API; the backend receives text only and never stores audio."
        actions={
          <button type="button" onClick={loadHistory} className="btn-ghost" disabled={loadingHistory}>
            <RefreshCw size={14} className={loadingHistory ? "animate-spin" : ""} /> Refresh history
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadHistory} className="mb-4" />

      <div className="glass mb-4 flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
        <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} allowAll label="Evidence scope" className="lg:max-w-md lg:flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-white/10 bg-ink-900/80 p-1">
            {LANGUAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLanguage(item.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-[11px] font-semibold transition",
                  language === item.id ? "bg-gold-500/15 text-gold-200" : "text-white/40 hover:text-white/70",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setSpeakAnswers((current) => !current)}
            className={cn("btn-ghost btn-sm", speakAnswers && "border-gold-500/30 text-gold-200")}
            disabled={!synthesisSupported}
            title={synthesisSupported ? "Speak answers aloud" : "Speech synthesis unavailable"}
          >
            {speakAnswers ? <Volume2 size={12} /> : <VolumeX size={12} />} {speakAnswers ? "Voice on" : "Voice off"}
          </button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Panel eyebrow="Ask the evidence" title="Grounded answer">
            <form onSubmit={ask} className="space-y-3">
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
                  className="textarea min-h-[92px] flex-1"
                  maxLength={2000}
                  placeholder={language === "ta" ? "ஆவணங்களின் அடிப்படையில் ஒரு கேள்வியைக் கேளுங்கள்…" : "Ask a question supported by the selected documents…"}
                />
                <button
                  type="button"
                  onClick={toggleListening}
                  className={cn(
                    "btn-ghost h-[92px] w-[52px] flex-col gap-1 px-0",
                    listening && "border-red-500/40 bg-red-500/10 text-red-300",
                  )}
                  title={speechSupported ? (listening ? "Stop listening" : "Start voice input") : "Voice input unavailable"}
                >
                  {listening ? <MicOff size={18} className="animate-pulse" /> : <Mic size={18} />}
                  <span className="text-[8.5px] uppercase tracking-wider">{listening ? "Stop" : "Voice"}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[9.5px] leading-4 text-white/25">
                  {speechSupported ? "Voice input is available in this browser. Check the transcript before sending." : "Voice input is unavailable; typing works normally."}
                </span>
                <button type="submit" className="btn-gold" disabled={!question.trim() || asking}>
                  {asking ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {asking ? "Answering…" : "Ask assistant"}
                </button>
              </div>
            </form>

            {asking ? (
              <div className="mt-5 flex items-center justify-center py-10"><Spinner label="Retrieving evidence" /></div>
            ) : result ? (
              <div className="mt-5">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <Tag tone={result.refused ? "amber" : "green"}>{result.refused ? "Refused · unsupported" : "Grounded answer"}</Tag>
                    <Tag tone="slate">{result.mode}</Tag>
                    <Tag tone="blue">{result.language === "ta" ? "தமிழ்" : "English"}</Tag>
                    {result.evidence_count ? <Tag tone="slate">{result.evidence_count} passages</Tag> : null}
                  </div>
                  <MarkdownView content={result.answer || ""} />
                  {result.refused ? (
                    <Notice tone="warning" className="mt-3" title="No supporting evidence">
                      {result.refusal_reason || "The selected documents did not support an answer."} Try more papers, index the PDFs, or ask a narrower question.
                    </Notice>
                  ) : null}
                  {result.citations?.length ? <EvidenceCitations citations={result.citations} className="mt-3" /> : null}
                  {result.scope ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-4">
                      <MiniStat label="Papers" value={result.scope.papers ?? 0} />
                      <MiniStat label="Chunks" value={result.scope.chunks ?? 0} />
                      <MiniStat label="Full text" value={result.scope.full_text_papers ?? 0} />
                      <MiniStat label="Abstract only" value={result.scope.abstract_only_papers ?? 0} />
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => speak(result.answer)} className="btn-ghost btn-sm" disabled={!synthesisSupported}>
                      <Volume2 size={11} /> Read aloud
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-[9.5px] leading-4 text-white/25">{result.voice_note}</p>
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.06] text-gold-300">
                  <Languages size={22} />
                </span>
                <h3 className="mt-3 font-display text-sm font-semibold text-white">Ask in English or Tamil</h3>
                <p className="mt-1.5 max-w-md text-[11px] leading-5 text-white/35">
                  Answers are grounded in the selected project (or all library papers). The assistant refuses questions the documents do not support.
                </p>
              </div>
            )}
          </Panel>

          <Panel eyebrow="Suggested questions" title="Grounded prompts" bodyClassName="p-3">
            <div className="flex flex-wrap gap-2">
              {(prompts.length ? prompts : ["Summarize the main contribution.", "Which dataset was used?", "What limitations did the authors report?"]).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={(event) => ask(event, prompt)}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-[10.5px] leading-5 text-white/50 transition hover:border-gold-500/30 hover:text-gold-200"
                  disabled={asking}
                >
                  <Sparkles size={10} className="mr-1 inline text-gold-400/70" /> {prompt}
                </button>
              ))}
            </div>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel
            eyebrow="Recent"
            title="Assistant history"
            actions={
              history.length ? (
                <button type="button" onClick={clearHistory} className="btn-subtle btn-sm text-white/35">Clear</button>
              ) : null
            }
            bodyClassName="p-2"
          >
            <div className="max-h-[620px] overflow-y-auto">
              {loadingHistory && !history.length ? (
                <div className="flex justify-center py-8"><Spinner /></div>
              ) : history.length ? (
                history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setResult({ ...item, evidence_count: item.citations?.length || 0 })}
                    className="w-full rounded-lg px-2.5 py-2.5 text-left transition hover:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-1.5">
                      <Tag tone={item.refused ? "amber" : "green"}>{item.refused ? "refused" : "grounded"}</Tag>
                      <Tag tone="slate">{item.language === "ta" ? "தமிழ்" : "EN"}</Tag>
                      <span className="ml-auto text-[9px] text-white/20">{timeAgo(item.created_at)}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10.5px] font-medium leading-5 text-white/60">{truncate(item.question, 110)}</p>
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-white/30">{truncate(item.answer, 130)}</p>
                  </button>
                ))
              ) : (
                <p className="px-3 py-8 text-center text-[11px] text-white/30">No assistant interactions yet.</p>
              )}
            </div>
          </Panel>

          <Notice tone="info" title="Voice and language behavior">
            The browser sends the speech transcript as text. Tamil answers use Gemini when configured; otherwise the deterministic bilingual template returns cited English excerpts with Tamil framing. No audio is uploaded or stored.
          </Notice>

          <Notice tone="warning" title="Check the source">
            <span className="inline-flex items-start gap-1.5">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              Every answer should be verified against the cited PDF page. The assistant does not use outside knowledge.
            </span>
          </Notice>
        </div>
      </div>

      {!projectsLoading && !projects.length ? (
        <div className="mt-4">
          <EmptyState
            icon={Languages}
            title="No projects, but library-wide questions still work"
            description="You can ask across all library papers. Create a project to scope answers to a specific corpus."
            action={<Link to="/workspace?new=1" className="btn-ghost">New research project</Link>}
          />
        </div>
      ) : null}
    </div>
  );
}
