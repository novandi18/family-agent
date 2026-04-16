import { useEffect, useRef, useState } from "react";
import {
  createProject,
  createSessionStream,
  deleteChat,
  deleteProject,
  downloadChatExport,
  duplicateChat,
  fetchChat,
  fetchModels,
  fetchProject,
  fetchProjectChats,
  fetchProjects,
  forkChat,
  moveChat,
  postChat,
  postStop,
  restoreChatVersion,
  saveAgentMemory,
  saveProjectMemory,
  updateChat,
  uploadProjectFile,
} from "./api";
import BackendOffline from "./components/BackendOffline";
import ChatLayout, { useLayout } from "./components/ChatLayout";
import ChatMessages from "./components/ChatMessages";
import CreateProjectModal from "./components/CreateProjectModal";
import DeleteProjectModal from "./components/DeleteProjectModal";
import MessageInput from "./components/MessageInput";
import ProjectDetailView from "./components/ProjectDetailView";
import ProjectContextSidebar from "./components/ProjectContextSidebar";
import SidebarSessions from "./components/SidebarSessions";
import { STREAM_EVENTS } from "./constants";
import { useT } from "./i18n";

const EMPTY_PROJECT_CONTEXT = {
  project: null,
  project_memory: [],
  agent_memory: [],
  files: [],
  tags: [],
};

function upsertChatSummary(list, nextItem) {
  const chatId = nextItem.chat_id || nextItem.session_id;
  const existing = list.find((item) => (item.chat_id || item.session_id) === chatId);
  const merged = existing ? { ...existing, ...nextItem } : nextItem;
  const filtered = list.filter((item) => (item.chat_id || item.session_id) !== chatId);
  return [merged, ...filtered].sort((left, right) => right.updated_at.localeCompare(left.updated_at));
}

function uniqueAssistantMessages(messages, answer) {
  if (!answer) return messages;
  const last = messages[messages.length - 1];
  if (last?.role === "assistant" && last.content === answer) return messages;
  return [
    ...messages,
    {
      id: `${messages.length + 1}-assistant-live`,
      role: "assistant",
      content: answer,
      created_at: new Date().toISOString(),
    },
  ];
}

function formatLabel(key) {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const SKIP_KEYS = new Set(["agent_name", "target_agent", "task_id", "confidence", "schema_name", "plan_title", "overall_approach"]);

const PRIMARY_KEYS = [
  "proposal",
  "final_recommendation",
  "critique",
  "revised_proposal",
  "objective",
  "decision",
  "final_answer",
  "result",
  "overall_approach",
  "summary",
  "argument",
  "revisions",
  "requested_output",
  "stance",
  "findings_markdown",
  "recommendation",
  "scope",
];

function tryFormatDictString(text) {
  if (!text || typeof text !== "string") return text;
  const trimmed = text.trim();
  let prefix = "";
  let body = trimmed;
  const prefixMatch = trimmed.match(/^([A-Za-z_][\w\s]*):\s*(\{[\s\S]*)/);
  if (prefixMatch) {
    prefix = prefixMatch[1].trim();
    body = prefixMatch[2];
  } else if (!trimmed.startsWith("{")) {
    return text;
  }
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return text;
  const fragment = body.slice(start, end + 1);
  let parsed = null;
  try {
    parsed = JSON.parse(fragment);
  } catch {
    return text;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return text;
  const parts = [];
  if (prefix) parts.push(`**${prefix}**\n`);
  for (const [key, val] of Object.entries(parsed)) {
    if (SKIP_KEYS.has(key)) continue;
    const label = formatLabel(key);
    if (Array.isArray(val) && val.length > 0) {
      const items = val.map((value) => (typeof value === "string" ? `- ${value}` : `- ${JSON.stringify(value)}`));
      parts.push(`**${label}:**\n${items.join("\n")}`);
    } else if (typeof val === "object" && val !== null) {
      const sub = Object.entries(val)
        .filter(([, value]) => value != null && value !== "")
        .map(([subKey, value]) => `- **${formatLabel(subKey)}:** ${value}`);
      if (sub.length) parts.push(`**${label}:**\n${sub.join("\n")}`);
    } else if (typeof val === "string" && val) {
      parts.push(`**${label}:** ${val}`);
    } else if (val != null) {
      parts.push(`**${label}:** ${val}`);
    }
  }
  return parts.join("\n\n") || text;
}

function extractAgentText(payload) {
  if (!payload) return "";
  const parts = [];
  const usedKeys = new Set();
  for (const key of PRIMARY_KEYS) {
    if (typeof payload[key] === "string" && payload[key]) {
      parts.push(tryFormatDictString(payload[key]));
      usedKeys.add(key);
      break;
    }
  }
  for (const [key, val] of Object.entries(payload)) {
    if (SKIP_KEYS.has(key) || usedKeys.has(key)) continue;
    if (Array.isArray(val) && val.length > 0) {
      const label = formatLabel(key);
      const items = val.map((item) => (typeof item === "string" ? `- ${item}` : `- ${JSON.stringify(item)}`)).join("\n");
      parts.push(`\n**${label}:**\n${items}`);
      usedKeys.add(key);
    }
  }
  for (const [key, val] of Object.entries(payload)) {
    if (SKIP_KEYS.has(key) || usedKeys.has(key)) continue;
    if (typeof val === "string" && val) {
      parts.push(`\n**${formatLabel(key)}:** ${tryFormatDictString(val)}`);
      usedKeys.add(key);
    }
  }
  for (const [key, val] of Object.entries(payload)) {
    if (SKIP_KEYS.has(key) || usedKeys.has(key)) continue;
    if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      const label = formatLabel(key);
      const entries = Object.entries(val)
        .filter(([, value]) => value != null && value !== "")
        .map(([subKey, value]) => (Array.isArray(value) ? `- **${formatLabel(subKey)}:** ${value.join(", ")}` : `- **${formatLabel(subKey)}:** ${value}`));
      if (entries.length > 0) parts.push(`\n**${label}:**\n${entries.join("\n")}`);
    }
  }
  const result = parts.join("\n").trim() || "";
  return tryFormatDictString(result);
}

function createBlankChat(projectId, mode) {
  return {
    chat_id: "",
    session_id: "",
    project_id: projectId,
    title: "New Chat",
    mode,
    status: "idle",
    messages: [],
    events: [],
    final_answer: "",
    versions: [],
  };
}

export default function App() {
  const [projects, setProjects] = useState([]);
  const [generalProjectId, setGeneralProjectId] = useState("");
  const [activeProjectId, setActiveProjectId] = useState("");
  const [expandedProjectId, setExpandedProjectId] = useState("");
  const [projectContext, setProjectContext] = useState(EMPTY_PROJECT_CONTEXT);
  const [generalChats, setGeneralChats] = useState([]);
  const [projectChats, setProjectChats] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [mode, setMode] = useState("meeting2");
  const [debug, setDebug] = useState(false);
  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelsLoading, setModelsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [agentStatuses, setAgentStatuses] = useState({});
  const [isSending, setIsSending] = useState(false);
  const [sessionElapsedMs, setSessionElapsedMs] = useState(null);
  const sendStartRef = useRef(null);
  const [error, setError] = useState("");
  const [backendDown, setBackendDown] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [meetingTranscript, setMeetingTranscript] = useState([]);
  const [meetingStatus, setMeetingStatus] = useState("live");
  const [meetingPreview, setMeetingPreview] = useState("");
  const [debateTranscript, setDebateTranscript] = useState([]);
  const [debateStatus, setDebateStatus] = useState("live");
  const [debatePreview, setDebatePreview] = useState("");
  const [thinkingStreams, setThinkingStreams] = useState({});
  const [planData, setPlanData] = useState(null);
  const [planStatus, setPlanStatus] = useState("idle");
  const [planVersions, setPlanVersions] = useState([]);
  const [planVersionIndex, setPlanVersionIndex] = useState(0);
  const [researchTranscript, setResearchTranscript] = useState([]);
  const [researchStatus, setResearchStatus] = useState("live");
  const [researchPreview, setResearchPreview] = useState("");
  const [researchBrief, setResearchBrief] = useState(null);
  const [researchFocusAreas, setResearchFocusAreas] = useState([]);
  const streamRef = useRef(null);

  useEffect(() => {
    loadWorkspace();
    return () => {
      if (streamRef.current) streamRef.current.close();
    };
  }, []);

  useEffect(() => {
    loadAvailableModels();
  }, []);

  useEffect(() => {
    if (selectedModel && typeof window !== "undefined") {
      localStorage.setItem("selectedModel", selectedModel);
    }
  }, [selectedModel]);

  useEffect(() => {
    if (!generalProjectId) return;
    refreshGeneralChats(generalProjectId, searchQuery);
  }, [generalProjectId, searchQuery]);

  useEffect(() => {
    if (!expandedProjectId || isGeneralProject(expandedProjectId)) return;
    refreshProjectChats(expandedProjectId, searchQuery);
  }, [expandedProjectId, searchQuery]);

  function isGeneralProject(projectId) {
    return Boolean(projectId && generalProjectId && projectId === generalProjectId);
  }

  async function loadAvailableModels() {
    setModelsLoading(true);
    try {
      const data = await fetchModels();
      const models = data.models || [];
      const saved = typeof window !== "undefined" ? localStorage.getItem("selectedModel") || "" : "";
      setAvailableModels(models);
      setSelectedModel((current) => current || saved || data.current || models[0]?.name || "");
    } catch {
      setAvailableModels([]);
    } finally {
      setModelsLoading(false);
    }
  }

  function syncChatSummary(nextItem) {
    if (!nextItem?.project_id) return;
    if (isGeneralProject(nextItem.project_id)) {
      setGeneralChats((current) => upsertChatSummary(current, nextItem));
      return;
    }
    if (nextItem.project_id === expandedProjectId || nextItem.project_id === activeProjectId) {
      setProjectChats((current) => upsertChatSummary(current, nextItem));
    }
  }

  function resetDerivedState() {
    setAgentStatuses({});
    setMeetingTranscript([]);
    setMeetingStatus("live");
    setMeetingPreview("");
    setDebateTranscript([]);
    setDebateStatus("live");
    setDebatePreview("");
    setThinkingStreams({});
    setPlanData(null);
    setPlanStatus("idle");
    setPlanVersions([]);
    setPlanVersionIndex(0);
    setResearchTranscript([]);
    setResearchStatus("live");
    setResearchPreview("");
    setResearchBrief(null);
    setResearchFocusAreas([]);
    setSessionElapsedMs(null);
  }

  async function loadWorkspace(preferredProjectId = "", preferredChatId = "") {
    try {
      const data = await fetchProjects();
      const nextProjects = data.projects || [];
      const nextGeneralProjectId = data.general_project_id || data.default_project_id || "";
      setBackendDown(false);
      setProjects(nextProjects);
      setGeneralProjectId(nextGeneralProjectId);

      if (preferredChatId) {
        await openChat(preferredChatId, {
          knownProjects: nextProjects,
          knownGeneralProjectId: nextGeneralProjectId,
        });
        return;
      }

      const targetProjectId = preferredProjectId || nextGeneralProjectId || nextProjects[0]?.project_id || "";
      if (!targetProjectId) return;
      if (targetProjectId === nextGeneralProjectId) {
        await openGeneralHome({ knownProjects: nextProjects, generalId: nextGeneralProjectId });
      } else {
        await openProject(targetProjectId, "", nextProjects, nextGeneralProjectId);
      }
    } catch (loadError) {
      const isNetworkError = loadError.message.includes("Failed to fetch") || loadError.message.includes("NetworkError") || loadError.message.includes("Load failed");
      if (isNetworkError) setBackendDown(true);
      else setError(loadError.message);
    }
  }

  async function handleRetry() {
    setRetrying(true);
    try {
      await loadWorkspace(activeProjectId, activeSession?.chat_id || "");
    } finally {
      setRetrying(false);
    }
  }

  async function refreshGeneralChats(projectId = generalProjectId, search = searchQuery) {
    if (!projectId) return [];
    try {
      const data = await fetchProjectChats(projectId, { search });
      setGeneralChats(data.chats || []);
      return data.chats || [];
    } catch (refreshError) {
      setError(refreshError.message);
      return [];
    }
  }

  async function refreshProjectContext(projectId) {
    if (!projectId || isGeneralProject(projectId)) {
      setProjectContext(EMPTY_PROJECT_CONTEXT);
      return EMPTY_PROJECT_CONTEXT;
    }
    const bundle = await fetchProject(projectId);
    setProjectContext(bundle);
    setProjects((current) => {
      const project = bundle.project;
      const filtered = current.filter((item) => item.project_id !== project.project_id);
      return [project, ...filtered].sort((left, right) => right.updated_at.localeCompare(left.updated_at));
    });
    return bundle;
  }

  async function refreshProjectChats(projectId, search = "") {
    if (!projectId || isGeneralProject(projectId)) {
      setProjectChats([]);
      return [];
    }
    try {
      const data = await fetchProjectChats(projectId, { search });
      setProjectChats(data.chats || []);
      return data.chats || [];
    } catch (refreshError) {
      setError(refreshError.message);
      return [];
    }
  }

  async function openGeneralHome({ preferredChatId = "", knownProjects = null, generalId = "" } = {}) {
    const targetGeneralId = generalId || generalProjectId;
    if (!targetGeneralId) return;
    if (streamRef.current && activeSession?.status !== "running") {
      streamRef.current.close();
      streamRef.current = null;
    }
    resetDerivedState();
    setActiveProjectId(targetGeneralId);
    setExpandedProjectId("");
    setProjectContext(EMPTY_PROJECT_CONTEXT);
    if (knownProjects) setProjects(knownProjects);
    const chats = await refreshGeneralChats(targetGeneralId, searchQuery);
    const nextChatId = preferredChatId || chats[0]?.chat_id;
    if (nextChatId) {
      await openChat(nextChatId, { skipProjectSwitch: true, knownGeneralProjectId: targetGeneralId });
      return;
    }
    setActiveSession(createBlankChat(targetGeneralId, mode));
  }

  function hydrateAgentStatuses(events) {
    const next = {};
    for (const event of events) {
      if (!event.agent) continue;
      if (event.type === "agent_start" || event.type === "agent_thinking") next[event.agent] = "thinking";
      else if (event.type === "agent_finish" || event.type === "final_answer") next[event.agent] = "done";
      else if (event.type === "error") next[event.agent] = "error";
    }
    setAgentStatuses(next);
  }

  async function openProject(projectId, preferredChatId = "", knownProjects = null, knownGeneralProjectId = "") {
    if (!projectId) return;
    if (streamRef.current && activeSession?.status !== "running") {
      streamRef.current.close();
      streamRef.current = null;
    }
    const nextGeneralProjectId = knownGeneralProjectId || generalProjectId;
    try {
      const bundle = await fetchProject(projectId);
      setActiveProjectId(projectId);
      setExpandedProjectId(projectId);
      setProjectContext(bundle);
      setProjectChats(bundle.chats || []);
      if (knownProjects) setProjects(knownProjects);
      const nextChatId = preferredChatId;
      if (nextChatId) {
        await openChat(nextChatId, { skipProjectSwitch: true, knownGeneralProjectId: nextGeneralProjectId });
      } else {
        resetDerivedState();
        setActiveSession(null);
      }
    } catch (projectError) {
      setError(projectError.message);
    }
  }

  async function openChat(chatId, { skipProjectSwitch = false, knownProjects = null, knownGeneralProjectId = "" } = {}) {
    if (!chatId) return;
    try {
      const detail = await fetchChat(chatId);
      const targetGeneralProjectId = knownGeneralProjectId || generalProjectId;
      const generalScope = detail.project_id === targetGeneralProjectId;

      if (!skipProjectSwitch) {
        if (generalScope) {
          await openGeneralHome({ preferredChatId: chatId, knownProjects, generalId: targetGeneralProjectId });
          return;
        }
        if (detail.project_id && detail.project_id !== activeProjectId) {
          await openProject(detail.project_id, chatId, knownProjects, targetGeneralProjectId);
          return;
        }
      }

      resetDerivedState();
      setActiveProjectId(detail.project_id);
      setExpandedProjectId(generalScope ? "" : detail.project_id);
      if (generalScope) {
        setProjectContext(EMPTY_PROJECT_CONTEXT);
      } else {
        refreshProjectContext(detail.project_id).catch(() => null);
        refreshProjectChats(detail.project_id).catch(() => null);
      }
      setActiveSession(detail);
      setMode(detail.mode || "meeting2");
      syncChatSummary(detail);
      hydrateAgentStatuses(detail.events || []);
      if (detail.status === "running") connectStream(detail.chat_id || detail.session_id);
      else if (streamRef.current) {
        streamRef.current.close();
        streamRef.current = null;
      }
    } catch (chatError) {
      setError(chatError.message);
    }
  }

  function connectStream(chatId) {
    if (streamRef.current) streamRef.current.close();
    const source = createSessionStream(chatId);
    streamRef.current = source;
    STREAM_EVENTS.forEach((eventName) => {
      source.addEventListener(eventName, (incoming) => {
        const payload = JSON.parse(incoming.data);
        handleStreamEvent(payload);
      });
    });
    source.onerror = () => {
      source.close();
    };
  }

  function handleStreamEvent(event) {
    const eventChatId = event.chat_id || event.session_id;
    setActiveSession((current) => {
      if (!current || (current.chat_id || current.session_id) !== eventChatId) return current;
      const nextEvents = [...(current.events || []), event];
      let nextMessages = current.messages || [];
      let nextStatus = current.status;
      let nextFinalAnswer = current.final_answer || "";

      if (event.type === "session_state") nextStatus = event.payload?.status || nextStatus;
      if (event.type === "agent_start" || event.type === "agent_thinking" || event.type === "reflection_start") {
        setAgentStatuses((status) => ({ ...status, [event.agent]: "thinking" }));
        setThinkingStreams((prev) => ({ ...prev, [event.agent]: { isLive: true, content: "" } }));
      }
      if (event.type === "agent_finish" || event.type === "reflection_complete") {
        setAgentStatuses((status) => ({ ...status, [event.agent]: event.payload?.degraded ? "error" : "done" }));
        setThinkingStreams((prev) => {
          const next = { ...prev };
          if (next[event.agent]) next[event.agent] = { ...next[event.agent], isLive: false };
          return next;
        });
      }
      if (["agent_critique", "agent_revision", "agent_decision", "agent_reflection"].includes(event.type)) {
        setAgentStatuses((status) => ({ ...status, [event.agent]: "done" }));
      }
      if (event.type === "error") {
        nextStatus = "error";
        if (event.agent) setAgentStatuses((status) => ({ ...status, [event.agent]: "error" }));
      }

      if (["agent_message", "agent_critique", "agent_revision", "agent_decision", "agent_reflection"].includes(event.type)) {
        const text = extractAgentText(event.payload);
        if (text && event.agent) {
          const msgId = `${nextMessages.length + 1}-${event.agent}-${event.type}-${event.ts}`;
          const thinkingContent = event.thinking || "";
          const latencyMs = event.latency_ms || null;
          const isMeeting = current.mode === "meeting2";
          const isDebate = current.mode === "debate";
          if (isMeeting) {
            setMeetingTranscript((prev) => {
              const isDuplicate = prev.some((item) => item.agent === event.agent && item.content === text);
              if (isDuplicate) return prev;
              return [...prev, { id: msgId, agent: event.agent, stage: event.stage || event.type.replace("agent_", ""), content: text, thinking: thinkingContent, latency_ms: latencyMs }];
            });
            setMeetingPreview(`${event.agent}: ${text.slice(0, 120)}`);
            if (thinkingContent) setThinkingStreams((prev) => ({ ...prev, [event.agent]: { isLive: false, content: thinkingContent } }));
          } else if (isDebate) {
            const debateStage = event.stage || event.type.replace("agent_", "");
            setDebateTranscript((prev) => {
              const isDuplicate = prev.some((item) => item.agent === event.agent && item.content === text);
              if (isDuplicate) return prev;
              const targetAgent = event.payload?.target_agent || "";
              const replyToMsg = targetAgent ? [...prev].reverse().find((item) => item.agent === targetAgent) : null;
              return [
                ...prev,
                {
                  id: msgId,
                  agent: event.agent,
                  stage: debateStage,
                  content: text,
                  target: targetAgent,
                  thinking: thinkingContent,
                  latency_ms: latencyMs,
                  replyToId: replyToMsg?.id || "",
                  replyToAgent: replyToMsg?.agent || "",
                  replyToContent: replyToMsg?.content || "",
                },
              ];
            });
            setDebatePreview(`${event.agent} ${debateStage}: ${text.slice(0, 100)}...`);
            if (thinkingContent) setThinkingStreams((prev) => ({ ...prev, [event.agent]: { isLive: false, content: thinkingContent } }));
          } else if (current.mode === "planning") {
            if (event.stage === "final") {
              const isDuplicate = nextMessages.some((message) => message.role === "agent" && message.agent === event.agent && message.content === text);
              if (!isDuplicate) {
                nextMessages = [
                  ...nextMessages,
                  { id: msgId, role: "agent", agent: event.agent, stage: event.stage || "", content: text, latency_ms: latencyMs, created_at: event.ts || new Date().toISOString() },
                ];
              }
            }
          } else if (current.mode === "research") {
            setResearchTranscript((prev) => {
              const isDuplicate = prev.some((item) => item.agent === event.agent && item.content === text);
              if (isDuplicate) return prev;
              return [...prev, {
                id: msgId,
                agent: event.agent,
                stage: event.stage || event.type.replace("agent_", ""),
                content: text,
                focusArea: event.payload?.focus_area || event.extra?.focus_area || "",
                confidence: event.payload?.confidence,
                thinking: thinkingContent,
                latency_ms: latencyMs,
              }];
            });
            setResearchPreview(`${event.agent}: ${text.slice(0, 120)}`);
            if (thinkingContent) setThinkingStreams((prev) => ({ ...prev, [event.agent]: { isLive: false, content: thinkingContent } }));
          } else {
            const isDuplicate = nextMessages.some((message) => message.role === "agent" && message.agent === event.agent && message.content === text);
            if (!isDuplicate) {
              nextMessages = [
                ...nextMessages,
                { id: msgId, role: "agent", agent: event.agent, stage: event.stage || "", content: text, latency_ms: latencyMs, created_at: event.ts || new Date().toISOString() },
              ];
            }
          }
        }
      }

      if (event.type === "tool_call" && event.agent) {
        const toolInfo = `🔧 Used tool: ${event.payload?.tool || "unknown"}`;
        const toolResult = event.payload?.result ? `\nResult: ${event.payload.result}` : "";
        nextMessages = [...nextMessages, { id: `${nextMessages.length + 1}-tool-${event.ts}`, role: "agent", agent: event.agent, stage: event.stage || "tool", content: toolInfo + toolResult, created_at: event.ts || new Date().toISOString() }];
      }

      if (event.type === "plan_created" && event.payload) {
        const plan = event.payload;
        setPlanData(plan);
        setPlanStatus("proposed");
        setPlanVersions((prev) => {
          const next = [...prev, { version: prev.length + 1, plan_title: plan.plan_title || "Task Plan", task_count: plan.tasks?.length || 0, source: "ai", timestamp: event.ts || new Date().toISOString() }];
          setPlanVersionIndex(next.length - 1);
          return next;
        });
      }

      if (event.type === "task_started" && event.payload) {
        setAgentStatuses((status) => ({ ...status, [event.payload?.assignee || event.agent]: "thinking" }));
        setPlanData((prev) => prev ? { ...prev, tasks: prev.tasks.map((task) => (task.id === event.payload.task_id ? { ...task, status: "running" } : task)) } : prev);
        setPlanStatus("executing");
      }

      if (event.type === "task_completed" && event.payload) {
        setAgentStatuses((status) => ({ ...status, [event.payload?.assignee || event.agent]: "done" }));
        setPlanData((prev) => {
          if (!prev) return prev;
          const updated = {
            ...prev,
            tasks: prev.tasks.map((task) => (
              task.id === event.payload.task_id
                ? { ...task, status: event.payload.status || "completed", result: { result: event.payload.result_preview || "" } }
                : task
            )),
          };
          const allDone = updated.tasks.every((task) => task.status === "completed" || task.status === "failed");
          if (allDone) updated.status = "completed";
          return updated;
        });
      }

      // Research mode events
      if (event.type === "research_brief_created" && event.payload) {
        setResearchBrief(event.payload);
        if (event.payload.focus_areas) setResearchFocusAreas(event.payload.focus_areas);
      }
      if (event.type === "research_focus_defined" && event.payload) {
        if (event.payload.focus_areas) setResearchFocusAreas(event.payload.focus_areas);
      }
      if (event.type === "research_finding_completed" && event.payload) {
        // Focus area completed — agentStatuses already handled by agent_finish
      }

      if (event.type === "final_answer") {
        nextFinalAnswer = event.payload?.final_answer || "";
        nextMessages = uniqueAssistantMessages(nextMessages, nextFinalAnswer);
        if (current.mode === "meeting2") setMeetingStatus("completed");
        if (current.mode === "debate") setDebateStatus("completed");
        if (current.mode === "research") setResearchStatus("completed");
        if (current.mode === "planning") {
          setPlanStatus("completed");
          setPlanData((prev) => (prev ? { ...prev, status: "completed" } : prev));
        }
      }

      if (event.type === "session_complete") {
        nextStatus = event.payload?.cancelled ? "cancelled" : "completed";
        setIsSending(false);
        if (sendStartRef.current) {
          setSessionElapsedMs(Date.now() - sendStartRef.current);
          sendStartRef.current = null;
        }
        fetchChat(eventChatId).then((detail) => {
          setActiveSession(detail);
          syncChatSummary(detail);
          if (isGeneralProject(detail.project_id)) {
            setProjectContext(EMPTY_PROJECT_CONTEXT);
            refreshGeneralChats(detail.project_id, searchQuery).catch(() => null);
          } else {
            refreshProjectContext(detail.project_id).catch(() => null);
            refreshProjectChats(detail.project_id).catch(() => null);
          }
        }).catch(() => null);
        if (streamRef.current) {
          streamRef.current.close();
          streamRef.current = null;
        }
      }

      const updated = { ...current, events: nextEvents, messages: nextMessages, status: nextStatus, final_answer: nextFinalAnswer, updated_at: event.ts || new Date().toISOString() };
      syncChatSummary(updated);
      return updated;
    });
  }

  async function handleSubmit(message, imageFiles) {
    setError("");
    setIsSending(true);
    sendStartRef.current = Date.now();
    setSessionElapsedMs(null);
    resetDerivedState();
    try {
      let images = [];
      if (imageFiles && imageFiles.length > 0) {
        images = await Promise.all(
          imageFiles.map((file) => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          })),
        );
      }
      const effectiveMessage = message.trim() || (images.length > 0 ? "Please analyze the uploaded images." : "");
      const response = await postChat({
        message: effectiveMessage,
        mode,
        debug,
        model: selectedModel,
        chatId: activeSession?.chat_id || activeSession?.session_id,
        projectId: activeProjectId,
        images,
      });
      const detail = await fetchChat(response.chat_id || response.session_id);
      setActiveSession(detail);
      syncChatSummary(detail);
      connectStream(response.chat_id || response.session_id);
      if (isGeneralProject(detail.project_id)) {
        setProjectContext(EMPTY_PROJECT_CONTEXT);
        refreshGeneralChats(detail.project_id, searchQuery).catch(() => null);
      } else {
        refreshProjectContext(detail.project_id).catch(() => null);
        refreshProjectChats(detail.project_id).catch(() => null);
      }
    } catch (submitError) {
      setIsSending(false);
      setError(submitError.message);
    }
  }

  function prepareBlankChat(projectId) {
    if (streamRef.current) {
      streamRef.current.close();
      streamRef.current = null;
    }
    resetDerivedState();
    setError("");
    setIsSending(false);
    setActiveSession(createBlankChat(projectId, mode));
  }

  function handleNewGeneralChat() {
    if (!generalProjectId) return;
    setActiveProjectId(generalProjectId);
    setExpandedProjectId("");
    setProjectContext(EMPTY_PROJECT_CONTEXT);
    prepareBlankChat(generalProjectId);
  }

  async function handleCreateProject({ name, description }) {
    setCreatingProject(true);
    try {
      const result = await createProject({ name: name.trim(), description: description || "" });
      setCreateProjectOpen(false);
      await loadWorkspace(result.project.project_id);
    } catch (createError) {
      setError(createError.message);
    } finally {
      setCreatingProject(false);
    }
  }

  async function handleCreateProjectChat(projectId) {
    setActiveProjectId(projectId);
    setExpandedProjectId(projectId);
    try {
      await refreshProjectContext(projectId);
      await refreshProjectChats(projectId);
      setActiveSession(null);
    } catch (projectError) {
      setError(projectError.message);
    }
  }

  async function handleSelectProject(projectId) {
    await openProject(projectId);
  }

  async function handleRenameChat() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    const title = window.prompt("Rename chat", activeSession?.title || "");
    if (!title?.trim()) return;
    try {
      const result = await updateChat(chatId, { title: title.trim() });
      setActiveSession(result.chat);
      syncChatSummary(result.chat);
      if (!isGeneralProject(result.chat.project_id)) refreshProjectContext(result.chat.project_id).catch(() => null);
    } catch (renameError) {
      setError(renameError.message);
    }
  }

  async function handleTogglePin() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    try {
      const result = await updateChat(chatId, { pinned: !activeSession?.pinned });
      setActiveSession(result.chat);
      syncChatSummary(result.chat);
      if (!isGeneralProject(result.chat.project_id)) refreshProjectContext(result.chat.project_id).catch(() => null);
    } catch (pinError) {
      setError(pinError.message);
    }
  }

  async function handleDeleteChat() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId || !window.confirm("Delete this chat?")) return;
    try {
      const currentProjectId = activeSession?.project_id || activeProjectId;
      const generalScope = isGeneralProject(currentProjectId);
      await deleteChat(chatId);
      if (generalScope) {
        const remaining = (await refreshGeneralChats(currentProjectId, searchQuery)).filter((chat) => (chat.chat_id || chat.session_id) !== chatId);
        if (remaining[0]) await openChat(remaining[0].chat_id || remaining[0].session_id, { skipProjectSwitch: true });
        else handleNewGeneralChat();
      } else {
        await refreshProjectContext(currentProjectId);
        const remaining = (await refreshProjectChats(currentProjectId)).filter((chat) => (chat.chat_id || chat.session_id) !== chatId);
        if (remaining[0]) await openChat(remaining[0].chat_id || remaining[0].session_id, { skipProjectSwitch: true });
        else await handleCreateProjectChat(currentProjectId);
      }
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  function handleDeleteProject() {
    if (!activeProjectId || isGeneralProject(activeProjectId)) return;
    setDeleteProjectOpen(true);
  }

  async function handleConfirmDeleteProject() {
    if (!activeProjectId || isGeneralProject(activeProjectId)) return;
    setDeletingProject(true);
    try {
      await deleteProject(activeProjectId);
      setProjectContext(EMPTY_PROJECT_CONTEXT);
      setProjectChats([]);
      setDeleteProjectOpen(false);
      await loadWorkspace(generalProjectId);
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeletingProject(false);
    }
  }

  async function handleDuplicateChat() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    try {
      const result = await duplicateChat(chatId);
      if (isGeneralProject(result.chat.project_id)) {
        await refreshGeneralChats(result.chat.project_id, searchQuery);
      } else {
        await refreshProjectContext(result.chat.project_id);
        await refreshProjectChats(result.chat.project_id);
      }
      await openChat(result.chat.chat_id, { skipProjectSwitch: true });
    } catch (duplicateError) {
      setError(duplicateError.message);
    }
  }

  async function handleForkChat() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    const title = window.prompt("Fork title", `${activeSession?.title || "Chat"} Fork`) || "";
    try {
      const result = await forkChat(chatId, title);
      if (isGeneralProject(result.chat.project_id)) {
        await refreshGeneralChats(result.chat.project_id, searchQuery);
      } else {
        await refreshProjectContext(result.chat.project_id);
        await refreshProjectChats(result.chat.project_id);
      }
      await openChat(result.chat.chat_id, { skipProjectSwitch: true });
    } catch (forkError) {
      setError(forkError.message);
    }
  }

  async function handleMoveChat(chatId, targetProjectId) {
    try {
      const result = await moveChat(chatId, targetProjectId);
      await refreshGeneralChats(generalProjectId, searchQuery);
      await loadProjects();
      if (!isGeneralProject(targetProjectId)) {
        await refreshProjectContext(targetProjectId);
        await refreshProjectChats(targetProjectId);
      }
      const oldProjectId = activeSession?.project_id;
      if (oldProjectId && !isGeneralProject(oldProjectId) && oldProjectId !== targetProjectId) {
        await refreshProjectContext(oldProjectId);
        await refreshProjectChats(oldProjectId);
      }
    } catch (moveError) {
      setError(moveError.message);
    }
  }

  async function handleExport(format) {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    try {
      const { blob, filename } = await downloadChatExport(chatId, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError.message);
    }
  }

  async function handleRestoreVersion(versionId) {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    try {
      const result = await restoreChatVersion(chatId, versionId);
      setActiveSession(result.chat);
      syncChatSummary(result.chat);
      if (!isGeneralProject(result.chat.project_id)) {
        refreshProjectContext(result.chat.project_id).catch(() => null);
        refreshProjectChats(result.chat.project_id).catch(() => null);
      }
    } catch (restoreError) {
      setError(restoreError.message);
    }
  }



  async function handleSaveProjectMemory(value) {
    await saveProjectMemory({ projectId: activeProjectId, key: "project_context", value });
    await refreshProjectContext(activeProjectId);
  }

  async function handleSaveAgentMemory(agentName, memoryContent) {
    await saveAgentMemory({ projectId: activeProjectId, agentName, memoryContent });
    await refreshProjectContext(activeProjectId);
  }

  async function handleUploadFiles(files) {
    try {
      const currentFiles = projectContext.files || [];
      if (currentFiles.length + files.length > 10) {
        setError("Project file limit is 10 files.");
        return;
      }
      for (const file of files) {
        const contentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        await uploadProjectFile({
          projectId: activeProjectId,
          chatId: activeSession?.chat_id || activeSession?.session_id || undefined,
          name: file.name,
          contentBase64,
          mimeType: file.type,
          metadata: {},
        });
      }
      await refreshProjectContext(activeProjectId);
    } catch (uploadError) {
      setError(uploadError.message);
    }
  }

  function handleRunPlan() {
    setPlanStatus("executing");
  }

  function handleEditPlan() {
    setPlanStatus("editing");
  }

  function handleSavePlanEdit(updatedPlan) {
    setPlanData(updatedPlan);
    setPlanStatus("proposed");
    setPlanVersions((prev) => {
      const next = [...prev, { version: prev.length + 1, plan_title: updatedPlan.plan_title || "Task Plan", task_count: updatedPlan.tasks?.length || 0, source: "user", timestamp: new Date().toISOString() }];
      setPlanVersionIndex(next.length - 1);
      return next;
    });
  }

  function handleCancelPlanEdit() {
    setPlanStatus("proposed");
  }

  function handleRestorePlanVersion(index) {
    setPlanVersionIndex(index);
  }

  async function handleStop() {
    const chatId = activeSession?.chat_id || activeSession?.session_id;
    if (!chatId) return;
    try {
      await postStop(chatId);
    } catch {
      return null;
    }
    if (streamRef.current) {
      streamRef.current.close();
      streamRef.current = null;
    }
    setIsSending(false);
    setAgentStatuses((prev) => {
      const next = {};
      for (const [name] of Object.entries(prev)) next[name] = "done";
      return next;
    });
  }

  const thinkingAgentNames = Object.entries(agentStatuses).filter(([, status]) => status === "thinking").map(([name]) => name);
  const showProjectContext = Boolean(activeProjectId) && !isGeneralProject(activeSession?.project_id || activeProjectId);
  const showProjectDetail = Boolean(activeProjectId) && !isGeneralProject(activeProjectId) && !(activeSession?.chat_id || activeSession?.session_id);
  const currentLanguage = typeof window !== "undefined" ? localStorage.getItem("lang") || "id" : "id";

  function AppHeader({ session }) {
    const { language } = useLayout();
    const t = useT(language);
    const title = session?.title || t("newSessionTitle");
    const subtitle = isGeneralProject(session?.project_id || activeProjectId)
      ? "All Chats"
      : "Project";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold text-ink dark:text-white">{title}</h1>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>
        </div>
      </div>
    );
  }

  if (backendDown) {
    const savedLang = typeof window !== "undefined" ? localStorage.getItem("lang") || "id" : "id";
    const savedDark = typeof window !== "undefined" ? localStorage.getItem("theme") === "dark" : false;
    if (savedDark) document.documentElement.classList.add("dark");
    return <BackendOffline language={savedLang} onRetry={handleRetry} retrying={retrying} />;
  }

  return (
    <>
    <ChatLayout
      sidebar={
        <SidebarSessions
          projects={projects}
          activeProjectId={isGeneralProject(activeProjectId) ? "" : activeProjectId}
          generalChats={generalChats}
          activeSessionId={activeSession?.chat_id || activeSession?.session_id}
          onSelectProject={handleSelectProject}
          onCreateProject={() => setCreateProjectOpen(true)}
          onSelectChat={(chatId) => openChat(chatId, { skipProjectSwitch: true })}
          onNewGeneralChat={handleNewGeneralChat}
          onMoveChat={handleMoveChat}
          onDeleteChat={handleDeleteChat}
          generalProjectId={generalProjectId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      }
      header={<AppHeader session={activeSession} />}
      messages={showProjectDetail ? (
        <ProjectDetailView
          project={projectContext.project}
          chats={projectChats}
          activeSessionId={activeSession?.chat_id || activeSession?.session_id}
          onOpenChat={(chatId) => openChat(chatId, { skipProjectSwitch: true })}
          error={error}
          language={currentLanguage}
          composer={<MessageInput onSubmit={handleSubmit} disabled={isSending} onStop={handleStop} mode={mode} onModeChange={setMode} debug={debug} onDebugChange={setDebug} maxWidthClassName="max-w-full" availableModels={availableModels} selectedModel={selectedModel} onModelChange={setSelectedModel} modelsLoading={modelsLoading} sending={isSending} />}
        />
      ) : (
        <ChatMessages
          messages={activeSession?.messages || []}
          thinkingAgents={thinkingAgentNames}
          meetingTranscript={meetingTranscript}
          meetingStatus={meetingStatus}
          meetingPreview={meetingPreview}
          isMeetingMode={mode === "meeting2"}
          debateTranscript={debateTranscript}
          debateStatus={debateStatus}
          debatePreview={debatePreview}
          isDebateMode={mode === "debate"}
          agentStatuses={agentStatuses}
          thinkingStreams={thinkingStreams}
          isPlanningMode={mode === "planning"}
          planData={planData}
          planStatus={planStatus}
          planVersions={planVersions}
          planVersionIndex={planVersionIndex}
          onRunPlan={handleRunPlan}
          onEditPlan={handleEditPlan}
          onSavePlanEdit={handleSavePlanEdit}
          onCancelPlanEdit={handleCancelPlanEdit}
          onStopPlan={handleStop}
          onRestorePlanVersion={handleRestorePlanVersion}
          isSending={isSending}
          sessionElapsedMs={sessionElapsedMs}
          isResearchMode={mode === "research"}
          researchTranscript={researchTranscript}
          researchStatus={researchStatus}
          researchPreview={researchPreview}
          researchBrief={researchBrief}
          researchFocusAreas={researchFocusAreas}
        />
      )}
      input={showProjectDetail ? null : (
        <div>
          {error ? <div className="px-6 pt-4 text-sm font-medium text-rose-700 dark:text-rose-400">{error}</div> : null}
          <MessageInput onSubmit={handleSubmit} disabled={isSending} onStop={handleStop} mode={mode} onModeChange={setMode} debug={debug} onDebugChange={setDebug} availableModels={availableModels} selectedModel={selectedModel} onModelChange={setSelectedModel} modelsLoading={modelsLoading} sending={isSending} />
        </div>
      )}
      contextPanel={showProjectContext ? (
        <ProjectContextSidebar
          project={projectContext.project}
          projectMemoryText={(projectContext.project_memory || []).find((entry) => entry.key === "project_context")?.value || (projectContext.project_memory || [])[0]?.value || ""}
          agentMemory={projectContext.agent_memory || []}
          files={projectContext.files || []}
          tags={projectContext.tags || []}
          versions={activeSession?.versions || []}
          onSaveProjectMemory={handleSaveProjectMemory}
          onSaveAgentMemory={handleSaveAgentMemory}
          onUploadFiles={handleUploadFiles}
          onRestoreVersion={handleRestoreVersion}
          onDeleteProject={handleDeleteProject}
          language={currentLanguage}
        />
      ) : null}
    />
    <CreateProjectModal
      open={createProjectOpen}
      onClose={() => setCreateProjectOpen(false)}
      onSubmit={handleCreateProject}
      language={currentLanguage}
      saving={creatingProject}
    />
    <DeleteProjectModal
      open={deleteProjectOpen}
      onClose={() => setDeleteProjectOpen(false)}
      onConfirm={handleConfirmDeleteProject}
      projectName={projectContext.project?.name || ""}
      loading={deletingProject}
      language={currentLanguage}
    />
    </>
  );
}