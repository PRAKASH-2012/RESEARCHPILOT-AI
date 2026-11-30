import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  CalendarClock,
  Compass,
  FileSearch,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Library,
  Lightbulb,
  Plus,
  Settings,
  X,
} from "lucide-react";
import api from "../services/api";
import { cn } from "../utils/format";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/workspace", label: "Research Workspace", icon: FlaskConical },
  { to: "/library", label: "Paper Library", icon: Library },
  { to: "/analysis", label: "Paper Analysis", icon: FileSearch },
  { to: "/insights", label: "AI Insights", icon: Lightbulb },
  { to: "/reports", label: "Reports", icon: FileText },
  { to: "/schedule", label: "Schedule", icon: CalendarClock },
  { to: "/settings", label: "Settings", icon: Settings },
];

export default function Sidebar({ open, onClose }) {
  const [health, setHealth] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;
    api
      .get("/health")
      .then(({ data }) => {
        if (mounted) setHealth(data);
      })
      .catch(() => {
        if (mounted) setHealth({ status: "offline" });
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-label="Close navigation"
        />
      ) : null}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-white/[0.07] bg-ink-950/95 backdrop-blur-2xl transition-transform duration-300 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[72px] items-center justify-between px-5">
          <button
            type="button"
            onClick={() => {
              navigate("/");
              onClose?.();
            }}
            className="flex items-center gap-3 text-left"
          >
            <span className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-gold-400/30 bg-gradient-to-br from-gold-300 to-gold-600 text-ink-950 shadow-glow-sm">
              <Compass size={20} strokeWidth={2.2} />
            </span>
            <span>
              <span className="block font-display text-[13px] font-semibold tracking-[0.12em] text-white">
                RESEARCHPILOT
              </span>
              <span className="block text-[9px] font-semibold tracking-[0.35em] text-gold-400/80">AI · AGENT</span>
            </span>
          </button>
          <button type="button" onClick={onClose} className="icon-btn lg:hidden" aria-label="Close navigation">
            <X size={18} />
          </button>
        </div>

        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={() => {
              navigate("/workspace?new=1");
              onClose?.();
            }}
            className="btn-gold w-full"
          >
            <Plus size={15} /> New Research
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          <p className="mb-2 px-3 text-[9.5px] font-semibold uppercase tracking-[0.22em] text-white/20">Intelligence</p>
          <div className="space-y-0.5">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onClose}
                className={({ isActive }) => cn("group nav-item", isActive && "nav-item-active")}
              >
                {({ isActive }) => (
                  <>
                    <item.icon
                      size={17}
                      strokeWidth={isActive ? 2.1 : 1.7}
                      className={isActive ? "text-gold-300" : "text-white/35 group-hover:text-white/70"}
                    />
                    <span>{item.label}</span>
                    {isActive ? <span className="ml-auto h-1 w-1 rounded-full bg-gold-300" /> : null}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>

        <div className="border-t border-white/[0.06] p-4">
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/30">System</span>
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  health?.status === "ok" ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" : health ? "bg-red-400" : "bg-white/20",
                )}
              />
            </div>
            <p className="mt-1.5 text-[11px] font-medium text-white/60">
              {health?.status === "ok" ? "Backend online" : health ? "Backend unreachable" : "Checking backend…"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-white/30">
                LangGraph
              </span>
              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-white/30">
                {health?.gemini?.configured ? "Gemini" : "Extractive"}
              </span>
              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-white/30">
                {health?.database?.label?.includes("SQLite") ? "SQLite" : "Supabase"}
              </span>
            </div>
          </div>
          <p className="mt-3 text-center text-[9px] tracking-wider text-white/15">v1.0 · ResearchPilot AI</p>
        </div>
      </aside>
    </>
  );
}
