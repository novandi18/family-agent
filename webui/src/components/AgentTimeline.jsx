import { memo, useEffect, useRef } from "react";
import AgentBubble from "./AgentBubble";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

function statusDot(status) {
  if (status === "thinking") return "animate-pulse";
  if (status === "error") return "opacity-40";
  if (status === "done") return "opacity-80";
  return "opacity-30";
}

function AgentTimeline({ events, agentStatuses, sessionStatus }) {
  const { rightOpen, language } = useLayout();
  const t = useT(language);
  const roster = Object.entries(AGENT_META);
  const bottomRef = useRef(null);

  const visibleEvents = events.filter((event) => [
    "agent_message",
    "agent_critique",
    "agent_revision",
    "agent_decision",
    "agent_reflection",
    "shared_notes_created",
    "round_complete",
    "plan_created",
    "task_started",
    "task_completed",
    "tool_call",
    "final_answer",
    "error",
  ].includes(event.type));

  const thinkingAgents = Object.entries(agentStatuses)
    .filter(([, s]) => s === "thinking")
    .map(([name]) => name);
  const thinkingBubbles = thinkingAgents
    .filter((name) => !visibleEvents.some((e) => e.agent === name && e.type === "agent_message"))
    .map((name) => ({
      id: `thinking-${name}`,
      type: "agent_thinking",
      agent: name,
      stage: events.filter((e) => e.agent === name).pop()?.stage || "",
      payload: null,
    }));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleEvents.length, thinkingBubbles.length]);

  /* ── Collapsed: avatars only ── */
  if (!rightOpen) {
    return (
      <div className="flex h-full flex-col items-center gap-1 pt-3 px-1">
        {roster.map(([name, meta]) => (
          <div key={name} className="relative flex h-10 w-10 items-center justify-center" title={`${name} — ${agentStatuses[name] || "idle"}`}>
            <span className="text-lg">{meta.avatar}</span>
            <span className={`absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full ${meta.dot} ${statusDot(agentStatuses[name])}`} />
          </div>
        ))}
        <div className="mt-2 h-px w-8 bg-sand/40" />
        <div className="text-[9px] text-slate-400 mt-1">{visibleEvents.length}</div>
      </div>
    );
  }

  /* ── Expanded ── */
  return (
    <div className="flex h-full flex-col animate-fade-in">
      {/* Agent roster — compact */}
      <div className="flex items-center gap-1 px-3 py-2">
        {roster.map(([name, meta]) => (
          <div key={name} className="relative flex h-8 w-8 items-center justify-center rounded-lg hover:bg-ink/5 transition" title={`${name}: ${agentStatuses[name] || "idle"}`}>
            <span className="text-sm">{meta.avatar}</span>
            <span className={`absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ${meta.dot} ${statusDot(agentStatuses[name])}`} />
          </div>
        ))}
        <span className="ml-auto text-[10px] text-slate-400">{sessionStatus || t("idle")}</span>
      </div>

      {/* Event feed */}
      <div className="flex-1 space-y-2 overflow-y-auto sidebar-scroll px-2.5 py-2.5">
        {visibleEvents.length === 0 && thinkingBubbles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-sand/50 bg-paper/40 px-3 py-4 text-xs leading-5 text-slate-500">
            {t("timelineEmpty")}
          </div>
        ) : null}
        {visibleEvents.map((event) => (
          <div key={event.id || `${event.type}-${event.ts}`} className="animate-slide-up">
            <AgentBubble event={event} status={agentStatuses[event.agent]} />
          </div>
        ))}
        {thinkingBubbles.map((event) => (
          <div key={event.id} className="animate-slide-up">
            <AgentBubble event={event} status="thinking" />
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

export default memo(AgentTimeline);