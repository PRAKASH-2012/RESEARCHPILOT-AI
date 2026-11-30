import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

const ToastContext = createContext(null);

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const TONES = {
  success: "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-200",
  error: "border-red-500/30 bg-red-500/[0.08] text-red-200",
  warning: "border-amber-500/30 bg-amber-500/[0.08] text-amber-200",
  info: "border-gold-500/30 bg-gold-500/[0.08] text-gold-100",
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (toast) => {
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const item = { id, type: "info", duration: 5500, ...toast };
      setToasts((current) => [...current.slice(-3), item]);
      if (item.duration > 0) {
        window.setTimeout(() => dismiss(id), item.duration);
      }
      return id;
    },
    [dismiss],
  );

  const toast = useMemo(
    () => ({
      push,
      success: (title, message) => push({ type: "success", title, message }),
      error: (title, message) => push({ type: "error", title, message, duration: 7500 }),
      warning: (title, message) => push({ type: "warning", title, message, duration: 7000 }),
      info: (title, message) => push({ type: "info", title, message }),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[120] flex w-[min(92vw,380px)] flex-col gap-2">
        {toasts.map((item) => {
          const Icon = ICONS[item.type] || Info;
          return (
            <div
              key={item.id}
              role="status"
              className={`pointer-events-auto flex animate-fade-up items-start gap-3 rounded-xl border p-3.5 shadow-lift backdrop-blur-xl ${TONES[item.type] || TONES.info}`}
            >
              <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0" size={18} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-5">{item.title}</p>
                {item.message ? <p className="mt-0.5 text-xs leading-5 opacity-75">{item.message}</p> : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="rounded p-1 opacity-60 transition hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}
