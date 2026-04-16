import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { AGENT_META, formatDuration } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";
import SimpleMarkdown from "./SimpleMarkdown";

/* ── Inline Typing Indicator ── */
function MiniTyping({ label }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      <span>{label}</span>
      <span className="flex gap-0.5">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-coral [animation-delay:-0.2s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-coral [animation-delay:-0.1s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-coral" />
      </span>
    </span>
  );
}

/* ── Round Label ── */
function RoundLabel({ text }) {
  return (
    <div className="flex items-center gap-2 py-1.5">
      <div className="h-px flex-1 bg-sand/40 dark:bg-white/10" />
      <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500">{text}</span>
      <div className="h-px flex-1 bg-sand/40 dark:bg-white/10" />
    </div>
  );
}

/* ── Agent bubble colors (smaller variant) ── */
const TRANSCRIPT_BUBBLE = {
  Ayah: "bg-amber-50/70 dark:bg-amber-900/20",
  Ibu: "bg-rose-50/70 dark:bg-rose-900/20",
  Kakak: "bg-sky-50/70 dark:bg-sky-900/20",
  Adik: "bg-emerald-50/70 dark:bg-emerald-900/20",
  Nenek: "bg-violet-50/70 dark:bg-violet-900/20",
};

/* ── Single Transcript Message ── */
const TranscriptMessage = memo(function TranscriptMessage({ item, t }) {
  const meta = AGENT_META[item.agent] || { avatar: "🤖", title: "Agent" };
  const bg = TRANSCRIPT_BUBBLE[item.agent] || "bg-slate-50/70 dark:bg-slate-800/30";
  return (
    <div className="animate-slide-up flex gap-2 py-1">
      <span className="mt-0.5 text-sm leading-none shrink-0">{meta.avatar}</span>
      <div className={`min-w-0 flex-1 rounded-lg px-2.5 py-1.5 ${bg}`}>
        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{item.agent}</span>
        {item.stage && <span className="text-[9px] text-slate-400 dark:text-slate-500"> · {item.stage}</span>}
        {item.latency_ms ? (
          <span className="text-[9px] tabular-nums text-slate-400 dark:text-slate-500 ml-1">⏱ {formatDuration(item.latency_ms, t)}</span>
        ) : null}
        <SimpleMarkdown text={item.content} className="mt-0.5 text-xs leading-5 text-ink dark:text-[#e2e0dc]" />
      </div>
    </div>
  );
});

/* ── Chevron SVG ── */
function Chevron({ expanded }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/* ══════════════════════════════════════════════
   MAIN COMPONENT
   ══════════════════════════════════════════════ */

function MeetingTranscriptCard({
  transcript,        // { agent, content, stage, id }[]
  thinkingAgents,    // string[]
  status,            // "live" | "completed"
  latestPreview,     // string — single-line live preview
}) {
  const { language } = useLayout();
  const t = useT(language);
  const regionId = useId();
  const bodyRef = useRef(null);
  const scrollRef = useRef(null);

  /* ── Expand/collapse ── */
  const [expanded, setExpanded] = useState(true);
  const [autoCollapsed, setAutoCollapsed] = useState(false);

  // Auto-collapse once meeting completes (only once)
  useEffect(() => {
    if (status === "completed" && !autoCollapsed) {
      const timer = setTimeout(() => {
        setExpanded(false);
        setAutoCollapsed(true);
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [status, autoCollapsed]);

  // Auto-scroll transcript body to bottom
  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcript.length, thinkingAgents.length, expanded]);

  const toggle = useCallback(() => setExpanded((v) => !v), []);

  /* ── Derive round labels from transcript ── */
  function buildItems() {
    const items = [];
    let lastStage = "";
    for (const msg of transcript) {
      const stage = msg.stage || "";
      // Detect round changes
      if (stage && stage !== lastStage) {
        const label = stage.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        items.push({ type: "round", label, key: `round-${stage}-${msg.id}` });
        lastStage = stage;
      }
      items.push({ type: "message", data: msg, key: msg.id });
    }
    return items;
  }

  const items = buildItems();
  const isLive = status === "live";
  const badgeText = isLive ? (t("meetingLive") || "Live") : (t("meetingCompleted") || "Completed");
  const badgeColor = isLive
    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
    : "bg-slate-200/60 dark:bg-white/10 text-slate-500 dark:text-slate-400";

  const preview = latestPreview
    || (status === "completed"
      ? (t("meetingCompletedPreview") || "Meeting completed. Tap to review the discussion.")
      : "");

  return (
    <div className="animate-slide-up w-full rounded-2xl border border-sand/50 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] overflow-hidden transition-all duration-300">
      {/* ── HEADER (clickable) ── */}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        aria-controls={regionId}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-ink/[0.02] dark:hover:bg-white/[0.03]"
      >
        {/* Pulse dot for live */}
        {isLive && (
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink dark:text-white">
              {t("meetingTitle") || "Agent Meeting"}
            </span>
            <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${badgeColor}`}>
              {badgeText}
            </span>
          </div>

          {/* Single-line preview — always visible when collapsed */}
          {!expanded && preview && (
            <p className="mt-1 overflow-hidden whitespace-nowrap text-ellipsis text-[11px] leading-4 text-slate-500 dark:text-slate-400">
              {preview}
            </p>
          )}
        </div>

        <Chevron expanded={expanded} />
      </button>

      {/* ── BODY (collapsible) ── */}
      <div
        id={regionId}
        ref={bodyRef}
        className="transition-all duration-300 ease-in-out overflow-hidden"
        style={{
          maxHeight: expanded ? "9999px" : "0px",
          opacity: expanded ? 1 : 0,
        }}
      >
        <div
          ref={scrollRef}
          className="max-h-[400px] overflow-y-auto transcript-scroll px-4 pb-2"
        >
          {items.length === 0 && isLive && (
            <div className="py-3 text-center text-xs text-slate-400">
              {t("meetingStarting") || "Starting meeting…"}
            </div>
          )}

          {items.map((item) =>
            item.type === "round" ? (
              <RoundLabel key={item.key} text={item.label} />
            ) : (
              <TranscriptMessage key={item.key} item={item.data} t={t} />
            )
          )}

          {/* Thinking indicators inside transcript */}
          {thinkingAgents.map((name) => (
            <div key={`think-${name}`} className="py-1 pl-7">
              <MiniTyping label={`${AGENT_META[name]?.avatar || "🤖"} ${name} ${t("agentThinking")}`} />
            </div>
          ))}
        </div>

        {/* Footer hint */}
        <div className="px-4 pb-3 pt-1">
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            {t("meetingHint") || "Internal discussion used to generate the final answer"}
          </p>
        </div>
      </div>
    </div>
  );
}

export default memo(MeetingTranscriptCard);
