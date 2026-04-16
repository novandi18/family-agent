import { API_BASE } from "./constants";

async function fetchJson(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(data?.error || `HTTP ${response.status}`);
  }
  return data;
}

export function fetchSessions() {
  return fetchJson("/sessions");
}

export function fetchSession(sessionId) {
  return fetchJson(`/sessions/${sessionId}`);
}

export function fetchProjects() {
  return fetchJson("/projects");
}

export function fetchProject(projectId) {
  return fetchJson(`/projects/${projectId}`);
}

export function fetchProjectChats(projectId, { search = "", tag = "" } = {}) {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (tag) params.set("tag", tag);
  const query = params.toString();
  return fetchJson(`/projects/${projectId}/chats${query ? `?${query}` : ""}`);
}

export function fetchProjectContext(projectId) {
  return fetchJson(`/projects/${projectId}/context`);
}

export function createProject({ name, description }) {
  return fetchJson("/projects", {
    method: "POST",
    body: JSON.stringify({ name, description }),
  });
}

export function deleteProject(projectId) {
  return fetchJson(`/projects/${projectId}`, {
    method: "DELETE",
  });
}

export function updateProject(projectId, payload) {
  return fetchJson(`/projects/${projectId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function createChat({ projectId, title, mode, tags = [] }) {
  return fetchJson(`/projects/${projectId}/chats`, {
    method: "POST",
    body: JSON.stringify({ title, mode, tags }),
  });
}

export function fetchChat(chatId) {
  return fetchJson(`/chats/${chatId}`);
}

export function updateChat(chatId, payload) {
  return fetchJson(`/chats/${chatId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteChat(chatId) {
  return fetchJson(`/chats/${chatId}`, {
    method: "DELETE",
  });
}

export function moveChat(chatId, projectId) {
  return fetchJson(`/chats/${chatId}/move`, {
    method: "POST",
    body: JSON.stringify({ project_id: projectId }),
  });
}

export function duplicateChat(chatId) {
  return fetchJson(`/chats/${chatId}/duplicate`, {
    method: "POST",
  });
}

export function forkChat(chatId, title = "") {
  return fetchJson(`/chats/${chatId}/fork`, {
    method: "POST",
    body: JSON.stringify({ title }),
  });
}

export function restoreChatVersion(chatId, versionId) {
  return fetchJson(`/chats/${chatId}/restore`, {
    method: "POST",
    body: JSON.stringify({ version_id: versionId }),
  });
}

export async function downloadChatExport(chatId, format) {
  const response = await fetch(`${API_BASE}/chats/${chatId}/export?format=${encodeURIComponent(format)}`);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  const filenameMatch = disposition.match(/filename="([^"]+)"/);
  return {
    blob,
    filename: filenameMatch?.[1] || `chat.${format === "markdown" ? "md" : format}`,
  };
}

export function saveProjectMemory({ projectId, key, value }) {
  return fetchJson(`/projects/${projectId}/memory/project`, {
    method: "POST",
    body: JSON.stringify({ key, value }),
  });
}

export function saveAgentMemory({ projectId, agentName, memoryContent }) {
  return fetchJson(`/projects/${projectId}/memory/agent`, {
    method: "POST",
    body: JSON.stringify({ agent_name: agentName, memory_content: memoryContent }),
  });
}

export function uploadProjectFile({ projectId, chatId, name, contentBase64, mimeType, metadata }) {
  return fetchJson(`/projects/${projectId}/files`, {
    method: "POST",
    body: JSON.stringify({
      chat_id: chatId,
      name,
      content_base64: contentBase64,
      mime_type: mimeType,
      metadata,
    }),
  });
}

export function searchProject(projectId, query) {
  return fetchJson(`/search?project_id=${encodeURIComponent(projectId)}&q=${encodeURIComponent(query)}`);
}

export function fetchMemory() {
  return fetchJson("/memory");
}

export function postChat({ message, mode, debug, sessionId, chatId, projectId, images, model }) {
  return fetchJson("/chat", {
    method: "POST",
    body: JSON.stringify({
      message,
      mode,
      debug,
      model: model || undefined,
      session_id: sessionId || chatId || undefined,
      chat_id: chatId || undefined,
      project_id: projectId || undefined,
      images: images || [],
    }),
  });
}

export function createSessionStream(sessionId) {
  return new EventSource(`${API_BASE}/events/${sessionId}`);
}

export function fetchModels() {
  return fetchJson("/models");
}

export function postSettings({ model }) {
  return fetchJson("/settings", {
    method: "POST",
    body: JSON.stringify({ model }),
  });
}

export function postStop(sessionId) {
  return fetchJson("/stop", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}