import { AlertTriangle, RefreshCw } from "lucide-react";

export default function ErrorBanner({ message, onRetry, className = "" }) {
  if (!message) return null;
  return (
    <div className={`flex flex-col gap-3 rounded-xl border border-red-500/25 bg-red-500/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <div className="flex items-start gap-3">
        <AlertTriangle size={17} className="mt-0.5 shrink-0 text-red-300" />
        <p className="text-sm leading-6 text-red-100/85">{message}</p>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn-ghost btn-sm shrink-0">
          <RefreshCw size={13} /> Retry
        </button>
      ) : null}
    </div>
  );
}
