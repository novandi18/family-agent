#!/usr/bin/env python3
"""Chroma-backed vector memory for chats, project memory, and agent memory."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib import error, request

import chromadb


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CHROMA_DIR = BASE_DIR / "vector_db" / "chroma"
CHAT_COLLECTION = "chat_embeddings"
PROJECT_MEMORY_COLLECTION = "project_memory_embeddings"
AGENT_MEMORY_COLLECTION = "agent_memory_embeddings"


def _derive_embed_endpoint(chat_endpoint: str) -> str:
    if chat_endpoint.endswith("/api/chat"):
        return chat_endpoint.replace("/api/chat", "/api/embed")
    return chat_endpoint.rsplit("/", 1)[0] + "/embed"


class VectorMemory:
    def __init__(
        self,
        store_path: Path = DEFAULT_CHROMA_DIR,
        chat_endpoint: str = "http://localhost:11434/api/chat",
        model: str = "qwen3.5:4b",
        timeout: float = 30.0,
    ) -> None:
        self.store_path = store_path
        self.store_path.mkdir(parents=True, exist_ok=True)
        self.embed_endpoint = _derive_embed_endpoint(chat_endpoint)
        self.model = model
        self.timeout = timeout
        self.client = chromadb.PersistentClient(path=str(self.store_path))
        self._collections = {
            CHAT_COLLECTION: self.client.get_or_create_collection(CHAT_COLLECTION),
            PROJECT_MEMORY_COLLECTION: self.client.get_or_create_collection(PROJECT_MEMORY_COLLECTION),
            AGENT_MEMORY_COLLECTION: self.client.get_or_create_collection(AGENT_MEMORY_COLLECTION),
        }

    def _collection(self, name: str):
        return self._collections[name]

    def embed(self, text: str) -> Optional[List[float]]:
        if not text.strip():
            return None
        body = json.dumps({"model": self.model, "input": text[:4000]}).encode("utf-8")
        req = request.Request(
            self.embed_endpoint,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with request.urlopen(req, timeout=self.timeout) as resp:
                result = json.loads(resp.read().decode("utf-8", errors="replace"))
        except (error.URLError, error.HTTPError, json.JSONDecodeError, TimeoutError, OSError):
            return None
        embeddings = result.get("embeddings")
        if isinstance(embeddings, list) and embeddings:
            vector = embeddings[0]
            if isinstance(vector, list) and vector:
                return vector
        vector = result.get("embedding")
        if isinstance(vector, list) and vector:
            return vector
        return None

    def _upsert(
        self,
        collection_name: str,
        text: str,
        metadata: Optional[Dict[str, Any]] = None,
        entry_id: Optional[str] = None,
    ) -> Optional[str]:
        embedding = self.embed(text)
        if not embedding:
            return None
        entry_id = entry_id or uuid.uuid4().hex[:12]
        payload = dict(metadata or {})
        payload.setdefault("created_at", datetime.now(timezone.utc).isoformat())
        payload.setdefault("collection", collection_name)
        self._collection(collection_name).upsert(
            ids=[entry_id],
            embeddings=[embedding],
            documents=[text[:4000]],
            metadatas=[payload],
        )
        return entry_id

    def store(
        self,
        text: str,
        category: str = "fact",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Optional[str]:
        payload = dict(metadata or {})
        payload.setdefault("category", category)
        return self._upsert(CHAT_COLLECTION, text, payload)

    def store_chat_message(
        self,
        project_id: str,
        chat_id: str,
        message_id: str,
        role: str,
        content: str,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Optional[str]:
        payload = dict(metadata or {})
        payload.update(
            {
                "project_id": project_id,
                "chat_id": chat_id,
                "message_id": message_id,
                "role": role,
                "category": "message",
            }
        )
        return self._upsert(CHAT_COLLECTION, content, payload, entry_id=message_id)

    def store_project_memory(self, project_id: str, key: str, value: str) -> Optional[str]:
        text = f"{key}: {value}"
        entry_id = f"{project_id}:{key}"
        return self._upsert(
            PROJECT_MEMORY_COLLECTION,
            text,
            {"project_id": project_id, "key": key, "category": "project_memory"},
            entry_id=entry_id,
        )

    def store_agent_memory(self, project_id: str, agent_name: str, memory_content: str) -> Optional[str]:
        entry_id = f"{project_id}:{agent_name}"
        return self._upsert(
            AGENT_MEMORY_COLLECTION,
            memory_content,
            {
                "project_id": project_id,
                "agent_name": agent_name,
                "category": "agent_memory",
            },
            entry_id=entry_id,
        )

    def _query_collection(
        self,
        collection_name: str,
        query_embedding: List[float],
        top_k: int,
        filters: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        results = self._collection(collection_name).query(
            query_embeddings=[query_embedding],
            n_results=top_k,
            where=filters or None,
            include=["documents", "metadatas", "distances"],
        )
        ids = results.get("ids", [[]])[0]
        documents = results.get("documents", [[]])[0]
        metadatas = results.get("metadatas", [[]])[0]
        distances = results.get("distances", [[]])[0]
        items: List[Dict[str, Any]] = []
        for entry_id, document, metadata, distance in zip(ids, documents, metadatas, distances):
            score = max(0.0, 1.0 - float(distance or 1.0))
            items.append(
                {
                    "id": entry_id,
                    "text": document,
                    "category": (metadata or {}).get("category", ""),
                    "metadata": metadata or {},
                    "score": round(score, 4),
                    "created_at": (metadata or {}).get("created_at", ""),
                    "collection": collection_name,
                }
            )
        return items

    def search(
        self,
        query: str,
        top_k: int = 5,
        category: Optional[str] = None,
        threshold: float = 0.25,
        collection_name: str = CHAT_COLLECTION,
        filters: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        embedding = self.embed(query)
        if not embedding:
            return []
        effective_filters = dict(filters or {})
        if category:
            effective_filters["category"] = category
        items = self._query_collection(collection_name, embedding, top_k, effective_filters)
        return [item for item in items if item["score"] >= threshold][:top_k]

    def search_all(
        self,
        query: str,
        top_k: int = 6,
        filters: Optional[Dict[str, Any]] = None,
        threshold: float = 0.25,
    ) -> List[Dict[str, Any]]:
        embedding = self.embed(query)
        if not embedding:
            return []
        items: List[Dict[str, Any]] = []
        for collection_name in (CHAT_COLLECTION, PROJECT_MEMORY_COLLECTION, AGENT_MEMORY_COLLECTION):
            items.extend(self._query_collection(collection_name, embedding, top_k, filters))
        items = [item for item in items if item["score"] >= threshold]
        items.sort(key=lambda item: item["score"], reverse=True)
        return items[:top_k]

    def store_conversation(
        self,
        session_id: str,
        user_message: str,
        final_answer: str,
        mode: str,
        brief: Optional[Dict[str, Any]] = None,
        project_id: str = "",
        chat_id: str = "",
    ) -> Optional[str]:
        parts = [f"User: {user_message[:400]}"]
        if brief and brief.get("objective"):
            parts.append(f"Objective: {brief['objective'][:240]}")
        parts.append(f"Answer: {final_answer[:900]}")
        summary = "\n".join(parts)
        return self._upsert(
            CHAT_COLLECTION,
            summary,
            {
                "session_id": session_id,
                "project_id": project_id,
                "chat_id": chat_id or session_id,
                "mode": mode,
                "category": "conversation",
            },
        )

    def get_relevant_context(
        self,
        query: str,
        top_k: int = 3,
        filters: Optional[Dict[str, Any]] = None,
    ) -> str:
        results = self.search_all(query, top_k=top_k, filters=filters)
        if not results:
            return ""
        lines = []
        for item in results:
            label = item["category"] or item["collection"]
            lines.append(f"- [{label}] (relevance {item['score']}): {item['text'][:320]}")
        return "\n".join(lines)

    def count(self, collection_name: Optional[str] = None) -> int:
        if collection_name:
            return int(self._collection(collection_name).count())
        return sum(int(collection.count()) for collection in self._collections.values())

    def list_entries(
        self,
        limit: int = 20,
        category: Optional[str] = None,
        collection_name: str = CHAT_COLLECTION,
    ) -> List[Dict[str, Any]]:
        where = {"category": category} if category else None
        result = self._collection(collection_name).get(
            where=where,
            limit=limit,
            include=["documents", "metadatas"],
        )
        ids = result.get("ids", [])
        documents = result.get("documents", [])
        metadatas = result.get("metadatas", [])
        items: List[Dict[str, Any]] = []
        for entry_id, document, metadata in zip(ids, documents, metadatas):
            items.append(
                {
                    "id": entry_id,
                    "text": document[:300] if isinstance(document, str) else "",
                    "category": (metadata or {}).get("category", ""),
                    "metadata": metadata or {},
                    "created_at": (metadata or {}).get("created_at", ""),
                }
            )
        items.sort(key=lambda item: item.get("created_at", ""), reverse=True)
        return items[:limit]

    def delete_entry(self, entry_id: str, collection_name: str = CHAT_COLLECTION) -> bool:
        try:
            self._collection(collection_name).delete(ids=[entry_id])
            return True
        except Exception:
            return False

    def delete_project_entries(self, project_id: str) -> bool:
        ok = True
        for collection_name in (CHAT_COLLECTION, PROJECT_MEMORY_COLLECTION, AGENT_MEMORY_COLLECTION):
            try:
                self._collection(collection_name).delete(where={"project_id": project_id})
            except Exception:
                ok = False
        return ok
