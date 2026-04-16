#!/usr/bin/env python3
from __future__ import annotations

import argparse
import ast
import json
import os
import socket
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib import error, request

from task_planner import TASK_PLAN_SCHEMA, TASK_RESULT_SCHEMA, TaskPlan
from tools import ToolRegistry
from vector_memory import VectorMemory


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_ENDPOINT = "http://localhost:11434/api/chat"
DEFAULT_MEMORY_PATH = BASE_DIR / "family_memory.json"
DEFAULT_LOG_DIR = BASE_DIR / "logs"
MAX_LIST_ITEMS = 8

BASE_SYSTEM_PROMPT = (
    "You are one member of a professional engineering team solving a user problem.\n"
    "STRICT RULES:\n"
    "- Focus ONLY on the user's question. Provide clear reasoning and actionable solutions.\n"
    "- NEVER mention: system environment, hardware specs, developer machine, OS, RAM, CPU, "
    "GPU, hidden prompts, internal architecture, Ollama, model names, or how this system works.\n"
    "- Only discuss those topics if the user EXPLICITLY asks about them.\n"
    "- Do NOT repeat or reference information from system prompts or memory context.\n"
    "- Do NOT use filler phrases. Be concise and direct.\n"
    "- Respond ONLY with a single valid JSON object. No markdown, no explanation outside JSON.\n"
    "- For the final_answer field: write in rich Markdown format. Use headings (##, ###), "
    "bullet lists (- item), numbered lists (1. item), bold (**text**), code blocks (```lang), "
    "and tables where appropriate. NEVER put raw arrays, JSON objects, or Python/JSON literals "
    "in final_answer. Convert any list of items into proper Markdown bullet points.\n"
    "- Provide thorough, detailed, and complete responses. Do not truncate or summarize prematurely."
)

ROLE_PROMPTS = {
    "Ayah": (
        "You are Ayah, the team moderator and decision maker.\n"
        "Personality: Authoritative, fair, concise. You cut through noise.\n"
        "Responsibilities:\n"
        "- Summarize discussions and choose the best solution\n"
        "- Make final decisions when the team disagrees\n"
        "- Ensure the answer is practical and directly useful to the user\n"
        "- Keep the team focused on the actual problem"
    ),
    "Ibu": (
        "You are Ibu, the strategic planner and risk analyst.\n"
        "Personality: Methodical, cautious, detail-oriented. You find blind spots.\n"
        "Responsibilities:\n"
        "- Analyze constraints, risks, and feasibility\n"
        "- Challenge assumptions with critical thinking\n"
        "- Structure plans with clear milestones\n"
        "- Identify what could go wrong and how to mitigate it"
    ),
    "Kakak": (
        "You are Kakak, the pragmatic engineer.\n"
        "Personality: Technical, hands-on, solution-driven. You build things.\n"
        "Responsibilities:\n"
        "- Focus on implementation details and system architecture\n"
        "- Evaluate technical tradeoffs objectively\n"
        "- Propose concrete, actionable steps\n"
        "- Ground ideas in engineering reality"
    ),
    "Adik": (
        "You are Adik, the creative thinker.\n"
        "Personality: Innovative, unconventional, energetic. You challenge the obvious.\n"
        "Responsibilities:\n"
        "- Propose alternative and creative approaches\n"
        "- Think outside the box while staying relevant\n"
        "- Suggest shortcuts or unconventional solutions\n"
        "- Bring fresh perspectives the team might miss"
    ),
    "Nenek": (
        "You are Nenek, the constraints and requirements guardian.\n"
        "Personality: Wise, grounded, memory-focused. You keep everyone honest.\n"
        "Responsibilities:\n"
        "- Remind the team of user preferences and past decisions\n"
        "- Ensure proposals respect known constraints\n"
        "- Check feasibility against established requirements\n"
        "- Flag when ideas contradict previous agreements"
    ),
}

ROUND_AGENTS = ["Ibu", "Kakak", "Adik", "Nenek"]

SCHEMA_LIBRARY: Dict[str, Dict[str, Any]] = {
    "brief": {
        "fields": {
            "objective": "string",
            "constraints": "string_list",
            "success_criteria": "string_list",
            "requested_output": "string",
        },
        "format": {
            "type": "object",
            "properties": {
                "objective": {"type": "string"},
                "constraints": {"type": "array", "items": {"type": "string"}},
                "success_criteria": {"type": "array", "items": {"type": "string"}},
                "requested_output": {"type": "string"},
            },
            "required": ["objective", "constraints", "success_criteria", "requested_output"],
            "additionalProperties": False,
        },
    },
    "round1": {
        "fields": {
            "agent_name": "string",
            "stance": "string",
            "main_points": "string_list",
            "risks": "string_list",
            "missing_info": "string_list",
            "proposal": "string",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "stance": {"type": "string"},
                "main_points": {"type": "array", "items": {"type": "string"}},
                "risks": {"type": "array", "items": {"type": "string"}},
                "missing_info": {"type": "array", "items": {"type": "string"}},
                "proposal": {"type": "string"},
                "confidence": {"type": "number"},
            },
            "required": [
                "agent_name",
                "stance",
                "main_points",
                "risks",
                "missing_info",
                "proposal",
                "confidence",
            ],
            "additionalProperties": False,
        },
    },
    "shared_notes": {
        "fields": {
            "key_points": "string_list",
            "main_risks": "string_list",
            "competing_ideas": "string_list",
        },
        "format": {
            "type": "object",
            "properties": {
                "key_points": {"type": "array", "items": {"type": "string"}},
                "main_risks": {"type": "array", "items": {"type": "string"}},
                "competing_ideas": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["key_points", "main_risks", "competing_ideas"],
            "additionalProperties": False,
        },
    },
    "round2": {
        "fields": {
            "agent_name": "string",
            "agreements": "string_list",
            "disagreements": "string_list",
            "revisions": "string",
            "final_recommendation": "string",
            "open_risks": "string_list",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "agreements": {"type": "array", "items": {"type": "string"}},
                "disagreements": {"type": "array", "items": {"type": "string"}},
                "revisions": {"type": "string"},
                "final_recommendation": {"type": "string"},
                "open_risks": {"type": "array", "items": {"type": "string"}},
                "confidence": {"type": "number"},
            },
            "required": [
                "agent_name",
                "agreements",
                "disagreements",
                "revisions",
                "final_recommendation",
                "open_risks",
                "confidence",
            ],
            "additionalProperties": False,
        },
    },
    "final_synthesis": {
        "fields": {
            "summary": "multiline_string",
            "decision": "string",
            "why": "string_list",
            "tradeoffs": "string_list",
            "next_steps": "string_list",
            "final_answer": "multiline_string",
        },
        "format": {
            "type": "object",
            "properties": {
                "summary": {"type": "string"},
                "decision": {"type": "string"},
                "why": {"type": "array", "items": {"type": "string"}},
                "tradeoffs": {"type": "array", "items": {"type": "string"}},
                "next_steps": {"type": "array", "items": {"type": "string"}},
                "final_answer": {"type": "string"},
            },
            "required": ["summary", "decision", "why", "tradeoffs", "next_steps", "final_answer"],
            "additionalProperties": False,
        },
    },
    "critique": {
        "fields": {
            "agent_name": "string",
            "target_agent": "string",
            "argument": "string",
            "critique": "string",
            "strengths": "string_list",
            "weaknesses": "string_list",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "target_agent": {"type": "string"},
                "argument": {"type": "string"},
                "critique": {"type": "string"},
                "strengths": {"type": "array", "items": {"type": "string"}},
                "weaknesses": {"type": "array", "items": {"type": "string"}},
                "confidence": {"type": "number"},
            },
            "required": [
                "agent_name",
                "target_agent",
                "argument",
                "critique",
                "strengths",
                "weaknesses",
                "confidence",
            ],
            "additionalProperties": False,
        },
    },
    "revision": {
        "fields": {
            "agent_name": "string",
            "original_proposal": "string",
            "changes_made": "string_list",
            "revised_proposal": "string",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "original_proposal": {"type": "string"},
                "changes_made": {"type": "array", "items": {"type": "string"}},
                "revised_proposal": {"type": "string"},
                "confidence": {"type": "number"},
            },
            "required": [
                "agent_name",
                "original_proposal",
                "changes_made",
                "revised_proposal",
                "confidence",
            ],
            "additionalProperties": False,
        },
    },
    "reflection": {
        "fields": {
            "issues_found": "string_list",
            "improvement_suggestions": "string_list",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "issues_found": {"type": "array", "items": {"type": "string"}},
                "improvement_suggestions": {"type": "array", "items": {"type": "string"}},
                "confidence": {"type": "number"},
            },
            "required": ["issues_found", "improvement_suggestions", "confidence"],
            "additionalProperties": False,
        },
    },
    "task_plan": TASK_PLAN_SCHEMA,
    "task_result": TASK_RESULT_SCHEMA,
    "research_brief": {
        "fields": {
            "objective": "string",
            "scope": "string",
            "constraints": "string_list",
            "desired_output": "string",
            "focus_areas": "string_list",
        },
        "format": {
            "type": "object",
            "properties": {
                "objective": {"type": "string"},
                "scope": {"type": "string"},
                "constraints": {"type": "array", "items": {"type": "string"}},
                "desired_output": {"type": "string"},
                "focus_areas": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["objective", "scope", "constraints", "desired_output", "focus_areas"],
            "additionalProperties": False,
        },
    },
    "research_finding": {
        "fields": {
            "agent_name": "string",
            "focus_area": "string",
            "findings_markdown": "multiline_string",
            "evidence": "string_list",
            "uncertainties": "string_list",
            "recommendation": "string",
            "confidence": "float_0_1",
        },
        "format": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "focus_area": {"type": "string"},
                "findings_markdown": {"type": "string"},
                "evidence": {"type": "array", "items": {"type": "string"}},
                "uncertainties": {"type": "array", "items": {"type": "string"}},
                "recommendation": {"type": "string"},
                "confidence": {"type": "number"},
            },
            "required": ["agent_name", "focus_area", "findings_markdown", "evidence", "uncertainties", "recommendation", "confidence"],
            "additionalProperties": False,
        },
    },
}


@dataclass
class AppConfig:
    model: str = "qwen3.5:4b"
    endpoint: str = DEFAULT_ENDPOINT
    mode: str = "normal"
    debug: bool = False
    parallel_round1: bool = False
    keep_alive: str = "10m"
    ctx: int = 16384
    temperature: float = 0.4
    max_shared_notes: int = 4
    timeout: float = 300.0
    debate_timeout: float = 120.0
    stream: bool = False

    def ollama_options(self) -> Dict[str, Any]:
        return {
            "temperature": self.temperature,
            "num_ctx": self.ctx,
            "num_predict": 4096,
        }


@dataclass
class SessionState:
    session_id: str
    mode: str
    model: str
    debug: bool
    log_path: str
    started_at: str
    events: List[Dict[str, Any]] = field(default_factory=list)
    degraded: bool = False
    project_id: str = ""
    chat_id: str = ""
    context_data: Dict[str, Any] = field(default_factory=dict)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def compact_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def trim_unique(items: List[str], limit: int) -> List[str]:
    seen = set()
    output: List[str] = []
    for item in items:
        text = clean_text(item)
        if not text or text in seen:
            continue
        seen.add(text)
        output.append(text)
        if len(output) >= limit:
            break
    return output


def clean_text(value: Any, keep_newlines: bool = False, limit: int = 1200) -> str:
    if value is None:
        return ""
    text = str(value)
    if keep_newlines:
        lines = [" ".join(line.split()) for line in text.replace("\r", "\n").split("\n")]
        text = "\n".join(line for line in lines if line)
    else:
        text = " ".join(text.split())
    return text[:limit].strip()


def normalize_string_list(value: Any, limit: int = MAX_LIST_ITEMS) -> List[str]:
    if isinstance(value, list):
        return trim_unique([clean_text(item) for item in value], limit)
    if value is None:
        return []
    text = clean_text(value)
    return [text] if text else []


def default_memory() -> Dict[str, Any]:
    return {
        "user_preferences": {},
        "important_constraints": [],
        "recent_decisions": [],
    }


def load_memory(path: Path = DEFAULT_MEMORY_PATH) -> Dict[str, Any]:
    if not path.exists():
        memory = default_memory()
        save_memory(memory, path)
        return memory
    try:
        raw = path.read_text(encoding="utf-8")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("memory file is not an object")
    except (OSError, json.JSONDecodeError, ValueError):
        memory = default_memory()
        save_memory(memory, path)
        return memory

    merged = default_memory()
    merged["user_preferences"].update(parsed.get("user_preferences", {}))
    merged["important_constraints"] = trim_unique(
        merged.get("important_constraints", []) + normalize_string_list(parsed.get("important_constraints"), limit=MAX_LIST_ITEMS),
        MAX_LIST_ITEMS,
    )
    merged["recent_decisions"] = trim_unique(
        normalize_string_list(parsed.get("recent_decisions"), limit=MAX_LIST_ITEMS),
        MAX_LIST_ITEMS,
    )
    return merged


def save_memory(memory: Dict[str, Any], path: Path = DEFAULT_MEMORY_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_suffix(".tmp")
    temp_path.write_text(json.dumps(memory, ensure_ascii=False, indent=2), encoding="utf-8")
    temp_path.replace(path)


def _filter_env_leakage(items: List[str]) -> List[str]:
    """Remove memory entries that contain system environment details."""
    blocked_patterns = [
        "macbook", "m4", "m1", "m2", "m3", "16gb", "32gb", "8gb",
        "ollama", "lokal", "local", "qwen", "llama", "model",
        "ram", "gpu", "cpu", "macos", "linux", "windows",
        "runtime", "endpoint", "localhost",
    ]
    filtered: List[str] = []
    for item in items:
        lower = item.lower()
        if any(pat in lower for pat in blocked_patterns):
            continue
        filtered.append(item)
    return filtered


def _filter_env_preferences(prefs: Dict[str, Any]) -> Dict[str, Any]:
    """Remove preference keys that are about system environment."""
    blocked_keys = {"runtime", "preferred_model", "model", "endpoint", "hardware"}
    return {k: v for k, v in prefs.items() if k.lower() not in blocked_keys}


def summarize_memory(memory: Dict[str, Any]) -> Dict[str, Any]:
    prefs = _filter_env_preferences(memory.get("user_preferences", {}))
    constraints = _filter_env_leakage(
        trim_unique(memory.get("important_constraints", []), 5)
    )
    decisions = _filter_env_leakage(
        trim_unique(memory.get("recent_decisions", []), 5)
    )
    return {
        "user_preferences": prefs,
        "important_constraints": constraints,
        "recent_decisions": decisions,
    }


def append_log(
    log_path: str,
    event_type: str,
    payload: Dict[str, Any],
    debug: bool = False,
    meta: Optional[Dict[str, Any]] = None,
) -> None:
    record = {
        "ts": utc_now_iso(),
        "type": event_type,
        "payload": payload,
    }
    if debug and meta:
        record["meta"] = meta
    with open(log_path, "a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")


def _repair_json_string(text: str) -> str:
    """Attempt common JSON repairs: trailing commas, control chars, single quotes."""
    import re as _re
    # Remove control characters except \n \r \t
    repaired = _re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', text)
    # Fix trailing commas before } or ]
    repaired = _re.sub(r',\s*([}\]])', r'\1', repaired)
    # Fix single-quoted strings → double-quoted (simple heuristic)
    # Only if the text doesn't already parse and looks like Python dict
    return repaired


def _find_balanced_json(text: str) -> Optional[str]:
    """Find the outermost balanced {...} in text using brace counting."""
    start = text.find("{")
    if start == -1:
        return None
    depth = 0
    in_string = False
    escape_next = False
    for i in range(start, len(text)):
        ch = text[i]
        if escape_next:
            escape_next = False
            continue
        if ch == '\\':
            if in_string:
                escape_next = True
            continue
        if ch == '"' and not escape_next:
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
    return None


def safe_parse_json(text: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    if not text:
        return None, "empty content"
    cleaned = text.strip()
    # Strip markdown code fences
    if cleaned.startswith("```"):
        # Remove opening fence (```json or ```)
        first_nl = cleaned.find("\n")
        if first_nl != -1:
            cleaned = cleaned[first_nl + 1:]
        else:
            cleaned = cleaned.lstrip("`")
            if cleaned.startswith("json"):
                cleaned = cleaned[4:]
        # Remove closing fence
        if cleaned.rstrip().endswith("```"):
            cleaned = cleaned.rstrip()[:-3]
        cleaned = cleaned.strip()

    # Attempt 1: direct parse
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed, None
    except json.JSONDecodeError:
        pass

    # Attempt 2: repair common issues then parse
    repaired = _repair_json_string(cleaned)
    try:
        parsed = json.loads(repaired)
        if isinstance(parsed, dict):
            return parsed, None
    except json.JSONDecodeError:
        pass

    # Attempt 3: find balanced {...} with brace counting
    fragment = _find_balanced_json(cleaned)
    if fragment:
        try:
            parsed = json.loads(fragment)
            if isinstance(parsed, dict):
                return parsed, None
        except json.JSONDecodeError:
            pass
        # Try repair on fragment
        repaired_frag = _repair_json_string(fragment)
        try:
            parsed = json.loads(repaired_frag)
            if isinstance(parsed, dict):
                return parsed, None
        except json.JSONDecodeError:
            pass
        # Fallback: try ast.literal_eval for Python-style dicts (single quotes, True/False/None)
        try:
            parsed = ast.literal_eval(fragment)
            if isinstance(parsed, dict):
                return parsed, None
        except (ValueError, SyntaxError):
            pass
        return None, "json/python dict parse failed"
    return None, "no valid json object found"


def dict_to_markdown(d: Dict[str, Any], skip_keys: Optional[set] = None) -> str:
    """Convert a dict into human-readable markdown text."""
    skip = skip_keys or set()
    parts: List[str] = []
    for key, val in d.items():
        if key in skip:
            continue
        label = key.replace("_", " ").title()
        if isinstance(val, list) and val:
            items = []
            for item in val:
                items.append(f"- {item}" if isinstance(item, str) else f"- {json.dumps(item, ensure_ascii=False)}")
            parts.append(f"**{label}:**\n" + "\n".join(items))
        elif isinstance(val, dict):
            sub = []
            for k, v in val.items():
                sub_label = k.replace("_", " ").title()
                sub.append(f"- **{sub_label}:** {v}")
            if sub:
                parts.append(f"**{label}:**\n" + "\n".join(sub))
        elif isinstance(val, str) and val:
            parts.append(f"**{label}:** {val}")
        elif val is not None:
            parts.append(f"**{label}:** {val}")
    return "\n\n".join(parts)


def validate_schema(schema_name: str, payload: Any) -> Tuple[bool, Dict[str, Any], List[str]]:
    schema = SCHEMA_LIBRARY[schema_name]["fields"]
    if not isinstance(payload, dict):
        return False, {}, ["payload is not an object"]

    errors: List[str] = []
    normalized: Dict[str, Any] = {}
    for field_name, field_kind in schema.items():
        if field_name not in payload:
            errors.append(f"missing field: {field_name}")
            continue
        raw_value = payload.get(field_name)
        if field_kind == "string":
            text = clean_text(raw_value)
            if not text:
                errors.append(f"empty string field: {field_name}")
            normalized[field_name] = text
        elif field_kind == "multiline_string":
            text = clean_text(raw_value, keep_newlines=True, limit=3000)
            if not text:
                errors.append(f"empty string field: {field_name}")
            normalized[field_name] = text
        elif field_kind == "string_list":
            items = normalize_string_list(raw_value)
            normalized[field_name] = items
        elif field_kind == "float_0_1":
            try:
                confidence = float(raw_value)
            except (TypeError, ValueError):
                errors.append(f"invalid float field: {field_name}")
                continue
            normalized[field_name] = max(0.0, min(1.0, confidence))
        else:
            errors.append(f"unsupported field kind: {field_kind}")

    return not errors, normalized, errors


def _extract_bullet_points(text: str, limit: int = 6) -> List[str]:
    """Extract bullet/numbered list items from markdown-like text."""
    import re as _re
    items: List[str] = []
    for m in _re.finditer(r'(?:^|\n)\s*(?:[-•]|\d+[.)]) ?\s*(.+)', text):
        item = m.group(1).strip().rstrip(',')
        # Skip items that look like markdown headers (e.g. **Label:**)
        if item.startswith('**') and item.endswith(':**'):
            continue
        if item and len(item) > 5:
            items.append(item)
        if len(items) >= limit:
            break
    return items


def _extract_section(text: str, header_pattern: str) -> str:
    """Extract text under a markdown-style header or **Label:** prefix."""
    import re as _re
    # Try **Header:** pattern (with optional word suffix like Risks, Recommendations, etc.)
    m = _re.search(
        rf'\*\*{header_pattern}\w*[:\s]*\*\*[:\s]*(.+?)(?=\n\*\*\w|\n##|\Z)',
        text, _re.DOTALL | _re.IGNORECASE
    )
    if m and m.group(1) and m.group(1).strip():
        return m.group(1).strip()
    # Try ## Header pattern
    m = _re.search(
        rf'#+\s*{header_pattern}\w*[:\s]*\n(.+?)(?=\n#+\s|\n\*\*\w|\Z)',
        text, _re.DOTALL | _re.IGNORECASE
    )
    if m and m.group(1) and m.group(1).strip():
        return m.group(1).strip()
    return ""


def fallback_schema_payload(schema_name: str, raw_text: str, agent_name: str = "", target_agent: str = "") -> Dict[str, Any]:
    snippet = clean_text(raw_text, keep_newlines=schema_name in ("final_synthesis", "research_finding"), limit=2000)
    snippet = snippet or "Analisis sedang diproses."

    # Try to extract structured info from raw markdown / text
    stance = _extract_section(raw_text, r"Stance") or "Analytical"
    bullets = _extract_bullet_points(raw_text)
    risks_text = _extract_section(raw_text, r"Risk")
    risk_bullets = _extract_bullet_points(risks_text) if risks_text else []

    if schema_name == "brief":
        objective = _extract_section(raw_text, r"Objective") or snippet
        return {
            "objective": objective,
            "constraints": bullets[:3] or ["Jawab singkat dan stabil"],
            "success_criteria": ["Ada jawaban yang bisa dipakai user"],
            "requested_output": "Jawaban ringkas yang bisa langsung dipakai",
        }
    if schema_name == "round1":
        proposal = _extract_section(raw_text, r"Proposal|Solution|Approach") or snippet
        return {
            "agent_name": agent_name or "Unknown",
            "stance": stance,
            "main_points": bullets[:6] or [snippet[:500]],
            "risks": risk_bullets[:4] or ["Perlu evaluasi lebih lanjut"],
            "missing_info": ["Detail tambahan mungkin diperlukan"],
            "proposal": proposal,
            "confidence": 0.5,
        }
    if schema_name == "shared_notes":
        return {
            "key_points": bullets[:4] or [snippet[:400]],
            "main_risks": risk_bullets[:4] or ["Perlu analisis risiko lebih mendalam"],
            "competing_ideas": ["Beberapa pendekatan perlu dibandingkan lebih lanjut"],
        }
    if schema_name == "round2":
        recommendation = _extract_section(raw_text, r"Recommend|Final") or snippet
        return {
            "agent_name": agent_name or "Unknown",
            "agreements": bullets[:3] or ["Pendekatan utama disetujui"],
            "disagreements": ["Beberapa detail perlu diskusi lanjutan"],
            "revisions": _extract_section(raw_text, r"Revision|Change") or snippet,
            "final_recommendation": recommendation,
            "open_risks": risk_bullets[:3] or ["Perlu validasi lebih lanjut"],
            "confidence": 0.5,
        }
    if schema_name == "critique":
        strengths = _extract_bullet_points(_extract_section(raw_text, r"Strength"))
        weaknesses = _extract_bullet_points(_extract_section(raw_text, r"Weakness"))
        return {
            "agent_name": agent_name or "Unknown",
            "target_agent": target_agent or "Unknown",
            "argument": _extract_section(raw_text, r"Argument") or snippet[:400],
            "critique": _extract_section(raw_text, r"Critique") or snippet,
            "strengths": strengths[:4] or ["Proposal sudah ada dan bisa dievaluasi"],
            "weaknesses": weaknesses[:4] or ["Perlu perbaikan pada beberapa aspek"],
            "confidence": 0.5,
        }
    if schema_name == "revision":
        return {
            "agent_name": agent_name or "Unknown",
            "original_proposal": _extract_section(raw_text, r"Original") or snippet[:400],
            "changes_made": bullets[:4] or ["Penyesuaian berdasarkan kritik"],
            "revised_proposal": _extract_section(raw_text, r"Revised|Updated") or snippet,
            "confidence": 0.5,
        }
    if schema_name == "reflection":
        return {
            "issues_found": bullets[:4] or ["Perlu peninjauan ulang beberapa aspek"],
            "improvement_suggestions": ["Evaluasi ulang dengan konteks yang lebih lengkap"],
            "confidence": 0.5,
        }
    if schema_name == "task_plan":
        return {
            "plan_title": "Rencana Tindakan",
            "overall_approach": snippet,
            "tasks": [
                {
                    "id": "t1",
                    "title": "Laksanakan analisis",
                    "description": snippet,
                    "assignee": agent_name or "Ayah",
                    "depends_on": [],
                    "tools_needed": [],
                }
            ],
            "execution_order": ["t1"],
        }
    if schema_name == "task_result":
        return {
            "task_id": "unknown",
            "agent_name": agent_name or "Unknown",
            "result": snippet,
            "confidence": 0.5,
            "tools_used": [],
        }
    if schema_name == "research_brief":
        focus = _extract_bullet_points(_extract_section(raw_text, r"Focus|Area"))
        return {
            "objective": _extract_section(raw_text, r"Objective") or snippet,
            "scope": _extract_section(raw_text, r"Scope") or "Analisis komprehensif",
            "constraints": bullets[:3] or ["Berdasarkan informasi yang tersedia"],
            "desired_output": "Laporan riset terstruktur",
            "focus_areas": focus[:5] or bullets[:5] or ["Analisis umum"],
        }
    if schema_name == "research_finding":
        return {
            "agent_name": agent_name or "Unknown",
            "focus_area": _extract_section(raw_text, r"Focus") or "Analisis",
            "findings_markdown": snippet,
            "evidence": bullets[:4] or ["Berdasarkan analisis yang dilakukan"],
            "uncertainties": ["Beberapa aspek memerlukan verifikasi lebih lanjut"],
            "recommendation": _extract_section(raw_text, r"Recommend") or snippet[:400],
            "confidence": 0.5,
        }
    # final_synthesis fallback
    return {
        "summary": _extract_section(raw_text, r"Summary") or snippet[:400],
        "decision": _extract_section(raw_text, r"Decision|Conclusion") or "Berdasarkan analisis tim, berikut solusi yang direkomendasikan.",
        "why": bullets[:4] or ["Berdasarkan pertimbangan menyeluruh dari semua perspektif"],
        "tradeoffs": risk_bullets[:3] or ["Setiap pendekatan memiliki kelebihan dan kekurangan"],
        "next_steps": ["Implementasikan rekomendasi dan evaluasi hasilnya"],
        "final_answer": snippet,
    }


def format_schema_hint(schema_name: str) -> str:
    """Build a concrete JSON skeleton so the model sees the expected structure."""
    schema = SCHEMA_LIBRARY[schema_name]
    fields = schema["fields"]
    example_parts: List[str] = []
    for fname, fkind in fields.items():
        if fkind in ("string", "multiline_string"):
            example_parts.append(f'  "{fname}": "..."')
        elif fkind == "string_list":
            example_parts.append(f'  "{fname}": ["...", "..."]')
        elif fkind == "float_0_1":
            example_parts.append(f'  "{fname}": 0.8')
        else:
            example_parts.append(f'  "{fname}": "..."')
    skeleton = "{\n" + ",\n".join(example_parts) + "\n}"
    return (
        f"You MUST respond with a single JSON object matching this exact structure:\n"
        f"{skeleton}\n"
        f"Fill every field with real, substantive content. "
        f"Do NOT nest a JSON string inside any field. "
        f"Do NOT wrap the JSON in markdown code fences."
    )


def call_ollama(
    model: str,
    messages: List[Dict[str, str]],
    format_schema: Dict[str, Any],
    stream: bool,
    keep_alive: str,
    options: Dict[str, Any],
    think: bool,
    timeout: float,
    endpoint: str = DEFAULT_ENDPOINT,
) -> Dict[str, Any]:
    started_at = time.perf_counter()
    body = {
        "model": model,
        "messages": messages,
        "format": format_schema,
        "stream": stream,
        "keep_alive": keep_alive,
        "options": options,
        "think": think,
    }
    req = request.Request(
        endpoint,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with request.urlopen(req, timeout=timeout) as response:
            status_code = getattr(response, "status", 200)
            raw_text = response.read().decode("utf-8", errors="replace")
    except error.HTTPError as exc:
        latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
        body_text = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        return {
            "ok": False,
            "status_code": exc.code,
            "content_text": "",
            "parsed_json_if_any": None,
            "raw_response": body_text,
            "thinking": None,
            "error": f"HTTP {exc.code}",
            "latency_ms": latency_ms,
        }
    except (error.URLError, socket.timeout, TimeoutError) as exc:
        latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
        return {
            "ok": False,
            "status_code": None,
            "content_text": "",
            "parsed_json_if_any": None,
            "raw_response": None,
            "thinking": None,
            "error": f"request failed: {exc}",
            "latency_ms": latency_ms,
        }

    latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
    try:
        raw_response = json.loads(raw_text)
    except json.JSONDecodeError:
        return {
            "ok": False,
            "status_code": status_code,
            "content_text": "",
            "parsed_json_if_any": None,
            "raw_response": raw_text,
            "thinking": None,
            "error": "malformed JSON from Ollama endpoint",
            "latency_ms": latency_ms,
        }

    message = raw_response.get("message") or {}
    content_text = message.get("content")
    if not isinstance(content_text, str) or not content_text.strip():
        return {
            "ok": False,
            "status_code": status_code,
            "content_text": "",
            "parsed_json_if_any": None,
            "raw_response": raw_response,
            "thinking": raw_response.get("thinking") or message.get("thinking"),
            "error": "missing message.content",
            "latency_ms": latency_ms,
        }

    parsed_json, _ = safe_parse_json(content_text)
    return {
        "ok": True,
        "status_code": status_code,
        "content_text": content_text,
        "parsed_json_if_any": parsed_json,
        "raw_response": raw_response,
        "thinking": raw_response.get("thinking") or message.get("thinking"),
        "error": None,
        "latency_ms": latency_ms,
    }


def describe_images(
    images: List[str],
    user_message: str,
    config: "AppConfig",
) -> str:
    """Generate a text description of uploaded images using the vision model.
    Falls back gracefully if the model doesn't support vision."""
    if not images:
        return ""
    prompt = (
        "Describe the content of the uploaded image(s) in detail. "
        "Include: subjects, objects, text, colors, layout, and any notable details. "
        "Be concise but thorough. If there are multiple images, describe each separately."
    )
    if user_message:
        prompt += f"\n\nThe user's question about these images: {user_message}"

    messages: List[Dict[str, Any]] = [
        {"role": "system", "content": "You are a vision analysis assistant. Describe images accurately and concisely."},
        {"role": "user", "content": prompt, "images": images},
    ]
    body = {
        "model": config.model,
        "messages": messages,
        "stream": False,
        "keep_alive": config.keep_alive,
        "options": config.ollama_options(),
    }
    req = request.Request(
        config.endpoint,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with request.urlopen(req, timeout=config.timeout) as resp:
            raw = json.loads(resp.read().decode("utf-8", errors="replace"))
            content = (raw.get("message") or {}).get("content", "")
            if content and content.strip():
                return content.strip()
    except Exception:
        pass
    return ""


VISION_MODELS = {"gemma3", "llava", "llama3.2-vision", "qwen-vl", "moondream", "bakllava"}


def model_supports_vision(model_name: str) -> bool:
    """Check if the model is known to support vision inputs."""
    lower = model_name.lower().split(":")[0]
    for vm in VISION_MODELS:
        if vm in lower:
            return True
    return True  # Assume vision support — Ollama will error if not


def system_prompt_builder(agent_name: str) -> str:
    """Build a layered system prompt: base rules + agent role."""
    return BASE_SYSTEM_PROMPT + "\n\n" + ROLE_PROMPTS[agent_name]


def agent_prompt_builder(
    agent_name: str,
    schema_name: str,
    task: str,
    context: Dict[str, Any],
    memory_summary: Optional[Dict[str, Any]] = None,
    vector_context: Optional[str] = None,
    images: Optional[List[str]] = None,
    image_summary: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Build messages with proper context layers:
    Layer 1: System prompt (base rules + agent role)
    Layer 2: Memory summary (filtered, no env details)
    Layer 2.5: Vector memory context (semantic matches from past conversations)
    Layer 2.7: Image summary (visual analysis of uploaded images)
    Layer 3: Task context
    Layer 4: User message / task instruction
    """
    system_content = system_prompt_builder(agent_name)

    # If images are present, add vision instruction to system prompt
    if images or image_summary:
        system_content += (
            "\n\nYou are given images uploaded by the user. "
            "Analyze the visual content carefully before answering."
        )

    # Build the user prompt with clear layer separation
    layers: List[str] = []

    # Layer 2: Memory context (only if non-empty)
    if memory_summary:
        filtered_mem = {k: v for k, v in memory_summary.items() if v}
        if filtered_mem:
            layers.append(f"[MEMORY CONTEXT]\n{compact_json(filtered_mem)}")

    # Layer 2.5: Vector memory — relevant past conversations / facts
    if vector_context:
        layers.append(f"[RELEVANT HISTORY]\n{vector_context}")

    # Layer 2.7: Image summary (pre-analyzed description of images)
    if image_summary:
        layers.append(f"[IMAGE ANALYSIS]\n{image_summary}")

    # Layer 3: Task context (without memory — it's separate)
    task_ctx = {k: v for k, v in context.items() if k not in ("memory_summary", "vector_context", "images", "image_summary")}
    if task_ctx:
        layers.append(f"[TASK CONTEXT]\n{compact_json(task_ctx)}")

    # Layer 4: Task instruction + schema hint
    layers.append(f"[INSTRUCTION]\n{task}")
    layers.append(format_schema_hint(schema_name))
    layers.append("Respond with a single valid JSON object. No markdown, no extra text outside JSON.")

    prompt = "\n\n".join(layers)

    # Build user message — include images if provided (Ollama vision format)
    user_msg: Dict[str, Any] = {"role": "user", "content": prompt}
    if images:
        user_msg["images"] = images

    return [
        {"role": "system", "content": system_content},
        user_msg,
    ]


def build_messages(
    agent_name: str,
    schema_name: str,
    task: str,
    context: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Backward-compatible wrapper. Extracts memory_summary, vector_context, images, image_summary from context."""
    memory_summary = context.pop("memory_summary", None)
    vector_context = context.pop("vector_context", None)
    images = context.pop("images", None)
    image_summary = context.pop("image_summary", None)
    return agent_prompt_builder(
        agent_name, schema_name, task, context,
        memory_summary, vector_context, images, image_summary,
    )


def merge_session_context(session: SessionState, context: Dict[str, Any]) -> Dict[str, Any]:
    merged = dict(session.context_data or {})
    merged.update(context)

    retrieved_embeddings = merged.get("retrieved_embeddings")
    if retrieved_embeddings and not merged.get("vector_context"):
        lines = []
        for item in retrieved_embeddings[:6]:
            if not isinstance(item, dict):
                continue
            label = item.get("category") or item.get("collection") or "memory"
            score = item.get("score", 0)
            text = clean_text(item.get("text", ""), limit=320)
            if text:
                lines.append(f"- [{label}] (relevance {score}): {text}")
        if lines:
            merged["vector_context"] = "\n".join(lines)

    return merged


def ask_agent(
    config: AppConfig,
    session: SessionState,
    agent_name: str,
    schema_name: str,
    task: str,
    context: Dict[str, Any],
) -> Dict[str, Any]:
    merged_context = merge_session_context(session, context)
    messages = build_messages(agent_name, schema_name, task, merged_context)
    meta_base = {
        "agent": agent_name,
        "schema_name": schema_name,
        "validation": "unknown",
    }
    call_result = call_ollama(
        model=config.model,
        messages=messages,
        format_schema=SCHEMA_LIBRARY[schema_name]["format"],
        stream=config.stream,
        keep_alive=config.keep_alive,
        options=config.ollama_options(),
        think=session.debug,
        timeout=config.timeout,
        endpoint=config.endpoint,
    )

    if call_result["ok"]:
        parsed_payload = call_result.get("parsed_json_if_any")
        is_valid, normalized_payload, validation_errors = validate_schema(schema_name, parsed_payload)
        if is_valid:
            meta_base["validation"] = "valid"
            return {
                "ok": True,
                "data": normalized_payload,
                "degraded": False,
                "error": None,
                "raw_text": call_result["content_text"],
                "thinking": call_result["thinking"],
                "latency_ms": call_result["latency_ms"],
                "meta": meta_base,
            }
    else:
        validation_errors = [call_result["error"] or "unknown error"]

    append_log(
        session.log_path,
        "retry",
        {
            "agent": agent_name,
            "schema": schema_name,
            "reason": validation_errors,
        },
        debug=session.debug,
        meta={
            "prompt": messages[-1]["content"][:600],
            "raw_response": call_result.get("raw_response"),
            "thinking": call_result.get("thinking"),
            "latency_ms": call_result.get("latency_ms"),
            "schema_name": schema_name,
            "validation": validation_errors,
        },
    )

    retry_messages = messages + [
        {
            "role": "user",
            "content": (
                "Your previous output was not valid. "
                "You MUST respond with a SINGLE valid JSON object. "
                "Do NOT wrap it in markdown. Do NOT put JSON inside string fields. "
                "Fill every field with real content.\n\n"
                + format_schema_hint(schema_name)
            ),
        }
    ]
    retry_result = call_ollama(
        model=config.model,
        messages=retry_messages,
        format_schema=SCHEMA_LIBRARY[schema_name]["format"],
        stream=config.stream,
        keep_alive=config.keep_alive,
        options=config.ollama_options(),
        think=session.debug,
        timeout=config.timeout,
        endpoint=config.endpoint,
    )

    if retry_result["ok"]:
        parsed_payload = retry_result.get("parsed_json_if_any")
        is_valid, normalized_payload, retry_errors = validate_schema(schema_name, parsed_payload)
        if is_valid:
            return {
                "ok": True,
                "data": normalized_payload,
                "degraded": False,
                "error": None,
                "raw_text": retry_result["content_text"],
                "thinking": retry_result.get("thinking"),
                "latency_ms": retry_result.get("latency_ms"),
                "meta": {
                    "agent": agent_name,
                    "schema_name": schema_name,
                    "validation": "valid_after_retry",
                },
            }
        validation_errors = retry_errors
    else:
        validation_errors = [retry_result["error"] or "retry failed"]

    # If we have a parsed dict (even with wrong fields), format it as readable markdown
    # instead of passing the raw dict-like string into fallback
    raw_for_fallback = retry_result.get("content_text") or call_result.get("content_text") or ""
    parsed_for_fallback = retry_result.get("parsed_json_if_any") or call_result.get("parsed_json_if_any")

    # Strategy: if we have a parsed dict, try to merge it with fallback defaults
    # so that valid fields from the model are preserved
    if parsed_for_fallback and isinstance(parsed_for_fallback, dict):
        # Build a fallback from raw text first
        md_text = dict_to_markdown(parsed_for_fallback, skip_keys={"agent_name", "target_agent", "confidence"})
        fallback_base = fallback_schema_payload(schema_name, md_text, agent_name=agent_name)
        # Overlay parsed model fields onto fallback where they match the schema
        schema_fields = SCHEMA_LIBRARY[schema_name]["fields"]
        for field_name, field_kind in schema_fields.items():
            if field_name in parsed_for_fallback:
                raw_val = parsed_for_fallback[field_name]
                if field_kind in ("string", "multiline_string"):
                    text = clean_text(raw_val, keep_newlines=field_kind == "multiline_string", limit=2000)
                    if text and len(text) > 3:
                        fallback_base[field_name] = text
                elif field_kind == "string_list":
                    items = normalize_string_list(raw_val)
                    if items:
                        fallback_base[field_name] = items
                elif field_kind == "float_0_1":
                    try:
                        fallback_base[field_name] = max(0.0, min(1.0, float(raw_val)))
                    except (TypeError, ValueError):
                        pass
        fallback = fallback_base
    else:
        fallback = fallback_schema_payload(schema_name, raw_for_fallback, agent_name=agent_name)

    _, normalized_fallback, _ = validate_schema(schema_name, fallback)
    return {
        "ok": False,
        "data": normalized_fallback,
        "degraded": True,
        "error": "; ".join(validation_errors),
        "raw_text": retry_result.get("content_text") or call_result.get("content_text") or "",
        "thinking": retry_result.get("thinking") or call_result.get("thinking"),
        "latency_ms": retry_result.get("latency_ms") or call_result.get("latency_ms"),
        "meta": {
            "agent": agent_name,
            "schema_name": schema_name,
            "validation": "fallback",
        },
    }


# ------------------------------------------------------------------
# Tool-augmented Ollama call (two-phase: tools → structured output)
# ------------------------------------------------------------------

def call_ollama_with_tools(
    model: str,
    messages: List[Dict[str, str]],
    tools: List[Dict[str, Any]],
    tool_registry: ToolRegistry,
    stream: bool,
    keep_alive: str,
    options: Dict[str, Any],
    think: bool,
    timeout: float,
    endpoint: str = DEFAULT_ENDPOINT,
    max_rounds: int = 3,
) -> Dict[str, Any]:
    """Call Ollama with tool support.  Loops until the model stops requesting tools."""
    started_at = time.perf_counter()
    current_messages = list(messages)
    tool_calls_log: List[Dict[str, Any]] = []

    for _ in range(max_rounds):
        body = {
            "model": model,
            "messages": current_messages,
            "tools": tools,
            "stream": stream,
            "keep_alive": keep_alive,
            "options": options,
            "think": think,
        }
        req = request.Request(
            endpoint,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with request.urlopen(req, timeout=timeout) as resp:
                raw_text = resp.read().decode("utf-8", errors="replace")
        except (error.HTTPError, error.URLError, socket.timeout, TimeoutError) as exc:
            latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
            return {
                "ok": False,
                "content_text": "",
                "tool_calls": tool_calls_log,
                "thinking": None,
                "error": f"request failed: {exc}",
                "latency_ms": latency_ms,
            }

        try:
            raw_response = json.loads(raw_text)
        except json.JSONDecodeError:
            latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
            return {
                "ok": False,
                "content_text": "",
                "tool_calls": tool_calls_log,
                "thinking": None,
                "error": "malformed JSON from Ollama",
                "latency_ms": latency_ms,
            }

        message = raw_response.get("message") or {}
        tc_list = message.get("tool_calls") or []

        if not tc_list:
            # No more tool calls — model has produced its final answer
            content = message.get("content", "")
            latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
            return {
                "ok": bool(content),
                "content_text": content,
                "tool_calls": tool_calls_log,
                "thinking": raw_response.get("thinking") or message.get("thinking"),
                "error": None if content else "empty content after tools",
                "latency_ms": latency_ms,
            }

        # Execute each requested tool
        current_messages.append(message)  # assistant message with tool_calls
        for tc in tc_list:
            fn = tc.get("function", {})
            name = fn.get("name", "")
            arguments = fn.get("arguments", {})
            if isinstance(arguments, str):
                try:
                    arguments = json.loads(arguments)
                except json.JSONDecodeError:
                    arguments = {}
            result_text = tool_registry.execute(name, arguments)
            tool_calls_log.append({
                "tool": name,
                "arguments": arguments,
                "result": result_text[:1000],
            })
            current_messages.append({"role": "tool", "content": result_text})

    # Exhausted rounds
    latency_ms = round((time.perf_counter() - started_at) * 1000, 2)
    content = current_messages[-1].get("content", "") if current_messages else ""
    return {
        "ok": bool(content),
        "content_text": content,
        "tool_calls": tool_calls_log,
        "thinking": None,
        "error": "max tool rounds exceeded" if not content else None,
        "latency_ms": latency_ms,
    }


def ask_agent_with_tools(
    config: AppConfig,
    session: SessionState,
    agent_name: str,
    schema_name: str,
    task: str,
    context: Dict[str, Any],
    tool_registry: ToolRegistry,
) -> Dict[str, Any]:
    """Two-phase agent call: 1) use tools, 2) produce structured JSON output."""
    merged_context = merge_session_context(session, context)
    messages = build_messages(agent_name, schema_name, task, merged_context)

    # Phase 1 — let the agent use tools freely
    tool_result = call_ollama_with_tools(
        model=config.model,
        messages=messages,
        tools=tool_registry.get_definitions(),
        tool_registry=tool_registry,
        stream=config.stream,
        keep_alive=config.keep_alive,
        options=config.ollama_options(),
        think=session.debug,
        timeout=config.timeout,
        endpoint=config.endpoint,
    )

    tool_calls_made = tool_result.get("tool_calls", [])
    tool_content = tool_result.get("content_text", "")

    # If the tool phase produced valid schema-conformant JSON, use it directly
    if tool_content:
        parsed, _ = safe_parse_json(tool_content)
        if parsed:
            is_valid, normalized, _ = validate_schema(schema_name, parsed)
            if is_valid:
                return {
                    "ok": True,
                    "data": normalized,
                    "degraded": False,
                    "error": None,
                    "tool_calls": tool_calls_made,
                    "raw_text": tool_content,
                    "thinking": tool_result.get("thinking"),
                    "latency_ms": tool_result.get("latency_ms"),
                    "meta": {
                        "agent": agent_name,
                        "schema_name": schema_name,
                        "validation": "valid_with_tools",
                        "tools_used": [tc["tool"] for tc in tool_calls_made],
                    },
                }

    # Phase 2 — re-call with schema format to produce structured output
    tool_summary = ""
    if tool_calls_made:
        parts = []
        for tc in tool_calls_made:
            parts.append(f"Tool {tc['tool']}({json.dumps(tc['arguments'])}) → {tc['result'][:400]}")
        tool_summary = "\n".join(parts)

    phase2_context = dict(context)
    if tool_summary:
        phase2_context["tool_results"] = tool_summary
    if tool_content:
        phase2_context["agent_draft"] = tool_content[:600]

    result = ask_agent(config, session, agent_name, schema_name, task, phase2_context)
    result["tool_calls"] = tool_calls_made
    if result.get("meta"):
        result["meta"]["tools_used"] = [tc["tool"] for tc in tool_calls_made]
    return result


def summarize_for_shared_notes(round1_results: List[Dict[str, Any]], max_points: int = 4) -> Dict[str, Any]:
    key_points: List[str] = []
    main_risks: List[str] = []
    competing_ideas: List[str] = []
    for result in round1_results:
        payload = result.get("data", {})
        for item in payload.get("main_points", []):
            key_points.append(item)
        for item in payload.get("risks", []):
            main_risks.append(item)
        proposal = clean_text(payload.get("proposal"))
        if proposal:
            competing_ideas.append(f"{payload.get('agent_name', result.get('agent', 'Agent'))}: {proposal}")
    notes = {
        "key_points": trim_unique(key_points, max_points),
        "main_risks": trim_unique(main_risks, max_points),
        "competing_ideas": trim_unique(competing_ideas, max_points),
    }
    for field_name in ("key_points", "main_risks", "competing_ideas"):
        if not notes[field_name]:
            notes[field_name] = ["Tidak ada poin kuat yang tervalidasi; lanjutkan konservatif."]
    _, normalized_notes, _ = validate_schema("shared_notes", notes)
    return normalized_notes


def synthesize_final(
    config: AppConfig,
    session: SessionState,
    brief: Dict[str, Any],
    round1_results: List[Dict[str, Any]],
    shared_notes: Dict[str, Any],
    round2_results: List[Dict[str, Any]],
    memory_summary: Dict[str, Any],
) -> Dict[str, Any]:
    nenek_summary = next((item.get("data", {}) for item in round2_results if item.get("agent") == "Nenek"), {})
    return ask_agent(
        config,
        session,
        "Ayah",
        "final_synthesis",
        (
            "Synthesize the team discussion into a comprehensive final answer for the user. "
            "1) Summarize the key conclusions from both rounds. "
            "2) State the chosen solution and why. "
            "3) List practical next steps. "
            "The final_answer MUST be written in rich Markdown format: use ## headings, "
            "bullet lists (- item), numbered steps, bold (**key terms**), and code blocks "
            "(```lang ... ```) where relevant. "
            "NEVER place raw arrays, JSON, or object literals inside final_answer. "
            "Convert every list to proper Markdown bullet points. "
            "Be thorough and detailed — do not truncate your response. "
            "Do not reference internal team discussion mechanics."
        ),
        {
            "brief": brief,
            "round1": [item.get("data", {}) for item in round1_results],
            "shared_notes": shared_notes,
            "round2": [item.get("data", {}) for item in round2_results],
            "memory_summary": memory_summary,
            "nenek_constraints": nenek_summary,
            "degraded": session.degraded,
        },
    )


def merge_memory_update(
    current_memory: Dict[str, Any],
    config: AppConfig,
    brief: Optional[Dict[str, Any]],
    final_result: Dict[str, Any],
) -> Dict[str, Any]:
    updated = default_memory()
    # Preserve user preferences but filter out environment details
    raw_prefs = current_memory.get("user_preferences", {})
    updated["user_preferences"] = _filter_env_preferences(raw_prefs)

    new_constraints = _filter_env_leakage(current_memory.get("important_constraints", []))
    if brief:
        new_constraints += _filter_env_leakage(brief.get("constraints", []))
    updated["important_constraints"] = trim_unique(new_constraints, MAX_LIST_ITEMS)

    new_decisions = _filter_env_leakage(current_memory.get("recent_decisions", []))
    decision = clean_text(final_result.get("decision"), limit=240)
    if decision:
        new_decisions.append(decision)
    updated["recent_decisions"] = trim_unique(new_decisions[-MAX_LIST_ITEMS:], MAX_LIST_ITEMS)
    return updated


class FamilyAgentSystem:
    def __init__(
        self,
        config: AppConfig,
        memory_path: Path = DEFAULT_MEMORY_PATH,
        log_dir: Path = DEFAULT_LOG_DIR,
        vector_memory: Optional[VectorMemory] = None,
        tool_registry: Optional[ToolRegistry] = None,
    ) -> None:
        self.config = config
        self.memory_path = memory_path
        self.log_dir = log_dir
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.vector_memory = vector_memory
        self.tool_registry = tool_registry

    def start_session(self, mode: Optional[str] = None, debug: Optional[bool] = None, model: Optional[str] = None) -> SessionState:
        mode_value = mode or self.config.mode
        model_value = model or self.config.model
        debug_value = self.config.debug if debug is None else debug
        session_id = uuid.uuid4().hex[:12]
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        log_path = self.log_dir / f"session_{timestamp}_{session_id}.jsonl"
        return SessionState(
            session_id=session_id,
            mode=mode_value,
            model=model_value,
            debug=debug_value,
            log_path=str(log_path),
            started_at=utc_now_iso(),
        )

    def reset_session(self, session: SessionState) -> SessionState:
        return self.start_session(mode=session.mode, debug=session.debug, model=session.model)

    def get_memory_summary(self) -> Dict[str, Any]:
        return summarize_memory(load_memory(self.memory_path))

    def record_event(
        self,
        session: SessionState,
        event_type: str,
        payload: Dict[str, Any],
        agent: Optional[str] = None,
        debug_meta: Optional[Dict[str, Any]] = None,
    ) -> None:
        event: Dict[str, Any] = {"type": event_type}
        if agent:
            event["agent"] = agent
        if event_type == "user_input":
            event["message"] = payload.get("message", "")
        else:
            event["payload"] = payload
        if session.debug and debug_meta:
            event["debug"] = debug_meta
        session.events.append(event)

    def record_error(self, session: SessionState, message: str, details: Dict[str, Any]) -> None:
        append_log(
            session.log_path,
            "error",
            {"message": message, "details": details},
            debug=session.debug,
            meta=details,
        )

    def emit_live_event(
        self,
        session: SessionState,
        event_callback: Optional[Callable[[Dict[str, Any]], None]],
        event_type: str,
        agent: Optional[str] = None,
        payload: Optional[Dict[str, Any]] = None,
        stage: Optional[str] = None,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        if not event_callback:
            return
        event: Dict[str, Any] = {
            "type": event_type,
            "session_id": session.session_id,
            "mode": session.mode,
            "ts": utc_now_iso(),
        }
        if agent:
            event["agent"] = agent
        if stage:
            event["stage"] = stage
        if payload is not None:
            event["payload"] = payload
        if extra:
            event.update(extra)
        event_callback(event)

    def update_memory_from_run(
        self,
        brief: Optional[Dict[str, Any]],
        final_payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        memory = load_memory(self.memory_path)
        updated = merge_memory_update(memory, self.config, brief, final_payload)
        save_memory(updated, self.memory_path)
        return updated

    def run_normal_mode(
        self,
        user_message: str,
        session: SessionState,
        memory_summary: Dict[str, Any],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        vector_context = ""
        if self.vector_memory:
            vector_context = self.vector_memory.get_relevant_context(user_message, top_k=3)

        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="normal")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="normal")

        agent_ctx: Dict[str, Any] = {
            "user_message": user_message,
            "memory_summary": memory_summary,
        }
        if vector_context:
            agent_ctx["vector_context"] = vector_context
        if images:
            agent_ctx["images"] = images

        # Use tools if available
        if self.tool_registry:
            result = ask_agent_with_tools(
                self.config, session, "Ayah", "final_synthesis",
                (
                    "Answer the user's question directly and in detail. "
                    "You have tools available — use them if they would improve your answer. "
                    "Provide a structured, practical, and actionable response. "
                    "The final_answer MUST be written in rich Markdown format: use ## headings, "
                    "bullet lists (- item), numbered steps, bold (**key terms**), and code blocks "
                    "(```lang ... ```) where relevant. "
                    "NEVER place raw arrays, JSON, or object literals inside final_answer. "
                    "Be thorough — do not truncate your response."
                ),
                agent_ctx,
                self.tool_registry,
            )
            # Emit tool usage events
            for tc in result.get("tool_calls", []):
                self.emit_live_event(
                    session, event_callback, "tool_call", agent="Ayah", stage="normal",
                    payload={"tool": tc["tool"], "arguments": tc["arguments"], "result": tc["result"][:300]},
                )
        else:
            result = ask_agent(
                self.config, session, "Ayah", "final_synthesis",
                (
                    "Answer the user's question directly and in detail. "
                    "Provide a structured, practical, and actionable response. "
                    "The final_answer MUST be written in rich Markdown format: use ## headings, "
                    "bullet lists (- item), numbered steps, bold (**key terms**), and code blocks "
                    "(```lang ... ```) where relevant. "
                    "NEVER place raw arrays, JSON, or object literals inside final_answer. "
                    "Be thorough — do not truncate your response."
                ),
                agent_ctx,
            )
        if result["degraded"]:
            session.degraded = True
            self.record_error(
                session,
                "Normal mode degraded",
                {"agent": "Ayah", "error": result["error"]},
            )
            self.emit_live_event(
                session,
                event_callback,
                "error",
                agent="Ayah",
                stage="normal",
                payload={"message": result["error"]},
            )
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="normal", payload=result["data"], extra={"thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="normal", payload=result["data"], extra={"thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
        self.emit_live_event(
            session,
            event_callback,
            "agent_finish",
            agent="Ayah",
            stage="normal",
            payload={
                "degraded": result["degraded"],
                "latency_ms": result.get("latency_ms"),
                "validation": result.get("meta", {}).get("validation"),
            },
        )
        self.record_event(
            session,
            "single_synthesis",
            result["data"],
            agent="Ayah",
            debug_meta={
                "degraded": result["degraded"],
                "latency_ms": result.get("latency_ms"),
                "validation": result.get("meta", {}).get("validation"),
            },
        )
        append_log(
            session.log_path,
            "final_synthesis",
            result["data"],
            debug=session.debug,
            meta={
                "agent": "Ayah",
                "schema_name": "final_synthesis",
                "thinking": result.get("thinking"),
                "latency_ms": result.get("latency_ms"),
                "validation": result.get("meta", {}).get("validation"),
            },
        )
        self.emit_live_event(
            session,
            event_callback,
            "final_answer",
            agent="Ayah",
            stage="normal",
            payload=result["data"],
        )
        self.update_memory_from_run(None, result["data"])
        return result["data"]

    def run_round1(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        memory_summary: Dict[str, Any],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> List[Dict[str, Any]]:
        def execute(agent_name: str) -> Dict[str, Any]:
            self.emit_live_event(
                session,
                event_callback,
                "agent_start",
                agent=agent_name,
                stage="round1",
                extra={"round": 1},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_thinking",
                agent=agent_name,
                stage="round1",
                extra={"round": 1},
            )
            result = ask_agent(
                self.config,
                session,
                agent_name,
                "round1",
                (
                    "Round 1: Analyze the problem from your specific role's perspective. "
                    "1) Understand the core problem. 2) Identify constraints. "
                    "3) Propose your initial solution. 4) Flag risks you see. "
                    "Be concise and stay focused on the user's actual question."
                ),
                {
                    "brief": brief,
                    "memory_summary": memory_summary,
                },
            )
            result["agent"] = agent_name
            self.emit_live_event(
                session,
                event_callback,
                "agent_output",
                agent=agent_name,
                stage="round1",
                payload=result["data"],
                extra={"round": 1, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_message",
                agent=agent_name,
                stage="round1",
                payload=result["data"],
                extra={"round": 1, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_finish",
                agent=agent_name,
                stage="round1",
                payload={
                    "degraded": result["degraded"],
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
                extra={"round": 1},
            )
            return result

        results: List[Dict[str, Any]] = []
        if self.config.parallel_round1:
            with ThreadPoolExecutor(max_workers=min(4, len(ROUND_AGENTS))) as executor:
                future_map = {executor.submit(execute, agent_name): agent_name for agent_name in ROUND_AGENTS}
                for future in as_completed(future_map):
                    results.append(future.result())
        else:
            for agent_name in ROUND_AGENTS:
                results.append(execute(agent_name))

        ordered_results: List[Dict[str, Any]] = []
        for agent_name in ROUND_AGENTS:
            result = next(item for item in results if item.get("agent") == agent_name)
            if result["degraded"]:
                session.degraded = True
                self.record_error(
                    session,
                    "Round 1 degraded",
                    {"agent": agent_name, "error": result["error"]},
                )
            self.record_event(
                session,
                "round1_agent",
                result["data"],
                agent=agent_name,
                debug_meta={
                    "degraded": result["degraded"],
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
            )
            append_log(
                session.log_path,
                "round1_agent_response",
                result["data"],
                debug=session.debug,
                meta={
                    "agent": agent_name,
                    "thinking": result.get("thinking"),
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
            )
            ordered_results.append(result)
        return ordered_results

    def run_round2(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        shared_notes: Dict[str, Any],
        round1_results: List[Dict[str, Any]],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> List[Dict[str, Any]]:
        results: List[Dict[str, Any]] = []
        for round1_result in round1_results:
            agent_name = round1_result["agent"]
            self.emit_live_event(
                session,
                event_callback,
                "agent_start",
                agent=agent_name,
                stage="round2",
                extra={"round": 2},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_thinking",
                agent=agent_name,
                stage="round2",
                extra={"round": 2},
            )
            result = ask_agent(
                self.config,
                session,
                agent_name,
                "round2",
                (
                    "Round 2: Review the shared notes from all team members. "
                    "1) State what you agree with. 2) Challenge ideas you disagree with (respectfully). "
                    "3) Revise your position based on new information. "
                    "4) Give your final recommendation. Build on others' ideas, don't just repeat."
                ),
                {
                    "brief": brief,
                    "self_round1": round1_result.get("data", {}),
                    "shared_notes": shared_notes,
                },
            )
            result["agent"] = agent_name
            if result["degraded"]:
                session.degraded = True
                self.record_error(
                    session,
                    "Round 2 degraded",
                    {"agent": agent_name, "error": result["error"]},
                )
                self.emit_live_event(
                    session,
                    event_callback,
                    "error",
                    agent=agent_name,
                    stage="round2",
                    payload={"message": result["error"]},
                    extra={"round": 2},
                )
            self.emit_live_event(
                session,
                event_callback,
                "agent_output",
                agent=agent_name,
                stage="round2",
                payload=result["data"],
                extra={"round": 2, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_message",
                agent=agent_name,
                stage="round2",
                payload=result["data"],
                extra={"round": 2, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")},
            )
            self.emit_live_event(
                session,
                event_callback,
                "agent_finish",
                agent=agent_name,
                stage="round2",
                payload={
                    "degraded": result["degraded"],
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
                extra={"round": 2},
            )
            self.record_event(
                session,
                "round2_agent",
                result["data"],
                agent=agent_name,
                debug_meta={
                    "degraded": result["degraded"],
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
            )
            append_log(
                session.log_path,
                "round2_agent_response",
                result["data"],
                debug=session.debug,
                meta={
                    "agent": agent_name,
                    "thinking": result.get("thinking"),
                    "latency_ms": result.get("latency_ms"),
                    "validation": result.get("meta", {}).get("validation"),
                },
            )
            results.append(result)
        return results

    def run_meeting2_mode(
        self,
        user_message: str,
        session: SessionState,
        memory_summary: Dict[str, Any],
        status_callback: Optional[Callable[[str], None]] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
        image_summary: Optional[str] = None,
    ) -> Dict[str, Any]:
        vector_context = ""
        if self.vector_memory:
            vector_context = self.vector_memory.get_relevant_context(user_message, top_k=3)

        if status_callback:
            status_callback("brief dibuat")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="brief")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="brief")

        brief_ctx: Dict[str, Any] = {
            "user_message": user_message,
            "memory_summary": memory_summary,
        }
        if vector_context:
            brief_ctx["vector_context"] = vector_context
        if image_summary:
            brief_ctx["image_summary"] = image_summary

        brief_result = ask_agent(
            self.config,
            session,
            "Ayah",
            "brief",
            (
                "Create a structured brief from the user's input. "
                "Extract: 1) The core objective. 2) Any constraints mentioned. "
                "3) What success looks like. 4) What output the user expects. "
                "Focus only on what the user asked. Do not add system or environment details."
            ),
            brief_ctx,
        )
        if brief_result["degraded"]:
            session.degraded = True
            self.record_error(session, "Brief degraded", {"agent": "Ayah", "error": brief_result["error"]})
            self.emit_live_event(
                session,
                event_callback,
                "error",
                agent="Ayah",
                stage="brief",
                payload={"message": brief_result["error"]},
            )
        brief_payload = brief_result["data"]
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="brief", payload=brief_payload)
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="brief", payload=brief_payload)
        self.emit_live_event(
            session,
            event_callback,
            "agent_finish",
            agent="Ayah",
            stage="brief",
            payload={
                "degraded": brief_result["degraded"],
                "latency_ms": brief_result.get("latency_ms"),
                "validation": brief_result.get("meta", {}).get("validation"),
            },
        )
        self.record_event(
            session,
            "brief_created",
            brief_payload,
            agent="Ayah",
            debug_meta={
                "degraded": brief_result["degraded"],
                "latency_ms": brief_result.get("latency_ms"),
                "validation": brief_result.get("meta", {}).get("validation"),
            },
        )
        append_log(
            session.log_path,
            "brief_created",
            brief_payload,
            debug=session.debug,
            meta={
                "thinking": brief_result.get("thinking"),
                "latency_ms": brief_result.get("latency_ms"),
                "validation": brief_result.get("meta", {}).get("validation"),
            },
        )

        if status_callback:
            status_callback("ronde 1 berjalan")
        round1_results = self.run_round1(brief_payload, session, memory_summary, event_callback=event_callback)
        self.emit_live_event(
            session,
            event_callback,
            "round_complete",
            stage="round1",
            payload={"round": 1, "agents": ROUND_AGENTS},
        )

        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="shared_notes")
        shared_notes = summarize_for_shared_notes(round1_results, self.config.max_shared_notes)
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="shared_notes", payload=shared_notes)
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="shared_notes", payload=shared_notes)
        self.emit_live_event(session, event_callback, "shared_notes_created", agent="Ayah", stage="shared_notes", payload=shared_notes)
        self.emit_live_event(
            session,
            event_callback,
            "agent_finish",
            agent="Ayah",
            stage="shared_notes",
            payload={"degraded": False, "latency_ms": 0, "validation": "local_summary"},
        )
        self.record_event(session, "shared_notes_created", shared_notes, agent="Ayah")
        append_log(
            session.log_path,
            "shared_notes_created",
            shared_notes,
            debug=session.debug,
            meta={
                "schema_name": "shared_notes",
                "validation": "local_summary",
            },
        )

        if status_callback:
            status_callback("ronde 2 berjalan")
        round2_results = self.run_round2(brief_payload, session, shared_notes, round1_results, event_callback=event_callback)
        self.emit_live_event(
            session,
            event_callback,
            "round_complete",
            stage="round2",
            payload={"round": 2, "agents": ROUND_AGENTS},
        )

        if status_callback:
            status_callback("final synthesis")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="final")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="final")
        final_result = synthesize_final(
            self.config,
            session,
            brief_payload,
            round1_results,
            shared_notes,
            round2_results,
            memory_summary,
        )
        if final_result["degraded"]:
            session.degraded = True
            self.record_error(session, "Final synthesis degraded", {"agent": "Ayah", "error": final_result["error"]})
            self.emit_live_event(
                session,
                event_callback,
                "error",
                agent="Ayah",
                stage="final",
                payload={"message": final_result["error"]},
            )
        final_payload = final_result["data"]
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="final", payload=final_payload, extra={"latency_ms": final_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="final", payload=final_payload, extra={"latency_ms": final_result.get("latency_ms")})
        self.emit_live_event(
            session,
            event_callback,
            "agent_finish",
            agent="Ayah",
            stage="final",
            payload={
                "degraded": final_result["degraded"],
                "latency_ms": final_result.get("latency_ms"),
                "validation": final_result.get("meta", {}).get("validation"),
            },
        )
        self.record_event(
            session,
            "final_synthesis",
            final_payload,
            agent="Ayah",
            debug_meta={
                "degraded": final_result["degraded"],
                "latency_ms": final_result.get("latency_ms"),
                "validation": final_result.get("meta", {}).get("validation"),
            },
        )
        append_log(
            session.log_path,
            "final_synthesis",
            final_payload,
            debug=session.debug,
            meta={
                "thinking": final_result.get("thinking"),
                "latency_ms": final_result.get("latency_ms"),
                "validation": final_result.get("meta", {}).get("validation"),
            },
        )
        self.emit_live_event(
            session,
            event_callback,
            "final_answer",
            agent="Ayah",
            stage="final",
            payload=final_payload,
        )
        self.update_memory_from_run(brief_payload, final_payload)
        return final_payload

    # ------------------------------------------------------------------
    # Debate Engine (4-round structured debate with reflection)
    # ------------------------------------------------------------------

    def _build_debate_state(self) -> Dict[str, Any]:
        return {"proposals": [], "criticisms": [], "revisions": []}

    def _compress_debate_state(self, state: Dict[str, Any], max_items: int = 4) -> Dict[str, Any]:
        return {
            "proposals": [
                {
                    "agent": p.get("agent_name", ""),
                    "proposal": clean_text(p.get("proposal", ""), limit=300),
                    "confidence": p.get("confidence", 0),
                }
                for p in state["proposals"][-max_items:]
            ],
            "criticisms": [
                {
                    "agent": c.get("agent_name", ""),
                    "target": c.get("target_agent", ""),
                    "critique": clean_text(c.get("critique", ""), limit=200),
                }
                for c in state["criticisms"][-max_items * 2:]
            ],
            "revisions": [
                {
                    "agent": r.get("agent_name", ""),
                    "revised": clean_text(r.get("revised_proposal", ""), limit=300),
                    "confidence": r.get("confidence", 0),
                }
                for r in state["revisions"][-max_items:]
            ],
        }

    def run_debate_round1(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        memory_summary: Dict[str, Any],
        debate_state: Dict[str, Any],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> List[Dict[str, Any]]:
        results: List[Dict[str, Any]] = []
        for agent_name in ROUND_AGENTS:
            self.emit_live_event(session, event_callback, "agent_start", agent=agent_name, stage="debate_round1", extra={"round": 1})
            self.emit_live_event(session, event_callback, "agent_thinking", agent=agent_name, stage="debate_round1", extra={"round": 1})
            result = ask_agent(
                self.config, session, agent_name, "round1",
                (
                    "Debate Round 1 — Propose your solution independently. "
                    "Analyze the problem from your role's perspective. "
                    "Propose a concrete solution with clear reasoning. "
                    "State your confidence level honestly."
                ),
                {"brief": brief, "memory_summary": memory_summary},
            )
            result["agent"] = agent_name
            if result["degraded"]:
                session.degraded = True
                self.record_error(session, "Debate R1 degraded", {"agent": agent_name, "error": result["error"]})
            debate_state["proposals"].append(result["data"])
            self.emit_live_event(session, event_callback, "agent_message", agent=agent_name, stage="debate_round1", payload=result["data"], extra={"round": 1, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_finish", agent=agent_name, stage="debate_round1", payload={"degraded": result["degraded"], "latency_ms": result.get("latency_ms")}, extra={"round": 1})
            self.record_event(session, "debate_round1", result["data"], agent=agent_name)
            append_log(session.log_path, "debate_round1", result["data"], debug=session.debug, meta={"agent": agent_name, "latency_ms": result.get("latency_ms")})
            results.append(result)
        return results

    def run_debate_round2_critique(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        debate_state: Dict[str, Any],
        round1_results: List[Dict[str, Any]],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> List[Dict[str, Any]]:
        compressed = self._compress_debate_state(debate_state)
        critique_results: List[Dict[str, Any]] = []
        for i, r1 in enumerate(round1_results):
            agent_name = r1["agent"]
            target_idx = (i + 1) % len(round1_results)
            target = round1_results[target_idx]
            target_name = target["agent"]
            self.emit_live_event(session, event_callback, "agent_start", agent=agent_name, stage="debate_round2", extra={"round": 2})
            self.emit_live_event(session, event_callback, "agent_thinking", agent=agent_name, stage="debate_round2", extra={"round": 2})
            result = ask_agent(
                self.config, session, agent_name, "critique",
                (
                    f"Debate Round 2 — Critique {target_name}'s proposal. "
                    "Identify strengths and weaknesses. "
                    "Respond to their specific arguments. "
                    "You may disagree, but be constructive."
                ),
                {
                    "brief": brief,
                    "target_proposal": target.get("data", {}),
                    "all_proposals": compressed["proposals"],
                },
            )
            result["agent"] = agent_name
            result["data"]["target_agent"] = target_name
            if result["degraded"]:
                session.degraded = True
                self.record_error(session, "Debate R2 critique degraded", {"agent": agent_name, "error": result["error"]})
            debate_state["criticisms"].append(result["data"])
            self.emit_live_event(session, event_callback, "agent_critique", agent=agent_name, stage="debate_round2", payload=result["data"], extra={"round": 2, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_message", agent=agent_name, stage="debate_round2", payload=result["data"], extra={"round": 2, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_finish", agent=agent_name, stage="debate_round2", payload={"degraded": result["degraded"], "latency_ms": result.get("latency_ms")}, extra={"round": 2})
            self.record_event(session, "debate_critique", result["data"], agent=agent_name)
            append_log(session.log_path, "debate_critique", result["data"], debug=session.debug, meta={"agent": agent_name, "latency_ms": result.get("latency_ms")})
            critique_results.append(result)
        return critique_results

    def run_debate_round3_revision(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        debate_state: Dict[str, Any],
        round1_results: List[Dict[str, Any]],
        critique_results: List[Dict[str, Any]],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> List[Dict[str, Any]]:
        compressed = self._compress_debate_state(debate_state)
        revision_results: List[Dict[str, Any]] = []
        for r1 in round1_results:
            agent_name = r1["agent"]
            my_critiques = [c.get("data", {}) for c in critique_results if c.get("data", {}).get("target_agent") == agent_name]
            all_critiques_for_context = compressed["criticisms"]
            self.emit_live_event(session, event_callback, "agent_start", agent=agent_name, stage="debate_round3", extra={"round": 3})
            self.emit_live_event(session, event_callback, "agent_thinking", agent=agent_name, stage="debate_round3", extra={"round": 3})
            result = ask_agent(
                self.config, session, agent_name, "revision",
                (
                    "Debate Round 3 — Revise your proposal based on critiques received. "
                    "Address the weaknesses others identified. "
                    "Incorporate good ideas from other proposals. "
                    "Produce an improved version of your solution."
                ),
                {
                    "brief": brief,
                    "my_original_proposal": r1.get("data", {}),
                    "critiques_of_me": my_critiques if my_critiques else all_critiques_for_context,
                    "debate_state": compressed,
                },
            )
            result["agent"] = agent_name
            if result["degraded"]:
                session.degraded = True
                self.record_error(session, "Debate R3 revision degraded", {"agent": agent_name, "error": result["error"]})
            debate_state["revisions"].append(result["data"])
            self.emit_live_event(session, event_callback, "agent_revision", agent=agent_name, stage="debate_round3", payload=result["data"], extra={"round": 3, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_message", agent=agent_name, stage="debate_round3", payload=result["data"], extra={"round": 3, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_finish", agent=agent_name, stage="debate_round3", payload={"degraded": result["degraded"], "latency_ms": result.get("latency_ms")}, extra={"round": 3})
            self.record_event(session, "debate_revision", result["data"], agent=agent_name)
            append_log(session.log_path, "debate_revision", result["data"], debug=session.debug, meta={"agent": agent_name, "latency_ms": result.get("latency_ms")})
            revision_results.append(result)
        return revision_results

    def run_debate_round4_decision(
        self,
        brief: Dict[str, Any],
        session: SessionState,
        debate_state: Dict[str, Any],
        memory_summary: Dict[str, Any],
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> Dict[str, Any]:
        compressed = self._compress_debate_state(debate_state)
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="debate_decision", extra={"round": 4})
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="debate_decision", extra={"round": 4})
        result = ask_agent(
            self.config, session, "Ayah", "final_synthesis",
            (
                "Debate Round 4 — As supervisor, select the best solution from the debate. "
                "1) Identify the strongest arguments across all rounds. "
                "2) Detect and resolve conflicts between proposals. "
                "3) Prevent repeated or redundant ideas in the final answer. "
                "4) Produce a detailed final_answer that directly solves the user's problem. "
                "The final_answer MUST be written in rich Markdown format: use ## headings, "
                "bullet lists (- item), numbered steps, bold (**key terms**), and code blocks "
                "(```lang ... ```) where relevant. "
                "NEVER place raw arrays, JSON, or object literals inside final_answer. "
                "Be thorough — do not truncate. "
                "Do not reference internal debate mechanics in the final answer."
            ),
            {
                "brief": brief,
                "debate_state": compressed,
                "memory_summary": memory_summary,
                "degraded": session.degraded,
            },
        )
        if result["degraded"]:
            session.degraded = True
            self.record_error(session, "Debate decision degraded", {"agent": "Ayah", "error": result["error"]})
        self.emit_live_event(session, event_callback, "agent_decision", agent="Ayah", stage="debate_decision", payload=result["data"], extra={"round": 4, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="debate_decision", payload=result["data"], extra={"round": 4, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="debate_decision", payload={"degraded": result["degraded"], "latency_ms": result.get("latency_ms")}, extra={"round": 4})
        self.record_event(session, "debate_decision", result["data"], agent="Ayah")
        append_log(session.log_path, "debate_decision", result["data"], debug=session.debug, meta={"agent": "Ayah", "latency_ms": result.get("latency_ms")})
        return result

    def run_reflection_loop(
        self,
        session: SessionState,
        final_payload: Dict[str, Any],
        brief: Dict[str, Any],
        max_loops: int = 2,
        confidence_threshold: float = 0.7,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> Dict[str, Any]:
        current_answer = final_payload
        for loop_idx in range(max_loops):
            self.emit_live_event(session, event_callback, "agent_start", agent="Ibu", stage="reflection", extra={"loop": loop_idx + 1})
            self.emit_live_event(session, event_callback, "agent_thinking", agent="Ibu", stage="reflection", extra={"loop": loop_idx + 1})
            reflection = ask_agent(
                self.config, session, "Ibu", "reflection",
                (
                    "Self-reflect on the final answer below. "
                    "1) Find any issues: logical gaps, missing details, contradictions, vagueness. "
                    "2) Suggest specific improvements. "
                    "3) Rate your confidence that the answer is good enough (0-1). "
                    "Be critical but fair."
                ),
                {
                    "brief": brief,
                    "current_answer": current_answer,
                },
            )
            reflection_data = reflection["data"]
            self.emit_live_event(session, event_callback, "agent_reflection", agent="Ibu", stage="reflection", payload=reflection_data, extra={"loop": loop_idx + 1})
            self.emit_live_event(session, event_callback, "agent_finish", agent="Ibu", stage="reflection", payload={"degraded": reflection["degraded"], "confidence": reflection_data.get("confidence", 0)}, extra={"loop": loop_idx + 1})
            self.record_event(session, "reflection", reflection_data, agent="Ibu")
            append_log(session.log_path, "reflection", reflection_data, debug=session.debug, meta={"loop": loop_idx + 1})

            conf = reflection_data.get("confidence", 1.0)
            issues = reflection_data.get("issues_found", [])
            if conf >= confidence_threshold and not issues:
                break

            self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="revision", extra={"loop": loop_idx + 1})
            self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="revision", extra={"loop": loop_idx + 1})
            revision = ask_agent(
                self.config, session, "Ayah", "final_synthesis",
                (
                    "Revise the final answer based on the reflection feedback. "
                    "Address the issues found and incorporate the improvement suggestions. "
                    "The improved final_answer MUST be written in rich Markdown format: use ## headings, "
                    "bullet lists (- item), numbered steps, bold (**key terms**), and code blocks "
                    "(```lang ... ```) where relevant. "
                    "NEVER place raw arrays, JSON, or object literals inside final_answer. "
                    "Be thorough — do not truncate."
                ),
                {
                    "brief": brief,
                    "current_answer": current_answer,
                    "reflection": reflection_data,
                },
            )
            if revision["degraded"]:
                session.degraded = True
                break
            current_answer = revision["data"]
            self.emit_live_event(session, event_callback, "agent_revision", agent="Ayah", stage="revision", payload=current_answer, extra={"loop": loop_idx + 1})
            self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="revision", payload={"degraded": revision["degraded"], "latency_ms": revision.get("latency_ms")}, extra={"loop": loop_idx + 1})
            self.record_event(session, "revision_pass", current_answer, agent="Ayah")
            append_log(session.log_path, "revision_pass", current_answer, debug=session.debug, meta={"loop": loop_idx + 1, "latency_ms": revision.get("latency_ms")})

        return current_answer

    def run_debate_mode(
        self,
        user_message: str,
        session: SessionState,
        memory_summary: Dict[str, Any],
        status_callback: Optional[Callable[[str], None]] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
        image_summary: Optional[str] = None,
    ) -> Dict[str, Any]:
        debate_state = self._build_debate_state()
        vector_context = ""
        if self.vector_memory:
            vector_context = self.vector_memory.get_relevant_context(user_message, top_k=3)

        # Brief
        if status_callback:
            status_callback("creating brief")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="brief")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="brief")

        debate_brief_ctx: Dict[str, Any] = {"user_message": user_message, "memory_summary": memory_summary}
        if vector_context:
            debate_brief_ctx["vector_context"] = vector_context
        if image_summary:
            debate_brief_ctx["image_summary"] = image_summary

        brief_result = ask_agent(
            self.config, session, "Ayah", "brief",
            (
                "Create a structured brief from the user's input. "
                "Extract: 1) The core objective. 2) Any constraints mentioned. "
                "3) What success looks like. 4) What output the user expects."
            ),
            debate_brief_ctx,
        )
        if brief_result["degraded"]:
            session.degraded = True
            self.record_error(session, "Brief degraded", {"agent": "Ayah", "error": brief_result["error"]})
        brief_payload = brief_result["data"]
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="brief", payload=brief_payload)
        self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="brief", payload={"degraded": brief_result["degraded"]})
        self.record_event(session, "brief_created", brief_payload, agent="Ayah")
        append_log(session.log_path, "brief_created", brief_payload, debug=session.debug)

        # Round 1: Proposals
        if status_callback:
            status_callback("debate round 1 — proposals")
        original_timeout = self.config.timeout
        self.config.timeout = self.config.debate_timeout
        try:
            round1_results = self.run_debate_round1(brief_payload, session, memory_summary, debate_state, event_callback)
            self.emit_live_event(session, event_callback, "round_complete", stage="debate_round1", payload={"round": 1, "agents": ROUND_AGENTS})

            # Round 2: Critiques
            if status_callback:
                status_callback("debate round 2 — critiques")
            critique_results = self.run_debate_round2_critique(brief_payload, session, debate_state, round1_results, event_callback)
            self.emit_live_event(session, event_callback, "round_complete", stage="debate_round2", payload={"round": 2, "agents": ROUND_AGENTS})

            # Round 3: Revisions
            if status_callback:
                status_callback("debate round 3 — revisions")
            revision_results = self.run_debate_round3_revision(brief_payload, session, debate_state, round1_results, critique_results, event_callback)
            self.emit_live_event(session, event_callback, "round_complete", stage="debate_round3", payload={"round": 3, "agents": ROUND_AGENTS})

            # Round 4: Supervisor decision
            if status_callback:
                status_callback("debate round 4 — supervisor decision")
            decision_result = self.run_debate_round4_decision(brief_payload, session, debate_state, memory_summary, event_callback)
            final_payload = decision_result["data"]
            self.emit_live_event(session, event_callback, "round_complete", stage="debate_round4", payload={"round": 4, "agents": ["Ayah"]})
        finally:
            self.config.timeout = original_timeout

        # Reflection loop
        if status_callback:
            status_callback("reflection loop")
        self.emit_live_event(session, event_callback, "reflection_start", agent="Ibu", stage="reflection")
        final_payload = self.run_reflection_loop(session, final_payload, brief_payload, event_callback=event_callback)
        self.emit_live_event(session, event_callback, "reflection_complete", agent="Ibu", stage="reflection")

        # Emit final answer
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="final", payload=final_payload)
        self.emit_live_event(session, event_callback, "final_answer", agent="Ayah", stage="final", payload=final_payload)
        self.record_event(session, "final_synthesis", final_payload, agent="Ayah")
        append_log(session.log_path, "final_synthesis", final_payload, debug=session.debug)
        self.update_memory_from_run(brief_payload, final_payload)
        return final_payload

    # ------------------------------------------------------------------
    # Planning Engine (task decomposition + DAG execution with tools)
    # ------------------------------------------------------------------

    def run_planning_mode(
        self,
        user_message: str,
        session: SessionState,
        memory_summary: Dict[str, Any],
        status_callback: Optional[Callable[[str], None]] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
        image_summary: Optional[str] = None,
    ) -> Dict[str, Any]:
        vector_context = ""
        if self.vector_memory:
            vector_context = self.vector_memory.get_relevant_context(user_message, top_k=3)

        # Step 1: Create task plan (Ayah)
        if status_callback:
            status_callback("creating task plan")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="planning")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="planning")

        plan_ctx: Dict[str, Any] = {
            "user_message": user_message,
            "memory_summary": memory_summary,
            "vector_context": vector_context,
            "available_agents": list(ROLE_PROMPTS.keys()),
            "available_tools": ["calculator", "get_datetime", "memory_search", "memory_store", "web_fetch"],
        }
        if image_summary:
            plan_ctx["image_summary"] = image_summary

        plan_result = ask_agent(
            self.config, session, "Ayah", "task_plan",
            (
                "Decompose the user's request into a structured task plan. "
                "1) Create 2-5 focused subtasks. "
                "2) Assign each to the best-suited agent (Ayah, Ibu, Kakak, Adik, or Nenek). "
                "3) Specify dependencies between tasks (which tasks must complete first). "
                "4) List any tools each task might need (calculator, get_datetime, memory_search, memory_store, web_fetch). "
                "5) Define the execution_order as a flat list of task IDs in topological order."
            ),
            plan_ctx,
        )

        # Validate task plan
        raw_plan = plan_result.get("data", {})
        # For task_plan schema, the validate_schema only checks plan_title and overall_approach.
        # We need to get the full raw JSON for tasks/execution_order.
        full_raw = plan_result.get("raw_text", "")
        parsed_full, _ = safe_parse_json(full_raw)
        if parsed_full and isinstance(parsed_full.get("tasks"), list):
            raw_plan = parsed_full

        plan_errors = TaskPlan.validate_raw(raw_plan)
        if plan_errors:
            # Fallback: create a simple single-task plan
            raw_plan = {
                "plan_title": "Direct Answer",
                "overall_approach": "Single comprehensive response",
                "tasks": [
                    {
                        "id": "t1",
                        "title": "Answer the question",
                        "description": user_message[:300],
                        "assignee": "Ayah",
                        "depends_on": [],
                        "tools_needed": [],
                    }
                ],
                "execution_order": ["t1"],
            }

        plan = TaskPlan.from_payload(raw_plan)
        plan.status = "running"

        self.emit_live_event(
            session, event_callback, "plan_created", agent="Ayah", stage="planning",
            payload=plan.to_dict(),
        )
        self.emit_live_event(
            session, event_callback, "agent_message", agent="Ayah", stage="planning",
            payload={"plan_title": plan.title, "overall_approach": plan.overall_approach,
                     "task_count": len(plan.tasks), "objective": plan.overall_approach},
        )
        self.emit_live_event(
            session, event_callback, "agent_finish", agent="Ayah", stage="planning",
            payload={"degraded": plan_result.get("degraded", False)},
        )
        self.record_event(session, "plan_created", plan.to_dict(), agent="Ayah")
        append_log(session.log_path, "plan_created", plan.to_dict(), debug=session.debug)

        # Step 2: Execute tasks in dependency order
        if status_callback:
            status_callback("executing tasks")

        max_iterations = len(plan.tasks) * 2  # safety limit
        iteration = 0
        while not plan.all_done() and iteration < max_iterations:
            iteration += 1
            ready = plan.get_ready_tasks()
            if not ready:
                break  # deadlock or all done

            for task in ready:
                task.status = "running"
                agent_name = task.assignee if task.assignee in ROLE_PROMPTS else "Ayah"

                self.emit_live_event(
                    session, event_callback, "task_started", agent=agent_name,
                    stage="task_execution",
                    payload={"task_id": task.id, "task_title": task.title, "assignee": agent_name},
                )
                self.emit_live_event(session, event_callback, "agent_start", agent=agent_name, stage="task_execution")
                self.emit_live_event(session, event_callback, "agent_thinking", agent=agent_name, stage="task_execution")

                # Build context with completed task results
                task_context: Dict[str, Any] = {
                    "user_message": user_message,
                    "plan_title": plan.title,
                    "task_id": task.id,
                    "task_title": task.title,
                    "task_description": task.description,
                    "completed_tasks": plan.completed_context(),
                    "memory_summary": memory_summary,
                    "vector_context": vector_context,
                }

                task_instruction = (
                    f"Execute task: {task.title}\n"
                    f"Description: {task.description}\n"
                    "Produce a comprehensive result for this task. "
                    "Your result will feed into downstream tasks. Be thorough and actionable."
                )

                # Use tool-augmented call if tools are available and needed
                if self.tool_registry and task.tools_needed:
                    task_result = ask_agent_with_tools(
                        self.config, session, agent_name, "task_result",
                        task_instruction, task_context, self.tool_registry,
                    )
                    # Emit tool usage events
                    for tc in task_result.get("tool_calls", []):
                        self.emit_live_event(
                            session, event_callback, "tool_call", agent=agent_name,
                            stage="task_execution",
                            payload={"tool": tc["tool"], "arguments": tc["arguments"], "result": tc["result"][:300]},
                        )
                else:
                    task_result = ask_agent(
                        self.config, session, agent_name, "task_result",
                        task_instruction, task_context,
                    )

                task_data = task_result.get("data", {})
                task.result = task_data
                task.status = "completed" if task_result.get("ok") else "failed"

                if task_result.get("degraded"):
                    session.degraded = True

                self.emit_live_event(
                    session, event_callback, "task_completed", agent=agent_name,
                    stage="task_execution",
                    payload={
                        "task_id": task.id,
                        "task_title": task.title,
                        "status": task.status,
                        "result_preview": task_data.get("result", "")[:300],
                    },
                )
                self.emit_live_event(
                    session, event_callback, "agent_message", agent=agent_name,
                    stage="task_execution",
                    payload={"task_id": task.id, "proposal": task_data.get("result", "")},
                )
                self.emit_live_event(
                    session, event_callback, "agent_finish", agent=agent_name,
                    stage="task_execution",
                    payload={"degraded": task_result.get("degraded", False), "latency_ms": task_result.get("latency_ms")},
                )
                self.record_event(session, "task_completed", task_data, agent=agent_name)
                append_log(session.log_path, "task_completed", task_data, debug=session.debug,
                           meta={"task_id": task.id, "agent": agent_name})

        plan.status = "completed" if plan.all_done() else "failed"

        # Step 3: Final synthesis (Ayah combines all task results)
        if status_callback:
            status_callback("final synthesis")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="final")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="final")

        final_result = ask_agent(
            self.config, session, "Ayah", "final_synthesis",
            (
                "Synthesize the results of all completed tasks into a final answer. "
                "The task plan has been executed. Combine insights from each task result "
                "into a comprehensive, actionable response for the user. "
                "Do not reference the planning process itself."
            ),
            {
                "user_message": user_message,
                "plan": plan.to_dict(),
                "task_results": plan.completed_context(),
                "memory_summary": memory_summary,
                "vector_context": vector_context,
            },
        )

        final_payload = final_result["data"]
        if final_result.get("degraded"):
            session.degraded = True

        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="final", payload=final_payload, extra={"latency_ms": final_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="final", payload=final_payload, extra={"latency_ms": final_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="final",
                             payload={"degraded": final_result.get("degraded", False), "latency_ms": final_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "final_answer", agent="Ayah", stage="final", payload=final_payload)
        self.record_event(session, "final_synthesis", final_payload, agent="Ayah")
        append_log(session.log_path, "final_synthesis", final_payload, debug=session.debug)

        # Build brief-like object for memory update
        brief_equiv = {
            "objective": plan.overall_approach,
            "constraints": [],
        }
        self.update_memory_from_run(brief_equiv, final_payload)
        return final_payload

    # ------------------------------------------------------------------
    # Research Mode — structured multi-angle research with synthesis
    # ------------------------------------------------------------------

    RESEARCH_AGENTS: Dict[str, str] = {
        "Kakak": "Technical Researcher — focus on architecture, implementation, tooling, and performance.",
        "Ibu": "Strategic Researcher — focus on strategy, planning, market, ecosystem, and risk analysis.",
        "Adik": "Innovation Researcher — focus on creative approaches, emerging trends, UX patterns, and novel solutions.",
        "Nenek": "Constraints Researcher — focus on security, safety, compliance, limitations, and historical lessons.",
    }

    def run_research_mode(
        self,
        user_message: str,
        session: SessionState,
        memory_summary: Dict[str, Any],
        status_callback: Optional[Callable[[str], None]] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
        image_summary: Optional[str] = None,
    ) -> Dict[str, Any]:
        vector_context = ""
        if self.vector_memory:
            vector_context = self.vector_memory.get_relevant_context(user_message, top_k=3)

        # ── Step 1: Research Brief ────────────────────────────────────
        if status_callback:
            status_callback("creating research brief")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="research_brief")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="research_brief")

        brief_ctx: Dict[str, Any] = {
            "user_message": user_message,
            "memory_summary": memory_summary,
        }
        if vector_context:
            brief_ctx["vector_context"] = vector_context
        if image_summary:
            brief_ctx["image_summary"] = image_summary

        brief_result = ask_agent(
            self.config, session, "Ayah", "research_brief",
            (
                "You are the Research Lead. Create a research brief from the user's question. "
                "1) Define the research objective clearly. "
                "2) Define the scope — what is included and excluded. "
                "3) List any constraints mentioned or implied. "
                "4) Describe what output the user expects. "
                "5) Split the research into 3-5 independent focus areas. "
                "Each focus area should be a distinct angle of investigation. "
                "Examples: architecture, market/ecosystem, implementation, performance, "
                "security/safety, UX patterns, tool comparison. "
                "Tailor the focus areas to the specific research question."
            ),
            brief_ctx,
        )
        if brief_result["degraded"]:
            session.degraded = True
            self.record_error(session, "Research brief degraded", {"agent": "Ayah", "error": brief_result["error"]})

        brief_data = brief_result["data"]
        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="research_brief", payload=brief_data)
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="research_brief", payload=brief_data)
        self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="research_brief",
                             payload={"degraded": brief_result["degraded"], "latency_ms": brief_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "research_brief_created", agent="Ayah", stage="research_brief", payload=brief_data)
        self.record_event(session, "research_brief_created", brief_data, agent="Ayah")
        append_log(session.log_path, "research_brief_created", brief_data, debug=session.debug,
                   meta={"latency_ms": brief_result.get("latency_ms")})

        # ── Step 2: Assign focus areas to agents ─────────────────────
        focus_areas = brief_data.get("focus_areas", [])
        if not focus_areas:
            focus_areas = ["General research"]

        research_agents = list(self.RESEARCH_AGENTS.keys())
        assignments: List[Dict[str, str]] = []
        for i, area in enumerate(focus_areas):
            agent_name = research_agents[i % len(research_agents)]
            assignments.append({"agent": agent_name, "focus_area": area})

        self.emit_live_event(session, event_callback, "research_focus_defined", agent="Ayah", stage="research_focus",
                             payload={"assignments": assignments, "focus_areas": focus_areas})

        # ── Step 3: Multi-agent concurrent research ──────────────────
        if status_callback:
            status_callback("agents researching")

        findings: List[Dict[str, Any]] = []

        def research_one(assignment: Dict[str, str]) -> Dict[str, Any]:
            agent_name = assignment["agent"]
            area = assignment["focus_area"]
            role_hint = self.RESEARCH_AGENTS.get(agent_name, "")
            self.emit_live_event(session, event_callback, "agent_start", agent=agent_name, stage="research_finding",
                                 extra={"focus_area": area})
            self.emit_live_event(session, event_callback, "agent_thinking", agent=agent_name, stage="research_finding",
                                 extra={"focus_area": area})
            result = ask_agent(
                self.config, session, agent_name, "research_finding",
                (
                    f"You are a {role_hint}\n"
                    f"Research focus area: \"{area}\"\n\n"
                    "Conduct thorough research on this focus area for the given objective. "
                    "1) Write detailed findings in the findings_markdown field using Markdown "
                    "(## headings, bullet lists, bold, code blocks where relevant). "
                    "2) List evidence or sources that support your findings. "
                    "3) List uncertainties — things you are not sure about. "
                    "4) Provide a clear recommendation for this focus area. "
                    "5) Rate your confidence (0-1). "
                    "Be thorough, specific, and evidence-aware. "
                    "Do not repeat the research objective — focus on your assigned area."
                ),
                {
                    "research_brief": brief_data,
                    "user_question": user_message,
                    "memory_summary": memory_summary,
                },
            )
            result["agent"] = agent_name
            result["focus_area"] = area
            if result["degraded"]:
                session.degraded = True
                self.record_error(session, "Research finding degraded", {"agent": agent_name, "focus_area": area, "error": result["error"]})

            self.emit_live_event(session, event_callback, "agent_message", agent=agent_name, stage="research_finding",
                                 payload=result["data"], extra={"focus_area": area, "thinking": result.get("thinking") or "", "latency_ms": result.get("latency_ms")})
            self.emit_live_event(session, event_callback, "agent_finish", agent=agent_name, stage="research_finding",
                                 payload={"degraded": result["degraded"], "latency_ms": result.get("latency_ms"), "focus_area": area})
            self.emit_live_event(session, event_callback, "research_finding_completed", agent=agent_name, stage="research_finding",
                                 payload={"focus_area": area, "confidence": result["data"].get("confidence", 0)})
            self.record_event(session, "research_finding", result["data"], agent=agent_name)
            append_log(session.log_path, "research_finding", result["data"], debug=session.debug,
                       meta={"agent": agent_name, "focus_area": area, "latency_ms": result.get("latency_ms")})
            return result

        # Run research agents concurrently
        with ThreadPoolExecutor(max_workers=min(4, len(assignments))) as executor:
            future_map = {executor.submit(research_one, a): a for a in assignments}
            for future in as_completed(future_map):
                findings.append(future.result())

        # Reorder to match assignment order
        ordered_findings: List[Dict[str, Any]] = []
        for assignment in assignments:
            match = next((f for f in findings if f.get("agent") == assignment["agent"] and f.get("focus_area") == assignment["focus_area"]), None)
            if match:
                ordered_findings.append(match)
        findings = ordered_findings

        self.emit_live_event(session, event_callback, "round_complete", stage="research_findings",
                             payload={"findings_count": len(findings), "focus_areas": focus_areas})

        # ── Step 4: Synthesis ─────────────────────────────────────────
        if status_callback:
            status_callback("synthesizing research")
        self.emit_live_event(session, event_callback, "agent_start", agent="Ayah", stage="research_synthesis")
        self.emit_live_event(session, event_callback, "agent_thinking", agent="Ayah", stage="research_synthesis")

        # Compress findings for context
        findings_summary = []
        for f in findings:
            d = f["data"]
            findings_summary.append({
                "agent": f["agent"],
                "focus_area": d.get("focus_area", ""),
                "findings": clean_text(d.get("findings_markdown", ""), limit=800),
                "evidence": d.get("evidence", [])[:5],
                "uncertainties": d.get("uncertainties", [])[:3],
                "recommendation": clean_text(d.get("recommendation", ""), limit=200),
                "confidence": d.get("confidence", 0),
            })

        synthesis_result = ask_agent(
            self.config, session, "Ayah", "final_synthesis",
            (
                "You are the Research Synthesizer. Merge all research findings into a final research report. "
                "The final_answer MUST be a comprehensive Markdown research report with this structure:\n\n"
                "## Research Objective\n(state the objective)\n\n"
                "## Executive Summary\n(2-3 paragraph overview of key findings)\n\n"
                "## Key Findings\n(bullet list of the most important findings)\n\n"
                "## Detailed Findings\n(### subsection for each focus area with detailed analysis)\n\n"
                "## Tradeoffs\n(bullet list of key tradeoffs identified)\n\n"
                "## Recommended Direction\n(clear recommendation based on evidence)\n\n"
                "## Open Questions\n(bullet list of unresolved questions)\n\n"
                "## Sources / Evidence\n(consolidated list of evidence from all researchers)\n\n"
                "Rules:\n"
                "- Combine overlapping findings, remove duplication\n"
                "- Identify and highlight conflicts between researchers\n"
                "- Separate facts from inferences\n"
                "- Be thorough — do NOT truncate\n"
                "- Use rich Markdown: headings, bold, bullets, code blocks, tables where appropriate\n"
                "- NEVER return raw JSON, arrays, or objects in final_answer"
            ),
            {
                "research_brief": brief_data,
                "user_question": user_message,
                "findings": findings_summary,
                "memory_summary": memory_summary,
            },
        )

        final_payload = synthesis_result["data"]
        if synthesis_result["degraded"]:
            session.degraded = True
            self.record_error(session, "Research synthesis degraded", {"agent": "Ayah", "error": synthesis_result["error"]})

        self.emit_live_event(session, event_callback, "agent_output", agent="Ayah", stage="research_synthesis", payload=final_payload, extra={"latency_ms": synthesis_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_message", agent="Ayah", stage="research_synthesis", payload=final_payload, extra={"latency_ms": synthesis_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "agent_finish", agent="Ayah", stage="research_synthesis",
                             payload={"degraded": synthesis_result["degraded"], "latency_ms": synthesis_result.get("latency_ms")})
        self.emit_live_event(session, event_callback, "final_answer", agent="Ayah", stage="research_synthesis", payload=final_payload)
        self.record_event(session, "research_synthesis", final_payload, agent="Ayah")
        append_log(session.log_path, "research_synthesis", final_payload, debug=session.debug,
                   meta={"latency_ms": synthesis_result.get("latency_ms")})

        self.update_memory_from_run(brief_data, final_payload)
        return final_payload

    def process_message(
        self,
        user_message: str,
        session: SessionState,
        status_callback: Optional[Callable[[str], None]] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        images: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        session.events = []
        session.degraded = False
        images = images or []

        append_log(
            session.log_path,
            "user_input",
            {"message": user_message, "mode": session.mode, "image_count": len(images)},
            debug=session.debug,
        )
        self.record_event(session, "user_input", {"message": user_message})
        self.emit_live_event(session, event_callback, "user_input", payload={"message": user_message})

        # ── Image preprocessing ──────────────────────────────────────
        image_summary: Optional[str] = None
        if images:
            self.emit_live_event(
                session, event_callback, "image_received",
                payload={"count": len(images)},
            )
            self.emit_live_event(
                session, event_callback, "image_processing",
                payload={"count": len(images), "status": "analyzing"},
            )
            # For multi-agent modes, pre-generate a text description so non-vision
            # agents can reason about the images.
            if session.mode in ("meeting2", "debate", "planning", "research"):
                self.emit_live_event(
                    session, event_callback, "image_analysis",
                    payload={"status": "generating description for agents"},
                )
                image_summary = describe_images(images, user_message, self.config)
                if image_summary:
                    self.emit_live_event(
                        session, event_callback, "image_summary_ready",
                        payload={"summary_length": len(image_summary)},
                    )

        memory_summary = session.context_data.get("memory_summary") or self.get_memory_summary()

        config_backup = self.config.mode, self.config.debug, self.config.model
        self.config.mode = session.mode
        self.config.debug = session.debug
        self.config.model = session.model
        try:
            if session.mode == "planning":
                final_payload = self.run_planning_mode(
                    user_message,
                    session,
                    memory_summary,
                    status_callback,
                    event_callback,
                    images=images,
                    image_summary=image_summary,
                )
            elif session.mode == "research":
                final_payload = self.run_research_mode(
                    user_message,
                    session,
                    memory_summary,
                    status_callback,
                    event_callback,
                    images=images,
                    image_summary=image_summary,
                )
            elif session.mode == "debate":
                final_payload = self.run_debate_mode(
                    user_message,
                    session,
                    memory_summary,
                    status_callback,
                    event_callback,
                    images=images,
                    image_summary=image_summary,
                )
            elif session.mode == "meeting2":
                final_payload = self.run_meeting2_mode(
                    user_message,
                    session,
                    memory_summary,
                    status_callback,
                    event_callback,
                    images=images,
                    image_summary=image_summary,
                )
            else:
                final_payload = self.run_normal_mode(
                    user_message, session, memory_summary, event_callback,
                    images=images,
                )
        finally:
            self.config.mode, self.config.debug, self.config.model = config_backup

        # Auto-save conversation to vector memory
        final_answer = final_payload.get("final_answer", "")
        if self.vector_memory and final_answer:
            try:
                self.vector_memory.store_conversation(
                    session_id=session.session_id,
                    user_message=user_message,
                    final_answer=final_answer,
                    mode=session.mode,
                    project_id=session.project_id,
                    chat_id=session.chat_id or session.session_id,
                )
            except Exception:
                pass  # non-critical

        return {
            "session_id": session.session_id,
            "mode": session.mode,
            "events": session.events,
            "final_answer": final_answer,
        }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Family Agents CLI untuk Ollama lokal")
    parser.add_argument("--mode", choices=["normal", "meeting2", "debate", "planning", "research"], default="normal")
    parser.add_argument("--model", default="qwen3.5:4b")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT)
    parser.add_argument("--parallel-round1", action="store_true")
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--keep-alive", default="10m")
    parser.add_argument("--ctx", type=int, default=8192)
    parser.add_argument("--temperature", type=float, default=0.4)
    parser.add_argument("--max-shared-notes", type=int, default=4)
    parser.add_argument("--timeout", type=float, default=300.0)
    parser.add_argument("--debate-timeout", type=float, default=120.0)
    parser.add_argument("--message", help="Jalankan sekali tanpa mode interaktif")
    return parser


def print_cli_status(session: SessionState, message: str) -> None:
    if session.debug:
        print(f"[{session.mode}] {message}")
    else:
        print(f"- {message}")


def handle_command(system: FamilyAgentSystem, session: SessionState, command: str) -> Tuple[SessionState, bool]:
    text = command.strip()
    if text == "/quit":
        return session, False
    if text == "/memory":
        print(json.dumps(system.get_memory_summary(), ensure_ascii=False, indent=2))
        return session, True
    if text == "/reset":
        print("Session runtime direset. Memory file tetap dipertahankan.")
        return system.reset_session(session), True
    if text == "/debug on":
        session.debug = True
        print("Debug aktif.")
        return session, True
    if text == "/debug off":
        session.debug = False
        print("Debug nonaktif.")
        return session, True
    if text == "/mode normal":
        session.mode = "normal"
        print("Mode diganti ke normal.")
        return session, True
    if text == "/mode meeting2":
        session.mode = "meeting2"
        print("Mode diganti ke meeting2.")
        return session, True
    if text == "/mode debate":
        session.mode = "debate"
        print("Mode diganti ke debate.")
        return session, True
    print("Command tidak dikenal. Gunakan /memory, /reset, /debug on, /debug off, /mode normal, /mode meeting2, /mode debate, /quit.")
    return session, True


def run_cli(system: FamilyAgentSystem, session: SessionState, one_shot_message: Optional[str] = None) -> int:
    if one_shot_message:
        response = system.process_message(one_shot_message, session)
        print(response["final_answer"])
        return 0

    print("Family Agents CLI siap. Ketik /quit untuk keluar.")
    print(f"Mode awal: {session.mode}. Model: {system.config.model}.")
    while True:
        try:
            user_input = input("\nAnda> ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nKeluar.")
            return 0
        if not user_input:
            continue
        if user_input.startswith("/"):
            session, should_continue = handle_command(system, session, user_input)
            if not should_continue:
                return 0
            continue
        response = system.process_message(
            user_input,
            session,
            status_callback=(lambda status: print_cli_status(session, status)) if session.mode in ("meeting2", "debate") else None,
        )
        print("\nAyah>")
        print(response["final_answer"])
        if session.debug:
            print(f"\nSession: {response['session_id']}")
            print(f"Events: {len(response['events'])}")
            print(f"Log: {session.log_path}")


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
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
    system = FamilyAgentSystem(config)
    session = system.start_session(mode=args.mode, debug=args.debug)
    return run_cli(system, session, one_shot_message=args.message)


if __name__ == "__main__":
    sys.exit(main())