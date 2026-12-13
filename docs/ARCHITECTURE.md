# Architecture

This document describes how DevTeam AI is put together: the runtime components,
the LangGraph workflow, the persistent data model, the event stream, and the
execution sandbox.

---

## 1. System overview

```
┌───────────────────────────────────────────────────────────────────────────┐
│ Browser                                                                    │
│  React 19 + TypeScript + Vite + Tailwind + TanStack Query + React Router   │
│  - 8 dashboard pages, approval modal, SSE subscription + polling fallback  │
└───────────────┬───────────────────────────────────────────────────────────┘
                │ HTTPS / JSON / SSE
┌───────────────▼───────────────────────────────────────────────────────────┐
│ FastAPI (uvicorn)                                                          │
│  routes: auth · projects · stream · system                                 │
│  security: PBKDF2 + JWT   services: runner · events · control · llm        │
│                                                                            │
│  ┌──────────────────────── LangGraph workflow ─────────────────────────┐   │
│  │ PM → Architect → Planner → (Frontend ∥ Backend) → Reviewer          │   │
│  │      → Approval → Tester → (Finalize | BugAnalysis → developer …)   │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                                                            │
│  tools: workspace/Git · sandbox (host subprocess or Docker)                │
└───────┬───────────────────────┬───────────────────────┬────────────────────┘
        │                       │                       │
┌───────▼────────┐   ┌──────────▼─────────┐   ┌─────────▼───────────────┐
│ SQLAlchemy DB  │   │ Workspaces on disk │   │ pytest subprocess /     │
│ SQLite or      │   │ one Git repo per   │   │ Docker sandbox          │
│ PostgreSQL     │   │ project            │   │ (no network in Docker)  │
└────────────────┘   └────────────────────┘   └─────────────────────────┘
```

### Design principles

- **Truthful reporting.** Simulated agent output is labelled everywhere; test and
  Git results come from real processes.
- **One source of truth.** Every workflow step writes an append-only
  `execution_logs` row; the UI, SSE stream, artifacts endpoint and report all read
  from persisted state rather than in-memory decorations.
- **Recoverable orchestration.** The graph is checkpointed in LangGraph and the
  runner can resume from a checkpoint after a restart (subject to the in-memory
  checkpointer limitation described below).
- **Small, explicit modules.** Agents, graph, tools, routes, models and services
  are separated so each can be tested in isolation.

---

## 2. Backend layers

| Package | Responsibility |
| --- | --- |
| `app/routes` | HTTP surface: auth, projects, SSE, system/config/stats |
| `app/services/runner.py` | Starts workflows in background threads; start/approve/pause/resume/cancel/rerun/feedback |
| `app/services/control.py` | Per-project `Control` object: resume/cancel/approval events and the pause gate |
| `app/services/events.py` | Append audit events, update project status, record files/commits, query/serialize events |
| `app/services/llm.py` | Provider abstraction (`openai`, `gemini`, `mock`) with structured-output retries |
| `app/graph` | LangGraph state, node wrappers, routing, progress map, checkpointer |
| `app/agents` | Six agents + planner, approval gate, bug analysis, finalize, escalate |
| `app/tools/workspace.py` | Safe path handling, writes, listings and real Git commits/history |
| `app/tools/sandbox.py` | Real pytest execution (host or Docker), parsing, coverage, cancellation |
| `app/models` | SQLAlchemy ORM models |
| `app/schemas` | Pydantic request bodies and structured agent outputs |
| `app/security` | Password hashing, JWT creation/decoding, optional current user |
| `app/database` | Engine/session lifecycle, SQLite pragmas, schema bootstrap, seed |
| `app/mock.py` | Deterministic SIMULATED templates, including the injected 201 bug/fix |

### Concurrency model

- `POST /start` creates a `WorkflowExecution` row and spawns a **daemon thread**
  that drives the graph (`graph.stream`).
- The HTTP request returns immediately; the UI follows the run via SSE/polling.
- Pause/resume/cancel use thread-safe `threading.Event`s in `Control`. The node
  wrapper calls `gate()` before every node, so pause takes effect at node
  boundaries and cancel raises `WorkflowCancelled`.
- The sandbox receives a `cancel_check` callback, so a long pytest run can be
  killed mid-flight.
- The approval node blocks on `control.approval_event`; `POST /approve` sets or
  rejects it. One approval is valid for the whole run, including repairs.

---

## 3. LangGraph workflow

### State

`app/graph/__init__.py` defines a `TypedDict` shared state:

| Key | Producer | Purpose |
| --- | --- | --- |
| `project_id`, `project_name`, `requirements`, `tech_preferences`, `workspace`, `simulated`, `iteration` | runner | Immutable run context |
| `prd` | PM | Full PRD + backlog |
| `architecture` | Architect | Stack, endpoints, schema, notes |
| `tasks` | Planner | Ordered development tasks |
| `frontend_files`, `backend_files` | Developers | Written file paths |
| `review` | Reviewer | Findings, summary, approved flag |
| `approved` | Approval | Human decision (reused by repairs) |
| `test_result` | Tester | Counts, coverage, isolation, raw output, `ok` |
| `bug_report` | Bug analysis | Owner, root cause, fix instructions |
| `repair_attempts` | Bug analysis | Number of repair cycles |
| `feedback` | Human | Feedback injected into prompts |
| `final_status` | Finalize/Escalate | `completed` or `needs_human` |

Frontend and backend write **distinct keys** (`frontend_files` vs `backend_files`),
which is why the parallel fan-out needs no custom reducer.

### Graph topology

```
START → pm → architect → planner ─┬→ frontend ─┐
                                   └→ backend ──┤
                                                ▼
                         tester ← approval ← reviewer
                            │
              ┌─────────────┼──────────────┐
              ▼             ▼              ▼
          finalize      escalate      bug_analysis
              │             │              │
             END           END      frontend | backend
                                        │
                                        └→ reviewer → approval → tester …
```

Conditional edges:

- `after_tests`: `finalize` when tests pass **and** review is approved; `escalate`
  when `repair_attempts >= MAX_REPAIR_ATTEMPTS`; otherwise `bug_analysis`.
- `after_bugs`: routes to the owner named in the bug report (`frontend` or
  `backend`).

The compiled graph uses `MemorySaver` checkpoints keyed by
`thread_id = project-<id>-run-<run_no>`, with `recursion_limit=120` to make
infinite loops impossible.

### Node wrapper

Every node is wrapped by `wrap(name, fn)`, which:

1. Blocks at the pause/cancel gate.
2. Inserts an `AgentExecution` row with status `working`, progress and start time.
3. Updates the current node on the latest `WorkflowExecution` (drives progress %).
4. Emits a `working` event.
5. Runs the node; on cancellation or exception records the outcome and re-raises.
6. Records completion time/duration and a compact summary, then emits `completed`.

`PROGRESS` maps nodes to a coarse percentage (PM 8 → … → finalize 100), used by
both the project detail and dashboard statistics endpoints.

---

## 4. Data model

SQLAlchemy models in `app/models/__init__.py`:

| Table | Purpose |
| --- | --- |
| `users` | Accounts (email unique, PBKDF2 hash, active flag) |
| `projects` | Brief, status, workspace path, run/iteration counters, simulated flag, error |
| `requirements` | Original text plus attachment metadata |
| `agents` | Seeded catalogue of the six agents |
| `agent_executions` | One row per node execution: status, progress, timing, output, error |
| `development_tasks` | Planner output; status/owner/priority/iteration |
| `generated_files` | Index of files written, role, size, commit SHA |
| `workflow_executions` | Run status, current node, thread id, timing, error |
| `test_results` | pytest counts, coverage, isolation, `ok`, output |
| `code_reviews` | Findings, summary, approved flag per iteration |
| `git_commits` | Commit SHA, message, author, files |
| `approval_requests` | Pending/approved/rejected execution gate, payload, resolver |
| `human_feedback` | Messages targeted at an agent (or all) |
| `execution_logs` | Append-only audit trail and SSE source |

SQLite runs with WAL and foreign keys enabled. PostgreSQL is supported through
`DATABASE_URL=postgresql+psycopg://…`; schema changes are versioned in
`backend/alembic/`.

### Migrations

```bash
python -m alembic -c backend/alembic.ini upgrade head
python -m alembic -c backend/alembic.ini revision --autogenerate -m "change"
python -m alembic -c backend/alembic.ini check
```

The environment reads `DATABASE_URL` (falling back to application settings) and
enables batch mode for SQLite. The initial migration creates all 14 tables and
`alembic check` reports no drift.

---

## 5. Event stream

`execution_logs` is append-only. `services/events.py`:

- `emit(project_id, agent, status, message, data)` inserts a log row.
- `record_file` / `record_commit` upsert generated-file and commit metadata.
- `set_status` updates the project row and completion timestamp.
- `serialize_event` produces the JSON shape used by REST and SSE.
- `project_events(pid, after, limit)` returns events ordered by id.

`GET /api/projects/{id}/events` is an async SSE generator:

- replays persisted events after the `after` cursor;
- keeps streaming new events once per second with keep-alive comments;
- supports `?once=true` to replay the backlog and close (used by tests/snapshots);
- accepts `?token=` for EventSource-style clients that cannot set headers.

The frontend subscribes with `EventSource` while the project is active and also
polls project/agents queries as a fallback.

---

## 6. Workspace and Git

`tools/workspace.py`:

- Resolves and creates `WORKSPACES_DIR/project_<id>`.
- Rejects absolute paths, `..` traversal, symlinks escaping the root and writes to
  `.git` internals.
- Initialises a Git repository on first use, writes files, and commits with real
  `git` through GitPython.
- Commit messages are role-prefixed (`pm:`, `architect:`, `frontend:`, `backend:`,
  `tester:`, …), which the UI and report use to attribute changes.
- `history()` returns commits for the explorer/report.

---

## 7. Execution sandbox

`tools/sandbox.py` always executes **real pytest**:

- **Host mode** (`DOCKER_EXECUTION_ENABLED=false`): runs
  `sys.executable -m pytest` with cwd set to the project, a scrubbed environment
  (no API keys), `PYTHONPATH` pinned to the project root, and a hard timeout.
  Reported as `isolated: false`, `isolation: host` (or `container` when running
  inside Docker).
- **Docker mode**: runs the curated `devteam-sandbox:latest` image with
  `--network none`, `--memory 512m`, `--cpus 1`, `--pids-limit 256`,
  `--cap-drop ALL`, `--security-opt no-new-privileges`, a read/write workspace
  mount and a small `tmpfs`.

Isolation of pytest configuration is deliberate: the runner passes an explicit
`-c` config so a parent directory's `pytest.ini` cannot shadow the generated
`app` package or suppress pytest's summary counts. Runner-only files
(`.devteam-pytest.ini`, `.coverage`) are removed after each run.

The runner parses pass/fail/error/skip counts and `coverage.json`, returns a
structured result, and surfaces the truncated raw output in the Testing Center.
`ok` requires return code 0, at least one passing test, zero failures/errors, and
no cancellation or timeout.

---

## 8. LLM provider abstraction

`services/llm.py` exposes `llm.structured(schema, system, user, role)`:

- `mock`: deterministic templates from `app/mock.py`, always labelled SIMULATED.
- `openai`: `ChatOpenAI(...).with_structured_output(schema)`.
- `gemini`: `ChatGoogleGenerativeAI(...).with_structured_output(schema)`.

Errors are logged and retried (2 retries with backoff), then raised as `LLMError`
so the node fails visibly rather than silently producing invalid output.

`AI_MODEL_PROVIDER` can be set explicitly; otherwise the provider is auto-detected
from `OPENAI_API_KEY`, then `GEMINI_API_KEY`, otherwise `mock`.

---

## 9. Frontend architecture

| Area | Implementation |
| --- | --- |
| App shell | Sidebar navigation, provider/isolation badges, responsive drawer |
| Routing | React Router with nested project routes and an auth guard |
| Data | TanStack Query for projects, agents, tests, reviews, files, report |
| Live data | `useLiveEvents` EventSource + polling fallback |
| Project layout | Header controls (start/rerun/pause/resume/cancel), progress, workflow diagram, tabs, approval modal |
| Pages | Dashboard, New Project, Agent Workspace, Development Monitor, Code Review, Testing Center, Project Explorer, Final Report |
| Auth | `AuthContext` stores JWT in local storage; `/api/auth/config` drives demo login |
| API client | `src/api.ts`, relative `/api` base so Vite and nginx can proxy |

Production is served by nginx (`frontend/nginx.conf`), which proxies `/api`, `/docs`
and `/openapi.json` to the backend and disables buffering for SSE.

---

## 10. Known limitations

- `MemorySaver` checkpoints are process-local. A backend restart loses the ability
  to resume an in-flight graph; approval after restart uses the checkpoint path
  when available and otherwise requires a re-run.
- Background work runs in-process. For horizontal scaling, move the runner to a
  dedicated worker and use a persistent checkpointer (e.g. Postgres/Redis).
- Host-mode execution is constrained but not a security boundary. Untrusted
  generated code should only run with Docker execution enabled.
- Docker and real-LLM paths are implemented but were not exercised in the
  environment used to build this repository (no Docker daemon / API key).
