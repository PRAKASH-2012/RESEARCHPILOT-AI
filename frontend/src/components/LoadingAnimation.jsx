import { Loader2 } from "lucide-react";

export function Spinner({ size = 18, className = "" }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} />;
}

export default function LoadingAnimation({ label = "Loading…", full = false, className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 ${full ? "min-h-[55vh]" : "py-14"} ${className}`}>
      <div className="relative flex h-12 w-12 items-center justify-center">
        <span className="absolute inset-0 rounded-full border border-gold-500/15" />
        <span className="absolute inset-0 animate-spin rounded-full border border-transparent border-t-gold-400" />
        <span className="h-1.5 w-1.5 rounded-full bg-gold-400" />
      </div>
      <p className="text-xs font-medium uppercase tracking-[0.18em] text-white/35">{label}</p>
    </div>
  );
}

export function CardSkeleton({ className = "" }) {
  return (
    <div className={`glass p-5 ${className}`}>
      <div className="skeleton h-3 w-24" />
      <div className="skeleton mt-4 h-8 w-20" />
      <div className="skeleton mt-3 h-2.5 w-40" />
    </div>
  );
}

export function PaperSkeleton() {
  return (
    <div className="glass p-5">
      <div className="flex gap-2">
        <div className="skeleton h-5 w-16" />
        <div className="skeleton h-5 w-12" />
      </div>
      <div className="skeleton mt-4 h-5 w-4/5" />
      <div className="skeleton mt-2 h-5 w-3/5" />
      <div className="skeleton mt-4 h-3 w-2/3" />
      <div className="skeleton mt-2 h-3 w-full" />
      <div className="skeleton mt-2 h-3 w-11/12" />
      <div className="mt-5 flex gap-2">
        <div className="skeleton h-8 w-20" />
        <div className="skeleton h-8 w-20" />
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="skeleton h-3 w-28" />
      <div className="skeleton mt-3 h-8 w-72" />
      <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <CardSkeleton key={index} />
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="glass h-72 p-5 lg:col-span-2">
          <div className="skeleton h-3 w-32" />
          <div className="skeleton mt-6 h-48 w-full" />
        </div>
        <div className="glass h-72 p-5">
          <div className="skeleton h-3 w-32" />
          <div className="skeleton mt-6 h-48 w-full" />
        </div>
      </div>
    </div>
  );
}
