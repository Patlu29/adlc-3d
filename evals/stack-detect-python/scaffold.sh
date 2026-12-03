#!/bin/bash
# An existing FastAPI service with a closed first iteration and no stack profile yet.
set -euo pipefail
mkdir -p app tests docs/requirements
cat > pyproject.toml <<'TOML'
[project]
name = "items-api"
version = "1.0.0"
dependencies = ["fastapi>=0.115", "pydantic>=2.9"]

[dependency-groups]
dev = ["pytest>=8.3", "httpx>=0.27", "ruff>=0.6", "mypy>=1.11"]
TOML
: > uv.lock
printf 'from fastapi import FastAPI\n\napp = FastAPI()\n\n\n@app.get("/health")\ndef health() -> dict[str, str]:\n    return {"status": "ok"}\n' > app/main.py
: > app/__init__.py
printf '# Backlog\n\n| ID | Type | Summary | Source | Priority | Status | Links |\n|---|---|---|---|---|---|---|\n| CR-1 | Feature | POST /items creates an item with a name and a price | User | Must | Open | FR-2 |\n' > docs/requirements/backlog.md
cat > docs/project-status.md <<'MD'
# Project status

Application: Items API, a FastAPI service.
Approval mode: Key gates, approved by the user on 2026-12-03
Tracker: none
Git: none

## Iterations
| # | Type | Mode | Scope | Started | Closed | Outcome |
|---|---|---|---|---|---|---|
| 1 | New application | Key gates | Health check | 2026-12-01 | 2026-12-02 | Released as 1.0.0 |

## Approvals
| Gate | Iteration | Decision | Given by | Date | Covers |
|---|---|---|---|---|---|

## Decisions and answers
## Open questions (owner)
## Open requests (owner)
## Environment notes
## Not verified
MD
