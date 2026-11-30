import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookOpen, ChevronDown, LogOut, Menu, Settings, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import NotificationPanel from "./NotificationPanel";
import SearchBar from "./SearchBar";
import { initials } from "../utils/format";

const PAGE_LABELS = {
  "/": "Dashboard",
  "/workspace": "Research Workspace",
  "/library": "Paper Library",
  "/analysis": "Paper Analysis",
  "/insights": "AI Insights",
  "/reports": "Reports",
  "/schedule": "Schedule",
  "/settings": "Settings",
};

const apiBase = import.meta.env.VITE_API_URL || "";
const docsUrl = apiBase
  ? `${apiBase.replace(/\/api\/?$/, "")}/docs`
  : "http://localhost:8000/docs";

export default function Navbar({ onMenu }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);

  useEffect(() => {
    const handler = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    setProfileOpen(false);
  }, [location.pathname]);

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink-950/75 backdrop-blur-2xl">
      <div className="flex h-[72px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button type="button" onClick={onMenu} className="icon-btn lg:hidden" aria-label="Open navigation">
          <Menu size={19} />
        </button>

        <div className="hidden min-w-[130px] sm:block">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-white/25">Workspace</p>
          <p className="mt-0.5 text-xs font-medium text-white/65">{PAGE_LABELS[location.pathname] || "ResearchPilot"}</p>
        </div>

        <div className="mx-auto w-full max-w-md">
          <SearchBar
            compact
            placeholder="Search papers, topics, authors…"
            onSearch={(value) => navigate(value ? `/library?q=${encodeURIComponent(value)}` : "/library")}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <a
            href={docsUrl}
            target="_blank"
            rel="noreferrer"
            className="icon-btn hidden sm:inline-flex"
            title="FastAPI Swagger documentation"
            aria-label="API documentation"
          >
            <BookOpen size={17} />
          </a>
          <NotificationPanel />
          <div className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((value) => !value)}
              className="flex items-center gap-2 rounded-xl border border-transparent px-1.5 py-1.5 transition hover:border-white/10 hover:bg-white/[0.04]"
              aria-expanded={profileOpen}
              aria-label="Account menu"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-gold-500/25 bg-gradient-to-br from-gold-500/20 to-gold-600/5 text-[10px] font-bold tracking-wider text-gold-200">
                {initials(user?.full_name)}
              </span>
              <span className="hidden max-w-[120px] text-left md:block">
                <span className="block truncate text-[11px] font-semibold text-white/75">{user?.full_name || "Researcher"}</span>
                <span className="block truncate text-[9px] text-white/30">{user?.email}</span>
              </span>
              <ChevronDown size={13} className="hidden text-white/30 md:block" />
            </button>

            {profileOpen ? (
              <div className="absolute right-0 top-12 w-56 overflow-hidden rounded-xl border border-white/10 bg-ink-900/98 py-1.5 shadow-lift backdrop-blur-2xl">
                <div className="border-b border-white/[0.06] px-3 py-2.5">
                  <p className="truncate text-xs font-semibold text-white/85">{user?.full_name}</p>
                  <p className="truncate text-[10px] text-white/35">{user?.email}</p>
                  <p className="mt-1.5 inline-flex items-center gap-1 rounded border border-gold-500/20 bg-gold-500/10 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wider text-gold-300">
                    <Sparkles size={8} /> {user?.citation_format || "APA"} citations
                  </p>
                </div>
                <Link to="/settings" className="flex items-center gap-2 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white">
                  <Settings size={14} /> Settings
                </Link>
                <a
                  href={docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
                >
                  <BookOpen size={14} /> API documentation
                </a>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate("/login");
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-xs text-red-300/80 transition hover:bg-red-500/10 hover:text-red-200"
                >
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
