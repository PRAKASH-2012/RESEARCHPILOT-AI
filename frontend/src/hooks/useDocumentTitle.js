import { useEffect } from "react";

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ResearchPilot AI` : "ResearchPilot AI · Autonomous Research Agent";
  }, [title]);
}
