import { memo, useCallback, useState } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

const AGENTS = Object.keys(AGENT_META);

/**
 * PlanEditor — inline editor for modifying plan tasks.
 *
 * Props:
 *   plan           — plan object { plan_title, tasks[], execution_order[] }
 *   onSave         — callback(updatedPlan) when user saves edits
 *   onCancel       — callback() when user cancels editing
 */
function PlanEditor({ plan, onSave, onCancel }) {
  const { language } = useLayout();
  const t = useT(language);

  const [title, setTitle] = useState(plan?.plan_title || "");
  const [tasks, setTasks] = useState(() =>
    (plan?.tasks || []).map((t) => ({ ...t }))
  );

  /* ── Task operations ── */
  const handleTitleChange = useCallback((taskId, newTitle) => {
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, title: newTitle } : t));
  }, []);

  const handleDescChange = useCallback((taskId, newDesc) => {
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, description: newDesc } : t));
  }, []);

  const handleAssigneeChange = useCallback((taskId, newAssignee) => {
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, assignee: newAssignee } : t));
  }, []);

  const handleDelete = useCallback((taskId) => {
    setTasks((prev) => {
      const filtered = prev.filter((t) => t.id !== taskId);
      // Remove references to deleted task from depends_on
      return filtered.map((t) => ({
        ...t,
        depends_on: (t.depends_on || []).filter((dep) => dep !== taskId),
      }));
    });
  }, []);

  const handleAdd = useCallback(() => {
    const newId = `t${Date.now()}`;
    setTasks((prev) => [...prev, {
      id: newId,
      title: "",
      description: "",
      assignee: "Ayah",
      depends_on: prev.length > 0 ? [prev[prev.length - 1].id] : [],
      tools_needed: [],
      status: "pending",
    }]);
  }, []);

  const handleMoveUp = useCallback((index) => {
    if (index <= 0) return;
    setTasks((prev) => {
      const next = [...prev];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      return next;
    });
  }, []);

  const handleMoveDown = useCallback((index) => {
    setTasks((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      [next[index], next[index + 1]] = [next[index + 1], next[index]];
      return next;
    });
  }, []);

  const handleSave = useCallback(() => {
    const updatedPlan = {
      ...plan,
      plan_title: title,
      tasks: tasks.map((t) => ({
        ...t,
        status: "pending",
        result: null,
      })),
      execution_order: tasks.map((t) => t.id),
      status: "pending",
    };
    onSave?.(updatedPlan);
  }, [plan, title, tasks, onSave]);

  return (
    <div className="plan-editor-enter rounded-xl border border-coral/20 dark:border-coral/10 bg-white/70 dark:bg-white/[0.03] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-sand/30 dark:border-white/[0.06] px-4 py-3">
        <span className="text-sm">✏️</span>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-ink dark:text-white outline-none placeholder:text-slate-400"
          placeholder={t("planTitlePlaceholder") || "Plan title…"}
        />
      </div>

      {/* Task list */}
      <div className="px-4 py-3 space-y-2">
        {tasks.map((task, i) => {
          const meta = AGENT_META[task.assignee] || { avatar: "🤖" };
          return (
            <div key={task.id} className="plan-node-enter group rounded-lg border border-sand/30 dark:border-white/[0.06] bg-paper/20 dark:bg-white/[0.02] p-3">
              <div className="flex items-center gap-2">
                {/* Reorder buttons */}
                <div className="flex flex-col gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMoveUp(i)}
                    disabled={i === 0}
                    className="flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:text-ink dark:hover:text-white disabled:opacity-20 transition"
                  >
                    <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveDown(i)}
                    disabled={i === tasks.length - 1}
                    className="flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:text-ink dark:hover:text-white disabled:opacity-20 transition"
                  >
                    <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                </div>

                {/* Agent avatar + selector */}
                <select
                  value={task.assignee}
                  onChange={(e) => handleAssigneeChange(task.id, e.target.value)}
                  className="shrink-0 rounded bg-white/50 dark:bg-white/10 px-1 py-0.5 text-xs text-ink dark:text-white outline-none"
                >
                  {AGENTS.map((name) => (
                    <option key={name} value={name}>{AGENT_META[name].avatar} {name}</option>
                  ))}
                </select>

                {/* Title input */}
                <input
                  type="text"
                  value={task.title}
                  onChange={(e) => handleTitleChange(task.id, e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-xs font-medium text-ink dark:text-white outline-none placeholder:text-slate-400"
                  placeholder={t("planTaskTitle") || "Task title…"}
                />

                {/* Task number */}
                <span className="shrink-0 text-[9px] tabular-nums text-slate-400">{i + 1}</span>

                {/* Delete */}
                <button
                  type="button"
                  onClick={() => handleDelete(task.id)}
                  className="shrink-0 rounded p-1 text-slate-400 hover:text-rose-500 transition opacity-0 group-hover:opacity-100"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>

              {/* Description */}
              <textarea
                value={task.description || ""}
                onChange={(e) => handleDescChange(task.id, e.target.value)}
                className="mt-2 w-full resize-none rounded bg-white/30 dark:bg-white/[0.04] px-2 py-1.5 text-[11px] leading-4 text-slate-600 dark:text-slate-400 outline-none placeholder:text-slate-400"
                placeholder={t("planTaskDesc") || "Description (optional)…"}
                rows={2}
              />
            </div>
          );
        })}

        {/* Add task button */}
        <button
          type="button"
          onClick={handleAdd}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300/50 dark:border-white/10 py-2 text-xs text-slate-400 hover:text-coral hover:border-coral/30 transition"
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          {t("planAddTask") || "Add task"}
        </button>
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-2 border-t border-sand/30 dark:border-white/[0.06] px-4 py-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-ink dark:hover:text-white transition"
        >
          {t("cancel") || "Cancel"}
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="rounded-lg bg-coral px-4 py-1.5 text-xs font-semibold text-white hover:bg-coral/90 transition"
        >
          {t("planSaveEdits") || "Save & Re-plan"}
        </button>
      </div>
    </div>
  );
}

export default memo(PlanEditor);
