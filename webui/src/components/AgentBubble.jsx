import { memo } from "react";
import { AGENT_META } from "../constants";
import TypingIndicator from "./TypingIndicator";

function payloadPreview(payload, eventType) {
  if (!payload) return "";
  if (typeof payload.final_answer === "string" && payload.final_answer) return payload.final_answer;
  if (eventType === "tool_call") {
    return `🔧 ${payload.tool || "unknown"}: ${payload.result || ""}`;
  }
  if (eventType === "plan_created") {
    const title = payload.plan_title || payload.title || "Task Plan";
    const count = payload.tasks?.length || payload.task_count || 0;
    return `📋 ${title} — ${count} task(s)\n${payload.overall_approach || ""}`;
  }
  if (eventType === "task_started") return `▶ Started: ${payload.task_title || payload.task_id || ""}`;
  if (eventType === "task_completed") {
    const s = payload.status === "completed" ? "✅" : "❌";
    return `${s} ${payload.task_title || payload.task_id || ""}\n${payload.result_preview || ""}`;
  }
  if (eventType === "agent_critique" || typeof payload.critique === "string") {
    const target = payload.target_agent ? `→ ${payload.target_agent}: ` : "";
    return `${target}${payload.critique || payload.argument || ""}`;
  }
  if (eventType === "agent_revision" && typeof payload.revised_proposal === "string") return payload.revised_proposal;
  if (eventType === "agent_reflection") {
    const issues = (payload.issues_found || []).join(" • ");
    const conf = payload.confidence != null ? ` (${payload.confidence})` : "";
    return issues ? `Issues: ${issues}${conf}` : `No issues${conf}`;
  }
  if (eventType === "agent_decision") return payload.decision || payload.summary || "";
  if (typeof payload.proposal === "string" && payload.proposal) return payload.proposal;
  if (typeof payload.final_recommendation === "string" && payload.final_recommendation) return payload.final_recommendation;
  if (typeof payload.objective === "string" && payload.objective) return payload.objective;
  if (Array.isArray(payload.key_points) && payload.key_points.length) return payload.key_points.join(" • ");
  if (Array.isArray(payload.main_points) && payload.main_points.length) return payload.main_points.join(" • ");
  return JSON.stringify(payload);
}

function AgentBubble({ event, status }) {
  const meta = AGENT_META[event.agent] || {
    avatar: "🤖",
    title: "Agent",
    color: "border-slate-300 bg-white text-slate-900",
    dot: "bg-slate-500",
  };
  const preview = payloadPreview(event.payload, event.type);
  const isThinking = event.type === "agent_start" || event.type === "agent_thinking" || status === "thinking";

  const stageLabel = event.stage || event.type;
  const roundBadge = event.round ? `R${event.round}` : null;

  return (
    <div className={`rounded-xl border px-3 py-2.5 ${meta.color}`}>
      <div className="flex items-start gap-2">
        <span className="text-sm leading-none pt-0.5">{meta.avatar}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">{event.agent}</span>
            <span className="text-[9px] uppercase tracking-wider opacity-60">
              {roundBadge ? <span className="mr-1 rounded bg-slate-200/60 px-1 py-0.5">{roundBadge}</span> : null}
              {stageLabel}
            </span>
          </div>
          <div className="mt-1.5 text-xs leading-5">
            {isThinking ? <TypingIndicator label={`${event.agent} thinking`} /> : <p className="whitespace-pre-wrap">{preview}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(AgentBubble);