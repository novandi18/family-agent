import { memo } from "react";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/**
 * PlanVersionHistory — shows a timeline of plan versions.
 *
 * Props:
 *   versions     — array of { version, plan_title, timestamp, source }
 *   currentIndex — index of current active version
 *   onRestore    — callback(index) to restore a version
 */
function PlanVersionHistory({ versions, currentIndex, onRestore }) {
  const { language } = useLayout();
  const t = useT(language);

  if (!versions || versions.length <= 1) return null;

  return (
    <div className="plan-version-enter rounded-xl border border-sand/30 dark:border-white/[0.06] bg-paper/30 dark:bg-white/[0.02] overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-sand/30 dark:border-white/[0.06]">
        <svg className="h-3.5 w-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {t("planVersions") || "Plan Versions"}
        </span>
        <span className="ml-auto text-[9px] text-slate-400">{versions.length}</span>
      </div>
      <div className="max-h-32 overflow-y-auto px-3 py-2 space-y-1">
        {versions.map((v, i) => (
          <div
            key={i}
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 transition cursor-pointer ${
              i === currentIndex
                ? "bg-coral/10 dark:bg-coral/5 border border-coral/20"
                : "hover:bg-slate-100/50 dark:hover:bg-white/[0.03]"
            }`}
            onClick={() => onRestore?.(i)}
          >
            {/* Version dot */}
            <div className={`h-2 w-2 shrink-0 rounded-full ${
              i === currentIndex ? "bg-coral" : "bg-slate-300 dark:bg-white/20"
            }`} />

            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-ink dark:text-white">
                {v.plan_title || `Version ${v.version}`}
              </p>
              <p className="text-[9px] text-slate-400">
                {v.source === "ai" ? "🤖 AI" : v.source === "user" ? "✏️ User edit" : v.source}
                {v.task_count != null && ` · ${v.task_count} tasks`}
              </p>
            </div>

            {i === currentIndex && (
              <span className="shrink-0 text-[8px] font-bold uppercase text-coral">
                {t("current") || "Current"}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default memo(PlanVersionHistory);
