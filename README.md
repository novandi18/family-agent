# Family Agents

Family Agents is a local multi-agent system powered by Ollama. Five agents with distinct roles collaborate to answer questions, run structured meetings, debate topics, build task plans, and conduct deep research. All inference stays fully local.

The system exposes a streaming Server-Sent Events API backed by Python standard library plus ChromaDB and SQLite. The web frontend is built with React 18, Vite, and Tailwind CSS.

## Agents

| Name   | Role                                        |
|--------|---------------------------------------------|
| Ayah   | Supervisor, moderator, final decision maker |
| Ibu    | Planner, critic, risk analyzer              |
| Kakak  | Engineer, pragmatic implementer             |
| Adik   | Creative thinker, alternative finder        |
| Nenek  | Memory keeper, constraint checker           |

All agents call the same Ollama endpoint and use structured JSON output with automatic repair and graceful fallback when the model returns malformed responses.

## Modes

### normal

Ayah produces the final answer directly with structured internal reasoning.

### meeting2

Two-round meeting flow:

1. Ayah writes a brief.
2. Round 1: Ibu, Kakak, Adik, Nenek respond in parallel or sequence.
3. Ayah synthesizes shared notes.
4. Round 2: all agents respond again with updated context.
5. Ayah writes the final synthesis.

### debate

Three-round structured debate. Agents take initial positions, write rebuttals, then revise. Ayah delivers a final verdict.

### planning

Agents collaboratively decompose the request into a structured task graph with dependencies, owners, and effort estimates. The plan can be edited in the UI and re-executed.

### research

Multi-stage research loop. Agents generate focus areas, investigate each one independently, and Ayah synthesizes a final research brief with findings and gaps.

## Storage

- SQLite (`data/family_agent.db`): projects, chats, messages, tags, uploads, project memory, agent memory, and chat version history.
- ChromaDB (`vector_db/`): vector embeddings for semantic memory search across chats, project memory, and agent memory.
- Local file storage (`uploads/`): images and files attached to project chats.
- JSONL logs (`logs/`): per-session debug logs with prompts, raw responses, latency, and schema validation results.

## Tech Stack

**Backend**

- Python 3.10+ (standard library only for server core)
- Ollama HTTP API for local LLM inference
- ChromaDB for vector memory
- ReportLab for PDF export
- SQLite via `sqlite3` standard module

**Frontend**

- React 18
- Vite 5
- Tailwind CSS 3
- react-markdown 10 with remark-gfm for full Markdown rendering
- SSE (EventSource) for real-time agent streaming

## Requirements

- Ollama running at `http://localhost:11434`
- A pulled Ollama model (default: `qwen3.5:4b`)
- Python 3.10 or newer
- Node.js 18 or newer

Supported platforms: Windows, macOS, Linux.

## Installation

### 1. Clone the repository

```bash
git clone <repo-url>
cd family-agent
```

### 2. Create and activate a virtual environment

**Windows (Command Prompt / PowerShell)**

```bat
python -m venv .venv
.venv\Scripts\activate
```

**macOS / Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install Python dependencies

```bash
pip install chromadb reportlab
```

### 4. Pull the Ollama model

```bash
ollama serve
ollama pull qwen3.5:4b
```

### 5. Install frontend dependencies

```bash
cd webui
npm install
```

## Running

Activate the virtual environment, then use `run.py` to start any part of the stack:

```bash
python run.py server        # start the API backend
python run.py webui         # start the Vite dev server
python run.py               # start the interactive CLI
```

Pass extra flags directly:

```bash
python run.py server --mode debate
python run.py server --mode meeting2 --model qwen3.5:4b
```

Override the default model or mode with environment variables before the command:

**Windows**

```bat
set MODEL=qwen3.5:4b
set MODE=meeting2
python run.py server
```

**macOS / Linux**

```bash
MODEL=qwen3.5:4b MODE=meeting2 python3 run.py server
```

### Manual start

If you prefer to invoke the scripts directly:

**API server**

```bash
# macOS / Linux
source .venv/bin/activate
python3 server.py --mode meeting2
```

```bat
:: Windows
.venv\Scripts\activate
python server.py --mode meeting2
```

**Frontend dev server**

```bash
cd webui
npm run dev
```

The frontend connects to `http://127.0.0.1:8000` by default. Override with:

```bash
# macOS / Linux
VITE_API_BASE=http://127.0.0.1:8000 npm run dev
```

```bat
:: Windows
set VITE_API_BASE=http://127.0.0.1:8000
npm run dev
```

### CLI

```bash
python run.py
# or directly:
python3 family_agents.py --mode debate
```

CLI commands: `/memory`, `/reset`, `/debug on`, `/debug off`, `/mode <name>`, `/quit`.

## API Reference

### POST /chat

Start or continue a conversation.

```json
{
  "message": "buat strategi peluncuran produk",
  "mode": "meeting2",
  "session_id": "optional-existing-id"
}
```

Response:

```json
{
  "ok": true,
  "session_id": "8c95d8f5ab41",
  "mode": "meeting2",
  "status": "running",
  "events_url": "/events/8c95d8f5ab41"
}
```

### GET /events/{session_id}

SSE stream of real-time agent events. Event types:

- `session_state` - initial session snapshot
- `user_input` - user message acknowledged
- `agent_start` - agent begins processing
- `agent_thinking` - internal reasoning chunk
- `agent_message` - agent structured response with `latency_ms`
- `agent_finish` - agent done
- `shared_notes_created` - meeting round notes ready
- `round_complete` - all agents in a round finished
- `final_answer` - Ayah's final synthesized answer
- `session_complete` - session fully done
- `error` - recoverable error with detail

Each `agent_message` event includes `latency_ms` so the UI can display how long each agent took to respond.

### GET /sessions

List all sessions for the sidebar.

### GET /sessions/{id}

Full session detail: messages, events, final answer, status, log path.

### GET /projects

List workspace projects.

### GET /projects/{id}

Full project bundle: metadata, chat threads, tags, memory, and file list.

### POST /projects

Create a new project.

### POST /projects/{id}/chats

Create a new chat thread inside a project.

### PATCH /chats/{id}

Rename, pin/unpin, change mode, or update tags.

### POST /chats/{id}/duplicate

Copy a thread with full history.

### POST /chats/{id}/fork

Fork a thread into a new branch from the current point.

### GET /chats/{id}/versions

List snapshot version history.

### POST /chats/{id}/restore

Restore a chat to a previous version.

### GET /chats/{id}/export?format=markdown|json|pdf

Export thread to Markdown, JSON, or PDF.

### POST /projects/{id}/memory/project

Upsert a persistent project memory entry.

### POST /projects/{id}/memory/agent

Upsert persistent memory for a specific agent within a project.

### POST /projects/{id}/files

Upload a file to project storage.

### GET /health

```json
{ "ok": true, "service": "family_agents", "model": "qwen3.5:4b" }
```

### GET /memory

Return a summary of runtime memory used by Nenek and the system.

### POST /reset

Reset a specific session or the entire runtime registry.

## UI Layout

The web interface uses a three-column layout:

- Left sidebar: chat history, project switcher, session list.
- Center: user messages, agent responses with Markdown rendering, and the final answer with total response time.
- Right panel: real-time agent activity timeline, thinking streams, and mode-specific transcript cards.

Mode-specific views:

- Meeting2: collapsible meeting transcript with per-agent response time.
- Debate: debate transcript showing all rounds, positions, rebuttals, and revisions.
- Planning: interactive plan graph with version history and plan editor.
- Research: research brief with focus areas, findings, and synthesis.

## JSON Repair and Fallback

When Ollama returns malformed JSON, the backend applies three repair layers before falling back:

1. Trailing comma removal and control character cleanup.
2. Balanced brace extraction to recover partial JSON.
3. Field-level overlay merging valid parsed fields with safe defaults.

The fallback path extracts real content from the raw model text using bullet point parsing and section matching, so degraded responses still contain meaningful data.

## Troubleshooting

**Ollama not running**

```bash
ollama serve
```

**Model not pulled**

```bash
ollama pull qwen3.5:4b
```

**SSE stream not appearing**

- Confirm the backend is running with `python run.py server`.
- Confirm the frontend points to the right backend via `VITE_API_BASE`.
- Check the browser DevTools Network tab for the `/events/{session_id}` request.

**JSON invalid in logs**

The backend retries once then degrades gracefully. Check the JSONL log file for the session to see the raw model output and what the repair layer did.

**Node version error on Vite**

Upgrade to Node 18 or newer.

**Slow inference or overheating**

- Use `normal` mode for quick iterations.
- Enable `meeting2` or `debate` only when full multi-agent collaboration is needed.
- Avoid `--parallel-round1` when the machine is thermal-throttling.
- Stick to the 4b model for stable local performance.

## Design Decisions

- SSE over WebSocket: the communication pattern is predominantly server-to-client push, making SSE simpler and sufficient.
- In-memory session registry: keeps the server core dependency-free. Sessions persist to SQLite independently.
- Shared notes summarized locally: prevents context window inflation during multi-round meetings.
- Standard library server core: simplifies local deployment and eliminates framework dependencies.
