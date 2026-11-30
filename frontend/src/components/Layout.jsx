import { useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import Navbar from "./Navbar";

export default function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="lg:pl-[264px]">
        <Navbar onMenu={() => setSidebarOpen(true)} />
        <main className="relative mx-auto w-full max-w-[1560px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="pointer-events-none fixed -right-40 top-20 h-80 w-80 rounded-full bg-gold-500/[0.035] blur-3xl" />
          {children || <Outlet />}
          <footer className="mt-14 flex flex-col items-center justify-between gap-2 border-t border-white/[0.06] pb-2 pt-5 text-[10px] uppercase tracking-[0.16em] text-white/20 sm:flex-row">
            <span>ResearchPilot AI · Evidence-linked, human-verifiable research</span>
            <span>FastAPI · LangGraph agents · Gemini · arXiv · Semantic Scholar · Crossref</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
