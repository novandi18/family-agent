import { memo } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/**
 * PlanSummaryPanel — shows plan overview alongside the graph.
 *
 * Props:
 *   plan          — plan object
 *   planStatus    — "proposed" | "editing" | "executing" | "completed" | "failed"
 *   selectedTask  — currently selected task object (optional)
 */
function PlanSummaryPanel({ plan, planStatus, selectedTask }) {
  const { language } = useLayout();
  const t = useT(language);

  if (!plan) return null;

  const tasks = plan.tasks || [];
  const agents = {};
  for (const task of tasks) {
    const name = task.assignee || "Unknown";
    if (!agents[name]) agents[name] = { count: 0, completed: 0 };
    agents[name].count++;
    if (task.status === "completed") agents[name].completed++;
  }

  return (
    <div className="plan-summary-enter space-y-3">
      {/* Plan title + approach */}
      <div className="rounded-xl border border-sand/30 dark:border-white/[0.06] bg-paper/30 dark:bg-white/[0.02] px-4 py-3">
        <h3 className="text-sm font-semibold text-ink dark:text-white">{plan.plan_title}</h3>
        {plan.overall_approach && (
          <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
            {plan.overall_approach}
          </p>
        )}
      </div>

      {/* Agent workload */}
      <div className="rounded-xl border border-sand/30 dark:border-white/[0.06] bg-paper/30 dark:bg-white/[0.02] px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
          {t("planAgents") || "Agent Workload"}
        </p>
        <div className="space-y-1.5">
          {Object.entries(agents).map(([name, data]) => {
            const meta = AGENT_META[name] || { avatar: "🤖", title: name };
            const pct = data.count > 0 ? Math.round((data.completed / data.count) * 100) : 0;
            return (
              <div key={name} className="flex items-center gap-2">
                <span className="shrink-0 text-xs" title={name}>{meta.avatar}</span>
                <span className="shrink-0 w-12 text-[10px] font-medium text-ink dark:text-white truncate">{name}</span>
                <div className="min-w-0 flex-1 h-1 rounded-full bg-slate-200/50 dark:bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-coral/70 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="shrink-0 text-[9px] tabular-nums text-slate-400">{data.completed}/{data.count}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected task detail */}
      {selectedTask && (
        <div className="rounded-xl border border-coral/20 dark:border-coral/10 bg-coral/5 dark:bg-coral/[0.03] px-4 py-3 plan-detail-enter">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-coral/70 mb-1">
            {t("planSelectedTask") || "Selected Task"}
          </p>
          <h4 className="text-xs font-semibold text-ink dark:text-white">{selectedTask.title}</h4>
          {selectedTask.description && (
            <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
              {selectedTask.description}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded bg-slate-100/70 dark:bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-slate-500">
              {(AGENT_META[selectedTask.assignee] || {}).avatar} {selectedTask.assignee}
            </span>
            <span className="rounded bg-slate-100/70 dark:bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-slate-500">
              {selectedTask.status}
            </span>
            {(selectedTask.tools_needed || []).map((tool) => (
              <span key={tool} className="rounded bg-slate-100/70 dark:bg-white/[0.06] px-1.5 py-0.5 text-[9px] text-slate-500">
                🔧 {tool}
              </span>
            ))}
          </div>
          {selectedTask.result?.result && (
            <div className="mt-2 rounded bg-white/50 dark:bg-white/[0.04] p-2 text-[10px] leading-4 text-slate-600 dark:text-slate-400 max-h-24 overflow-y-auto">
              {selectedTask.result.result}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(PlanSummaryPanel);
