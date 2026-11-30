import {
  BrainCircuit,
  CheckCircle2,
  Circle,
  FileSearch,
  FileText,
  GitCompareArrows,
  Lightbulb,
  ListChecks,
  Loader2,
  MinusCircle,
  Search,
  XCircle,
} from "lucide-react";
import { statusMeta, truncate } from "../utils/format";

const AGENT_ICONS = {
  Orchestrator: BrainCircuit,
  "Research Planner": ListChecks,
  "Paper Discovery": Search,
  "Research Analyzer": FileSearch,
  Comparison: GitCompareArrows,
  "Research Gap": Lightbulb,
  "Report Generation": FileText,
};

const STATUS_ICONS = {
  completed: CheckCircle2,
  running: Loader2,
  failed: XCircle,
  skipped: MinusCircle,
  queued: Circle,
};

const STATUS_COLORS = {
  completed: "text-emerald-400",
  running: "text-gold-300",
  failed: "text-red-400",
  skipped: "text-white/20",
  queued: "text-white/25",
};

export default function AgentStatus({ tasks = [], compact = false, emptyMessage = "Agent activity will appear here." }) {
  if (!tasks?.length) {
    return (
      <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
        <BrainCircuit size={22} className="mx-auto text-white/20" />
        <p className="mt-2 text-xs text-white/35">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      {tasks.map((task, index) => {
        const AgentIcon = AGENT_ICONS[task.agent_name] || BrainCircuit;
        const StatusIcon = STATUS_ICONS[task.status] || Circle;
        const isLast = index === tasks.length - 1;
        const meta = statusMeta(task.status);
        return (
          <div key={task.id || `${task.agent_name}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast ? <span className="absolute bottom-0 left-[17px] top-9 w-px bg-white/[0.07]" /> : null}
            <div
              className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                task.status === "running"
                  ? "border-gold-500/40 bg-gold-500/15 text-gold-300"
                  : task.status === "completed"
                    ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                    : task.status === "failed"
                      ? "border-red-500/25 bg-red-500/10 text-red-300"
                      : "border-white/10 bg-white/[0.03] text-white/35"
              }`}
            >
              <AgentIcon size={15} />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <p className={`text-xs font-semibold ${task.status === "running" ? "text-gold-100" : "text-white/75"}`}>
                  {task.agent_name}
                  <span className="ml-1.5 font-normal text-white/25">Agent</span>
                </p>
                <span className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wider ${STATUS_COLORS[task.status] || "text-white/30"}`}>
                  <StatusIcon size={11} className={task.status === "running" ? "animate-spin" : ""} />
                  {meta.label}
                </span>
              </div>
              <p className={`mt-0.5 text-[11px] leading-5 text-white/35 ${compact ? "line-clamp-1" : ""}`}>
                {task.message ? truncate(task.message, compact ? 110 : 260) : "Waiting…"}
              </p>
              {task.status === "running" ? (
                <div className="mt-1.5 h-0.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full w-1/2 animate-shimmer rounded-full bg-gradient-to-r from-gold-600/30 via-gold-300 to-gold-600/30" />
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
