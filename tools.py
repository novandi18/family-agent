#!/usr/bin/env python3
"""Tool registry and built-in tools for Family Agents.

Provides a safe set of tools that agents can invoke during reasoning:
  - calculator      – safe math expression evaluator
  - get_datetime    – current date / time
  - memory_search   – semantic search over long-term vector memory
  - memory_store    – persist a fact / decision / insight
  - web_fetch       – fetch text from an HTTPS URL (max 4 KB)
"""
from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional
from urllib import error, request
from urllib.parse import urlparse

# ---------------------------------------------------------------------------
# Ollama-compatible tool definitions
# ---------------------------------------------------------------------------

BUILTIN_TOOL_DEFS: Dict[str, Dict[str, Any]] = {
    "calculator": {
        "type": "function",
        "function": {
            "name": "calculator",
            "description": (
                "Evaluate a mathematical expression safely. "
                "Supports +, -, *, /, **, sqrt, sin, cos, tan, log, log10, abs, round, pi, e."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "expression": {
                        "type": "string",
                        "description": "Math expression, e.g. '2 * (3 + 4)' or 'sqrt(144)'",
                    },
                },
                "required": ["expression"],
            },
        },
    },
    "get_datetime": {
        "type": "function",
        "function": {
            "name": "get_datetime",
            "description": "Get the current UTC date, time, day of week, and unix timestamp.",
            "parameters": {
                "type": "object",
                "properties": {
                    "format": {
                        "type": "string",
                        "description": "Optional Python strftime format string. Default: full JSON info.",
                    },
                },
                "required": [],
            },
        },
    },
    "memory_search": {
        "type": "function",
        "function": {
            "name": "memory_search",
            "description": (
                "Search long-term memory for relevant past conversations, decisions, "
                "and stored facts using semantic similarity."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "The search query.",
                    },
                    "top_k": {
                        "type": "number",
                        "description": "Number of results (default 3).",
                    },
                },
                "required": ["query"],
            },
        },
    },
    "memory_store": {
        "type": "function",
        "function": {
            "name": "memory_store",
            "description": (
                "Store an important fact, decision, or insight in long-term memory "
                "for future reference."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "The text to store.",
                    },
                    "category": {
                        "type": "string",
                        "description": "One of: fact, decision, preference, insight.",
                    },
                },
                "required": ["text"],
            },
        },
    },
    "web_fetch": {
        "type": "function",
        "function": {
            "name": "web_fetch",
            "description": (
                "Fetch the text content of a public web page (HTTPS only). "
                "Returns up to 4 KB of cleaned text. Use for research and fact-checking."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "The HTTPS URL to fetch.",
                    },
                },
                "required": ["url"],
            },
        },
    },
}

# ---------------------------------------------------------------------------
# Safe calculator
# ---------------------------------------------------------------------------

_CALC_NAMESPACE: Dict[str, Any] = {
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "log": math.log,
    "log10": math.log10,
    "abs": abs,
    "round": round,
    "pow": pow,
    "pi": math.pi,
    "e": math.e,
    "ceil": math.ceil,
    "floor": math.floor,
}

_CALC_SAFE_PATTERN = re.compile(r"^[\d\s\+\-\*\/\.\(\)\,\%\^a-zA-Z_]+$")


def safe_calculator(expression: str) -> str:
    expr = expression.strip()
    if len(expr) > 200:
        return "Error: expression too long (max 200 chars)"
    if not _CALC_SAFE_PATTERN.match(expr):
        return "Error: expression contains unsafe characters"
    expr = expr.replace("^", "**")
    try:
        result = eval(expr, {"__builtins__": {}}, _CALC_NAMESPACE)  # noqa: S307
        return str(result)
    except Exception as exc:
        return f"Error: {exc}"


# ---------------------------------------------------------------------------
# Date / time
# ---------------------------------------------------------------------------

def get_datetime_info(fmt: str = "") -> str:
    now = datetime.now(timezone.utc)
    if fmt:
        try:
            return now.strftime(fmt)
        except (ValueError, KeyError):
            pass
    return json.dumps({
        "utc": now.isoformat(),
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%H:%M:%S"),
        "day_of_week": now.strftime("%A"),
        "timestamp": int(now.timestamp()),
    })


# ---------------------------------------------------------------------------
# Web fetch (SSRF-hardened)
# ---------------------------------------------------------------------------

_BLOCKED_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"}
_PRIVATE_PREFIXES = ("10.", "172.16.", "172.17.", "172.18.", "172.19.",
                     "172.20.", "172.21.", "172.22.", "172.23.", "172.24.",
                     "172.25.", "172.26.", "172.27.", "172.28.", "172.29.",
                     "172.30.", "172.31.", "192.168.", "169.254.", "fd", "fe80")


def _is_private_host(hostname: str) -> bool:
    if hostname in _BLOCKED_HOSTS:
        return True
    if any(hostname.startswith(p) for p in _PRIVATE_PREFIXES):
        return True
    return False


def web_fetch(url: str, timeout: float = 15.0, max_bytes: int = 4096) -> str:
    if not url.startswith("https://"):
        return "Error: only https:// URLs are allowed"
    parsed = urlparse(url)
    hostname = (parsed.hostname or "").lower()
    if _is_private_host(hostname):
        return "Error: cannot fetch internal / private URLs"
    try:
        req = request.Request(url, headers={"User-Agent": "FamilyAgents/1.0"}, method="GET")
        with request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(max_bytes).decode("utf-8", errors="replace")
        text = re.sub(r"<[^>]+>", " ", raw)
        text = re.sub(r"\s+", " ", text).strip()
        return text[:4000] if text else "(empty page)"
    except Exception as exc:
        return f"Error fetching URL: {exc}"


# ---------------------------------------------------------------------------
# Tool Registry
# ---------------------------------------------------------------------------

class ToolRegistry:
    """Central registry that maps tool names → handlers."""

    def __init__(self, vector_memory: Optional[Any] = None) -> None:
        self.vector_memory = vector_memory
        self._handlers: Dict[str, Callable[[Dict[str, Any]], str]] = {
            "calculator": self._calc,
            "get_datetime": self._dt,
            "memory_search": self._mem_search,
            "memory_store": self._mem_store,
            "web_fetch": self._web,
        }

    def get_definitions(self) -> List[Dict[str, Any]]:
        """Return Ollama-compatible tool definition list."""
        return list(BUILTIN_TOOL_DEFS.values())

    def available_names(self) -> List[str]:
        return list(self._handlers.keys())

    def execute(self, name: str, arguments: Dict[str, Any]) -> str:
        handler = self._handlers.get(name)
        if not handler:
            return f"Error: unknown tool '{name}'"
        try:
            return handler(arguments)
        except Exception as exc:
            return f"Error executing {name}: {exc}"

    # ── handlers ─────────────────────────────────────────────────

    def _calc(self, args: Dict[str, Any]) -> str:
        return safe_calculator(args.get("expression", ""))

    def _dt(self, args: Dict[str, Any]) -> str:
        return get_datetime_info(args.get("format", ""))

    def _mem_search(self, args: Dict[str, Any]) -> str:
        if not self.vector_memory:
            return "Vector memory not initialised."
        query = args.get("query", "")
        top_k = int(args.get("top_k", 3))
        results = self.vector_memory.search(query, top_k=top_k)
        if not results:
            return "No relevant memories found."
        return json.dumps(results, ensure_ascii=False, indent=2)

    def _mem_store(self, args: Dict[str, Any]) -> str:
        if not self.vector_memory:
            return "Vector memory not initialised."
        text = args.get("text", "")
        category = args.get("category", "fact")
        if category not in ("fact", "decision", "preference", "insight"):
            category = "fact"
        entry_id = self.vector_memory.store(text, category=category)
        if entry_id:
            return f"Stored with id {entry_id}"
        return "Failed to store (embedding error)."

    def _web(self, args: Dict[str, Any]) -> str:
        return web_fetch(args.get("url", ""))
