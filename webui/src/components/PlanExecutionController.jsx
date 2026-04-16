import { memo } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/**
 * PlanExecutionController
 *
 * Shown when a plan is proposed (waiting for approval).
 * Shows [Run Plan] / [Edit Plan] buttons.
 * During execution, shows per-task progress.
 *
 * Props:
 *   plan        — plan object with tasks[] and status
 *   planStatus  — "proposed" | "editing" | "executing" | "completed" | "failed"
 *   onRunPlan   — callback() to approve and start execution
 *   onEditPlan  — callback() to enter edit mode
 *   onStopPlan  — callback() to cancel execution
 */
function PlanExecutionController({ plan, planStatus, onRunPlan, onEditPlan, onStopPlan }) {
  const { language } = useLayout();
  const t = useT(language);

  if (!plan) return null;

  const tasks = plan.tasks || [];
  const completed = tasks.filter((t) => t.status === "completed").length;
  const failed = tasks.filter((t) => t.status === "failed").length;
  const running = tasks.filter((t) => t.status === "running").length;
  const total = tasks.length;
  const pct = total > 0 ? Math.round(((completed + failed) / total) * 100) : 0;

  return (
    <div className="plan-controller-enter">
      {/* ── Proposed state: approval buttons ── */}
      {planStatus === "proposed" && (
        <div className="flex items-center gap-2 rounded-xl border border-coral/20 dark:border-coral/10 bg-coral/5 dark:bg-coral/[0.03] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-ink dark:text-white">
              {t("planReady") || "Plan ready for review"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {t("planTaskCount", { count: total }) || `${total} tasks · ${plan.plan_title || "Untitled"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onEditPlan}
            className="shrink-0 rounded-lg border border-slate-300/50 dark:border-white/10 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition"
          >
            {t("editPlan") || "Edit Plan"}
          </button>
          <button
            type="button"
            onClick={onRunPlan}
            className="shrink-0 rounded-lg bg-coral px-4 py-1.5 text-xs font-semibold text-white hover:bg-coral/90 transition plan-run-btn"
          >
            ▶ {t("runPlan") || "Run Plan"}
          </button>
        </div>
      )}

      {/* ── Executing state: progress bar + stats ── */}
      {planStatus === "executing" && (
        <div className="rounded-xl border border-amber-200/40 dark:border-amber-700/20 bg-amber-50/50 dark:bg-amber-950/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="plan-spin inline-block text-sm">⚙️</span>
                <span className="text-xs font-semibold text-ink dark:text-white">
                  {t("planExecuting") || "Executing plan…"}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3 text-[10px] text-slate-500 dark:text-slate-400">
                <span>✔ {completed}/{total}</span>
                {running > 0 && <span className="text-amber-600 dark:text-amber-400">🔄 {running} running</span>}
                {failed > 0 && <span className="text-rose-500">✗ {failed} failed</span>}
              </div>
            </div>
            {onStopPlan && (
              <button
                type="button"
                onClick={onStopPlan}
                className="shrink-0 rounded-lg border border-rose-300/50 dark:border-rose-700/30 px-3 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 transition"
              >
                {t("stopPlan") || "Stop"}
              </button>
            )}
          </div>
          {/* Progress bar */}
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/50 dark:bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500 plan-progress-fill"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {/* ── Completed state ── */}
      {(planStatus === "completed" || planStatus === "failed") && (
        <div className={`rounded-xl border px-4 py-3 ${
          planStatus === "completed"
            ? "border-emerald-200/40 dark:border-emerald-700/20 bg-emerald-50/50 dark:bg-emerald-950/10"
            : "border-rose-200/40 dark:border-rose-700/20 bg-rose-50/50 dark:bg-rose-950/10"
        }`}>
          <div className="flex items-center gap-2">
            <span className="text-sm">{planStatus === "completed" ? "✅" : "❌"}</span>
            <span className="text-xs font-semibold text-ink dark:text-white">
              {planStatus === "completed"
                ? (t("planComplete") || "Plan completed")
                : (t("planFailed") || "Plan failed")}
            </span>
            <span className="ml-auto text-[10px] text-slate-500 dark:text-slate-400">
              {completed}/{total} {t("planTasksDone") || "tasks done"}
              {failed > 0 && ` · ${failed} failed`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(PlanExecutionController);
