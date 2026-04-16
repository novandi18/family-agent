import { memo, useCallback, useMemo, useState } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";
import PlanGraph from "./PlanGraph";
import PlanEditor from "./PlanEditor";
import PlanExecutionController from "./PlanExecutionController";
import PlanSummaryPanel from "./PlanSummaryPanel";
import PlanVersionHistory from "./PlanVersionHistory";

/**
 * PlanCard — main planning mode card that integrates all plan sub-components.
 *
 * Inserted in ChatMessages after the first user message (like meeting/debate cards).
 * Shows a two-panel layout: left = graph + controller, right = summary.
 *
 * Props:
 *   planData          — current plan object
 *   planStatus        — "proposed"|"editing"|"executing"|"completed"|"failed"
 *   planVersions      — array of plan versions
 *   planVersionIndex  — current version index
 *   onRunPlan         — callback to start execution
 *   onEditPlan        — callback to enter edit mode
 *   onSaveEdit        — callback(updatedPlan) when user saves edits
 *   onCancelEdit      — callback to cancel editing
 *   onStopPlan        — callback to stop execution
 *   onRestoreVersion  — callback(index) to restore version
 *   thinkingAgents    — currently thinking agents
 *   agentStatuses     — agent status map
 */
function PlanCard({
  planData,
  planStatus,
  planVersions,
  planVersionIndex,
  onRunPlan,
  onEditPlan,
  onSaveEdit,
  onCancelEdit,
  onStopPlan,
  onRestoreVersion,
  thinkingAgents,
  agentStatuses,
}) {
  const { language } = useLayout();
  const t = useT(language);

  const [isExpanded, setIsExpanded] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [expandedNodes, setExpandedNodes] = useState(new Set());

  const isEditing = planStatus === "editing";

  const selectedTask = useMemo(() => {
    if (!selectedTaskId || !planData?.tasks) return null;
    return planData.tasks.find((t) => t.id === selectedTaskId) || null;
  }, [selectedTaskId, planData]);

  const handleToggleNode = useCallback((nodeId) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const handleSelectTask = useCallback((taskId) => {
    setSelectedTaskId((prev) => (prev === taskId ? null : taskId));
  }, []);

  if (!planData) return null;

  const statusLabel = {
    proposed: t("planProposed") || "Awaiting Approval",
    editing: t("planEditing") || "Editing",
    executing: t("planLive") || "Live",
    completed: t("planCompleted") || "Completed",
    failed: t("planFailed") || "Failed",
  }[planStatus] || planStatus;

  const statusColor = {
    proposed: "text-amber-600 dark:text-amber-400",
    editing: "text-sky-600 dark:text-sky-400",
    executing: "text-emerald-600 dark:text-emerald-400",
    completed: "text-emerald-600 dark:text-emerald-400",
    failed: "text-rose-600 dark:text-rose-400",
  }[planStatus] || "";

  return (
    <div className="plan-card plan-node-enter rounded-2xl border border-sand/40 dark:border-white/10 bg-white/80 dark:bg-white/[0.03] overflow-hidden">
      {/* Header — collapsible */}
      <button
        type="button"
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/50 dark:hover:bg-white/[0.02] transition"
        onClick={() => setIsExpanded((v) => !v)}
      >
        <span className="text-lg">📋</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink dark:text-white truncate">
            {planData.plan_title || t("planTitle")}
          </h3>
          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            {planData.tasks?.length || 0} {t("planTaskCount")} · {planData.overall_approach?.slice(0, 60)}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${statusColor} bg-slate-100/50 dark:bg-white/[0.04]`}>
          {statusLabel}
        </span>
        <svg
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Body — expanded */}
      {isExpanded && (
        <div className="border-t border-sand/30 dark:border-white/[0.06]">
          {/* Execution controller (shown when proposed or executing) */}
          {(planStatus === "proposed" || planStatus === "executing" || planStatus === "completed" || planStatus === "failed") && (
            <div className="px-4 py-3">
              <PlanExecutionController
                plan={planData}
                planStatus={planStatus}
                onRunPlan={onRunPlan}
                onEditPlan={onEditPlan}
                onStopPlan={onStopPlan}
              />
            </div>
          )}

          {/* Editor (shown when editing) */}
          {isEditing && (
            <div className="px-4 py-3">
              <PlanEditor
                plan={planData}
                onSave={onSaveEdit}
                onCancel={onCancelEdit}
              />
            </div>
          )}

          {/* Two-panel layout: graph (left) + summary (right) */}
          {!isEditing && (
            <div className="flex flex-col lg:flex-row">
              {/* Left: Plan Graph */}
              <div className="min-w-0 flex-1 border-b lg:border-b-0 lg:border-r border-sand/30 dark:border-white/[0.06] px-4 py-3">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("planGraphTitle") || "Plan Graph"}
                </p>
                <PlanGraph
                  plan={planData}
                  selectedTaskId={selectedTaskId}
                  onSelectTask={handleSelectTask}
                  expandedNodes={expandedNodes}
                  onToggleNode={handleToggleNode}
                  isEditing={false}
                />
              </div>

              {/* Right: Summary panel */}
              <div className="w-full lg:w-72 shrink-0 px-4 py-3 plan-panel-slide-in">
                <PlanSummaryPanel
                  plan={planData}
                  planStatus={planStatus}
                  selectedTask={selectedTask}
                />
              </div>
            </div>
          )}

          {/* Version history (shown when more than 1 version) */}
          {planVersions && planVersions.length > 1 && (
            <div className="border-t border-sand/30 dark:border-white/[0.06] px-4 py-3">
              <PlanVersionHistory
                versions={planVersions}
                currentIndex={planVersionIndex}
                onRestore={onRestoreVersion}
              />
            </div>
          )}

          {/* Thinking indicators for planning agents */}
          {thinkingAgents && thinkingAgents.length > 0 && (planStatus === "executing" || planStatus === "proposed") && (
            <div className="border-t border-sand/30 dark:border-white/[0.06] px-4 py-3">
              <div className="flex flex-wrap gap-2">
                {thinkingAgents.map((name) => {
                  const meta = AGENT_META[name] || { avatar: "🤖" };
                  return (
                    <span key={name} className="inline-flex items-center gap-1 rounded-full bg-amber-50/70 dark:bg-amber-950/20 px-2 py-0.5 text-[10px] text-amber-700 dark:text-amber-400 agent-status-thinking">
                      {meta.avatar} {name} {t("agentThinking")}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(PlanCard);
