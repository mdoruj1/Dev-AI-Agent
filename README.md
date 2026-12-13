# DevTeam AI

**An autonomous multi-agent software engineering platform.** Six specialised
LangGraph agents take a natural-language brief and produce a real, runnable
project: they write files into a Git repository, review the code, pause for a
human approval, execute pytest, diagnose failures, repair the code, and publish a
final report and downloadable ZIP.

> **SIMULATED mode is explicit.** If no AI provider key is configured, agent
> deliverables come from deterministic development-mode templates and every
> surface is labelled `SIMULATED`. Git commits, code review checks, file writes,
> pytest execution and the repair loop are **real** in that mode. Nothing
> reports a success it did not achieve.

---

## Contents

- [What it does](#what-it-does)
- [The six agents](#the-six-agents)
- [Dashboard](#dashboard)
- [Quick start (local)](#quick-start-local)
- [Quick start (Docker)](#quick-start-docker)
- [Workflow](#workflow)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Configuration](#configuration)
- [API](#api)
- [Honest status](#honest-status)
- [Documentation](#documentation)

---

## What it does

| Capability | Implementation |
| --- | --- |
| Six independent agents | Strict Pydantic structured outputs; PM, Architect, Frontend, Backend, Reviewer, Tester |
| LangGraph orchestration | Shared typed state, parallel frontend/backend fan-out, checkpoints (`MemorySaver`), conditional routing |
| Self-healing loop | Real pytest result → bug analysis → owning developer → revised files → rerun, max `MAX_REPAIR_ATTEMPTS` (3 by default) |
| Human approval gate | Blocking node before any generated code executes; one approval covers the repair loop |
| Real workspace | Files written to `WORKSPACES_DIR/project_<id>`, committed to a Git repository per project |
| Test execution | Host subprocess with a scrubbed environment, or a no-network Docker sandbox with CPU/memory/PID limits |
| Live updates | Server-Sent Events (`/events`) plus polling fallback |
| Auth | JWT (HS256), PBKDF2-SHA256 password hashing, optional open local mode |
| Database | SQLite by default, PostgreSQL-ready, versioned with Alembic |
| Frontend | React 19 + TypeScript + Vite + Tailwind + TanStack Query + React Router + Lucide |
| Delivery | Markdown report, generated-file browser, Git history, final ZIP export |
| Tests | 50 backend tests (unit, integration, full E2E) and Vitest + Playwright frontend tests |

### Repository layout at a glance

```
brief ──► PM ──► Architect ──► Planner ──┬──► Frontend ──┐
                                          └──► Backend ──┤
                                                         ▼
                                        Approval ◄── Reviewer
                                           │
                                           ▼
                                        Tester ──► (pass) ──► Finalize ──► report + ZIP
                                           │
                                           └── (fail) ──► Bug analysis ──► owning developer ──┐
                                                                    ▲                         │
                                                                    └─────── rerun ───────────┘
```

---

## The six agents

| Agent | Responsibility | Structured output |
| --- | --- | --- |
| **Product Manager** (`pm`) | PRD, objectives, user stories, acceptance criteria, prioritised backlog | `PRD` |
| **System Architect** (`architect`) | Stack, folder structure, API contracts, DB schema, security/scalability notes, Mermaid diagram | `Architecture` |
| **Frontend Developer** (`frontend`) | UI implementation against the agreed API contract | `CodeOutput` |
| **Backend Developer** (`backend`) | FastAPI service, validation, persistence, business logic, assigned bug fixes | `CodeOutput` |
| **Code Reviewer** (`reviewer`) | Static checks + model review; high-severity findings block delivery and route to the owner | `ReviewReport` |
| **Testing Engineer** (`tester`) | Writes acceptance-criteria pytest coverage, executes it, reports reproducible failures | pytest result |

Supporting graph nodes: **Planner** (breaks the backlog into parallel development
tasks), **Bug analysis** (root cause + owning developer), **Human approval**,
**Finalize** (writes `docs/REPORT.md`), **Escalate** (repair limit reached).

---

## Dashboard

Eight screens, all wired to the real API:

1. **Dashboard** — fleet stats, success rate, coverage, recent projects and live activity.
2. **New Project** — brief, tech preferences, attachments, “create & start”.
3. **Agent Workspace** — per-agent status, live output, PRD/architecture, feedback, activity feed.
4. **Development Monitor** — task board, agent executions, Git commits, audit log.
5. **Code Review** — review runs, severity-tagged findings, blocking state.
6. **Testing Center** — every pytest run, pass/fail counts, coverage, isolation mode, raw output.
7. **Project Explorer** — file tree, syntax-highlighted content, commit history.
8. **Final Report** — rendered Markdown report, metrics, ZIP download.

Plus **Login** / **Register** and a 404 page.

---

## Quick start (local)

### Prerequisites

- Python 3.11+ (developed on 3.13)
- Node.js 20+ (developed on 22) and npm
- Git on `PATH`
- Optional: Docker (for the isolated sandbox), PostgreSQL, an OpenAI or Gemini key

### 1. Backend

```bash
python -m pip install -r backend/requirements.txt

cp .env.example .env          # optional; defaults are safe and start in SIMULATED mode

# Apply migrations (SQLite by default)
python -m alembic -c backend/alembic.ini upgrade head

# Serve the API
cd backend
uvicorn app.main:app --reload --port 8000
```

- API docs: <http://127.0.0.1:8000/docs>
- Health: <http://127.0.0.1:8000/api/health>
- On first start the six agents and a demo account are seeded (configurable):
  `demo@devteam.ai` / `demo1234`

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` to `http://127.0.0.1:8000`.

### 3. Try the workflow

1. Open **New Project**, describe the product, keep **Start the workflow now** checked.
2. Watch PM → Architect → Planner → parallel developers → Reviewer.
3. The approval modal opens automatically. Approve to execute pytest.
4. In SIMULATED mode the backend deliberately injects a `POST /items` status-code
   bug, so the first pytest run fails and the repair loop actually runs. The
   second run passes and the report is generated.
5. Download the ZIP from the header or the Final Report page.

---

## Quick start (Docker)

Docker Compose runs PostgreSQL, the FastAPI backend, the nginx-served dashboard
and builds the curated sandbox image.

```bash
cp .env.example .env          # set SECRET_KEY and, optionally, an AI key
docker compose up --build
```

Open <http://localhost:8080>.

- The frontend container proxies `/api`, `/docs` and `/openapi.json` to the backend.
- The backend applies `alembic upgrade head` on start, then serves with uvicorn.
- Generated workspaces are stored in the `devteam-workspaces` volume.
- `sandbox` is a build-only helper; it produces `devteam-sandbox:latest` and exits.
- Generated tests execute inside the backend container (reported as
  `isolation: container`). To use dedicated no-network sandbox containers instead,
  set `DOCKER_EXECUTION_ENABLED=true`, mount `/var/run/docker.sock`, and install a
  Docker CLI in the backend image. See [docs/SECURITY.md](docs/SECURITY.md).

> The Compose stack is provided and statically structured, but this development
> environment had no Docker daemon, so the containers were **not** executed here.
> Local host execution is fully tested end to end.

---

## Workflow

1. **Create** — project + requirement persisted, workspace directory and Git repo initialised.
2. **PM** — PRD and backlog stored as structured JSON.
3. **Architect** — stack, endpoints, schema and folder plan.
4. **Planner** — ordered tasks for frontend and backend.
5. **Developers** — run in parallel; each writes real files and commits them with role-prefixed messages.
6. **Reviewer** — static checks (secrets, `shell=True`, `eval/exec`, TODOs, missing tests) plus model review.
7. **Approval** — blocking human gate; records approver identity and feedback. Repairs reuse the same approval.
8. **Tester** — writes/executes pytest in the sandbox. Coverage is parsed when `pytest-cov` is available.
9. **Repair loop** — failing tests → bug analysis → owning developer → reviewer → tester, up to `MAX_REPAIR_ATTEMPTS`.
10. **Finalize** — writes `docs/REPORT.md`, marks the project complete.
11. **Escalate** — if the repair limit is reached, the project becomes `needs_human` with the full audit trail.

Workflow statuses: `created`, `running`, `waiting_for_approval`, `paused`,
`completed`, `failed`, `needs_human`, `cancelled`.

See [docs/WORKFLOW.md](docs/WORKFLOW.md) for the detailed state machine.

---

## Testing

### Backend

```bash
python -m pytest                       # 50 tests: unit + integration + full E2E
python -m pytest tests/unit            # fast building blocks
python -m pytest tests/integration     # API surface
python -m pytest tests/e2e             # create → approve → fail → repair → pass → report → ZIP
```

The E2E suite uses a temporary SQLite database and workspace, `MOCK_INJECT_BUG=true`,
and asserts the repair loop genuinely executed pytest at least twice.

### Frontend

```bash
cd frontend
npm test                               # Vitest + React Testing Library
npx tsc --noEmit                       # type check
npm run build                          # production build
npx playwright install chromium        # once
npm run e2e                            # real browser lifecycle against the backend
```

Playwright starts both servers automatically on isolated ports/databases. The
full-flow spec creates a project, approves execution, waits for the repair loop,
and verifies the report and ZIP.

---

## Project structure

```
DevTeam AI/
├── backend/
│   ├── app/
│   │   ├── agents/          # six agents + planner, approval gate, bug analysis, finalize, escalate
│   │   ├── database/        # engine, sessions, seed data
│   │   ├── graph/           # LangGraph state, nodes, routing, progress map
│   │   ├── models/          # SQLAlchemy ORM
│   │   ├── routes/          # auth, projects, SSE, system
│   │   ├── schemas/         # Pydantic request bodies and agent outputs
│   │   ├── security/        # PBKDF2 hashing + JWT
│   │   ├── services/        # runner, events, control, LLM provider
│   │   ├── tools/           # workspace/Git, sandbox execution
│   │   ├── config.py        # environment settings
│   │   ├── main.py          # FastAPI app
│   │   └── mock.py          # labelled SIMULATED templates
│   ├── alembic/             # migration environment + initial schema
│   ├── alembic.ini
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/                 # React app, pages, components, hooks, API client
│   ├── e2e/                 # Playwright specs
│   ├── nginx.conf
│   ├── Dockerfile
│   └── playwright.config.ts
├── docker/
│   └── Dockerfile.sandbox   # curated no-network test image
├── docs/                    # architecture, API, security, environment, workflow
├── tests/                   # backend unit / integration / e2e
├── docker-compose.yml
└── .env.example
```

---

## Configuration

Every setting is optional and can be provided via environment variables or a root
`.env` file. Key ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_MODEL_PROVIDER` | auto | `openai`, `gemini` or `mock` |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | — | Enables a real model |
| `DATABASE_URL` | SQLite `devteam.db` | PostgreSQL: `postgresql+psycopg://…` |
| `SECRET_KEY` | ephemeral | Stable JWT signing key |
| `AUTH_REQUIRED` | `false` | Require a JWT on every API call |
| `REQUIRE_APPROVAL` | `true` | Block before executing generated code |
| `MAX_REPAIR_ATTEMPTS` | `3` | Self-healing limit |
| `MOCK_INJECT_BUG` | `true` | Exercises the repair loop in SIMULATED mode |
| `DOCKER_EXECUTION_ENABLED` | `false` | Use the `devteam-sandbox` image |
| `WORKSPACES_DIR` | `./generated_projects` | Where real projects live |
| `EXEC_TIMEOUT` | `180` | Per-suite pytest timeout (seconds) |
| `CORS_ORIGINS` | localhost Vite | Allowed browser origins |

Full reference: [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

---

## API

Interactive docs are served at `/docs`. The main surface:

```
GET    /api/health
GET    /api/config
GET    /api/stats

POST   /api/auth/register
POST   /api/auth/login
GET    /api/auth/me
GET    /api/auth/config

POST   /api/projects
GET    /api/projects
GET    /api/projects/{id}
PATCH  /api/projects/{id}
POST   /api/projects/{id}/start|rerun|pause|resume|cancel
POST   /api/projects/{id}/approve
POST   /api/projects/{id}/feedback
POST   /api/projects/{id}/attachments

GET    /api/projects/{id}/agents|tasks|files|commits|tests|reviews|logs
GET    /api/projects/{id}/approvals|artifacts|report|download
GET    /api/projects/{id}/events          # SSE; ?once=true for a replay snapshot
```

Full request/response reference: [docs/API.md](docs/API.md).

---

## Honest status

- **SIMULATED mode is not presented as AI.** With no key, outputs are deterministic
  templates. Every event, badge, PRD and report is labelled accordingly. Real
  coding, Git, review checks and pytest still run.
- **Host execution is not a security boundary.** It is reported as
  `isolated: false` / `isolation: host`. Use the Docker sandbox for generated code
  you do not trust.
- **Docker images and Compose are not executed in this environment** (no daemon).
  The configuration is complete and the sandbox invocation is implemented, but
  container startup was not verified here.
- **Real LLM providers are implemented but not exercised here** (no API key in the
  development environment). The provider abstraction, structured-output retries
  and error surfacing are in place; `mock` mode is the tested path.
- **The repair loop is genuinely tested.** The E2E suite asserts a failing first
  pytest run, a repair attempt, and a passing final run with coverage.
- **No placeholder core functionality.** Agents write and commit real files,
  pytest really executes, SSE really streams persisted events, and ZIP/report
  endpoints read real artifacts.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — components, data model, graph state, concurrency.
- [Workflow](docs/WORKFLOW.md) — lifecycle, statuses, events, repair policy.
- [API](docs/API.md) — every endpoint with payloads and examples.
- [Security](docs/SECURITY.md) — auth, isolation, path safety, production checklist.
- [Environment](docs/ENVIRONMENT.md) — complete configuration reference and deployment notes.

## License

Provided as a complete engineering reference implementation. Add the license that
fits your organisation before distributing.
