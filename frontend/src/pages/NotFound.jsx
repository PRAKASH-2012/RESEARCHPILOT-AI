import { Link } from "react-router-dom";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-gold-500/20 bg-gold-500/[0.07] text-gold-300">
        <Compass size={30} />
      </span>
      <p className="eyebrow mt-5">404 · Off the map</p>
      <h1 className="mt-2 font-display text-2xl font-semibold text-white">This page does not exist</h1>
      <p className="mt-2 max-w-sm text-sm leading-6 text-white/40">
        The route may have moved. Return to the dashboard to continue your research.
      </p>
      <Link to="/" className="btn-gold mt-6">
        <Home size={15} /> Back to dashboard
      </Link>
    </div>
  );
}
