# API

The DevTeam AI backend is a FastAPI application. Interactive OpenAPI docs are
served at `/docs` and the machine-readable schema at `/openapi.json`.

- **Local base URL:** `http://127.0.0.1:8000`
- **Vite dev proxy:** the dashboard calls relative `/api`, proxied to port 8000
- **Docker/nginx:** the dashboard calls relative `/api`, proxied to the backend
- **Content type:** `application/json` unless noted (file upload is
  `multipart/form-data`, download is `application/zip`, events are
  `text/event-stream`)
- **Timestamps:** ISO 8601 UTC strings. Naive database values are returned with a
  `Z` suffix.

---

## 1. Authentication

Authentication is optional by default (`AUTH_REQUIRED=false`) so a fresh local
checkout works immediately. When enabled, every endpoint except
`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/config`,
`GET /api/auth/me`, `GET /api/config` and `GET /api/health` requires a JWT.

Send the token as:

```http
Authorization: Bearer <token>
```

EventSource clients that cannot set headers may pass `?token=<token>` on the SSE
endpoint. Tokens are HS256 JWTs with `sub`, `email`, `iat` and `exp` claims.
Lifetime defaults to 1440 minutes (`JWT_EXPIRES_MIN`).

### `POST /api/auth/register`

```json
{
  "email": "engineer@example.com",
  "password": "at-least-6-characters",
  "name": "Ada Engineer"
}
```

Response `200`:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": 2, "email": "engineer@example.com", "name": "Ada Engineer" }
}
```

Errors:

| Code | Reason |
| --- | --- |
| `422` | Invalid email, missing field, or password shorter than 6 characters |
| `409` | An account with this email already exists |

### `POST /api/auth/login`

```json
{ "email": "demo@devteam.ai", "password": "demo1234" }
```

Response `200` has the same shape as registration.

| Code | Reason |
| --- | --- |
| `401` | Invalid email or password |
| `403` | Account disabled |

### `GET /api/auth/me`

```json
{
  "user": { "id": 1, "email": "demo@devteam.ai", "name": "Demo Engineer" },
  "auth_required": false
}
```

`user` is `null` when no valid token is supplied in open mode.

### `GET /api/auth/config`

```json
{
  "auth_required": false,
  "demo": { "email": "demo@devteam.ai", "password": "demo1234" }
}
```

`demo` is `null` when `SEED_DEMO_USER=false`. Exposing demo credentials is
intentional for the local development experience; disable and change them for
any shared deployment.

---

## 2. Error format

FastAPI errors use the standard shape:

```json
{ "detail": "Project not found" }
```

Validation errors (`422`) use the structured form:

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "name"],
      "msg": "String should have at least 2 characters",
      "input": "x"
    }
  ]
}
```

Common codes:

| Code | Meaning |
| --- | --- |
| `200` | Success |
| `201` | Project created |
| `401` | Missing/invalid token when auth is required, invalid credentials |
| `404` | Project/file not found, or not owned by the caller |
| `409` | Invalid state transition (already active, nothing to approve, edit while running) |
| `413` | Upload exceeds `MAX_UPLOAD_MB` |
| `422` | Validation error, unsupported attachment, too many attachments |
| `500` | Unhandled server error |

---

## 3. System

### `GET /api/config`

Public runtime capabilities. Used by the dashboard to show SIMULATED, provider
and isolation badges.

```json
{
  "provider": "mock",
  "model": "template",
  "simulated": true,
  "docker": false,
  "isolated": false,
  "isolation": "host",
  "require_approval": true,
  "auth_required": false,
  "max_repairs": 3,
  "demo_seeded": true,
  "version": "1.0.0"
}
```

`isolation` is `docker`, `container` (backend running inside Docker but executing
tests in-process) or `host`.

### `GET /api/health`

Checks the database with `SELECT 1`.

```json
{
  "status": "ok",
  "database": "ok",
  "workspaces": "F:\\Dev AI\\generated_projects",
  "provider": "mock",
  "simulated": true
}
```

### `GET /api/stats`

Dashboard aggregates, scoped to the authenticated user when a token is present.

```json
{
  "totals": {
    "projects": 3,
    "active": 1,
    "completed": 2,
    "failed": 0,
    "cancelled": 0,
    "agent_executions": 34,
    "tests_passed": 10,
    "tests_failed": 0,
    "success_rate": 100.0,
    "avg_coverage": 85.0
  },
  "recent_projects": [
    {
      "id": 3,
      "name": "Issue tracker",
      "status": "completed",
      "simulated": true,
      "progress": 100,
      "created_at": "2026-01-01T12:00:00Z"
    }
  ],
  "recent_events": [
    {
      "id": 120,
      "ts": "2026-01-01T12:05:00Z",
      "project_id": 3,
      "project_name": "Issue tracker",
      "agent": "system",
      "status": "completed",
      "message": "Workflow finished with status: completed",
      "data": null
    }
  ],
  "provider": { "provider": "mock", "model": "template", "simulated": true }
}
```

`success_rate` counts `completed` over `completed + failed + needs_human`.
`avg_coverage` is the mean of the latest test run's coverage per project.

---

## 4. Projects

### `POST /api/projects`

Creates the project, its requirement record, workspace directory and Git
repository. The workflow is **not** started automatically; call `/start` (the
dashboard's "create & start" option does both).

Request:

```json
{
  "name": "Issue tracker",
  "requirements": "Build an items API where users can create, list and read items. POST /items returns 201 and blank titles are rejected with 422.",
  "tech_preferences": { "backend": "FastAPI", "database": "SQLite" }
}
```

Validation:

- `name`: 2–200 characters after trimming.
- `requirements`: 10–50,000 characters after trimming.
- `tech_preferences`: object of string values (optional).

Response `201` (project detail):

```json
{
  "id": 1,
  "name": "Issue tracker",
  "status": "created",
  "simulated": false,
  "iteration": 0,
  "run_no": 0,
  "progress": 0,
  "current_node": "",
  "created_at": "2026-01-01T12:00:00Z",
  "updated_at": "2026-01-01T12:00:00Z",
  "completed_at": null,
  "files": 0,
  "tasks_done": 0,
  "tasks_total": 0,
  "tests": null,
  "review": null,
  "requirements": "Build an items API …",
  "tech_preferences": { "backend": "FastAPI" },
  "error": null,
  "workspace": "F:\\Dev AI\\generated_projects\\project_1"
}
```

`simulated` is set on the project when the run starts, based on the configured
provider.

### `GET /api/projects`

Lists projects, newest first. Optional `?status=completed` filters by exact
status. Returns summary objects (same as the detail minus `requirements`,
`tech_preferences`, `error`, `workspace`).

When authenticated, only projects owned by the caller are returned; projects
created in open mode (`user_id = NULL`) are not included. In open mode all
projects are returned.

### `GET /api/projects/{id}`

Returns the full project detail shown above.

`404` if the project does not exist or belongs to another user.

### `PATCH /api/projects/{id}`

Edits a project before it starts. Any subset of:

```json
{
  "name": "Renamed project",
  "requirements": "Updated requirement text, at least ten characters.",
  "tech_preferences": { "frontend": "React" }
}
```

Returns the updated detail. `409` while the project is `running`, `paused` or
`waiting_for_approval`.

### `POST /api/projects/{id}/start`

Starts the workflow in a background thread.

```json
{ "status": "running", "id": 1, "simulated": true }
```

`409` if the project is already active; `409` if it is `completed` (use
`/rerun`).

### `POST /api/projects/{id}/rerun`

Starts a fresh run from any status. Increments `run_no`/`iteration`, cancels any
pending approval from the previous run and reuses stored feedback.

```json
{ "status": "running", "id": 1 }
```

`409` if the workflow is currently active.

### `POST /api/projects/{id}/pause`

Requests a pause at the next node boundary.

```json
{ "status": "paused" }
```

`409` unless the project is `running`.

### `POST /api/projects/{id}/resume`

Resumes a paused run, or resumes from the latest checkpoint if the worker thread
is gone.

```json
{ "status": "running" }
```

`409` unless the project is `paused`.

### `POST /api/projects/{id}/cancel`

Cancels an active run, kills an in-flight pytest process, and cancels pending
approval requests. Always returns:

```json
{ "status": "cancelled" }
```

---

## 5. Human approval and feedback

### `POST /api/projects/{id}/approve`

Only valid while the project is `waiting_for_approval`.

```json
{ "approve": true, "feedback": "Optional guidance for the developers." }
```

Responses:

```json
{ "status": "running" }
```

or, when rejected:

```json
{ "status": "cancelled" }
```

`409` when nothing is awaiting approval or the pending request is not an
execution approval. Approval is consumed once per run; repairs reuse it.

### `POST /api/projects/{id}/feedback`

Records feedback and injects it into the running graph when a checkpoint exists.
`agent` defaults to `all`.

```json
{ "message": "Prefer a database over the in-memory store.", "agent": "backend" }
```

```json
{ "status": "recorded", "project_status": "running" }
```

### `GET /api/projects/{id}/approvals`

All approval requests, newest first.

```json
[
  {
    "id": 4,
    "kind": "execute_generated_code",
    "status": "approved",
    "reason": "Approve execution of the generated code on the host (not isolated). The Testing agent will run pytest after approval.",
    "payload": { "isolated": false },
    "created_at": "2026-01-01T12:02:00Z",
    "resolved_at": "2026-01-01T12:03:00Z",
    "resolved_by": "demo@devteam.ai"
  }
]
```

`kind` is `execute_generated_code` or `human_intervention` (repair limit reached).
`status` is `pending`, `approved`, `rejected` or `cancelled`.

---

## 6. Attachments

### `POST /api/projects/{id}/attachments`

`multipart/form-data` with one or more files under the field name `files`:

```bash
curl -X POST http://127.0.0.1:8000/api/projects/1/attachments \
  -H "Authorization: Bearer $TOKEN" \
  -F "files=@requirements.md" \
  -F "files=@notes.txt"
```

Rules:

- At most 5 files per request.
- Allowed extensions: `.txt`, `.md`, `.markdown`, `.json`, `.csv`, `.yaml`,
  `.yml`, `.log`.
- Must be UTF-8 text and at most `MAX_UPLOAD_MB` (default 5 MB) each.
- Stored under `uploads/` in the workspace and excluded from the ZIP download.
- Not allowed while the workflow is active.

Response:

```json
{
  "attachments": [
    { "name": "requirements.md", "path": "uploads/1710000000_requirements.md", "size": 2048 }
  ]
}
```

Attachment text is appended to the requirements passed to the agents (up to
20,000 characters per file, at most five files).

---

## 7. Project data

### `GET /api/projects/{id}/agents`

Live per-agent status for the workspace.

```json
{
  "project_id": 1,
  "project_status": "running",
  "current_node": "backend",
  "iteration": 1,
  "progress": 52,
  "agents": [
    {
      "key": "pm",
      "name": "Product Manager",
      "role": "Requirements, PRD and backlog",
      "description": "Turns natural-language requirements into a PRD …",
      "status": "completed",
      "progress": 100,
      "task": "Pm",
      "duration_ms": 12,
      "started_at": "2026-01-01T12:00:00Z",
      "finished_at": "2026-01-01T12:00:01Z",
      "output": { "overview": "…", "stories": 2, "acceptance_criteria": 4 },
      "error": null
    }
  ]
}
```

Agent `status` is the latest execution status (`working`, `completed`,
`failed`, `cancelled`) or `idle`/`queued` when it has not run. The tester
reports `waiting_for_approval` while the gate is blocking.

### `GET /api/projects/{id}/tasks`

Planner tasks for all iterations:

```json
[
  {
    "id": 1,
    "ref": "B1",
    "title": "Items API",
    "owner": "backend",
    "priority": "must",
    "status": "done",
    "iteration": 1,
    "completed_at": "2026-01-01T12:05:00Z"
  }
]
```

Statuses: `pending`, `in_progress`, `done`.

### `GET /api/projects/{id}/files`

Without `path`, returns the file tree, Git history and workspace label:

```json
{
  "files": [
    {
      "path": "app/main.py",
      "size": 912,
      "role": "backend",
      "commit": "a1b2c3d4",
      "updated_at": "2026-01-01T12:01:00Z"
    }
  ],
  "git": [
    {
      "sha": "a1b2c3d4",
      "message": "backend: [SIMULATED] template backend",
      "author": "backend-agent",
      "ts": "2026-01-01T12:01:00+00:00",
      "files": ["app/__init__.py", "app/main.py", "requirements.txt", "README.md"]
    }
  ],
  "root": "project_1"
}
```

With `?path=app/main.py`, returns:

```json
{ "path": "app/main.py", "content": "from fastapi import FastAPI\n…" }
```

`404` if the file is missing or the path escapes the workspace.

### `GET /api/projects/{id}/commits`

Returns the Git history array (same `git` shape as above), newest first.

### `GET /api/projects/{id}/tests`

All pytest runs, newest first:

```json
[
  {
    "id": 2,
    "iteration": 1,
    "passed": 5,
    "failed": 0,
    "errors": 0,
    "skipped": 0,
    "coverage": 85.0,
    "isolated": false,
    "ok": true,
    "output": "… pytest summary …",
    "created_at": "2026-01-01T12:04:00Z"
  }
]
```

`ok` is true only with return code 0, at least one pass, zero failures/errors and
no cancellation/timeout. `isolated` reflects the execution boundary.

### `GET /api/projects/{id}/reviews`

```json
[
  {
    "id": 1,
    "iteration": 1,
    "approved": true,
    "findings": [
      {
        "severity": "low",
        "category": "quality",
        "file": "app/main.py",
        "message": "POST /items may not return 201; tests should verify the contract.",
        "owner": "backend"
      }
    ],
    "summary": "… review summary …",
    "created_at": "2026-01-01T12:02:00Z"
  }
]
```

`approved` is false when any `high` severity finding exists.

### `GET /api/projects/{id}/logs`

Raw audit events, ordered by id. Query parameters:

- `after` (default `0`) — return events with `id > after`.
- `limit` (default `500`, max `2000`).

Returns the event array described in
[WORKFLOW.md](WORKFLOW.md#4-events-and-the-audit-trail).

### `GET /api/projects/{id}/artifacts`

Full PM and Architect deliverables plus recent human feedback:

```json
{
  "prd": {
    "overview": "…",
    "problem_statement": "…",
    "objectives": ["…"],
    "user_stories": ["…"],
    "functional": ["…"],
    "non_functional": ["…"],
    "acceptance_criteria": ["…"],
    "open_questions": ["…"],
    "backlog": [
      { "id": "B1", "title": "Items API", "owner": "backend", "priority": "must", "description": "…" }
    ]
  },
  "architecture": {
    "stack": { "backend": "Python + FastAPI" },
    "folder_structure": ["app/", "tests/"],
    "api_endpoints": ["GET /health", "POST /items"],
    "db_schema": "…",
    "security_notes": ["…"],
    "scalability_notes": ["…"],
    "diagram_mermaid": "graph LR; …"
  },
  "feedback": [
    { "message": "Prefer a database.", "agent": "backend", "created_at": "2026-01-01T12:03:00Z" }
  ]
}
```

`prd`/`architecture` are `null` until the corresponding agent has run.

### `GET /api/projects/{id}/report`

```json
{ "markdown": "# Final Project Report\n\n…" }
```

`404` until `finalize` has written `docs/REPORT.md`.

### `GET /api/projects/{id}/download`

Returns `application/zip` (`attachment; filename=project_<id>.zip`) containing
the tracked workspace files, excluding `uploads/` and ignored artifacts
(`.git`, `node_modules`, `__pycache__`, databases, coverage files).

---

## 8. Server-Sent Events

### `GET /api/projects/{id}/events`

Streams audit events as SSE. Query parameters:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `after` | `0` | Replay events with `id > after` |
| `once` | `false` | Replay the backlog, then close (snapshot mode) |
| `token` | — | JWT for clients that cannot set headers |

Wire format:

```
retry: 3000

id: 41
data: {"id":41,"ts":"2026-01-01T12:00:00Z","project_id":1,"agent":"pm","status":"working","message":"pm started","data":{"progress":8}}

id: 42
data: {"id":42,"ts":"2026-01-01T12:00:01Z","project_id":1,"agent":"pm","status":"info","message":"PRD ready: 2 stories, 4 acceptance criteria","data":{"prd":{…}}}
```

A keep-alive comment (`: keep-alive`) is sent roughly every 15 seconds. The
stream emits new events once per second and ends when the client disconnects or
`once=true` is used.

Browser example:

```js
const source = new EventSource(`/api/projects/${id}/events?after=${lastId}`);
source.onmessage = (message) => {
  const event = JSON.parse(message.data);
  lastId = event.id;
};
```

`404` if the project does not exist or is not owned by the caller.

---

## 9. Worked example

```bash
BASE=http://127.0.0.1:8000

# 1. Login (open mode also works without a token)
TOKEN=$(curl -s -X POST $BASE/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@devteam.ai","password":"demo1234"}' | python -c 'import sys,json;print(json.load(sys.stdin)["token"])')

AUTH="Authorization: Bearer $TOKEN"

# 2. Create a project
PID=$(curl -s -X POST $BASE/api/projects -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"name":"Issue tracker","requirements":"Build an items API where users can create, list and read items. POST /items returns 201; blank titles are rejected with 422."}' \
  | python -c 'import sys,json;print(json.load(sys.stdin)["id"])')

# 3. Start the workflow
curl -s -X POST $BASE/api/projects/$PID/start -H "$AUTH"

# 4. Watch until status is waiting_for_approval
curl -s $BASE/api/projects/$PID -H "$AUTH"

# 5. Approve execution
curl -s -X POST $BASE/api/projects/$PID/approve -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"approve":true}'

# 6. Follow the live stream
curl -N "$BASE/api/projects/$PID/events?token=$TOKEN"

# 7. Inspect results
curl -s $BASE/api/projects/$PID/tests -H "$AUTH"
curl -s $BASE/api/projects/$PID/report -H "$AUTH"
curl -sL $BASE/api/projects/$PID/download -H "$AUTH" -o project.zip
```

In SIMULATED mode the first test run fails on the injected `201` bug, the repair
loop runs, and the second run passes. See
[WORKFLOW.md](WORKFLOW.md#6-self-healing-repair-loop).
