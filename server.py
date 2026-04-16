#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

from family_agents import AppConfig, FamilyAgentSystem, utc_now_iso
from tools import ToolRegistry
from vector_memory import CHAT_COLLECTION, VectorMemory
from workspace_store import WorkspaceStore


MAX_IMAGES = 5
MAX_IMAGE_SIZE = 10 * 1024 * 1024
MAX_UPLOAD_SIZE = 25 * 1024 * 1024


def compact_text(value: str, limit: int = 180) -> str:
    text = " ".join(str(value or "").split())
    return text[:limit] + ("..." if len(text) > limit else "")


def summarize_messages(messages: List[Dict[str, Any]], keep_recent: int = 20) -> str:
    if len(messages) <= keep_recent:
      return ""
    older = messages[:-keep_recent]
    lines = []
    for message in older[-20:]:
        speaker = message.get("agent") or message.get("role", "message")
        lines.append(f"- {speaker}: {compact_text(message.get('content', ''), 180)}")
    return "Earlier conversation summary:\n" + "\n".join(lines)


def validate_images(images_raw: list) -> Tuple[bool, str, List[str]]:
    if not isinstance(images_raw, list):
        return False, "images must be an array", []
    if len(images_raw) > MAX_IMAGES:
        return False, f"max {MAX_IMAGES} images allowed", []
    clean: List[str] = []
    for index, image in enumerate(images_raw):
        if not isinstance(image, str) or not image.strip():
            return False, f"image[{index}] is not a valid base64 string", []
        b64 = image.split(",", 1)[-1] if "," in image else image
        try:
            decoded = base64.b64decode(b64, validate=True)
        except Exception:
            return False, f"image[{index}] is not valid base64", []
        if len(decoded) > MAX_IMAGE_SIZE:
            return False, f"image[{index}] exceeds 10 MB", []
        clean.append(b64)
    return True, "", clean


def render_chat_markdown(project: Dict[str, Any], chat: Dict[str, Any]) -> str:
    lines = [f"# {chat['title']}", "", f"Project: {project['name']}", f"Mode: {chat['mode']}"]
    if chat.get("tags"):
        lines.append(f"Tags: {' '.join(f'#{tag}' for tag in chat['tags'])}")
    if chat.get("summary"):
        lines.extend(["", "## Summary", "", chat["summary"]])
    lines.extend(["", "## Messages", ""])
    for message in chat.get("messages", []):
        speaker = message.get("agent") or message.get("role", "message")
        lines.append(f"### {speaker}")
        lines.append("")
        lines.append(message.get("content", ""))
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def render_chat_pdf(project: Dict[str, Any], chat: Dict[str, Any]) -> bytes:
    from io import BytesIO

    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas

    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter
    x = 40
    y = height - 50

    def draw_line(text: str, font: str = "Helvetica", size: int = 10, spacing: int = 14) -> None:
        nonlocal y
        if y < 60:
            pdf.showPage()
            y = height - 50
        pdf.setFont(font, size)
        pdf.drawString(x, y, text[:110])
        y -= spacing

    draw_line(chat["title"], "Helvetica-Bold", 16, 22)
    draw_line(f"Project: {project['name']}")
    draw_line(f"Mode: {chat['mode']}")
    if chat.get("tags"):
        draw_line("Tags: " + ", ".join(chat["tags"]))
    if chat.get("summary"):
        draw_line("")
        draw_line("Summary", "Helvetica-Bold", 12, 18)
        for line in chat["summary"].splitlines():
            draw_line(line)
    draw_line("")
    draw_line("Messages", "Helvetica-Bold", 12, 18)
    for message in chat.get("messages", []):
        speaker = message.get("agent") or message.get("role", "message")
        draw_line(f"{speaker}", "Helvetica-Bold", 11, 16)
        for paragraph in message.get("content", "").splitlines() or [""]:
            chunk = paragraph
            while chunk:
                draw_line(chunk[:110])
                chunk = chunk[110:]
        draw_line("")

    pdf.save()
    return buffer.getvalue()


@dataclass
class SessionRecord:
    session_id: str
    chat_id: str
    project_id: str
    title: str
    mode: str
    model: str
    debug: bool
    status: str
    created_at: str
    updated_at: str
    log_path: str
    messages: List[Dict[str, Any]] = field(default_factory=list)
    events: List[Dict[str, Any]] = field(default_factory=list)
    final_answer: str = ""
    error: Optional[str] = None
    turn_count: int = 0
    event_counter: int = 0
    last_response: Dict[str, Any] = field(default_factory=dict)


class ServerRuntime:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.store = WorkspaceStore()
        self.vector_memory = VectorMemory(
            chat_endpoint=config.endpoint,
            model=config.model,
            timeout=min(config.timeout, 30.0),
        )
        self.tool_registry = ToolRegistry(vector_memory=self.vector_memory)
        self.system = FamilyAgentSystem(
            config,
            vector_memory=self.vector_memory,
            tool_registry=self.tool_registry,
        )
        self.sessions: Dict[str, SessionRecord] = {}
        self.lock = threading.Lock()

    def _build_title(self, message: str) -> str:
        compact = " ".join(message.split())
        return compact[:48] + ("..." if len(compact) > 48 else "")

    def _append_event(self, chat_id: str, event: Dict[str, Any]) -> None:
        with self.lock:
            record = self.sessions.get(chat_id)
            if not record:
                return
            record.event_counter += 1
            normalized = dict(event)
            normalized.setdefault("session_id", chat_id)
            normalized.setdefault("chat_id", chat_id)
            normalized.setdefault("project_id", record.project_id)
            normalized.setdefault("mode", record.mode)
            normalized.setdefault("ts", utc_now_iso())
            normalized["id"] = record.event_counter
            record.events.append(normalized)
            record.updated_at = normalized["ts"]

    def _upsert_session_record(self, chat: Dict[str, Any], debug: bool, log_path: str) -> SessionRecord:
        with self.lock:
            record = self.sessions.get(chat["chat_id"])
            if record is None:
                record = SessionRecord(
                    session_id=chat["chat_id"],
                    chat_id=chat["chat_id"],
                    project_id=chat["project_id"],
                    title=chat["title"],
                    mode=chat["mode"],
                    model=self.config.model,
                    debug=debug,
                    status=chat["status"],
                    created_at=chat["created_at"],
                    updated_at=chat["updated_at"],
                    log_path=log_path,
                    messages=list(chat.get("messages", [])),
                    final_answer="",
                )
                self.sessions[chat["chat_id"]] = record
            else:
                record.project_id = chat["project_id"]
                record.title = chat["title"]
                record.mode = chat["mode"]
                record.model = getattr(record, "model", self.config.model)
                record.debug = debug
                record.status = chat["status"]
                record.updated_at = chat["updated_at"]
                record.log_path = log_path
                record.messages = list(chat.get("messages", []))
            return record

    def _chat_detail(self, chat_id: str) -> Optional[Dict[str, Any]]:
        chat = self.store.get_chat(chat_id)
        if not chat:
            return None
        with self.lock:
            record = self.sessions.get(chat_id)
        detail = dict(chat)
        detail["events"] = list(record.events) if record else []
        detail["status"] = record.status if record else chat["status"]
        detail["final_answer"] = record.final_answer if record and record.final_answer else ""
        detail["model"] = record.model if record else self.config.model
        detail["error"] = record.error if record else None
        detail["log_path"] = record.log_path if record else ""
        detail["turn_count"] = record.turn_count if record else max(0, len(chat.get("messages", [])) // 2)
        return detail

    def get_project_bundle(self, project_id: str) -> Optional[Dict[str, Any]]:
        project = self.store.get_project(project_id)
        if not project:
            return None
        return {
            "project": project,
            "chats": self.store.list_chats(project_id),
            "tags": self.store.list_project_tags(project_id),
            "project_memory": self.store.get_project_memory(project_id),
            "agent_memory": self.store.get_agent_memories(project_id),
            "files": self.store.list_files(project_id),
        }

    def list_projects(self) -> Dict[str, Any]:
        projects = self.store.list_projects()
        general_project_id = self.store.get_general_project_id()
        return {
            "projects": projects,
            "general_project_id": general_project_id,
            "default_project_id": general_project_id,
        }

    def list_sessions(self) -> List[Dict[str, Any]]:
        items = self.store.list_all_chats()
        items.sort(key=lambda item: item["updated_at"], reverse=True)
        return items

    def get_session(self, chat_id: str) -> Optional[Dict[str, Any]]:
        return self._chat_detail(chat_id)

    def delete_project(self, project_id: str) -> Tuple[bool, str]:
        if self.store.is_general_project(project_id):
            return False, "general project cannot be deleted"
        deleted = self.store.delete_project(project_id)
        if not deleted:
            return False, "project not found"
        self.vector_memory.delete_project_entries(project_id)
        with self.lock:
            stale_ids = [chat_id for chat_id, record in self.sessions.items() if record.project_id == project_id]
            for chat_id in stale_ids:
                self.sessions.pop(chat_id, None)
        return True, ""

    def get_events_after(self, chat_id: str, event_id: int) -> Tuple[Optional[str], List[Dict[str, Any]]]:
        with self.lock:
            record = self.sessions.get(chat_id)
            if not record:
                chat = self.store.get_chat(chat_id)
                if not chat:
                    return None, []
                return chat["status"], []
            pending = [event for event in record.events if int(event.get("id", 0)) > event_id]
            return record.status, pending

    def reset(self, session_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if session_id:
                removed = self.sessions.pop(session_id, None)
                if removed:
                    self.store.update_chat(session_id, status="idle")
                return {"ok": True, "reset": bool(removed), "session_id": session_id}
            for chat_id in list(self.sessions.keys()):
                self.store.update_chat(chat_id, status="idle")
            self.sessions.clear()
        return {"ok": True, "reset": True, "session_id": None}

    def cancel_session(self, chat_id: str) -> Dict[str, Any]:
        with self.lock:
            record = self.sessions.get(chat_id)
            if not record:
                return {"ok": False, "error": "session not found"}
            if record.status != "running":
                return {"ok": False, "error": "session is not running"}
            record.status = "cancelled"
            record.updated_at = utc_now_iso()
        self.store.update_chat(chat_id, status="cancelled")
        self._append_event(
            chat_id,
            {
                "type": "session_complete",
                "payload": {"final_answer": "", "cancelled": True},
            },
        )
        return {"ok": True, "session_id": chat_id, "status": "cancelled"}

    def _build_context_bundle_from_messages(
        self,
        project_id: str,
        user_message: str,
        messages: List[Dict[str, Any]],
        memory_summary: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        retrieved_embeddings: List[Dict[str, Any]] = []
        try:
            retrieved_embeddings = self.vector_memory.search_all(
                user_message,
                top_k=6,
                filters={"project_id": project_id},
            )
        except Exception:
            retrieved_embeddings = []

        merged_summary = dict(memory_summary or {})
        constraints = list(merged_summary.get("important_constraints", []))
        decisions = list(merged_summary.get("recent_decisions", []))
        for key, value in self.store.get_project_memory_map(project_id).items():
            constraints.append(f"{key}: {compact_text(value, 240)}")
        for agent_name, content in self.store.get_agent_memory_map(project_id).items():
            decisions.append(f"{agent_name}: {compact_text(content, 240)}")
        merged_summary["important_constraints"] = constraints[:10]
        merged_summary["recent_decisions"] = decisions[:10]

        return {
            "project_memory": self.store.get_project_memory_map(project_id),
            "agent_memory": self.store.get_agent_memory_map(project_id),
            "recent_messages": [
                {
                    "role": item["role"],
                    "agent": item.get("agent"),
                    "stage": item.get("stage"),
                    "content": item["content"],
                    "created_at": item["created_at"],
                }
                for item in messages[-20:]
            ],
            "conversation_summary": summarize_messages(messages),
            "retrieved_embeddings": retrieved_embeddings,
            "memory_summary": merged_summary,
        }

    def start_chat(
        self,
        message: str,
        mode: str,
        debug: bool,
        project_id: Optional[str] = None,
        chat_id: Optional[str] = None,
        images: Optional[List[str]] = None,
        model: Optional[str] = None,
    ) -> Dict[str, Any]:
        project_id = project_id or self.store.get_default_project_id()
        model_name = (model or self.config.model).strip()
        existing_chat = self.store.get_chat(chat_id) if chat_id else None
        if not existing_chat:
            existing_chat = self.store.create_chat(project_id, self._build_title(message), mode)
            chat_id = existing_chat["chat_id"]
        else:
            chat_id = existing_chat["chat_id"]

        with self.lock:
            record = self.sessions.get(chat_id)
            if record and record.status == "running":
                raise RuntimeError("session is already processing a message")

        memory_summary = self.system.get_memory_summary()
        context_bundle = self.store.build_context_bundle(
            project_id,
            chat_id,
            message,
            vector_memory=self.vector_memory,
            memory_summary=memory_summary,
        )

        state = self.system.start_session(mode=mode, debug=debug, model=model_name)
        state.session_id = chat_id
        state.project_id = project_id
        state.chat_id = chat_id
        state.context_data = context_bundle

        self.store.update_chat(chat_id, mode=mode, status="running")
        user_message = self.store.add_message(chat_id, "user", message)
        try:
            self.vector_memory.store_chat_message(project_id, chat_id, user_message["id"], "user", message)
        except Exception:
            pass

        chat = self.store.get_chat(chat_id) or existing_chat
        record = self._upsert_session_record(chat, debug, state.log_path)
        record.status = "running"
        record.model = model_name
        record.messages = list(chat.get("messages", []))
        record.error = None
        record.final_answer = ""

        self._append_event(
            chat_id,
            {
                "type": "session_state",
                "payload": {"status": "running", "title": record.title},
            },
        )

        worker = threading.Thread(
            target=self._run_chat,
            args=(chat_id, state, message, images or []),
            daemon=True,
        )
        worker.start()

        return {
            "ok": True,
            "session_id": chat_id,
            "chat_id": chat_id,
            "project_id": project_id,
            "mode": mode,
            "model": model_name,
            "status": "running",
            "title": record.title,
            "events": [],
            "final_answer": "",
            "events_url": f"/events/{chat_id}",
            "session_url": f"/sessions/{chat_id}",
            "chat_url": f"/chats/{chat_id}",
        }

    def _run_chat(self, chat_id: str, session_state, message: str, images: List[str], version_reason: str = "assistant_turn") -> None:
        def event_callback(event: Dict[str, Any]) -> None:
            self._append_event(chat_id, event)

        try:
            response = self.system.process_message(
                message,
                session_state,
                event_callback=event_callback,
                images=images,
            )
            final_answer = response.get("final_answer", "")
            if final_answer:
                metadata = {"model": session_state.model}
                assistant_message = self.store.add_message(
                    chat_id,
                    "assistant",
                    final_answer,
                    metadata=metadata,
                )
                try:
                    self.vector_memory.store_chat_message(
                        session_state.project_id,
                        chat_id,
                        assistant_message["id"],
                        "assistant",
                        final_answer,
                    )
                except Exception:
                    pass
            summary = self.store.rebuild_chat_summary(chat_id)
            self.store.update_chat(chat_id, status="completed")
            self.store.create_chat_version(chat_id, version_reason)
            with self.lock:
                record = self.sessions.get(chat_id)
                if not record:
                    return
                chat = self.store.get_chat(chat_id)
                record.status = "completed"
                record.updated_at = utc_now_iso()
                record.final_answer = final_answer
                record.last_response = response
                record.turn_count += 1
                if chat:
                    record.messages = list(chat.get("messages", []))
                    record.title = chat["title"]
            self._append_event(
                chat_id,
                {
                    "type": "session_complete",
                    "payload": {"final_answer": final_answer, "summary": summary},
                },
            )
        except Exception as exc:
            self.store.update_chat(chat_id, status="error")
            with self.lock:
                record = self.sessions.get(chat_id)
                if record:
                    record.status = "error"
                    record.error = str(exc)
                    record.updated_at = utc_now_iso()
            self._append_event(
                chat_id,
                {
                    "type": "error",
                    "payload": {"message": str(exc)},
                },
            )


def build_server_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Family Agents HTTP API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--mode", choices=["normal", "meeting2", "debate", "planning", "research"], default="normal")
    parser.add_argument("--model", default="qwen3.5:4b")
    parser.add_argument("--endpoint", default="http://localhost:11434/api/chat")
    parser.add_argument("--parallel-round1", action="store_true")
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--keep-alive", default="10m")
    parser.add_argument("--ctx", type=int, default=8192)
    parser.add_argument("--temperature", type=float, default=0.4)
    parser.add_argument("--max-shared-notes", type=int, default=4)
    parser.add_argument("--timeout", type=float, default=300.0)
    parser.add_argument("--debate-timeout", type=float, default=120.0)
    return parser


def make_handler(runtime: ServerRuntime):
    class Handler(BaseHTTPRequestHandler):
        server_version = "FamilyAgentsHTTP/3.0"

        def handle(self) -> None:
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                return

        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send_json(self, status: int, payload: Dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
            self.end_headers()
            self.wfile.write(body)

        def _send_bytes(self, status: int, payload: bytes, content_type: str, download_name: str = "") -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Access-Control-Allow-Origin", "*")
            if download_name:
                self.send_header("Content-Disposition", f'attachment; filename="{download_name}"')
            self.end_headers()
            self.wfile.write(payload)

        def _read_json(self) -> Optional[Dict[str, Any]]:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0:
                return None
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except json.JSONDecodeError:
                return None
            return parsed if isinstance(parsed, dict) else None

        def _send_sse_headers(self) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

        def _write_sse(self, event_name: str, payload: Dict[str, Any], event_id: int) -> None:
            body = json.dumps(payload, ensure_ascii=False)
            self.wfile.write(f"id: {event_id}\n".encode("utf-8"))
            self.wfile.write(f"event: {event_name}\n".encode("utf-8"))
            for line in body.splitlines() or [body]:
                self.wfile.write(f"data: {line}\n".encode("utf-8"))
            self.wfile.write(b"\n")
            self.wfile.flush()

        def do_OPTIONS(self) -> None:
            self._send_json(200, {"ok": True})

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)
            parts = [part for part in path.split("/") if part]

            if path == "/health":
                self._send_json(200, {"ok": True, "service": "family_agents", "model": runtime.config.model})
                return

            if path == "/projects":
                self._send_json(200, runtime.list_projects())
                return

            if path == "/sessions":
                self._send_json(200, {"sessions": runtime.list_sessions()})
                return

            if path == "/memory":
                self._send_json(200, {"memory_summary": runtime.system.get_memory_summary()})
                return

            if path == "/memory/entries":
                limit = int(qs.get("limit", ["20"])[0])
                category = qs.get("category", [None])[0]
                self._send_json(
                    200,
                    {
                        "entries": runtime.vector_memory.list_entries(limit=limit, category=category, collection_name=CHAT_COLLECTION),
                        "total": runtime.vector_memory.count(),
                    },
                )
                return

            if path == "/memory/stats":
                self._send_json(200, {"total_entries": runtime.vector_memory.count(), "tools_available": runtime.tool_registry.available_names()})
                return

            if path == "/tools":
                self._send_json(200, {"tools": runtime.tool_registry.available_names(), "definitions": runtime.tool_registry.get_definitions()})
                return

            if path == "/models":
                try:
                    import urllib.request as _req

                    ollama_base = runtime.config.endpoint.rsplit("/api/", 1)[0]
                    with _req.urlopen(f"{ollama_base}/api/tags", timeout=10) as resp:
                        data = json.loads(resp.read().decode("utf-8", errors="replace"))
                    models = [
                        {"name": item.get("name", ""), "size": item.get("size", 0), "modified_at": item.get("modified_at", "")}
                        for item in data.get("models", [])
                    ]
                    self._send_json(200, {"models": models, "current": runtime.config.model})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/search":
                query = qs.get("q", [""])[0].strip()
                project_id = qs.get("project_id", [runtime.store.get_default_project_id()])[0]
                if not query:
                    self._send_json(400, {"ok": False, "error": "q is required"})
                    return
                self._send_json(200, {"ok": True, **runtime.store.get_search_results(project_id, query)})
                return

            if len(parts) == 2 and parts[0] in {"sessions", "chats"}:
                chat = runtime.get_session(parts[1])
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                self._send_json(200, chat)
                return

            if len(parts) == 2 and parts[0] == "events":
                chat_id = parts[1]
                detail = runtime.get_session(chat_id)
                if not detail:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                self._send_sse_headers()
                last_event_id = int(self.headers.get("Last-Event-ID", "0") or "0")
                last_ping = time.monotonic()
                try:
                    while True:
                        status, events = runtime.get_events_after(chat_id, last_event_id)
                        if status is None:
                            break
                        if events:
                            for event in events:
                                event_id = int(event.get("id", 0))
                                self._write_sse(str(event.get("type", "message")), event, event_id)
                                last_event_id = event_id
                            last_ping = time.monotonic()
                        elif time.monotonic() - last_ping >= 10:
                            self.wfile.write(b": ping\n\n")
                            self.wfile.flush()
                            last_ping = time.monotonic()
                        if status in {"completed", "error", "cancelled"}:
                            next_status, future_events = runtime.get_events_after(chat_id, last_event_id)
                            if next_status in {"completed", "error", "cancelled"} and not future_events:
                                break
                        time.sleep(0.25)
                except (BrokenPipeError, ConnectionResetError):
                    return
                return

            if len(parts) == 2 and parts[0] == "projects":
                bundle = runtime.get_project_bundle(parts[1])
                if not bundle:
                    self._send_json(404, {"ok": False, "error": "project not found"})
                    return
                self._send_json(200, bundle)
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "chats":
                search = qs.get("search", [""])[0]
                tag = qs.get("tag", [""])[0]
                self._send_json(200, {"chats": runtime.store.list_chats(parts[1], search=search, tag=tag)})
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "tags":
                self._send_json(200, {"tags": runtime.store.list_project_tags(parts[1])})
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "context":
                bundle = runtime.get_project_bundle(parts[1])
                if not bundle:
                    self._send_json(404, {"ok": False, "error": "project not found"})
                    return
                self._send_json(
                    200,
                    {
                        "project_memory": bundle["project_memory"],
                        "agent_memory": bundle["agent_memory"],
                        "files": bundle["files"],
                        "tags": bundle["tags"],
                    },
                )
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "files":
                self._send_json(200, {"files": runtime.store.list_files(parts[1])})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "versions":
                self._send_json(200, {"versions": runtime.store.list_chat_versions(parts[1])})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "export":
                chat = runtime.store.get_chat(parts[1])
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                project = runtime.store.get_project(chat["project_id"]) or {"name": "All Chats"}
                export_format = qs.get("format", ["markdown"])[0]
                if export_format == "json":
                    payload = json.dumps({"project": project, "chat": chat}, ensure_ascii=False, indent=2).encode("utf-8")
                    self._send_bytes(200, payload, "application/json; charset=utf-8", f"{chat['title']}.json")
                    return
                if export_format == "pdf":
                    payload = render_chat_pdf(project, chat)
                    self._send_bytes(200, payload, "application/pdf", f"{chat['title']}.pdf")
                    return
                payload = render_chat_markdown(project, chat).encode("utf-8")
                self._send_bytes(200, payload, "text/markdown; charset=utf-8", f"{chat['title']}.md")
                return

            if len(parts) == 2 and parts[0] == "files":
                file_entry = runtime.store.get_file(parts[1])
                if not file_entry:
                    self._send_json(404, {"ok": False, "error": "file not found"})
                    return
                file_path = Path(file_entry["stored_path"])
                if not file_path.exists():
                    self._send_json(404, {"ok": False, "error": "stored file missing"})
                    return
                self._send_bytes(200, file_path.read_bytes(), file_entry["mime_type"], file_entry["original_name"])
                return

            self._send_json(404, {"ok": False, "error": "not found"})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            parts = [part for part in path.split("/") if part]
            payload = self._read_json()

            if path == "/chat":
                if not payload or not isinstance(payload.get("message"), str) or not payload["message"].strip():
                    self._send_json(400, {"ok": False, "error": "message is required"})
                    return
                mode = payload.get("mode") if payload.get("mode") in {"normal", "meeting2", "debate", "planning", "research"} else runtime.config.mode
                debug = bool(payload.get("debug", False))
                model = payload.get("model") if isinstance(payload.get("model"), str) and payload.get("model").strip() else None
                project_id = payload.get("project_id") if isinstance(payload.get("project_id"), str) else runtime.store.get_default_project_id()
                chat_id = payload.get("chat_id") or payload.get("session_id")
                images: List[str] = []
                if payload.get("images"):
                    ok, err_msg, images = validate_images(payload.get("images"))
                    if not ok:
                        self._send_json(400, {"ok": False, "error": err_msg})
                        return
                try:
                    response = runtime.start_chat(payload["message"], mode=mode, debug=debug, project_id=project_id, chat_id=chat_id, images=images, model=model)
                except RuntimeError as exc:
                    self._send_json(409, {"ok": False, "error": str(exc)})
                    return
                except ValueError as exc:
                    self._send_json(400, {"ok": False, "error": str(exc)})
                    return
                self._send_json(202, response)
                return

            if path == "/reset":
                session_id = payload.get("session_id") if payload else None
                self._send_json(200, runtime.reset(session_id=session_id))
                return

            if path == "/stop":
                session_id = payload.get("session_id") if payload else None
                if not session_id:
                    self._send_json(400, {"ok": False, "error": "session_id is required"})
                    return
                self._send_json(200, runtime.cancel_session(session_id))
                return

            if path == "/memory/search":
                if not payload or not isinstance(payload.get("query"), str):
                    self._send_json(400, {"ok": False, "error": "query is required"})
                    return
                project_id = payload.get("project_id") if isinstance(payload.get("project_id"), str) else None
                filters = {"project_id": project_id} if project_id else None
                results = runtime.vector_memory.search_all(payload["query"].strip(), top_k=int(payload.get("top_k", 5)), filters=filters)
                self._send_json(200, {"ok": True, "results": results})
                return

            if path == "/memory/store":
                if not payload or not isinstance(payload.get("text"), str):
                    self._send_json(400, {"ok": False, "error": "text is required"})
                    return
                entry_id = runtime.vector_memory.store(payload["text"].strip(), category=payload.get("category", "fact"), metadata=payload.get("metadata", {}))
                if entry_id:
                    self._send_json(200, {"ok": True, "id": entry_id})
                else:
                    self._send_json(500, {"ok": False, "error": "failed to store (embedding error)"})
                return

            if path == "/settings":
                if not payload or not isinstance(payload, dict):
                    self._send_json(400, {"ok": False, "error": "invalid payload"})
                    return
                model = payload.get("model")
                if isinstance(model, str) and model.strip():
                    runtime.config.model = model.strip()
                self._send_json(200, {"ok": True, "model": runtime.config.model})
                return

            if path == "/projects":
                if not payload or not isinstance(payload.get("name"), str):
                    self._send_json(400, {"ok": False, "error": "name is required"})
                    return
                project = runtime.store.create_project(payload["name"], payload.get("description", ""))
                self._send_json(201, {"ok": True, "project": project})
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "chats":
                if not payload or not isinstance(payload.get("title"), str):
                    self._send_json(400, {"ok": False, "error": "title is required"})
                    return
                chat = runtime.store.create_chat(parts[1], payload["title"], payload.get("mode", runtime.config.mode), tags=payload.get("tags", []))
                self._send_json(201, {"ok": True, "chat": chat})
                return

            if len(parts) == 4 and parts[0] == "projects" and parts[2] == "memory" and parts[3] == "project":
                if not payload or not isinstance(payload.get("key"), str) or not isinstance(payload.get("value"), str):
                    self._send_json(400, {"ok": False, "error": "key and value are required"})
                    return
                entry = runtime.store.set_project_memory(parts[1], payload["key"], payload["value"])
                runtime.vector_memory.store_project_memory(parts[1], payload["key"], payload["value"])
                self._send_json(200, {"ok": True, "entry": entry})
                return

            if len(parts) == 4 and parts[0] == "projects" and parts[2] == "memory" and parts[3] == "agent":
                if not payload or not isinstance(payload.get("agent_name"), str) or not isinstance(payload.get("memory_content"), str):
                    self._send_json(400, {"ok": False, "error": "agent_name and memory_content are required"})
                    return
                entry = runtime.store.set_agent_memory(parts[1], payload["agent_name"], payload["memory_content"])
                runtime.vector_memory.store_agent_memory(parts[1], payload["agent_name"], payload["memory_content"])
                self._send_json(200, {"ok": True, "entry": entry})
                return

            if len(parts) == 3 and parts[0] == "projects" and parts[2] == "files":
                if not payload or not isinstance(payload.get("name"), str) or not isinstance(payload.get("content_base64"), str):
                    self._send_json(400, {"ok": False, "error": "name and content_base64 are required"})
                    return
                try:
                    decoded = base64.b64decode(payload["content_base64"], validate=True)
                except Exception:
                    self._send_json(400, {"ok": False, "error": "content_base64 is invalid"})
                    return
                if len(decoded) > MAX_UPLOAD_SIZE:
                    self._send_json(400, {"ok": False, "error": "file exceeds 25 MB"})
                    return
                try:
                    entry = runtime.store.store_file(
                        parts[1],
                        payload["name"],
                        payload["content_base64"],
                        mime_type=payload.get("mime_type") or mimetypes.guess_type(payload["name"])[0] or "application/octet-stream",
                        chat_id=payload.get("chat_id"),
                        metadata=payload.get("metadata", {}),
                    )
                except ValueError as exc:
                    self._send_json(400, {"ok": False, "error": str(exc)})
                    return
                self._send_json(201, {"ok": True, "file": entry})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "duplicate":
                chat = runtime.store.duplicate_chat(parts[1])
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                self._send_json(201, {"ok": True, "chat": chat})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "fork":
                title = payload.get("title", "") if payload else ""
                chat = runtime.store.fork_chat(parts[1], title=title)
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                self._send_json(201, {"ok": True, "chat": chat})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "restore":
                version_id = payload.get("version_id") if payload else None
                if not version_id:
                    self._send_json(400, {"ok": False, "error": "version_id is required"})
                    return
                chat = runtime.store.restore_chat_version(parts[1], version_id)
                if not chat:
                    self._send_json(404, {"ok": False, "error": "version not found"})
                    return
                self._send_json(200, {"ok": True, "chat": chat})
                return

            if len(parts) == 3 and parts[0] == "chats" and parts[2] == "move":
                project_id = payload.get("project_id") if payload else None
                if not project_id:
                    self._send_json(400, {"ok": False, "error": "project_id is required"})
                    return
                chat = runtime.store.move_chat_to_project(parts[1], project_id)
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat or project not found"})
                    return
                self._send_json(200, {"ok": True, "chat": chat})
                return

            self._send_json(404, {"ok": False, "error": "not found"})

        def do_PATCH(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            parts = [part for part in path.split("/") if part]
            payload = self._read_json() or {}

            if len(parts) == 2 and parts[0] == "projects":
                project = runtime.store.update_project(parts[1], name=payload.get("name"), description=payload.get("description"))
                if not project:
                    self._send_json(404, {"ok": False, "error": "project not found"})
                    return
                self._send_json(200, {"ok": True, "project": project})
                return

            if len(parts) == 2 and parts[0] == "chats":
                chat = runtime.store.update_chat(
                    parts[1],
                    title=payload.get("title"),
                    pinned=payload.get("pinned") if "pinned" in payload else None,
                    mode=payload.get("mode"),
                    status=payload.get("status"),
                    tags=payload.get("tags") if "tags" in payload else None,
                )
                if not chat:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                self._send_json(200, {"ok": True, "chat": chat})
                return

            self._send_json(404, {"ok": False, "error": "not found"})

        def do_DELETE(self) -> None:
            path = urlparse(self.path).path
            parts = [part for part in path.split("/") if part]
            if len(parts) == 2 and parts[0] == "chats":
                deleted = runtime.store.delete_chat(parts[1])
                if not deleted:
                    self._send_json(404, {"ok": False, "error": "chat not found"})
                    return
                runtime.sessions.pop(parts[1], None)
                self._send_json(200, {"ok": True, "deleted": True})
                return
            if len(parts) == 2 and parts[0] == "projects":
                deleted, error_message = runtime.delete_project(parts[1])
                if not deleted:
                    status = 400 if error_message == "general project cannot be deleted" else 404
                    self._send_json(status, {"ok": False, "error": error_message})
                    return
                self._send_json(200, {"ok": True, "deleted": True})
                return
            self._send_json(404, {"ok": False, "error": "not found"})

    return Handler


def main() -> int:
    args = build_server_parser().parse_args()
    config = AppConfig(
        model=args.model,
        endpoint=args.endpoint,
        mode=args.mode,
        debug=args.debug,
        parallel_round1=args.parallel_round1,
        keep_alive=args.keep_alive,
        ctx=args.ctx,
        temperature=args.temperature,
        max_shared_notes=args.max_shared_notes,
        timeout=args.timeout,
        debate_timeout=args.debate_timeout,
    )
    runtime = ServerRuntime(config)
    server = ThreadingHTTPServer((args.host, args.port), make_handler(runtime))
    print(f"Family Agents API berjalan di http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer dihentikan.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())