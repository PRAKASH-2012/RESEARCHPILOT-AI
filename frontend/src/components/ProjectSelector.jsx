import { ChevronDown, FolderOpen } from "lucide-react";
import StatusBadge from "./StatusBadge";

export default function ProjectSelector({ projects = [], value, onChange, label = "Research project", className = "", allowAll = false }) {
  return (
    <div className={className}>
      {label ? <label className="label">{label}</label> : null}
      <div className="relative">
        <FolderOpen size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/25" />
        <select
          value={value || ""}
          onChange={(event) => onChange?.(event.target.value)}
          className="select pl-9"
        >
          {allowAll ? <option value="">All projects</option> : <option value="">Select a project…</option>}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.title}
            </option>
          ))}
        </select>
        <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/25" />
      </div>
      {value ? (
        <div className="mt-2 flex items-center gap-2">
          {(() => {
            const project = projects.find((item) => item.id === value);
            return project ? (
              <>
                <StatusBadge status={project.status} />
                <span className="text-[10px] text-white/30">
                  {project.counts?.papers ?? 0} papers · {project.counts?.analyzed ?? 0} analyzed
                </span>
              </>
            ) : null;
          })()}
        </div>
      ) : null}
    </div>
  );
}
