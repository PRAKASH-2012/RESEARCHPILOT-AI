import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Beaker,
  CalendarRange,
  FlaskConical,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import api, { getApiError } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProjects } from "../hooks/useProjects";
import PageHeader from "../components/PageHeader";
import ProjectSelector from "../components/ProjectSelector";
import ErrorBanner from "../components/ErrorBanner";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import { Field, MiniStat, Notice, Panel, Tag } from "../components/SuiteBits";
import { Spinner } from "../components/LoadingAnimation";
import { cn, timeAgo, truncate } from "../utils/format";

const STATUSES = ["draft", "planned", "running", "completed", "archived"];

function ListBlock({ title, items, ordered = false }) {
  if (!items?.length) return null;
  const TagName = ordered ? "ol" : "ul";
  return (
    <div>
      <p className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/30">{title}</p>
      <TagName className={cn("space-y-1.5 pl-4 text-[11px] leading-5 text-white/50", ordered ? "list-decimal" : "list-disc")}>
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className="marker:text-gold-500/60">{typeof item === "string" ? item : JSON.stringify(item)}</li>
        ))}
      </TagName>
    </div>
  );
}

export default function ExperimentPlanner() {
  useDocumentTitle("Experiment Planner");
  const toast = useToast();
  const { projects, projectId, chooseProject, loading: projectsLoading, error: projectsError } = useProjects();
  const [gaps, setGaps] = useState([]);
  const [plans, setPlans] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [plan, setPlan] = useState(null);
  const [gapId, setGapId] = useState("");
  const [focus, setFocus] = useState("");
  const [constraints, setConstraints] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadPlans = useCallback(async () => {
    if (!projectId) {
      setPlans([]);
      setGaps([]);
      setSelectedId("");
      setPlan(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [planResponse, insightResponse] = await Promise.all([
        api.get("/experiments", { params: { project_id: projectId } }),
        api.get(`/insights/${projectId}`).catch(() => ({ data: { gaps: [] } })),
      ]);
      const items = planResponse.data.items || [];
      setPlans(items);
      setGaps(insightResponse.data.gaps || []);
      setSelectedId((current) => (current && items.some((item) => item.id === current) ? current : items[0]?.id || ""));
    } catch (err) {
      setError(getApiError(err, "Could not load experiment plans."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    if (!selectedId) {
      setPlan(null);
      setNotes("");
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .get(`/experiments/${selectedId}`)
      .then(({ data }) => {
        if (!cancelled) {
          setPlan(data);
          setNotes(data.notes || "");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(getApiError(err, "Could not load the experiment plan."));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function generate(event) {
    event?.preventDefault();
    if (!projectId) return;
    setGenerating(true);
    setError("");
    try {
      const { data } = await api.post("/experiments/generate", {
        project_id: projectId,
        gap_id: gapId || null,
        focus: focus.trim(),
        constraints: constraints.trim(),
      });
      setPlan(data);
      setSelectedId(data.id);
      setNotes(data.notes || "");
      setPlans((current) => [data, ...current.filter((item) => item.id !== data.id)]);
      toast.success("Experiment plan drafted", "Labeled as an AI-generated suggestion, not a validated protocol.");
    } catch (err) {
      setError(getApiError(err, "Could not generate the experiment plan."));
    } finally {
      setGenerating(false);
    }
  }

  async function updatePlan(patch) {
    if (!plan) return;
    setSaving(true);
    try {
      const { data } = await api.patch(`/experiments/${plan.id}`, patch);
      setPlan(data);
      setNotes(data.notes || "");
      setPlans((current) => current.map((item) => (item.id === data.id ? { ...item, ...data } : item)));
      toast.success("Plan updated");
    } catch (err) {
      toast.error("Could not update plan", getApiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function removePlan() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/experiments/${deleteTarget.id}`);
      setPlans((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        setSelectedId("");
        setPlan(null);
      }
      toast.success("Experiment plan deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error("Could not delete plan", getApiError(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="AI research suite · planning"
        title="Experiment Planner"
        subtitle="Turn an evidence-linked gap or a research focus into a structured experiment suggestion: hypothesis, variables, datasets, baselines, metrics, procedure, risks and timeline."
        actions={
          <button type="button" onClick={loadPlans} className="btn-ghost" disabled={!projectId || loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <ErrorBanner message={projectsError || error} onRetry={loadPlans} className="mb-4" />

      {!projectsLoading && !projects.length ? (
        <EmptyState
          icon={FlaskConical}
          title="No research projects yet"
          description="Experiment plans are built from a project's stored analyses, gaps and scope."
          action={<Link to="/workspace?new=1" className="btn-gold">New research project</Link>}
        />
      ) : (
        <>
          <div className="glass mb-4 p-4">
            <ProjectSelector projects={projects} value={projectId} onChange={chooseProject} className="max-w-xl" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[370px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel eyebrow="Generate" title="New experiment suggestion">
                <form onSubmit={generate} className="space-y-3">
                  <Field label="Evidence-linked gap (optional)">
                    <select value={gapId} onChange={(event) => setGapId(event.target.value)} className="select">
                      <option value="">No gap · use focus below</option>
                      {gaps.map((gap) => (
                        <option key={gap.id} value={gap.id}>{truncate(gap.title, 80)}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Focus" hint="A method, comparison or question to operationalize.">
                    <textarea
                      value={focus}
                      onChange={(event) => setFocus(event.target.value)}
                      className="textarea min-h-[76px]"
                      maxLength={1000}
                      placeholder="e.g. cross-encoder reranking under low-resource retrieval"
                    />
                  </Field>
                  <Field label="Constraints" hint="Compute, data access, ethics, timeline or supervision limits.">
                    <textarea
                      value={constraints}
                      onChange={(event) => setConstraints(event.target.value)}
                      className="textarea min-h-[68px]"
                      maxLength={2000}
                      placeholder="e.g. one GPU, two weeks, public datasets only"
                    />
                  </Field>
                  <button type="submit" className="btn-gold w-full" disabled={!projectId || generating}>
                    {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {generating ? "Drafting…" : "Generate plan"}
                  </button>
                </form>
              </Panel>

              <Panel eyebrow="Archive" title="Experiment plans" actions={<span className="chip">{plans.length}</span>} bodyClassName="p-2">
                <div className="max-h-[380px] overflow-y-auto">
                  {loading && !plans.length ? (
                    <div className="flex justify-center py-8"><Spinner /></div>
                  ) : plans.length ? (
                    plans.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "group flex items-start gap-2 rounded-lg px-2.5 py-2.5 transition",
                          selectedId === item.id ? "bg-gold-500/[0.08]" : "hover:bg-white/[0.03]",
                        )}
                      >
                        <button type="button" onClick={() => setSelectedId(item.id)} className="min-w-0 flex-1 text-left">
                          <span className={cn("block text-[11.5px] font-medium leading-5", selectedId === item.id ? "text-gold-200" : "text-white/65")}>
                            {truncate(item.title, 72)}
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1.5 text-[9px] uppercase tracking-wider text-white/25">
                            <span>{item.status}</span>
                            <span>·</span>
                            <span>{item.generated_by}</span>
                            <span>·</span>
                            <span>{timeAgo(item.updated_at)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="mt-0.5 rounded p-1 text-white/20 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label="Delete experiment plan"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-[11px] text-white/30">No experiment plans yet.</p>
                  )}
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              {detailLoading && !plan ? (
                <div className="glass flex min-h-[420px] items-center justify-center"><Spinner /></div>
              ) : plan ? (
                <>
                  <Panel
                    eyebrow="Experiment suggestion"
                    title={plan.title}
                    actions={<Tag tone="amber">{plan.suggestion_label}</Tag>}
                  >
                    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <MiniStat label="Status" value={plan.status} hint="Planning state" accent />
                      <MiniStat label="Datasets" value={plan.datasets?.length || 0} hint="Proposed inputs" />
                      <MiniStat label="Metrics" value={plan.metrics?.length || 0} hint="Evaluation signals" />
                      <MiniStat label="Timeline" value={plan.timeline?.length || 0} hint="Phases" />
                    </div>
                    <div className="space-y-4">
                      <div className="rounded-xl border border-gold-500/20 bg-gold-500/[0.05] p-3.5">
                        <p className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-gold-300/80">Hypothesis</p>
                        <p className="mt-1.5 text-[11.5px] leading-6 text-gold-50/75">{plan.hypothesis}</p>
                      </div>
                      <div>
                        <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/30">Objective</p>
                        <p className="text-[11.5px] leading-6 text-white/55">{plan.objective}</p>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <ListBlock title="Independent variables" items={plan.variables?.independent} />
                        <ListBlock title="Dependent variables" items={plan.variables?.dependent} />
                        <ListBlock title="Controlled variables" items={plan.variables?.controlled} />
                        <ListBlock title="Baselines" items={plan.baselines} />
                        <ListBlock title="Datasets" items={plan.datasets} />
                        <ListBlock title="Metrics" items={plan.metrics} />
                      </div>
                      <ListBlock title="Procedure" items={plan.procedure} ordered />
                      <ListBlock title="Risks and threats to validity" items={plan.risks} />
                      <div>
                        <p className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/30">Timeline</p>
                        <div className="space-y-1.5">
                          {(plan.timeline || []).map((phase, index) => (
                            <div key={`${phase.phase}-${index}`} className="flex gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                              <span className="w-12 shrink-0 text-[10px] font-semibold text-gold-300/80">{phase.weeks} wk</span>
                              <div className="min-w-0">
                                <p className="text-[10.5px] font-medium text-white/60">{phase.phase}</p>
                                <p className="text-[9.5px] leading-4 text-white/30">{phase.deliverable}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      <Notice tone="info" title="Sample size">
                        {plan.sample_size_note}
                      </Notice>
                    </div>
                  </Panel>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <Panel eyebrow="Tracking" title="Status and notes">
                      <div className="space-y-3">
                        <Field label="Status">
                          <select
                            value={plan.status}
                            onChange={(event) => updatePlan({ status: event.target.value })}
                            className="select"
                            disabled={saving}
                          >
                            {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                          </select>
                        </Field>
                        <Field label="Working notes" hint="Notes are saved to the plan and do not alter the generated content.">
                          <textarea
                            value={notes}
                            onChange={(event) => setNotes(event.target.value)}
                            className="textarea min-h-[100px]"
                            maxLength={5000}
                            placeholder="Supervisor feedback, feasibility checks, decisions…"
                          />
                        </Field>
                        <button type="button" onClick={() => updatePlan({ notes })} className="btn-ghost w-full" disabled={saving}>
                          {saving ? <Loader2 size={13} className="animate-spin" /> : <CalendarRange size={13} />} Save notes
                        </button>
                      </div>
                    </Panel>

                    <div className="space-y-4">
                      <Notice tone="danger" title="Not a validated protocol">
                        {plan.disclaimer}
                      </Notice>
                      <Panel eyebrow="Provenance" title="Generation details">
                        <div className="flex flex-wrap gap-1.5">
                          <Tag tone="slate">{plan.generated_by}</Tag>
                          <Tag tone="gold">{plan.gap_id ? "Gap-linked" : "Focus-based"}</Tag>
                          {plan.constraints ? <Tag tone="blue">Constraints applied</Tag> : null}
                        </div>
                        {plan.constraints ? (
                          <p className="mt-2 text-[10.5px] leading-5 text-white/40">{plan.constraints}</p>
                        ) : null}
                        <p className="mt-3 text-[9.5px] leading-4 text-white/25">Updated {timeAgo(plan.updated_at)}</p>
                      </Panel>
                    </div>
                  </div>
                </>
              ) : (
                <EmptyState
                  icon={Beaker}
                  title="No plan selected"
                  description="Choose an evidence-linked gap or write a focus to draft a structured experiment suggestion."
                  action={
                    <button type="button" onClick={generate} className="btn-gold" disabled={!projectId || generating}>
                      <Sparkles size={14} /> Generate suggestion
                    </button>
                  }
                />
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={removePlan}
        busy={deleting}
        title="Delete this experiment plan?"
        description={deleteTarget ? `“${truncate(deleteTarget.title, 90)}” will be removed.` : ""}
      />
    </div>
  );
}
