import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCheck,
  Clock,
  FileCheck2,
  FileText,
  Loader2,
  Sparkles,
} from "lucide-react";
import api from "../services/api";
import { timeAgo } from "../utils/format";

const TYPE_ICONS = {
  deadline: Clock,
  new_paper: FileText,
  project: Sparkles,
  report: FileCheck2,
  error: AlertTriangle,
  info: Bell,
};

export default function NotificationPanel() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const { data } = await api.get("/notifications", { params: { limit: 20 } });
      setItems(data.items || []);
      setUnread(data.unread_count || 0);
    } catch {
      /* silent: notifications are non-critical */
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => load(), 45000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const handler = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const markAll = async () => {
    try {
      await api.post("/notifications/read", { mark_all: true });
      setItems((current) => current.map((item) => ({ ...item, is_read: true })));
      setUnread(0);
    } catch {
      /* ignore */
    }
  };

  const openItem = async (item) => {
    setOpen(false);
    if (!item.is_read) {
      try {
        await api.post("/notifications/read", { ids: [item.id] });
        setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, is_read: true } : entry)));
        setUnread((count) => Math.max(0, count - 1));
      } catch {
        /* ignore */
      }
    }
    if (item.link) navigate(item.link);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) load(true);
        }}
        className="icon-btn relative"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        aria-expanded={open}
      >
        {unread > 0 ? <BellRing size={17} /> : <Bell size={17} />}
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-400 px-1 text-[9px] font-bold text-ink-950">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-11 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-white/10 bg-ink-900/98 shadow-lift backdrop-blur-2xl">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-white">Notifications</p>
              <p className="text-[10px] text-white/35">{unread} unread · backend reminders</p>
            </div>
            {unread > 0 ? (
              <button type="button" onClick={markAll} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-gold-300 hover:text-gold-200">
                <CheckCheck size={12} /> Mark all read
              </button>
            ) : null}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-10 text-white/30">
                <Loader2 size={18} className="animate-spin" />
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell size={22} className="mx-auto text-white/20" />
                <p className="mt-2 text-xs text-white/35">No notifications yet.</p>
                <p className="mt-1 text-[10.5px] text-white/25">Deadlines and monitor results will appear here.</p>
              </div>
            ) : (
              items.map((item) => {
                const Icon = TYPE_ICONS[item.type] || Bell;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openItem(item)}
                    className={`flex w-full gap-3 border-b border-white/[0.05] px-4 py-3 text-left transition last:border-0 hover:bg-white/[0.035] ${
                      item.is_read ? "opacity-65" : ""
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                        item.type === "error"
                          ? "border-red-500/20 bg-red-500/10 text-red-300"
                          : item.type === "deadline"
                            ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
                            : "border-gold-500/20 bg-gold-500/10 text-gold-300"
                      }`}
                    >
                      <Icon size={14} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-xs font-semibold text-white/85">{item.title}</span>
                        {!item.is_read ? <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-400" /> : null}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-white/40">{item.message}</span>
                      <span className="mt-1 block text-[9.5px] uppercase tracking-wider text-white/20">{timeAgo(item.created_at)}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate("/schedule");
            }}
            className="w-full border-t border-white/[0.07] py-2.5 text-center text-[10.5px] font-semibold uppercase tracking-wider text-white/35 transition hover:bg-white/[0.03] hover:text-gold-300"
          >
            Open schedule & reminders
          </button>
        </div>
      ) : null}
    </div>
  );
}
