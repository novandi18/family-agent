import { memo, useEffect, useRef, useState } from "react";
import { AGENT_META } from "../constants";
import SimpleMarkdown from "./SimpleMarkdown";
import ThinkingStream from "./ThinkingStream";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

const STAGE_LABELS = {
  research_brief: { icon: "📋", label: "researchBrief" },
  research_finding: { icon: "🔍", label: "researchFinding" },
  research_synthesis: { icon: "📊", label: "researchSynthesis" },
};

function stageMeta(stage) {
  return STAGE_LABELS[stage] || { icon: "💬", label: stage };
}

/** Extract displayable text from a research event payload. */
function extractResearchText(payload) {
  if (!payload || typeof payload !== "object") return "";
  // research_brief
  if (payload.objective) {
    const parts = [];
    parts.push(`**${payload.objective}**`);
    if (payload.scope) parts.push(`\n\n**Scope:** ${payload.scope}`);
    if (payload.constraints?.length) parts.push(`\n\n**Constraints:** ${payload.constraints.join(", ")}`);
    if (payload.desired_output) parts.push(`\n\n**Desired Output:** ${payload.desired_output}`);
    if (payload.focus_areas?.length) parts.push(`\n\n**Focus Areas:**\n${payload.focus_areas.map((a) => `- ${a}`).join("\n")}`);
    return parts.join("");
  }
  // research_finding
  if (payload.findings_markdown) {
    const parts = [];
    if (payload.focus_area) parts.push(`**Focus: ${payload.focus_area}**\n\n`);
    parts.push(payload.findings_markdown);
    if (payload.evidence?.length) parts.push(`\n\n**Evidence:**\n${payload.evidence.map((e) => `- ${e}`).join("\n")}`);
    if (payload.uncertainties?.length) parts.push(`\n\n**Uncertainties:**\n${payload.uncertainties.map((u) => `- ${u}`).join("\n")}`);
    if (payload.recommendation) parts.push(`\n\n**Recommendation:** ${payload.recommendation}`);
    return parts.join("");
  }
  // final_synthesis / final_answer
  if (payload.final_answer) return payload.final_answer;
  if (payload.summary) return payload.summary;
  if (payload.proposal) return payload.proposal;
  return JSON.stringify(payload).slice(0, 500);
}

function ResearchTranscriptCard({
  transcript,
  activeAgents,
  agentStatuses,
  status,
  latestPreview,
  researchBrief,
  focusAreas,
  thinkingStreams,
}) {
  const { language } = useLayout();
  const t = useT(language);
  const [expanded, setExpanded] = useState(true);
  const bottomRef = useRef(null);
  const wasLive = useRef(false);

  const isLive = status === "live";
  const isCompleted = status === "completed";
  const msgCount = transcript.length;

  // Auto-collapse when completed
  useEffect(() => {
    if (isCompleted && wasLive.current) {
      const timer = setTimeout(() => setExpanded(false), 600);
      return () => clearTimeout(timer);
    }
    if (isLive) wasLive.current = true;
  }, [isCompleted, isLive]);

  // Auto-scroll
  useEffect(() => {
    if (expanded && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [transcript.length, expanded]);

  // Group findings by focus area for the progress panel
  const completedAreas = new Set();
  transcript.forEach((m) => {
    if (m.stage === "research_finding" && m.focusArea) completedAreas.add(m.focusArea);
  });

  return (
    <div className="animate-slide-up rounded-2xl border border-teal-200/60 bg-gradient-to-br from-teal-50/80 to-white dark:border-teal-700/40 dark:from-teal-900/20 dark:to-slate-800/60">
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="text-base">🔬</span>
          <span className="text-xs font-semibold uppercase tracking-wider text-teal-800 dark:text-teal-300">
            {t("researchTitle")}
          </span>
          {isLive && (
            <span className="flex items-center gap-1 rounded-full bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-600 dark:text-teal-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-500" />
              {t("researchLive")}
            </span>
          )}
          {isCompleted && (
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              {t("researchCompleted")}
            </span>
          )}
          {msgCount > 0 && (
            <span className="text-[10px] text-slate-400 dark:text-slate-500">
              {msgCount} {t("researchMessages")}
            </span>
          )}
        </div>
        <svg
          className={`h-4 w-4 text-slate-400 transition-transform ${expanded ? "rotate-180" : ""}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Collapsed preview */}
      {!expanded && (
        <div className="px-4 pb-3">
          {isCompleted ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t("researchCompletedPreview")}</p>
          ) : latestPreview ? (
            <p className="truncate text-xs italic text-slate-500 dark:text-slate-400">{latestPreview}</p>
          ) : (
            <p className="text-xs text-slate-400">{t("researchStarting")}</p>
          )}
        </div>
      )}

      {/* Expanded content */}
      {expanded && (
        <div className="max-h-[600px] overflow-y-auto px-4 pb-4">
          <p className="mb-3 text-[10px] text-slate-400 dark:text-slate-500">{t("researchHint")}</p>

          {/* Focus Areas Progress Bar */}
          {focusAreas && focusAreas.length > 0 && (
            <div className="mb-3 rounded-lg border border-teal-100/60 bg-teal-50/50 px-3 py-2 dark:border-teal-800/30 dark:bg-teal-900/20">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                {t("researchFocusAreas")} ({completedAreas.size}/{focusAreas.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {focusAreas.map((area) => {
                  const done = completedAreas.has(area);
                  return (
                    <span
                      key={area}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        done
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
                      }`}
                    >
                      {done ? "✓ " : ""}{area}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Agents Strip */}
          {isLive && activeAgents && activeAgents.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {activeAgents.map((name) => {
                const meta = AGENT_META[name];
                return (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-full border border-teal-200/60 bg-white px-2.5 py-1 text-[11px] font-medium text-teal-700 dark:border-teal-700/40 dark:bg-slate-700 dark:text-teal-300"
                  >
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-500" />
                    {meta?.avatar || "🤖"} {name} {t("researchResearching")}
                  </span>
                );
              })}
            </div>
          )}

          {/* Transcript Messages */}
          <div className="space-y-2">
            {transcript.map((msg) => {
              const meta = AGENT_META[msg.agent];
              const sm = stageMeta(msg.stage);
              const stream = thinkingStreams?.[msg.agent];
              const agentColor = meta?.dot || "bg-slate-400";

              return (
                <div key={msg.id} className="rounded-lg border border-teal-100/40 bg-white/70 px-3 py-2.5 dark:border-teal-800/20 dark:bg-slate-800/50">
                  {/* Agent + Stage header */}
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${agentColor}`} />
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {meta?.avatar || "🤖"} {msg.agent}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500">
                      {sm.icon} {t(sm.label)}
                    </span>
                    {msg.focusArea && (
                      <span className="rounded-full bg-teal-100/80 px-1.5 py-0.5 text-[9px] font-medium text-teal-700 dark:bg-teal-900/40 dark:text-teal-400">
                        {msg.focusArea}
                      </span>
                    )}
                    {msg.confidence !== undefined && msg.confidence !== null && (
                      <span className="ml-auto text-[9px] text-slate-400">
                        {Math.round(msg.confidence * 100)}%
                      </span>
                    )}
                  </div>
                  {/* Content */}
                  <SimpleMarkdown text={msg.content} className="text-xs leading-5 text-slate-600 dark:text-slate-300" />
                  {/* Thinking stream */}
                  {msg.thinking && (
                    <div className="mt-2">
                      <ThinkingStream agent={msg.agent} thinking={msg.thinking} isLive={false} />
                    </div>
                  )}
                </div>
              );
            })}

            {/* Inline thinking streams for agents currently working */}
            {isLive && activeAgents && activeAgents.map((name) => {
              const stream = thinkingStreams?.[name];
              if (!stream?.isLive || !stream?.content) return null;
              return (
                <div key={`thinking-${name}`} className="mt-1">
                  <ThinkingStream agent={name} thinking={stream.content} isLive={true} />
                </div>
              );
            })}
          </div>

          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}

export default memo(ResearchTranscriptCard);
