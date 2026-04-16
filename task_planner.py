#!/usr/bin/env python3
"""Task planning engine — decomposes complex problems into a DAG of subtasks."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


# ---------------------------------------------------------------------------
# Schemas (added to SCHEMA_LIBRARY at import time by family_agents)
# ---------------------------------------------------------------------------

TASK_PLAN_SCHEMA = {
    "fields": {
        "plan_title": "string",
        "overall_approach": "string",
    },
    "format": {
        "type": "object",
        "properties": {
            "plan_title": {"type": "string"},
            "overall_approach": {"type": "string"},
            "tasks": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "assignee": {"type": "string"},
                        "depends_on": {
                            "type": "array",
                            "items": {"type": "string"},
                        },
                        "tools_needed": {
                            "type": "array",
                            "items": {"type": "string"},
                        },
                    },
                    "required": ["id", "title", "description", "assignee"],
                },
            },
            "execution_order": {
                "type": "array",
                "items": {"type": "string"},
            },
        },
        "required": [
            "plan_title",
            "overall_approach",
            "tasks",
            "execution_order",
        ],
        "additionalProperties": False,
    },
}

TASK_RESULT_SCHEMA = {
    "fields": {
        "task_id": "string",
        "agent_name": "string",
        "result": "multiline_string",
        "confidence": "float_0_1",
    },
    "format": {
        "type": "object",
        "properties": {
            "task_id": {"type": "string"},
            "agent_name": {"type": "string"},
            "result": {"type": "string"},
            "confidence": {"type": "number"},
            "tools_used": {
                "type": "array",
                "items": {"type": "string"},
            },
        },
        "required": ["task_id", "agent_name", "result", "confidence"],
        "additionalProperties": False,
    },
}


# ---------------------------------------------------------------------------
# Data structures
# ---------------------------------------------------------------------------

@dataclass
class Task:
    id: str
    title: str
    description: str
    assignee: str
    depends_on: List[str] = field(default_factory=list)
    tools_needed: List[str] = field(default_factory=list)
    status: str = "pending"          # pending | running | completed | failed
    result: Optional[Dict[str, Any]] = None


@dataclass
class TaskPlan:
    title: str
    overall_approach: str
    tasks: List[Task]
    execution_order: List[str]
    status: str = "pending"          # pending | running | completed | failed

    # ── factory ──────────────────────────────────────────────────

    @classmethod
    def from_payload(cls, payload: Dict[str, Any]) -> "TaskPlan":
        tasks: List[Task] = []
        for t in payload.get("tasks", []):
            tasks.append(Task(
                id=t.get("id", ""),
                title=t.get("title", ""),
                description=t.get("description", ""),
                assignee=t.get("assignee", "Ayah"),
                depends_on=t.get("depends_on", []),
                tools_needed=t.get("tools_needed", []),
            ))
        order = payload.get("execution_order", [t.id for t in tasks])
        return cls(
            title=payload.get("plan_title", "Task Plan"),
            overall_approach=payload.get("overall_approach", ""),
            tasks=tasks,
            execution_order=order,
        )

    # ── queries ──────────────────────────────────────────────────

    def get_task(self, task_id: str) -> Optional[Task]:
        for t in self.tasks:
            if t.id == task_id:
                return t
        return None

    def get_ready_tasks(self) -> List[Task]:
        """Tasks whose dependencies are all completed."""
        completed_ids = {t.id for t in self.tasks if t.status == "completed"}
        return [
            t for t in self.tasks
            if t.status == "pending"
            and all(dep in completed_ids for dep in t.depends_on)
        ]

    def all_done(self) -> bool:
        return all(t.status in ("completed", "failed") for t in self.tasks)

    # ── serialisation ────────────────────────────────────────────

    def to_dict(self) -> Dict[str, Any]:
        return {
            "plan_title": self.title,
            "overall_approach": self.overall_approach,
            "status": self.status,
            "tasks": [
                {
                    "id": t.id,
                    "title": t.title,
                    "description": t.description,
                    "assignee": t.assignee,
                    "depends_on": t.depends_on,
                    "tools_needed": t.tools_needed,
                    "status": t.status,
                    "result": t.result,
                }
                for t in self.tasks
            ],
            "execution_order": self.execution_order,
        }

    def completed_context(self) -> Dict[str, Any]:
        """Compact summary of completed task results for context injection."""
        return {
            t.id: {
                "title": t.title,
                "assignee": t.assignee,
                "result": (t.result or {}).get("result", "")[:400],
            }
            for t in self.tasks
            if t.status == "completed" and t.result
        }

    # ── validation ───────────────────────────────────────────────

    @staticmethod
    def validate_raw(payload: Dict[str, Any]) -> List[str]:
        """Basic validation of a raw task-plan payload."""
        errors: List[str] = []
        if not payload.get("plan_title"):
            errors.append("missing plan_title")
        tasks = payload.get("tasks")
        if not isinstance(tasks, list) or not tasks:
            errors.append("tasks must be a non-empty list")
            return errors
        ids = set()
        for idx, t in enumerate(tasks):
            if not isinstance(t, dict):
                errors.append(f"task[{idx}] is not an object")
                continue
            tid = t.get("id", "")
            if not tid:
                errors.append(f"task[{idx}] missing id")
            if tid in ids:
                errors.append(f"duplicate task id: {tid}")
            ids.add(tid)
            if not t.get("title"):
                errors.append(f"task {tid}: missing title")
            if not t.get("assignee"):
                errors.append(f"task {tid}: missing assignee")
        for t in tasks:
            for dep in t.get("depends_on", []):
                if dep not in ids:
                    errors.append(f"task {t.get('id')}: depends on unknown task {dep}")
        return errors
