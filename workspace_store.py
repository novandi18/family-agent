#!/usr/bin/env python3
from __future__ import annotations

import base64
import json
import mimetypes
import re
import sqlite3
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "family_agent.db"
UPLOAD_ROOT = BASE_DIR / "uploads"
UPLOAD_IMAGES_DIR = UPLOAD_ROOT / "images"
UPLOAD_FILES_DIR = UPLOAD_ROOT / "files"
PROJECT_SCOPE_GENERAL = "general"
PROJECT_SCOPE_PROJECT = "project"
LEGACY_GENERAL_PROJECT_NAME = "All Chats"
LEGACY_GENERAL_PROJECT_DESCRIPTION = "General chats outside projects"
MAX_PROJECT_FILES = 10


def utc_now_iso() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def sanitize_filename(filename: str) -> str:
    clean = Path(filename or "upload.bin").name
    clean = re.sub(r"[^A-Za-z0-9._-]+", "_", clean).strip("._")
    return clean or "upload.bin"


def compact_text(value: Any, limit: int = 200) -> str:
    return " ".join(str(value or "").split())[:limit]


class WorkspaceStore:
    def __init__(self, db_path: Path = DEFAULT_DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        UPLOAD_IMAGES_DIR.mkdir(parents=True, exist_ok=True)
        UPLOAD_FILES_DIR.mkdir(parents=True, exist_ok=True)
        self._init_db()
        self._ensure_default_user()
        self._ensure_general_project()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_db(self) -> None:
        schema = """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            scope TEXT NOT NULL DEFAULT 'project',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chats (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            title TEXT NOT NULL,
            mode TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'idle',
            pinned INTEGER NOT NULL DEFAULT 0,
            summary TEXT NOT NULL DEFAULT '',
            last_message TEXT NOT NULL DEFAULT '',
            forked_from_chat_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY(forked_from_chat_id) REFERENCES chats(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            role TEXT NOT NULL,
            agent TEXT,
            stage TEXT,
            content TEXT NOT NULL,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,
            UNIQUE(chat_id, name)
        );

        CREATE TABLE IF NOT EXISTS files (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            chat_id TEXT,
            original_name TEXT NOT NULL,
            stored_name TEXT NOT NULL,
            stored_path TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            file_kind TEXT NOT NULL,
            created_at TEXT NOT NULL,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS project_memory (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            UNIQUE(project_id, key)
        );

        CREATE TABLE IF NOT EXISTS agent_memory (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            agent_name TEXT NOT NULL,
            memory_content TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
            UNIQUE(project_id, agent_name)
        );

        CREATE TABLE IF NOT EXISTS chat_versions (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            version_number INTEGER NOT NULL,
            title TEXT NOT NULL,
            snapshot_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            reason TEXT NOT NULL,
            FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_projects_updated_at ON projects(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_chats_project_updated ON chats(project_id, pinned DESC, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_tags_project_name ON tags(project_id, name);
        CREATE INDEX IF NOT EXISTS idx_files_project_created ON files(project_id, created_at DESC);
        """
        with self._connect() as conn:
            conn.executescript(schema)
            try:
                conn.execute("ALTER TABLE projects ADD COLUMN scope TEXT NOT NULL DEFAULT 'project'")
            except sqlite3.OperationalError:
                pass
            conn.execute(
                "UPDATE projects SET scope = ? WHERE name = ? AND description = ? AND (scope IS NULL OR scope = '')",
                (PROJECT_SCOPE_GENERAL, LEGACY_GENERAL_PROJECT_NAME, LEGACY_GENERAL_PROJECT_DESCRIPTION),
            )
            conn.execute(
                "UPDATE projects SET scope = ? WHERE name IN ('Local Workspace', ?) AND description IN ('Default project workspace', ?) ",
                (PROJECT_SCOPE_GENERAL, LEGACY_GENERAL_PROJECT_NAME, LEGACY_GENERAL_PROJECT_DESCRIPTION),
            )
            conn.execute(
                "UPDATE projects SET name = ?, description = ? WHERE scope = ?",
                (LEGACY_GENERAL_PROJECT_NAME, LEGACY_GENERAL_PROJECT_DESCRIPTION, PROJECT_SCOPE_GENERAL),
            )

    def _ensure_default_user(self) -> str:
        with self._connect() as conn:
            row = conn.execute("SELECT id FROM users ORDER BY created_at ASC LIMIT 1").fetchone()
            if row:
                return str(row["id"])
            user_id = "local-user"
            now = utc_now_iso()
            conn.execute(
                "INSERT INTO users (id, username, created_at) VALUES (?, ?, ?)",
                (user_id, "local", now),
            )
            return user_id

    def _ensure_general_project(self) -> str:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id FROM projects WHERE scope = ? ORDER BY created_at ASC LIMIT 1",
                (PROJECT_SCOPE_GENERAL,),
            ).fetchone()
            if row:
                return str(row["id"])
            legacy = conn.execute(
                "SELECT id FROM projects WHERE name = ? AND description = ? ORDER BY created_at ASC LIMIT 1",
                (LEGACY_GENERAL_PROJECT_NAME, LEGACY_GENERAL_PROJECT_DESCRIPTION),
            ).fetchone()
            if legacy:
                conn.execute(
                    "UPDATE projects SET scope = ?, updated_at = ? WHERE id = ?",
                    (PROJECT_SCOPE_GENERAL, utc_now_iso(), legacy["id"]),
                )
                return str(legacy["id"])
            project_id = uuid.uuid4().hex[:12]
            now = utc_now_iso()
            conn.execute(
                "INSERT INTO projects (id, user_id, name, description, scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (project_id, self._ensure_default_user(), LEGACY_GENERAL_PROJECT_NAME, LEGACY_GENERAL_PROJECT_DESCRIPTION, PROJECT_SCOPE_GENERAL, now, now),
            )
            return project_id

    def get_general_project_id(self) -> str:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id FROM projects WHERE scope = ? ORDER BY created_at ASC LIMIT 1",
                (PROJECT_SCOPE_GENERAL,),
            ).fetchone()
            return str(row["id"]) if row else self._ensure_general_project()

    def get_default_project_id(self) -> str:
        return self.get_general_project_id()

    def _project_summary(self, row: sqlite3.Row) -> Dict[str, Any]:
        return {
            "project_id": row["id"],
            "name": row["name"],
            "description": row["description"],
            "scope": row["scope"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "chat_count": int(row["chat_count"] or 0),
            "pinned_count": int(row["pinned_count"] or 0),
        }

    def _chat_summary(self, row: sqlite3.Row) -> Dict[str, Any]:
        return {
            "session_id": row["id"],
            "chat_id": row["id"],
            "project_id": row["project_id"],
            "title": row["title"],
            "mode": row["mode"],
            "status": row["status"],
            "pinned": bool(row["pinned"]),
            "summary": row["summary"],
            "last_message": row["last_message"],
            "forked_from_chat_id": row["forked_from_chat_id"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def _message_record(self, row: sqlite3.Row) -> Dict[str, Any]:
        metadata = row["metadata_json"] or "{}"
        try:
            parsed = json.loads(metadata)
        except json.JSONDecodeError:
            parsed = {}
        return {
            "id": row["id"],
            "project_id": row["project_id"],
            "chat_id": row["chat_id"],
            "role": row["role"],
            "agent": row["agent"],
            "stage": row["stage"],
            "content": row["content"],
            "metadata": parsed,
            "created_at": row["created_at"],
        }

    def list_projects(self) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    p.*,
                    COUNT(c.id) AS chat_count,
                    COALESCE(SUM(CASE WHEN c.pinned = 1 THEN 1 ELSE 0 END), 0) AS pinned_count
                FROM projects p
                LEFT JOIN chats c ON c.project_id = p.id
                WHERE p.scope = ?
                GROUP BY p.id
                ORDER BY p.updated_at DESC, p.created_at DESC
                """
            , (PROJECT_SCOPE_PROJECT,)).fetchall()
        return [self._project_summary(row) for row in rows]

    def list_all_projects(self) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    p.*,
                    COUNT(c.id) AS chat_count,
                    COALESCE(SUM(CASE WHEN c.pinned = 1 THEN 1 ELSE 0 END), 0) AS pinned_count
                FROM projects p
                LEFT JOIN chats c ON c.project_id = p.id
                GROUP BY p.id
                ORDER BY p.updated_at DESC, p.created_at DESC
                """
            ).fetchall()
        return [self._project_summary(row) for row in rows]

    def create_project(self, name: str, description: str = "") -> Dict[str, Any]:
        project_id = uuid.uuid4().hex[:12]
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO projects (id, user_id, name, description, scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (project_id, self._ensure_default_user(), name.strip() or "Untitled Project", description.strip(), PROJECT_SCOPE_PROJECT, now, now),
            )
        return self.get_project(project_id) or {}

    def is_general_project(self, project_id: str) -> bool:
        with self._connect() as conn:
            row = conn.execute("SELECT scope FROM projects WHERE id = ?", (project_id,)).fetchone()
        return bool(row and row["scope"] == PROJECT_SCOPE_GENERAL)

    def list_all_chats(self, search: str = "") -> List[Dict[str, Any]]:
        clauses = ["1 = 1"]
        params: List[Any] = []
        if search.strip():
            clauses.append(
                "(LOWER(c.title) LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND LOWER(m.content) LIKE ?))"
            )
            query = f"%{search.strip().lower()}%"
            params.extend([query, query])
        where = " AND ".join(clauses)
        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT c.* FROM chats c WHERE {where} ORDER BY c.pinned DESC, c.updated_at DESC, c.created_at DESC",
                params,
            ).fetchall()
        items = [self._chat_summary(row) for row in rows]
        for item in items:
            item["tags"] = self.list_chat_tags(item["chat_id"])
        return items

    def update_project(self, project_id: str, name: Optional[str] = None, description: Optional[str] = None) -> Optional[Dict[str, Any]]:
        sets: List[str] = ["updated_at = ?"]
        params: List[Any] = [utc_now_iso()]
        if name is not None:
            sets.append("name = ?")
            params.append(name.strip() or "Untitled Project")
        if description is not None:
            sets.append("description = ?")
            params.append(description.strip())
        params.append(project_id)
        with self._connect() as conn:
            conn.execute(f"UPDATE projects SET {', '.join(sets)} WHERE id = ?", params)
        return self.get_project(project_id)

    def delete_project(self, project_id: str) -> bool:
        if self.is_general_project(project_id):
            return False
        file_paths = [item["stored_path"] for item in self.list_files(project_id)]
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            deleted = cur.rowcount > 0
        if deleted:
            for stored_path in file_paths:
                try:
                    Path(stored_path).unlink(missing_ok=True)
                except OSError:
                    pass
        return deleted

    def get_project(self, project_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT
                    p.*,
                    COUNT(c.id) AS chat_count,
                    COALESCE(SUM(CASE WHEN c.pinned = 1 THEN 1 ELSE 0 END), 0) AS pinned_count
                FROM projects p
                LEFT JOIN chats c ON c.project_id = p.id
                WHERE p.id = ?
                GROUP BY p.id
                """,
                (project_id,),
            ).fetchone()
        return self._project_summary(row) if row else None

    def list_chats(self, project_id: str, search: str = "", tag: str = "") -> List[Dict[str, Any]]:
        clauses = ["c.project_id = ?"]
        params: List[Any] = [project_id]
        if search.strip():
            clauses.append(
                "(LOWER(c.title) LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND LOWER(m.content) LIKE ?))"
            )
            query = f"%{search.strip().lower()}%"
            params.extend([query, query])
        if tag.strip():
            clauses.append("EXISTS (SELECT 1 FROM tags t WHERE t.chat_id = c.id AND t.name = ?)")
            params.append(tag.strip())
        where = " AND ".join(clauses)
        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT c.* FROM chats c WHERE {where} ORDER BY c.pinned DESC, c.updated_at DESC, c.created_at DESC",
                params,
            ).fetchall()
        items = [self._chat_summary(row) for row in rows]
        for item in items:
            item["tags"] = self.list_chat_tags(item["chat_id"])
        return items

    def list_chat_tags(self, chat_id: str) -> List[str]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT name FROM tags WHERE chat_id = ? ORDER BY name ASC",
                (chat_id,),
            ).fetchall()
        return [str(row["name"]) for row in rows]

    def list_project_tags(self, project_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT name, COUNT(*) AS chat_count
                FROM tags
                WHERE project_id = ?
                GROUP BY name
                ORDER BY chat_count DESC, name ASC
                """,
                (project_id,),
            ).fetchall()
        return [{"name": row["name"], "chat_count": int(row["chat_count"])} for row in rows]

    def create_chat(
        self,
        project_id: str,
        title: str,
        mode: str,
        source_chat_id: Optional[str] = None,
        copy_history: bool = False,
        pinned: bool = False,
        tags: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        chat_id = uuid.uuid4().hex[:12]
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO chats (
                    id, project_id, title, mode, status, pinned, summary, last_message,
                    forked_from_chat_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'idle', ?, '', '', ?, ?, ?)
                """,
                (chat_id, project_id, title.strip() or "Untitled Chat", mode, 1 if pinned else 0, source_chat_id, now, now),
            )
        if tags:
            self.set_chat_tags(chat_id, tags)
        if source_chat_id and copy_history:
            for message in self.list_messages(source_chat_id):
                self.add_message(
                    chat_id,
                    message["role"],
                    message["content"],
                    agent=message.get("agent"),
                    stage=message.get("stage"),
                    metadata=message.get("metadata") or {},
                    created_at=message.get("created_at"),
                )
            self.rebuild_chat_summary(chat_id)
            self.create_chat_version(chat_id, "copied_history")
        else:
            self.create_chat_version(chat_id, "initial")
        return self.get_chat(chat_id) or {}

    def duplicate_chat(self, chat_id: str) -> Optional[Dict[str, Any]]:
        source = self.get_chat(chat_id)
        if not source:
            return None
        title = f"{source['title']} (Copy)"
        return self.create_chat(source["project_id"], title, source["mode"], source_chat_id=chat_id, copy_history=True, pinned=False, tags=source.get("tags", []))

    def fork_chat(self, chat_id: str, title: str = "") -> Optional[Dict[str, Any]]:
        source = self.get_chat(chat_id)
        if not source:
            return None
        fork_title = title.strip() or f"{source['title']} Fork"
        return self.create_chat(source["project_id"], fork_title, source["mode"], source_chat_id=chat_id, copy_history=True, pinned=False, tags=source.get("tags", []))

    def update_chat(
        self,
        chat_id: str,
        title: Optional[str] = None,
        pinned: Optional[bool] = None,
        mode: Optional[str] = None,
        status: Optional[str] = None,
        tags: Optional[List[str]] = None,
    ) -> Optional[Dict[str, Any]]:
        sets: List[str] = ["updated_at = ?"]
        params: List[Any] = [utc_now_iso()]
        if title is not None:
            sets.append("title = ?")
            params.append(title.strip() or "Untitled Chat")
        if pinned is not None:
            sets.append("pinned = ?")
            params.append(1 if pinned else 0)
        if mode is not None:
            sets.append("mode = ?")
            params.append(mode)
        if status is not None:
            sets.append("status = ?")
            params.append(status)
        params.append(chat_id)
        with self._connect() as conn:
            conn.execute(f"UPDATE chats SET {', '.join(sets)} WHERE id = ?", params)
        if tags is not None:
            self.set_chat_tags(chat_id, tags)
        return self.get_chat(chat_id)

    def delete_chat(self, chat_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
            return cur.rowcount > 0

    def move_chat_to_project(self, chat_id: str, new_project_id: str) -> Optional[Dict[str, Any]]:
        """Move a chat to a different project (or to general chats)."""
        chat = self.get_chat(chat_id)
        if not chat:
            return None
        target_project = self.get_project(new_project_id)
        if not target_project:
            return None
        if chat["project_id"] == new_project_id:
            return chat
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                "UPDATE chats SET project_id = ?, updated_at = ? WHERE id = ?",
                (new_project_id, now, chat_id),
            )
            conn.execute(
                "UPDATE messages SET project_id = ? WHERE chat_id = ?",
                (new_project_id, chat_id),
            )
            conn.execute(
                "UPDATE tags SET project_id = ? WHERE chat_id = ?",
                (new_project_id, chat_id),
            )
        return self.get_chat(chat_id)

    def set_chat_tags(self, chat_id: str, tags: List[str]) -> None:
        chat = self.get_chat(chat_id)
        if not chat:
            return
        cleaned = sorted({tag.strip() for tag in tags if tag and tag.strip()})
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute("DELETE FROM tags WHERE chat_id = ?", (chat_id,))
            for tag in cleaned:
                conn.execute(
                    "INSERT INTO tags (project_id, chat_id, name, created_at) VALUES (?, ?, ?, ?)",
                    (chat["project_id"], chat_id, tag, now),
                )
            conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))

    def list_messages(self, chat_id: str, limit: Optional[int] = None) -> List[Dict[str, Any]]:
        sql = "SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC"
        params: List[Any] = [chat_id]
        if limit is not None:
            sql += " LIMIT ?"
            params.append(limit)
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [self._message_record(row) for row in rows]

    def add_message(
        self,
        chat_id: str,
        role: str,
        content: str,
        agent: Optional[str] = None,
        stage: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
        created_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        chat = self.get_chat(chat_id)
        if not chat:
            raise ValueError("chat not found")
        message_id = uuid.uuid4().hex[:16]
        now = created_at or utc_now_iso()
        meta_json = json.dumps(metadata or {}, ensure_ascii=False)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, project_id, chat_id, role, agent, stage, content, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (message_id, chat["project_id"], chat_id, role, agent, stage, content, meta_json, now),
            )
            conn.execute(
                "UPDATE chats SET last_message = ?, updated_at = ? WHERE id = ?",
                (compact_text(content, 240), now, chat_id),
            )
        return {
            "id": message_id,
            "project_id": chat["project_id"],
            "chat_id": chat_id,
            "role": role,
            "agent": agent,
            "stage": stage,
            "content": content,
            "metadata": metadata or {},
            "created_at": now,
        }

    def get_chat(self, chat_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
        if not row:
            return None
        chat = self._chat_summary(row)
        chat["messages"] = self.list_messages(chat_id)
        chat["tags"] = self.list_chat_tags(chat_id)
        chat["versions"] = self.list_chat_versions(chat_id)
        return chat

    def create_chat_version(self, chat_id: str, reason: str) -> Optional[Dict[str, Any]]:
        chat = self.get_chat(chat_id)
        if not chat:
            return None
        with self._connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(version_number), 0) AS max_version FROM chat_versions WHERE chat_id = ?",
                (chat_id,),
            ).fetchone()
            version_number = int(row["max_version"] or 0) + 1
            version_id = uuid.uuid4().hex[:14]
            snapshot = {
                "chat": {
                    "title": chat["title"],
                    "mode": chat["mode"],
                    "pinned": chat["pinned"],
                    "summary": chat["summary"],
                    "tags": chat.get("tags", []),
                },
                "messages": chat.get("messages", []),
            }
            now = utc_now_iso()
            conn.execute(
                """
                INSERT INTO chat_versions (id, chat_id, version_number, title, snapshot_json, created_at, reason)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (version_id, chat_id, version_number, chat["title"], json.dumps(snapshot, ensure_ascii=False), now, reason),
            )
        return {
            "id": version_id,
            "version_number": version_number,
            "title": chat["title"],
            "created_at": now,
            "reason": reason,
        }

    def list_chat_versions(self, chat_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, version_number, title, created_at, reason FROM chat_versions WHERE chat_id = ? ORDER BY version_number DESC",
                (chat_id,),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "version_number": int(row["version_number"]),
                "title": row["title"],
                "created_at": row["created_at"],
                "reason": row["reason"],
            }
            for row in rows
        ]

    def restore_chat_version(self, chat_id: str, version_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT snapshot_json FROM chat_versions WHERE chat_id = ? AND id = ?",
                (chat_id, version_id),
            ).fetchone()
            if not row:
                return None
            snapshot = json.loads(row["snapshot_json"])
            conn.execute("DELETE FROM messages WHERE chat_id = ?", (chat_id,))
            chat_meta = snapshot.get("chat", {})
            conn.execute(
                "UPDATE chats SET title = ?, mode = ?, pinned = ?, summary = ?, updated_at = ? WHERE id = ?",
                (
                    chat_meta.get("title", "Untitled Chat"),
                    chat_meta.get("mode", "meeting2"),
                    1 if chat_meta.get("pinned") else 0,
                    chat_meta.get("summary", ""),
                    utc_now_iso(),
                    chat_id,
                ),
            )
            conn.execute("DELETE FROM tags WHERE chat_id = ?", (chat_id,))
            for tag in chat_meta.get("tags", []):
                conn.execute(
                    "INSERT OR IGNORE INTO tags (project_id, chat_id, name, created_at) VALUES ((SELECT project_id FROM chats WHERE id = ?), ?, ?, ?)",
                    (chat_id, chat_id, tag, utc_now_iso()),
                )
            for message in snapshot.get("messages", []):
                conn.execute(
                    """
                    INSERT INTO messages (id, project_id, chat_id, role, agent, stage, content, metadata_json, created_at)
                    VALUES (?, (SELECT project_id FROM chats WHERE id = ?), ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        message.get("id") or uuid.uuid4().hex[:16],
                        chat_id,
                        chat_id,
                        message.get("role", "assistant"),
                        message.get("agent"),
                        message.get("stage"),
                        message.get("content", ""),
                        json.dumps(message.get("metadata") or {}, ensure_ascii=False),
                        message.get("created_at") or utc_now_iso(),
                    ),
                )
        self.rebuild_chat_summary(chat_id)
        self.create_chat_version(chat_id, f"restore:{version_id}")
        return self.get_chat(chat_id)

    def rebuild_chat_summary(self, chat_id: str, keep_recent: int = 20) -> str:
        messages = self.list_messages(chat_id)
        if len(messages) <= keep_recent:
            summary = ""
        else:
            older = messages[:-keep_recent]
            lines = []
            for message in older[-20:]:
                speaker = message.get("agent") or message.get("role", "message")
                lines.append(f"- {speaker}: {compact_text(message.get('content', ''), 180)}")
            summary = "Earlier conversation summary:\n" + "\n".join(lines)
        last_message = compact_text(messages[-1]["content"], 240) if messages else ""
        with self._connect() as conn:
            conn.execute(
                "UPDATE chats SET summary = ?, last_message = ?, updated_at = ? WHERE id = ?",
                (summary, last_message, utc_now_iso(), chat_id),
            )
        return summary

    def set_project_memory(self, project_id: str, key: str, value: str) -> Dict[str, Any]:
        clean_key = key.strip()
        clean_value = value.strip()
        now = utc_now_iso()
        memory_id = uuid.uuid4().hex[:12]
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id, created_at FROM project_memory WHERE project_id = ? AND key = ?",
                (project_id, clean_key),
            ).fetchone()
            if existing:
                memory_id = existing["id"]
                created_at = existing["created_at"]
                conn.execute(
                    "UPDATE project_memory SET value = ?, updated_at = ? WHERE id = ?",
                    (clean_value, now, memory_id),
                )
            else:
                created_at = now
                conn.execute(
                    "INSERT INTO project_memory (id, project_id, key, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (memory_id, project_id, clean_key, clean_value, now, now),
                )
            conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
        return {"id": memory_id, "key": clean_key, "value": clean_value, "created_at": created_at, "updated_at": now}

    def get_project_memory(self, project_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, key, value, created_at, updated_at FROM project_memory WHERE project_id = ? ORDER BY key ASC",
                (project_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_project_memory_map(self, project_id: str) -> Dict[str, str]:
        return {item["key"]: item["value"] for item in self.get_project_memory(project_id)}

    def set_agent_memory(self, project_id: str, agent_name: str, memory_content: str) -> Dict[str, Any]:
        clean_agent = agent_name.strip() or "Agent"
        clean_memory = memory_content.strip()
        now = utc_now_iso()
        memory_id = uuid.uuid4().hex[:12]
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id, created_at FROM agent_memory WHERE project_id = ? AND agent_name = ?",
                (project_id, clean_agent),
            ).fetchone()
            if existing:
                memory_id = existing["id"]
                created_at = existing["created_at"]
                conn.execute(
                    "UPDATE agent_memory SET memory_content = ?, updated_at = ? WHERE id = ?",
                    (clean_memory, now, memory_id),
                )
            else:
                created_at = now
                conn.execute(
                    "INSERT INTO agent_memory (id, project_id, agent_name, memory_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (memory_id, project_id, clean_agent, clean_memory, now, now),
                )
            conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
        return {
            "id": memory_id,
            "agent_name": clean_agent,
            "memory_content": clean_memory,
            "created_at": created_at,
            "updated_at": now,
        }

    def get_agent_memories(self, project_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, agent_name, memory_content, created_at, updated_at FROM agent_memory WHERE project_id = ? ORDER BY agent_name ASC",
                (project_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_agent_memory_map(self, project_id: str) -> Dict[str, str]:
        return {item["agent_name"]: item["memory_content"] for item in self.get_agent_memories(project_id)}

    def store_file(
        self,
        project_id: str,
        file_name: str,
        data_b64: str,
        mime_type: str = "application/octet-stream",
        chat_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        if len(self.list_files(project_id)) >= MAX_PROJECT_FILES:
            raise ValueError(f"project file limit reached ({MAX_PROJECT_FILES})")
        payload = base64.b64decode(data_b64, validate=True)
        clean_name = sanitize_filename(file_name)
        guessed_type = mime_type or mimetypes.guess_type(clean_name)[0] or "application/octet-stream"
        ext = Path(clean_name).suffix or mimetypes.guess_extension(guessed_type) or ".bin"
        file_kind = "image" if guessed_type.startswith("image/") else "file"
        folder = UPLOAD_IMAGES_DIR if file_kind == "image" else UPLOAD_FILES_DIR
        stored_name = f"{uuid.uuid4().hex[:16]}{ext}"
        stored_path = folder / stored_name
        stored_path.write_bytes(payload)
        now = utc_now_iso()
        file_id = uuid.uuid4().hex[:12]
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO files (id, project_id, chat_id, original_name, stored_name, stored_path, mime_type, size_bytes, file_kind, created_at, metadata_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    file_id,
                    project_id,
                    chat_id,
                    clean_name,
                    stored_name,
                    str(stored_path),
                    guessed_type,
                    len(payload),
                    file_kind,
                    now,
                    json.dumps(metadata or {}, ensure_ascii=False),
                ),
            )
            conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
        return self.get_file(file_id) or {}

    def list_files(self, project_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM files WHERE project_id = ? ORDER BY created_at DESC",
                (project_id,),
            ).fetchall()
        return [self._file_record(row) for row in rows]

    def _file_record(self, row: sqlite3.Row) -> Dict[str, Any]:
        try:
            metadata = json.loads(row["metadata_json"] or "{}")
        except json.JSONDecodeError:
            metadata = {}
        return {
            "id": row["id"],
            "project_id": row["project_id"],
            "chat_id": row["chat_id"],
            "original_name": row["original_name"],
            "stored_name": row["stored_name"],
            "stored_path": row["stored_path"],
            "mime_type": row["mime_type"],
            "size_bytes": int(row["size_bytes"]),
            "file_kind": row["file_kind"],
            "created_at": row["created_at"],
            "metadata": metadata,
        }

    def get_file(self, file_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM files WHERE id = ?", (file_id,)).fetchone()
        return self._file_record(row) if row else None

    def get_search_results(self, project_id: str, query: str) -> Dict[str, Any]:
        needle = f"%{query.strip().lower()}%"
        with self._connect() as conn:
            chats = conn.execute(
                "SELECT * FROM chats WHERE project_id = ? AND LOWER(title) LIKE ? ORDER BY updated_at DESC LIMIT 20",
                (project_id, needle),
            ).fetchall()
            messages = conn.execute(
                """
                SELECT m.id, m.chat_id, m.role, m.agent, m.content, m.created_at, c.title
                FROM messages m
                JOIN chats c ON c.id = m.chat_id
                WHERE m.project_id = ? AND LOWER(m.content) LIKE ?
                ORDER BY m.created_at DESC
                LIMIT 50
                """,
                (project_id, needle),
            ).fetchall()
        return {
            "chats": [self._chat_summary(row) for row in chats],
            "messages": [
                {
                    "id": row["id"],
                    "chat_id": row["chat_id"],
                    "title": row["title"],
                    "role": row["role"],
                    "agent": row["agent"],
                    "content": row["content"],
                    "created_at": row["created_at"],
                }
                for row in messages
            ],
        }

    def build_context_bundle(
        self,
        project_id: str,
        chat_id: str,
        user_message: str,
        vector_memory: Optional[Any] = None,
        memory_summary: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        recent_messages = self.list_messages(chat_id)
        recent_messages = recent_messages[-20:]
        conversation_summary = self.rebuild_chat_summary(chat_id)
        retrieved_embeddings: List[Dict[str, Any]] = []
        if vector_memory:
            try:
                retrieved_embeddings = vector_memory.search_all(
                    user_message,
                    top_k=6,
                    filters={"project_id": project_id},
                )
            except Exception:
                retrieved_embeddings = []

        merged_summary = dict(memory_summary or {})
        constraints = list(merged_summary.get("important_constraints", []))
        decisions = list(merged_summary.get("recent_decisions", []))
        for key, value in self.get_project_memory_map(project_id).items():
            constraints.append(f"{key}: {compact_text(value, 240)}")
        for agent_name, content in self.get_agent_memory_map(project_id).items():
            decisions.append(f"{agent_name}: {compact_text(content, 240)}")
        merged_summary["important_constraints"] = constraints[:10]
        merged_summary["recent_decisions"] = decisions[:10]

        return {
            "project_memory": self.get_project_memory_map(project_id),
            "agent_memory": self.get_agent_memory_map(project_id),
            "recent_messages": [
                {
                    "role": item["role"],
                    "agent": item.get("agent"),
                    "stage": item.get("stage"),
                    "content": item["content"],
                    "created_at": item["created_at"],
                }
                for item in recent_messages
            ],
            "conversation_summary": conversation_summary,
            "retrieved_embeddings": retrieved_embeddings,
            "memory_summary": merged_summary,
        }