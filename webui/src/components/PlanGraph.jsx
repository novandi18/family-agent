import { memo, useCallback, useId, useState } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/* ── Status styling ── */
const STATUS_STYLE = {
  pending:   { icon: "⏳", bg: "bg-slate-100/60 dark:bg-white/[0.04]", border: "border-slate-200/50 dark:border-white/[0.06]", text: "text-slate-500 dark:text-slate-400" },
  running:   { icon: "🔄", bg: "bg-amber-50/70 dark:bg-amber-950/20", border: "border-amber-300/50 dark:border-amber-700/30", text: "text-amber-700 dark:text-amber-400" },
  completed: { icon: "✔", bg: "bg-emerald-50/70 dark:bg-emerald-950/20", border: "border-emerald-300/50 dark:border-emerald-700/30", text: "text-emerald-700 dark:text-emerald-400" },
  failed:    { icon: "✗", bg: "bg-rose-50/70 dark:bg-rose-950/20", border: "border-rose-300/50 dark:border-rose-700/30", text: "text-rose-600 dark:text-rose-400" },
};

/* ── PlanNode — single task node ── */
const PlanNode = memo(function PlanNode({
  task,
  isExpanded,
  onToggle,
  onClick,
  isSelected,
  isEditing,
  onEditTitle,
  onDelete,
  subtasks,
  depth = 0,
}) {
  const meta = AGENT_META[task.assignee] || { avatar: "🤖", title: "Agent" };
  const style = STATUS_STYLE[task.status] || STATUS_STYLE.pending;
  const hasSubtasks = subtasks && subtasks.length > 0;

  return (
    <div className="plan-node-enter" style={{ animationDelay: `${depth * 50}ms` }}>
      <div
        className={`group flex items-center gap-2 rounded-xl border px-3 py-2.5 transition-all duration-200 cursor-pointer ${style.border} ${style.bg} ${
          isSelected ? "ring-2 ring-coral/40 shadow-md" : "hover:shadow-sm"
        } ${task.status === "running" ? "plan-node-running" : ""}`}
        onClick={() => onClick?.(task.id)}
      >
        {/* Expand/collapse for subtasks */}
        {hasSubtasks ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onToggle?.(task.id); }}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:text-ink dark:hover:text-white transition"
          >
            <svg
              className={`h-3 w-3 transition-transform duration-200 ${isExpanded ? "rotate-90" : ""}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        ) : (
          <span className="flex h-5 w-5 shrink-0 items-center justify-center text-xs">{style.icon}</span>
        )}

        {/* Agent avatar */}
        <span className="shrink-0 text-sm" title={task.assignee}>{meta.avatar}</span>

        {/* Title */}
        {isEditing ? (
          <input
            type="text"
            defaultValue={task.title}
            className="min-w-0 flex-1 rounded bg-white/50 dark:bg-white/10 px-1.5 py-0.5 text-xs font-medium text-ink dark:text-white outline-none ring-1 ring-coral/30"
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => onEditTitle?.(task.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { onEditTitle?.(task.id, e.target.value); e.target.blur(); }
              if (e.key === "Escape") e.target.blur();
            }}
            autoFocus
          />
        ) : (
          <span className={`min-w-0 flex-1 truncate text-xs font-medium ${style.text}`}>
            {task.title}
          </span>
        )}

        {/* Status badge */}
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${style.text} bg-white/40 dark:bg-white/[0.06]`}>
          {task.status}
        </span>

        {/* Delete button (edit mode only) */}
        {isEditing && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete?.(task.id); }}
            className="shrink-0 rounded p-0.5 text-slate-400 hover:text-rose-500 transition opacity-0 group-hover:opacity-100"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Subtasks (expanded) */}
      {hasSubtasks && isExpanded && (
        <div className="ml-6 mt-1 space-y-1 border-l-2 border-slate-200/40 dark:border-white/[0.06] pl-3 plan-subtask-enter">
          {subtasks.map((sub) => (
            <PlanNode
              key={sub.id}
              task={sub}
              isExpanded={false}
              onClick={onClick}
              isSelected={isSelected && false}
              isEditing={isEditing}
              onEditTitle={onEditTitle}
              onDelete={onDelete}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
});

/* ── Dependency edge (vertical connector) ── */
function PlanEdge() {
  return (
    <div className="flex justify-center py-0.5">
      <div className="plan-edge-draw h-4 w-px bg-slate-300/60 dark:bg-white/10" />
    </div>
  );
}

/* ── PlanGraph — renders the DAG ── */
function PlanGraph({
  plan,
  selectedTaskId,
  onSelectTask,
  expandedNodes,
  onToggleNode,
  isEditing,
  onEditTitle,
  onDeleteTask,
}) {
  if (!plan || !plan.tasks || plan.tasks.length === 0) return null;

  // Order tasks by execution_order
  const orderedTasks = (plan.execution_order || [])
    .map((id) => plan.tasks.find((t) => t.id === id))
    .filter(Boolean);

  // If execution_order is empty, fall back to task array order
  const displayTasks = orderedTasks.length > 0 ? orderedTasks : plan.tasks;

  // Group subtasks: tasks whose depends_on includes exactly one parent
  const parentIds = new Set(displayTasks.map((t) => t.id));
  const subtaskMap = {};
  for (const task of plan.tasks) {
    if (!parentIds.has(task.id) && task.depends_on?.length === 1) {
      const parentId = task.depends_on[0];
      if (!subtaskMap[parentId]) subtaskMap[parentId] = [];
      subtaskMap[parentId].push(task);
    }
  }

  return (
    <div className="space-y-0">
      {displayTasks.map((task, i) => (
        <div key={task.id}>
          {i > 0 && <PlanEdge />}
          <PlanNode
            task={task}
            isExpanded={expandedNodes?.has(task.id)}
            onToggle={onToggleNode}
            onClick={onSelectTask}
            isSelected={selectedTaskId === task.id}
            isEditing={isEditing}
            onEditTitle={onEditTitle}
            onDelete={onDeleteTask}
            subtasks={subtaskMap[task.id]}
          />
        </div>
      ))}
    </div>
  );
}

export { PlanNode, PlanEdge };
export default memo(PlanGraph);
