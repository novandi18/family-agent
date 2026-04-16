export const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

export const AGENT_META = {
  Ayah: {
    avatar: "👨",
    title: "Supervisor",
    color: "border-amber-300 bg-amber-50 text-amber-900",
    dot: "bg-amber-500",
  },
  Ibu: {
    avatar: "👩",
    title: "Planner",
    color: "border-rose-300 bg-rose-50 text-rose-900",
    dot: "bg-rose-500",
  },
  Kakak: {
    avatar: "🧑‍💻",
    title: "Engineer",
    color: "border-sky-300 bg-sky-50 text-sky-900",
    dot: "bg-sky-500",
  },
  Adik: {
    avatar: "🧠",
    title: "Creative",
    color: "border-emerald-300 bg-emerald-50 text-emerald-900",
    dot: "bg-emerald-500",
  },
  Nenek: {
    avatar: "👵",
    title: "Memory Keeper",
    color: "border-violet-300 bg-violet-50 text-violet-900",
    dot: "bg-violet-500",
  },
};

export const STREAM_EVENTS = [
  "session_state",
  "user_input",
  "image_received",
  "image_processing",
  "image_analysis",
  "image_summary_ready",
  "agent_start",
  "agent_thinking",
  "agent_output",
  "agent_message",
  "agent_finish",
  "agent_critique",
  "agent_revision",
  "agent_decision",
  "agent_reflection",
  "round_complete",
  "shared_notes_created",
  "reflection_start",
  "reflection_complete",
  "plan_created",
  "task_started",
  "task_completed",
  "tool_call",
  "final_answer",
  "session_complete",
  "error",
  "research_brief_created",
  "research_focus_defined",
  "research_finding_completed",
];

/**
 * Format milliseconds into a human-readable duration string.
 * Uses i18n-aware unit labels (h→j for Indonesian).
 *
 * @param {number} ms - Duration in milliseconds
 * @param {function} t - i18n translation function
 * @returns {string} e.g. "15d", "1m 30d", "1j 5m 27d" (id) or "15s", "1m 30s", "1h 5m 27s" (en)
 */
export function formatDuration(ms, t) {
  if (!ms || ms <= 0) return "";
  const totalSeconds = Math.round(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;

  const hLabel = t?.("durationHour") || "h";
  const mLabel = t?.("durationMin") || "m";
  const sLabel = t?.("durationSec") || "s";

  if (h > 0) return `${h}${hLabel} ${m}${mLabel} ${s}${sLabel}`;
  if (m > 0) return `${m}${mLabel} ${s}${sLabel}`;
  return `${s}${sLabel}`;
}