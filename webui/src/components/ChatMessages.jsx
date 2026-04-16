import { memo, useEffect, useRef, useState } from "react";
import { AGENT_META, formatDuration } from "../constants";
import TypingIndicator from "./TypingIndicator";
import ThinkingStream from "./ThinkingStream";
import MeetingTranscriptCard from "./MeetingTranscriptCard";
import DebateTranscriptCard from "./DebateTranscriptCard";
import PlanCard from "./PlanCard";
import ResearchTranscriptCard from "./ResearchTranscriptCard";
import SimpleMarkdown from "./SimpleMarkdown";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

const AGENT_BUBBLE_COLORS = {
  Ayah: "border-amber-200/60 bg-amber-50/60 dark:border-amber-700/40 dark:bg-amber-900/30",
  Ibu: "border-rose-200/60 bg-rose-50/60 dark:border-rose-700/40 dark:bg-rose-900/30",
  Kakak: "border-sky-200/60 bg-sky-50/60 dark:border-sky-700/40 dark:bg-sky-900/30",
  Adik: "border-emerald-200/60 bg-emerald-50/60 dark:border-emerald-700/40 dark:bg-emerald-900/30",
  Nenek: "border-violet-200/60 bg-violet-50/60 dark:border-violet-700/40 dark:bg-violet-900/30",
};

function bubbleTone(message) {
  if (message.role === "user") {
    return "ml-auto max-w-[600px] rounded-2xl rounded-br-sm bg-dusk px-4 py-3 text-white";
  }
  if (message.role === "agent" && message.agent) {
    const agentColor = AGENT_BUBBLE_COLORS[message.agent] || "border-slate-200/60 bg-slate-50/60 dark:border-slate-600/40 dark:bg-slate-800/40";
    return `max-w-[600px] rounded-2xl rounded-bl-sm border px-4 py-3 text-ink dark:text-[#e2e0dc] ${agentColor}`;
  }
  return "max-w-[600px] rounded-2xl rounded-bl-sm border border-sand/40 dark:border-white/10 bg-white/80 dark:bg-slate-700 px-4 py-3 text-ink dark:text-[#e2e0dc]";
}

function messageLabel(message, t) {
  if (message.role === "user") return t("you") || "You";
  if (message.role === "agent" && message.agent) {
    const meta = AGENT_META[message.agent];
    const avatar = meta ? meta.avatar + " " : "";
    const stage = message.stage ? ` · ${message.stage}` : "";
    return `${avatar}${message.agent}${stage}`;
  }
  return "🏠 Family";
}

// Convert array string to markdown list
function convertArrayStringToList(text) {
  if (!text || typeof text !== 'string') return text;
  const trimmed = text.trim();
  
  // Check if this looks like a JSON array
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return text;
  
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(item => typeof item === 'string')) {
      // Convert to markdown list
      return parsed.map(item => `- ${item}`).join('\n');
    }
  } catch {
    // If parse fails, return original
  }
  
  return text;
}

function ChatMessages({
  messages,
  thinkingAgents,
  meetingTranscript,
  meetingStatus,
  meetingPreview,
  isMeetingMode,
  debateTranscript,
  debateStatus,
  debatePreview,
  isDebateMode,
  agentStatuses,
  thinkingStreams,
  isPlanningMode,
  planData,
  planStatus,
  planVersions,
  planVersionIndex,
  onRunPlan,
  onEditPlan,
  onSavePlanEdit,
  onCancelPlanEdit,
  onStopPlan,
  onRestorePlanVersion,
  isSending,
  sessionElapsedMs,
  isResearchMode,
  researchTranscript,
  researchStatus,
  researchPreview,
  researchBrief,
  researchFocusAreas,
}) {
  const { language } = useLayout();
  const t = useT(language);
  const bottomRef = useRef(null);
  const [copiedMessageId, setCopiedMessageId] = useState("");

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, meetingTranscript?.length, debateTranscript?.length, planData, researchTranscript?.length]);

  // In meeting, debate, planning, or research mode, filter out agent messages from main stream
  const hasTranscriptMode = isMeetingMode || isDebateMode || isPlanningMode || isResearchMode;
  const chatMessages = hasTranscriptMode
    ? messages.filter((m) => m.role !== "agent")
    : messages;

  const userMsgIndex = chatMessages.findIndex((m) => m.role === "user");
  const hasMeetingCard = isMeetingMode && meetingTranscript && meetingTranscript.length > 0;
  const hasDebateCard = isDebateMode && debateTranscript && debateTranscript.length > 0;
  const hasPlanCard = isPlanningMode && planData && planStatus !== "idle";
  const hasResearchCard = isResearchMode && researchTranscript && researchTranscript.length > 0;
  const latestAssistantId = [...chatMessages].reverse().find((message) => message.role === "assistant")?.id || "";

  // Get the user message text for debate topic
  const userMessage = chatMessages.find((m) => m.role === "user");
  const debateTopic = userMessage?.content || "";

  async function handleCopy(message) {
    try {
      await navigator.clipboard.writeText(message.content || "");
      setCopiedMessageId(message.id);
      window.setTimeout(() => {
        setCopiedMessageId((current) => (current === message.id ? "" : current));
      }, 1500);
    } catch {
      setCopiedMessageId("");
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[700px] flex-1 flex-col gap-3 px-4 py-6">
        {messages.length === 0 && !hasMeetingCard && !hasDebateCard ? (
          <div className="mx-auto mt-16 max-w-md rounded-2xl border border-white/60 dark:border-white/10 bg-white/70 dark:bg-slate-800 px-6 py-6 text-center backdrop-blur">
            <div className="text-[10px] uppercase tracking-[0.25em] text-slate-400">{t("welcomeLabel")}</div>
            <h2 className="mt-2 text-xl font-semibold text-ink dark:text-white">{t("welcomeHeading")}</h2>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
              {t("welcomeBody")}
            </p>
          </div>
        ) : null}

        {chatMessages.map((message, i) => (
          <div key={message.id}>
            <div className={`animate-slide-up ${bubbleTone(message)}`}>
              <div className="mb-1 flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.2em] opacity-50">
                  {messageLabel(message, t)}
                </span>
                {message.latency_ms ? (
                  <span className="text-[9px] tabular-nums text-slate-400 dark:text-slate-500" title={t("responseTime")}>
                    ⏱ {formatDuration(message.latency_ms, t)}
                  </span>
                ) : null}
              </div>
              <SimpleMarkdown text={convertArrayStringToList(message.content)} className="text-sm leading-6" />
              {message.role === "assistant" ? (
                <div className="mt-3 flex items-center justify-between border-t border-black/5 pt-2.5 dark:border-white/5">
                  <div className="flex items-center gap-2">
                    {message.metadata?.model ? (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        {message.metadata.model}
                      </span>
                    ) : null}
                    {message.id === latestAssistantId && sessionElapsedMs ? (
                      <span className="text-[9px] tabular-nums text-slate-400 dark:text-slate-500" title={t("totalTime")}>
                        ⏱ {formatDuration(sessionElapsedMs, t)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(message)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/10 text-slate-500 transition hover:bg-black/[0.04] dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.05]"
                      title={copiedMessageId === message.id ? t("copiedAnswer") : t("copyAnswer")}
                    >
                      {copiedMessageId === message.id ? (
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Insert meeting card right after the first user message */}
            {hasMeetingCard && message.role === "user" && i === userMsgIndex && (
              <div className="mt-3">
                <MeetingTranscriptCard
                  transcript={meetingTranscript}
                  thinkingAgents={isMeetingMode ? thinkingAgents || [] : []}
                  status={meetingStatus || "live"}
                  latestPreview={meetingPreview || ""}
                />
              </div>
            )}

            {/* Insert debate card right after the first user message */}
            {hasDebateCard && message.role === "user" && i === userMsgIndex && (
              <div className="mt-3">
                <DebateTranscriptCard
                  transcript={debateTranscript}
                  activeAgents={isDebateMode ? thinkingAgents || [] : []}
                  agentStatuses={agentStatuses || {}}
                  status={debateStatus || "live"}
                  latestPreview={debatePreview || ""}
                  topic={debateTopic}
                  thinkingStreams={thinkingStreams || {}}
                />
              </div>
            )}

            {/* Insert plan card right after the first user message */}
            {hasPlanCard && message.role === "user" && i === userMsgIndex && (
              <div className="mt-3">
                <PlanCard
                  planData={planData}
                  planStatus={planStatus}
                  planVersions={planVersions}
                  planVersionIndex={planVersionIndex}
                  onRunPlan={onRunPlan}
                  onEditPlan={onEditPlan}
                  onSaveEdit={onSavePlanEdit}
                  onCancelEdit={onCancelPlanEdit}
                  onStopPlan={onStopPlan}
                  onRestoreVersion={onRestorePlanVersion}
                  thinkingAgents={isPlanningMode ? thinkingAgents || [] : []}
                  agentStatuses={agentStatuses || {}}
                />
              </div>
            )}

            {/* Insert research card right after the first user message */}
            {hasResearchCard && message.role === "user" && i === userMsgIndex && (
              <div className="mt-3">
                <ResearchTranscriptCard
                  transcript={researchTranscript}
                  activeAgents={isResearchMode ? thinkingAgents || [] : []}
                  agentStatuses={agentStatuses || {}}
                  status={researchStatus || "live"}
                  latestPreview={researchPreview || ""}
                  researchBrief={researchBrief}
                  focusAreas={researchFocusAreas || []}
                  thinkingStreams={thinkingStreams || {}}
                />
              </div>
            )}
          </div>
        ))}

        {/* If meeting mode active but no user message yet, show card standalone */}
        {hasMeetingCard && userMsgIndex === -1 && (
          <MeetingTranscriptCard
            transcript={meetingTranscript}
            thinkingAgents={isMeetingMode ? thinkingAgents || [] : []}
            status={meetingStatus || "live"}
            latestPreview={meetingPreview || ""}
          />
        )}

        {/* If debate mode active but no user message yet, show card standalone */}
        {hasDebateCard && userMsgIndex === -1 && (
          <DebateTranscriptCard
            transcript={debateTranscript}
            activeAgents={isDebateMode ? thinkingAgents || [] : []}
            agentStatuses={agentStatuses || {}}
            status={debateStatus || "live"}
            latestPreview={debatePreview || ""}
            topic={debateTopic}
            thinkingStreams={thinkingStreams || {}}
          />
        )}

        {/* If planning mode active but no user message yet, show card standalone */}
        {hasPlanCard && userMsgIndex === -1 && (
          <PlanCard
            planData={planData}
            planStatus={planStatus}
            planVersions={planVersions}
            planVersionIndex={planVersionIndex}
            onRunPlan={onRunPlan}
            onEditPlan={onEditPlan}
            onSaveEdit={onSavePlanEdit}
            onCancelEdit={onCancelPlanEdit}
            onStopPlan={onStopPlan}
            onRestoreVersion={onRestorePlanVersion}
            thinkingAgents={isPlanningMode ? thinkingAgents || [] : []}
            agentStatuses={agentStatuses || {}}
          />
        )}

        {/* If research mode active but no user message yet, show card standalone */}
        {hasResearchCard && userMsgIndex === -1 && (
          <ResearchTranscriptCard
            transcript={researchTranscript}
            activeAgents={isResearchMode ? thinkingAgents || [] : []}
            agentStatuses={agentStatuses || {}}
            status={researchStatus || "live"}
            latestPreview={researchPreview || ""}
            researchBrief={researchBrief}
            focusAreas={researchFocusAreas || []}
            thinkingStreams={thinkingStreams || {}}
          />
        )}

        {/* Thinking indicators (only for non-transcript modes) */}
        {!hasTranscriptMode && thinkingAgents && thinkingAgents.length > 0 && (
          <div className="animate-slide-up">
            {thinkingAgents.map((name) => {
              const stream = thinkingStreams?.[name];
              if (stream?.isLive && stream?.content) {
                return (
                  <div key={`thinking-${name}`} className="mb-2">
                    <ThinkingStream agent={name} thinking={stream.content} isLive={true} />
                  </div>
                );
              }
              return (
                <div key={`thinking-${name}`} className="mb-2">
                  <TypingIndicator label={`${AGENT_META[name]?.avatar || "🤖"} ${name} ${t("agentThinking")}`} />
                </div>
              );
            })}
          </div>
        )}

        {/* Initial loading bubble shown immediately after send, before agents start streaming */}
        {isSending && !hasTranscriptMode && (!thinkingAgents || thinkingAgents.length === 0) && (
          <div className="animate-slide-up max-w-[600px] rounded-2xl rounded-bl-sm border border-sand/40 dark:border-white/10 bg-white/80 dark:bg-slate-700 px-4 py-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] opacity-50 text-ink dark:text-[#e2e0dc]">
              🏠 Family
            </div>
            <span className="flex gap-1.5 pt-1">
              <span className="h-2 w-2 animate-bounce rounded-full bg-coral [animation-delay:-0.2s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-coral [animation-delay:-0.1s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-coral" />
            </span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

export default memo(ChatMessages);