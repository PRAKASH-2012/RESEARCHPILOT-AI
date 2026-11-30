import { Inbox } from "lucide-react";

export default function EmptyState({ icon: Icon = Inbox, title, description, action, className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-12 text-center ${className}`}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.07] text-gold-400">
        <Icon size={24} strokeWidth={1.6} />
      </span>
      <h3 className="font-display text-base font-semibold text-white/90">{title}</h3>
      {description ? <p className="mt-2 max-w-md text-sm leading-6 text-white/40">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
