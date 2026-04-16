#!/usr/bin/env python3
"""Cross-platform launcher for Family Agents.

Usage:
  python run.py server [extra args]   -- start the API backend
  python run.py webui  [extra args]   -- start the Vite dev server
  python run.py        [extra args]   -- start the interactive CLI
"""

import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("OLLAMA_CONTEXT_LENGTH", "8192")
os.environ.setdefault("OLLAMA_NUM_PARALLEL", "2")
os.environ.setdefault("OLLAMA_FLASH_ATTENTION", "1")

MODEL = os.environ.get("MODEL", "qwen3.5:4b")
MODE = os.environ.get("MODE", "normal")

BASE = Path(__file__).resolve().parent
PYTHON = sys.executable
# On Windows, npm is installed as npm.cmd
NPM = "npm.cmd" if sys.platform == "win32" else "npm"

args = sys.argv[1:]

if args and args[0] == "server":
    cmd = [PYTHON, str(BASE / "server.py"), "--model", MODEL, "--mode", MODE] + args[1:]
elif args and args[0] == "webui":
    cmd = [NPM, "run", "dev"] + args[1:]
    os.chdir(BASE / "webui")
else:
    cmd = [PYTHON, str(BASE / "family_agents.py"), "--model", MODEL, "--mode", MODE] + args

sys.exit(subprocess.run(cmd).returncode)
