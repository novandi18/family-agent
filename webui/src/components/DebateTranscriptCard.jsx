import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { AGENT_META, formatDuration } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";
import SimpleMarkdown from "./SimpleMarkdown";
import ThinkingStream from "./ThinkingStream";

/* ═══════════════════════════════════════
   DEBATE ACTION LABELS & STYLING
   ═══════════════════════════════════════ */

const DEBATE_ACTION = {
  argument:      { label: "proposes",   icon: "💬", accent: "border-l-sky-400"    },
  proposal:      { label: "proposes",   icon: "💡", accent: "border-l-sky-400"    },
  message:       { label: "states",     icon: "💬", accent: "border-l-slate-300 dark:border-l-slate-600" },
  critique:      { label: "challenges", icon: "⚔️", accent: "border-l-rose-400"   },
  rebuttal:      { label: "rebuts",     icon: "🔥", accent: "border-l-orange-400" },
  counterpoint:  { label: "counters",   icon: "↩️", accent: "border-l-amber-400"  },
  revision:      { label: "revises",    icon: "✏️", accent: "border-l-emerald-400" },
  decision:      { label: "decides",    icon: "⚖️", accent: "border-l-violet-400" },
  reflection:    { label: "reflects",   icon: "🔍", accent: "border-l-indigo-400" },
  moderator:     { label: "moderates",  icon: "🛡️", accent: "border-l-amber-500"  },
  concession:    { label: "concedes",   icon: "🤝", accent: "border-l-teal-400"   },
};

function getAction(stage) {
  if (!stage) return DEBATE_ACTION.message;
  const key = stage.toLowerCase().replace(/^agent_/, "");
  return DEBATE_ACTION[key] || DEBATE_ACTION.message;
}

/* ═══════════════════════════════════════
   AGENT BUBBLE COLORS
   ═══════════════════════════════════════ */

const DEBATE_BUBBLE = {
  Ayah:  "bg-amber-50/80 dark:bg-amber-950/25",
  Ibu:   "bg-rose-50/80 dark:bg-rose-950/25",
  Kakak: "bg-sky-50/80 dark:bg-sky-950/25",
  Adik:  "bg-emerald-50/80 dark:bg-emerald-950/25",
  Nenek: "bg-violet-50/80 dark:bg-violet-950/25",
};

/* ═══════════════════════════════════════
   SUB-COMPONENTS
   ═══════════════════════════════════════ */

/* Active agents strip */
function ActiveAgentsStrip({ agents, t }) {
  if (!agents || agents.length === 0) return null;
  const names = agents.map((n) => {
    const meta = AGENT_META[n];
    return meta ? `${meta.avatar} ${n}` : n;
  });
  const label =
    names.length === 1
      ? `${names[0]} ${t("debateResponding") || "is responding…"}`
      : `${names.join(", ")} ${t("debateMultiActive") || "are active…"}`;

  return (
    <div className="flex items-center gap-2 rounded-lg bg-coral/[0.07] dark:bg-coral/[0.12] px-3 py-2 text-xs text-coral">
      <span className="flex gap-1">
        {agents.map((n) => (
          <span key={n} className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-coral opacity-50" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-coral" />
          </span>
        ))}
      </span>
      <span className="font-medium">{label}</span>
    </div>
  );
}

/* Reply preview — compact quote above message */
function InlineReplyPreview({ replyToAgent, replyToContent, onClickReply }) {
  if (!replyToAgent || !replyToContent) return null;

  const meta = AGENT_META[replyToAgent] || { avatar: "🤖" };
  const snippet =
    replyToContent.length > 120
      ? replyToContent.slice(0, 117) + "…"
      : replyToContent;

  return (
    <button
      type="button"
      onClick={onClickReply}
      className="reply-preview-enter mb-1.5 flex w-full items-start gap-1.5 rounded-md border-l-2 border-slate-300/60 dark:border-slate-600/40 bg-slate-50/50 dark:bg-white/[0.02] px-2.5 py-1.5 text-left transition hover:bg-slate-100/60 dark:hover:bg-white/[0.04]"
    >
      <span className="mt-0.5 shrink-0 text-[10px]">{meta.avatar}</span>
      <div className="min-w-0">
        <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400">
          {replyToAgent}
        </span>
        <p className="line-clamp-2 text-[10px] leading-4 text-slate-400 dark:text-slate-500 italic">
          &ldquo;{snippet}&rdquo;
        </p>
      </div>
    </button>
  );
}

/* Single debate message — meeting-style layout with reply support */
const DebateMessageItem = memo(function DebateMessageItem({
  item,
  isHighlighted,
  isFlashHighlight,
  onClickMessage,
  onClickReply,
  msgRef,
  t,
}) {
  const meta = AGENT_META[item.agent] || { avatar: "🤖", title: "Agent" };
  const bg = DEBATE_BUBBLE[item.agent] || "bg-slate-50/70 dark:bg-slate-800/30";
  const action = getAction(item.stage);
  const isRebuttal = ["critique", "rebuttal", "counterpoint"].includes(
    (item.stage || "").toLowerCase().replace(/^agent_/, "")
  );
  const hasReply = item.replyToAgent && item.replyToContent;
  const hasThinking = item.thinking && item.thinking.length > 0;

  return (
    <div
      ref={msgRef}
      className={`debate-msg-enter flex gap-2 py-1 cursor-pointer transition-all duration-200 ${
        isRebuttal ? "debate-rebuttal-flash" : ""
      } ${isHighlighted ? "ring-1 ring-coral/30 rounded-lg bg-coral/[0.04]" : ""} ${
        isFlashHighlight ? "ring-2 ring-coral/50 rounded-lg bg-coral/[0.08]" : ""
      }`}
      onClick={() => onClickMessage?.(item.id)}
    >
      <span
        className={`mt-0.5 text-sm leading-none shrink-0 ${
          isRebuttal ? "debate-avatar-pulse" : ""
        }`}
      >
        {meta.avatar}
      </span>

      <div className={`min-w-0 flex-1 rounded-lg border-l-[3px] px-3 py-2 ${action.accent} ${bg}`}>
        {/* Reply preview — clickable to scroll to original */}
        {hasReply && (
          <InlineReplyPreview
            replyToAgent={item.replyToAgent}
            replyToContent={item.replyToContent}
            onClickReply={(e) => {
              e.stopPropagation();
              onClickReply?.(item.replyToId);
            }}
          />
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
            {item.agent}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
              isRebuttal
                ? "bg-rose-100/80 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400"
                : "bg-slate-100/80 text-slate-500 dark:bg-white/[0.06] dark:text-slate-400"
            }`}
          >
            <span>{action.icon}</span>
            <span>{action.label}</span>
          </span>
          {item.target && (
            <span className="text-[9px] italic text-slate-400 dark:text-slate-500">
              → {item.target}
            </span>
          )}
          {item.latency_ms ? (
            <span className="text-[9px] tabular-nums text-slate-400 dark:text-slate-500">
              ⏱ {formatDuration(item.latency_ms, t)}
            </span>
          ) : null}
        </div>

        <SimpleMarkdown text={item.content} className="mt-1 text-xs leading-5 text-ink dark:text-[#e2e0dc]" />

        {/* Thinking stream (collapsible) */}
        {hasThinking && (
          <div className="mt-1.5">
            <ThinkingStream agent={item.agent} thinking={item.thinking} isLive={false} />
          </div>
        )}
      </div>
    </div>
  );
});

/* Chevron SVG */
function Chevron({ expanded }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
        expanded ? "rotate-180" : ""
      }`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/* ═══════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════ */

function DebateTranscriptCard({
  transcript,       // { id, agent, stage, content, target?, thinking?, replyToId?, replyToAgent?, replyToContent? }[]
  activeAgents,     // string[] — currently active/thinking agents
  agentStatuses,    // { [name]: "thinking" | "done" | "error" }
  status,           // "live" | "completed"
  latestPreview,    // string — collapsed preview line
  topic,            // string — the user's debate topic
  thinkingStreams,  // { [agent]: { isLive, content } }
}) {
  const { language } = useLayout();
  const t = useT(language);
  const regionId = useId();
  const scrollRef = useRef(null);
  const msgRefs = useRef({});

  /* ── Argument chain highlight ── */
  const [highlightedChain, setHighlightedChain] = useState(new Set());
  const [flashId, setFlashId] = useState(null);

  const handleClickMessage = useCallback((msgId) => {
    const chain = new Set();
    const msgMap = new Map(transcript.map((m) => [m.id, m]));

    chain.add(msgId);

    // Walk up reply chain
    let current = msgMap.get(msgId);
    while (current?.replyToId && msgMap.has(current.replyToId)) {
      chain.add(current.replyToId);
      current = msgMap.get(current.replyToId);
    }

    // Walk down: find all transitive replies
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of transcript) {
        if (!chain.has(m.id) && m.replyToId && chain.has(m.replyToId)) {
          chain.add(m.id);
          changed = true;
        }
      }
    }

    // Toggle off if same chain
    if (highlightedChain.size > 0 && [...highlightedChain].every((id) => chain.has(id))) {
      setHighlightedChain(new Set());
    } else {
      setHighlightedChain(chain);
    }
  }, [transcript, highlightedChain]);

  /* ── Scroll to original message on reply click ── */
  const handleClickReply = useCallback((targetMsgId) => {
    if (!targetMsgId) return;
    const el = msgRefs.current[targetMsgId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(targetMsgId);
      // Clear flash after 2s
      setTimeout(() => setFlashId(null), 2000);
    }
  }, []);

  /* ── Expand / collapse ── */
  const [expanded, setExpanded] = useState(true);
  const [autoCollapsed, setAutoCollapsed] = useState(false);

  useEffect(() => {
    if (status === "completed" && !autoCollapsed) {
      const timer = setTimeout(() => {
        setExpanded(false);
        setAutoCollapsed(true);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [status, autoCollapsed]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleTranscript.length, activeAgents.length, expanded]);

  const toggle = useCallback(() => setExpanded((v) => !v), []);

  const isLive = status === "live";
  const badgeText = isLive
    ? t("debateLive") || "Live"
    : t("debateCompleted") || "Completed";
  const badgeColor = isLive
    ? "bg-coral/15 text-coral"
    : "bg-slate-200/60 dark:bg-white/10 text-slate-500 dark:text-slate-400";

  const preview =
    latestPreview ||
    (status === "completed"
      ? t("debateCompletedPreview") ||
        "Debate completed. Expand to inspect the full argument."
      : "");

  return (
    <div className="animate-slide-up w-full rounded-2xl border border-sand/50 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] overflow-hidden transition-all duration-300 debate-card">
      {/* ── HEADER ── */}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        aria-controls={regionId}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-ink/[0.02] dark:hover:bg-white/[0.03]"
      >
        {/* Live indicator */}
        {isLive ? (
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-coral opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-coral" />
          </span>
        ) : (
          <span className="flex h-5 w-5 shrink-0 items-center justify-center text-sm opacity-60">🔥</span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink dark:text-white">
              {t("debateTitle") || "Agent Debate"}
            </span>
            <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${badgeColor}`}>
              {badgeText}
            </span>
          </div>

          {!expanded && preview && (
            <p className="mt-1 overflow-hidden whitespace-nowrap text-ellipsis text-[11px] leading-4 text-slate-500 dark:text-slate-400">
              {preview}
            </p>
          )}
        </div>

        <Chevron expanded={expanded} />
      </button>

      {/* ── BODY ── */}
      <div
        id={regionId}
        className="transition-all duration-300 ease-in-out overflow-hidden"
        style={{
          maxHeight: expanded ? "9999px" : "0px",
          opacity: expanded ? 1 : 0,
        }}
      >
        {/* ── LIVE THINKING STREAMS ── */}
        {isLive && thinkingStreams && (
          <div className="px-4">
            {Object.entries(thinkingStreams)
              .filter(([, s]) => s.isLive)
              .map(([agent, s]) => (
                <ThinkingStream key={`ts-${agent}`} agent={agent} thinking={s.content} isLive={true} />
              ))}
          </div>
        )}

        {/* ── MESSAGE LIST (meeting-style) ── */}
        <div
          ref={scrollRef}
          className="max-h-[400px] overflow-y-auto transcript-scroll px-4 pb-2"
        >
          {transcript.length === 0 && isLive && (
            <div className="py-3 text-center text-xs text-slate-400">
              {t("debateStarting") || "Debate is starting…"}
            </div>
          )}

          {transcript.map((item) => (
            <DebateMessageItem
              key={item.id}
              item={item}
              isHighlighted={highlightedChain.has(item.id)}
              isFlashHighlight={flashId === item.id}
              onClickMessage={handleClickMessage}
              onClickReply={handleClickReply}
              msgRef={(el) => { if (el) msgRefs.current[item.id] = el; }}
              t={t}
            />
          ))}

          {/* Active agents typing indicator */}
          {isLive && activeAgents.length > 0 && (
            <div className="mt-1 mb-1">
              <ActiveAgentsStrip agents={activeAgents} t={t} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 pb-3 pt-1">
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            {t("debateHint") || "Internal debate used to reach the final answer"}
          </p>
        </div>
      </div>
    </div>
  );
}

export default memo(DebateTranscriptCard);
