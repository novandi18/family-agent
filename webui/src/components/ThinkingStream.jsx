import { memo, useState } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/**
 * ThinkingStream — collapsible display of an agent's internal reasoning.
 *
 * Props:
 *   agent     — agent name (e.g. "Ibu")
 *   thinking  — raw thinking text (may contain newlines)
 *   isLive    — whether the agent is still thinking
 */
function ThinkingStream({ agent, thinking, isLive }) {
  const { language } = useLayout();
  const t = useT(language);
  const [expanded, setExpanded] = useState(false);
  const meta = AGENT_META[agent] || { avatar: "🤖", title: "Agent" };

  if (!thinking && !isLive) return null;

  // Parse thinking text into bullet points
  const lines = (thinking || "")
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0 && !isLive) return null;

  return (
    <div className="thinking-stream-enter mb-1">
      {/* Live indicator */}
      {isLive && lines.length === 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-100/60 dark:bg-white/[0.04] px-3 py-2">
          <span className="text-sm">{meta.avatar}</span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {agent} {t("thinkingStatus") || "thinking…"}
          </span>
          <span className="thinking-dots flex gap-0.5">
            <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
            <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
            <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
          </span>
        </div>
      )}

      {/* Collapsed: show toggle */}
      {lines.length > 0 && !isLive && !expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-medium text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition"
        >
          <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          {t("showReasoning") || "Show reasoning"}
        </button>
      )}

      {/* Expanded or live: show thinking lines */}
      {(expanded || isLive) && lines.length > 0 && (
        <div className="thinking-stream-content rounded-lg bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/40 dark:border-white/[0.06] px-3 py-2">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {meta.avatar} {agent} — {t("reasoning") || "Reasoning"}
            </span>
            {!isLive && (
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="text-[9px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition"
              >
                {t("hideReasoning") || "Hide"}
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {lines.map((line, i) => (
              <div
                key={i}
                className="thinking-line-enter flex items-start gap-1.5 text-[11px] leading-4 font-mono text-slate-500 dark:text-slate-400"
                style={{ animationDelay: `${i * 30}ms` }}
              >
                <span className="mt-0.5 shrink-0 text-slate-300 dark:text-slate-600">›</span>
                <span className="opacity-80">{line}</span>
              </div>
            ))}
            {isLive && (
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                <span className="thinking-dots flex gap-0.5">
                  <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
                  <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
                  <span className="h-1 w-1 rounded-full bg-slate-400 dark:bg-slate-500" />
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(ThinkingStream);
