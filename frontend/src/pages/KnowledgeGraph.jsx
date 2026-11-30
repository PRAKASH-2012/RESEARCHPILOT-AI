import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { GitBranch, Network, RefreshCw, Share2 } from "lucide-react";
import api, { getApiError } from "../services/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import { MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, truncate } from "../utils/format";

const TYPE_META = {
  paper: { color: "#e3bf68", label: "Papers" },
  author: { color: "#6fa8dc", label: "Authors" },
  topic: { color: "#7fb685", label: "Topics" },
  method: { color: "#c97b63", label: "Methods" },
  dataset: { color: "#9b8ac4", label: "Datasets" },
  gap: { color: "#6fbfb0", label: "Gaps" },
};

const TYPE_ORDER = ["paper", "gap", "method", "dataset", "topic", "author"];

function GraphCanvas({ nodes, edges, selectedId, onSelect }) {
  const [hoveredId, setHoveredId] = useState("");
  const width = 1000;
  const height = 620;

  const positioned = useMemo(() => {
    const sorted = [...nodes].sort((a, b) => {
      const typeDelta = TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type);
      if (typeDelta !== 0) return typeDelta;
      return (b.degree || 0) - (a.degree || 0);
    });
    const centerX = width / 2;
    const centerY = height / 2;
    const count = Math.max(1, sorted.length);
    return sorted.map((node, index) => {
      const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
      const ring = node.type === "paper" ? 0.48 : node.type === "gap" ? 0.66 : 0.92;
      const radius = Math.min(270, 175 + count * 2.4) * ring;
      return {
        ...node,
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
        radius: Math.max(5, Math.min(17, 5 + (node.degree || 0) * 1.25)),
      };
    });
  }, [nodes]);

  const positionMap = useMemo(() => Object.fromEntries(positioned.map((node) => [node.id, node])), [positioned]);
  const activeId = hoveredId || selectedId;
  const activeNode = activeId ? positionMap[activeId] : null;
  const topLabels = useMemo(
    () => new Set([...positioned].sort((a, b) => (b.degree || 0) - (a.degree || 0)).slice(0, 8).map((node) => node.id)),
    [positioned],
  );

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-[radial-gradient(circle_at_50%_40%,rgba(211,166,63,0.055),transparent_65%)]">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Evidence-linked knowledge graph">
        {edges.map((edge, index) => {
          const source = positionMap[edge.source];
          const target = positionMap[edge.target];
          if (!source || !target) return null;
          const connected = activeId && (edge.source === activeId || edge.target === activeId);
          return (
            <line
              key={`${edge.source}-${edge.target}-${edge.type}-${index}`}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              stroke={connected ? "#e3bf68" : edge.type === "coupling" ? "rgba(211,166,63,0.16)" : "rgba(255,255,255,0.09)"}
              strokeWidth={connected ? 1.7 : edge.type === "coupling" ? 1 : 0.8}
              strokeDasharray={edge.type === "coupling" ? "4 4" : undefined}
            />
          );
        })}
        {positioned.map((node) => {
          const meta = TYPE_META[node.type] || { color: "#9ca3af" };
          const active = node.id === activeId;
          const showLabel = active || node.id === selectedId || topLabels.has(node.id);
          return (
            <g
              key={node.id}
              onClick={() => onSelect(node)}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId("")}
              className="cursor-pointer"
            >
              <circle
                cx={node.x}
                cy={node.y}
                r={node.radius + (active ? 4 : 0)}
                fill={meta.color}
                fillOpacity={active ? 0.95 : 0.62}
                stroke={active ? "#fff7df" : meta.color}
                strokeWidth={active ? 2 : 1}
              />
              {node.type === "paper" ? (
                <circle cx={node.x} cy={node.y} r={node.radius + 5} fill="none" stroke={meta.color} strokeOpacity={0.18} />
              ) : null}
              {showLabel ? (
                <text
                  x={node.x + node.radius + 5}
                  y={node.y + 3.5}
                  fill={active ? "#f7e8bd" : "rgba(255,255,255,0.55)"}
                  fontSize={active ? 12 : 10}
                  fontWeight={active ? 600 : 400}
                  fontFamily="Manrope, sans-serif"
                  pointerEvents="none"
                >
                  {truncate(node.label, 34)}
                </text>
              ) : null}
              <title>{`${node.type}: ${node.label} · ${node.degree || 0} connections`}</title>
            </g>
          );
        })}
        {!positioned.length ? (
          <text x={width / 2} y={height / 2} textAnchor="middle" fill="rgba(255,255,255,0.3)" fontSize="14">
            No nodes match this filter.
          </text>
        ) : null}
      </svg>
      {activeNode ? (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[85%] rounded-lg border border-white/10 bg-ink-950/90 px-3 py-2 backdrop-blur">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gold-300/80">{activeNode.type}</p>
          <p className="mt-0.5 text-[11px] leading-4 text-white/65">{activeNode.label}</p>
        </div>
      ) : null}
    </div>
  );
}

export default function KnowledgeGraph() {
  useDocumentTitle("Knowledge Graph");
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [graph, setGraph] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedNode, setSelectedNode] = useState(null);

  const loadGraph = useCallback(async () => {
    if (!projectId) {
      setGraph(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get(`/graph/${projectId}`);
      setGraph(data);
      setSelectedNode(null);
    } catch (err) {
      setError(getApiError(err, "Could not build the knowledge graph."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  const nodeTypes = graph?.stats?.node_types || {};
  const visibleNodes = useMemo(
    () => (graph?.nodes || []).filter((node) => typeFilter === "all" || node.type === typeFilter),
    [graph, typeFilter],
  );
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => (graph?.edges || []).filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)),
    [graph, visibleIds],
  );
  const selectedConnections = useMemo(() => {
    if (!selectedNode || !graph) return [];
    return graph.edges
      .filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id)
      .slice(0, 30)
      .map((edge) => {
        const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
        const other = graph.nodes.find((node) => node.id === otherId);
        return { ...edge, other };
      });
  }, [selectedNode, graph]);

  useEffect(() => {
    if (selectedNode && typeFilter !== "all" && selectedNode.type !== typeFilter) setSelectedNode(null);
  }, [typeFilter, selectedNode]);

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · structure"
        title="Knowledge Graph"
        subtitle="Explore papers, authors, methods, datasets, topics and evidence-linked gaps as one graph. Coupling edges are semantic signals, not verified citations."
        actions={
          <button type="button" onClick={loadGraph} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Rebuild
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadGraph} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={Network}
          title="No research projects yet"
          description="The graph is built from a project's stored papers, analyses, keywords and gaps."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="sm:max-w-md sm:flex-1" />
            <div className="flex flex-wrap gap-1.5">
              <Tag tone="gold">{graph?.stats?.nodes || 0} nodes</Tag>
              <Tag tone="blue">{graph?.stats?.edges || 0} edges</Tag>
              <Tag tone="slate">{Object.keys(nodeTypes).length} types</Tag>
            </div>
          </div>

          {loading && !graph ? (
            <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
          ) : !graph?.nodes?.length ? (
            <EmptyState
              icon={GitBranch}
              title="No graph nodes yet"
              description="Run research or add papers and analyses to this project, then rebuild the graph."
              action={<Link to={`/library?project=${projectId}`} className="btn-ghost">Open paper library</Link>}
            />
          ) : (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <MiniStat label="Nodes" value={graph.stats.nodes} hint="All entity types" accent />
                <MiniStat label="Edges" value={graph.stats.edges} hint="Authored, uses, topic, coupling" />
                <MiniStat label="Papers" value={nodeTypes.paper || 0} hint="Graph anchors" />
                <MiniStat label="Methods" value={nodeTypes.method || 0} hint="Extracted technologies" />
                <MiniStat label="Gaps" value={nodeTypes.gap || 0} hint="Evidence-linked suggestions" />
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                <Panel
                  eyebrow="Interactive map"
                  title={graph.project_title}
                  actions={
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => setTypeFilter("all")} className={cn("rounded-full border px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-wider transition", typeFilter === "all" ? "border-gold-500/30 bg-gold-500/10 text-gold-200" : "border-white/10 bg-white/[0.03] text-white/35 hover:text-white/60")}>
                        All {graph.stats.nodes}
                      </button>
                      {Object.entries(nodeTypes).sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0])).map(([type, count]) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setTypeFilter(type)}
                          className={cn("rounded-full border px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-wider transition", typeFilter === type ? "border-gold-500/30 bg-gold-500/10 text-gold-200" : "border-white/10 bg-white/[0.03] text-white/35 hover:text-white/60")}
                        >
                          {TYPE_META[type]?.label || type} {count}
                        </button>
                      ))}
                    </div>
                  }
                  bodyClassName="p-3"
                >
                  <GraphCanvas
                    nodes={visibleNodes}
                    edges={visibleEdges}
                    selectedId={selectedNode?.id || ""}
                    onSelect={setSelectedNode}
                  />
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 px-1">
                    {Object.entries(TYPE_META).map(([type, meta]) => (
                      <span key={type} className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-white/30">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} /> {meta.label}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-white/25">
                      <span className="h-px w-5 border-t border-dashed border-gold-500/40" /> semantic coupling
                    </span>
                  </div>
                </Panel>

                <div className="space-y-4">
                  <Panel eyebrow="Inspector" title={selectedNode ? "Selected node" : "Select a node"}>
                    {selectedNode ? (
                      <div>
                        <Tag tone="gold">{selectedNode.type}</Tag>
                        <h3 className="mt-2 font-display text-sm font-semibold leading-6 text-white">{selectedNode.label}</h3>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <MiniStat label="Connections" value={selectedNode.degree || 0} />
                          <MiniStat label="Weight" value={selectedNode.weight || 1} />
                        </div>
                        {selectedNode.meta && Object.keys(selectedNode.meta).length ? (
                          <dl className="mt-3 space-y-1.5">
                            {Object.entries(selectedNode.meta).filter(([, value]) => value !== null && value !== undefined && value !== "").map(([key, value]) => (
                              <div key={key} className="flex gap-2 text-[10px] leading-5">
                                <dt className="w-24 shrink-0 uppercase tracking-wider text-white/25">{key.replace(/_/g, " ")}</dt>
                                <dd className="min-w-0 flex-1 text-white/50">{String(value)}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                        {selectedNode.meta?.paper_id ? (
                          <Link to={`/library?paper=${selectedNode.meta.paper_id}`} className="btn-ghost btn-sm mt-3 w-full">
                            Open paper record
                          </Link>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-[11.5px] leading-6 text-white/35">
                        Click any node to inspect its metadata and connections. Use the type filters to isolate papers, methods, datasets or gaps.
                      </p>
                    )}
                  </Panel>

                  <Panel eyebrow="Relations" title="Connections" actions={<span className="chip">{selectedConnections.length}</span>} bodyClassName="p-2">
                    <div className="max-h-[340px] overflow-y-auto">
                      {selectedConnections.length ? (
                        selectedConnections.map((edge, index) => (
                          <div key={`${edge.source}-${edge.target}-${index}`} className="rounded-lg px-2.5 py-2 hover:bg-white/[0.03]">
                            <div className="flex items-center gap-1.5">
                              <Share2 size={10} className="shrink-0 text-gold-400/60" />
                              <span className="text-[9px] font-semibold uppercase tracking-wider text-gold-300/70">{edge.label || edge.type}</span>
                              <span className="ml-auto text-[9px] text-white/20">w{edge.weight || 1}</span>
                            </div>
                            <p className="mt-0.5 text-[10.5px] leading-4 text-white/45">{truncate(edge.other?.label || "Unknown node", 110)}</p>
                          </div>
                        ))
                      ) : (
                        <p className="px-3 py-6 text-center text-[10.5px] text-white/30">No connections to display.</p>
                      )}
                    </div>
                  </Panel>
                </div>
              </div>

              <Notice tone="warning" className="mt-4" title="What the graph does and does not mean">
                {graph.disclaimer}
              </Notice>
            </>
          )}
        </>
      )}
    </div>
  );
}
