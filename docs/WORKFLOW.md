# Workflow

This document describes the runtime behaviour of a DevTeam AI project: the
lifecycle, statuses, node sequence, events, human approval, the self-healing
repair loop, and the pause/resume/cancel controls.

For the static design see [ARCHITECTURE.md](ARCHITECTURE.md); for the HTTP
surface see [API.md](API.md).

---

## 1. Lifecycle at a glance

```
POST /api/projects
        │
        ▼
   ┌─────────┐  start   ┌─────────┐
   │ created │ ───────► │ running │
   └─────────┘          └────┬────┘
        ▲                    │
        │ PATCH              ├──► waiting_for_approval ──► running (approved)
        │ (while created)    │                          └► cancelled (rejected)
        │                    ├──► paused ──► running (resume)
        │                    ├──► cancelled (cancel)
        │                    ├──► completed (finalize)
        │                    ├──► needs_human (escalate)
        │                    └──► failed (unhandled error)
        │
        └── rerun (terminal projects) ──► running (new run/iteration)
```

Each `start`/`rerun` increments `run_no` and `iteration`, creates a new
`WorkflowExecution` row and a fresh LangGraph `thread_id`
(`project-<id>-run-<run_no>`).

---

## 2. Project statuses

`status` is stored on `projects.status` and is the single authoritative state of
a project.

| Status | Meaning | Set by | Terminal |
| --- | --- | --- | --- |
| `created` | Project exists, workflow not started. Requirements and attachments can still be edited. | `POST /api/projects` | No |
| `running` | A background workflow thread is progressing through the graph. | runner start/resume, approval | No |
| `waiting_for_approval` | The graph is blocked at the human approval node. Generated code has **not** been executed yet. | approval gate | No |
| `paused` | A pause was requested and took effect at the next node boundary. | `POST /pause` | No |
| `completed` | Tests passed and the final report was written. | `finalize` node | Yes |
| `needs_human` | Automatic repair limit reached; full audit trail is preserved. | `escalate` node | Yes |
| `failed` | An unhandled exception or an unexpected graph stop. `projects.error` holds the message. | runner | Yes |
| `cancelled` | A human cancelled the run or rejected execution. | `POST /cancel`, rejected approval | Yes |

`ACTIVE = {running, paused, waiting_for_approval}`. While a project is active:

- `PATCH /api/projects/{id}` returns `409`.
- `POST /{id}/attachments` returns `409`.
- `POST /{id}/start` and `POST /{id}/rerun` return `409`.

### Allowed transitions

| From | Action | To |
| --- | --- | --- |
| `created` | `POST /start` | `running` |
| `created` | `PATCH` | `created` |
| `running` | approval node reached | `waiting_for_approval` |
| `waiting_for_approval` | `POST /approve` `{approve:true}` | `running` |
| `waiting_for_approval` | `POST /approve` `{approve:false}` | `cancelled` |
| `running` | `POST /pause` | `paused` |
| `paused` | `POST /resume` | `running` |
| `running`, `paused`, `waiting_for_approval` | `POST /cancel` | `cancelled` |
| `running` | `finalize` | `completed` |
| `running` | `escalate` | `needs_human` |
| `running`, `paused` | unhandled exception | `failed` |
| `completed`, `failed`, `needs_human`, `cancelled` | `POST /rerun` | `running` (new run) |

`rerun` force-starts a new run (even from `completed`) and cancels any pending
approval request from the previous run.

---

## 3. Node sequence and progress

The LangGraph topology is:

```
START → pm → architect → planner ─┬→ frontend ─┐
                                   └→ backend ──┤
                                                ▼
                         tester ← approval ← reviewer
                            │
              ┌─────────────┼───────────────┐
              ▼             ▼               ▼
          finalize      escalate      bug_analysis
              │             │               │
             END           END      frontend | backend
                                        │
                                        └→ reviewer → approval → tester …
```

| Node / agent key | Coarse progress | Responsibility |
| --- | ---: | --- |
| `pm` | 8% | PRD, user stories, acceptance criteria, MoSCoW backlog |
| `architect` | 22% | Stack, folder layout, API contracts, schema, security notes, Mermaid diagram |
| `planner` | 30% | Deterministic conversion of the PRD backlog into tracked `development_tasks` |
| `frontend` | 52% | Writes files under `frontend/` only |
| `backend` | 52% | Writes `app/`, `requirements.txt`, `README.md` and docs; fixes assigned bugs |
| `reviewer` | 68% | Static checks + model review; returns `approved` and findings |
| `approval` | 74% | Blocking human gate before executing generated code |
| `tester` | 86% | Writes tests on the first pass, executes real pytest, records results |
| `bug_analysis` | 60% | Root cause + owning developer (`frontend` or `backend`) |
| `finalize` | 100% | Writes `docs/REPORT.md`, `docs/ARCHITECTURE.md`, `docs/API.md`; commits |
| `escalate` | 100% | Marks the run `needs_human` and records an intervention request |

The frontend and backend nodes are a **parallel fan-out** from `planner`. The
reviewer waits for both branches because it is the only successor of each.

Notes:

- Frontend and backend write to distinct state keys (`frontend_files` and
  `backend_files`), so no custom state reducer is required.
- `waiting_for_approval` is reported at `PROGRESS["approval"]` (74%) by both the
  project detail and dashboard statistics endpoints.
- The compiled graph uses `recursion_limit=120`, so an accidental cycle cannot
  run forever.

---

## 4. Events and the audit trail

Every node emits an append-only `execution_logs` row through
`services/events.emit()`. This table is the audit trail, the SSE source and the
source for the artifacts endpoint. The log is never mutated by the UI.

### Event shape

```json
{
  "id": 42,
  "ts": "2026-01-01T12:00:00Z",
  "project_id": 7,
  "agent": "tester",
  "status": "info",
  "message": "passed=5 failed=0 errors=0 isolated=false",
  "data": { "passed": 5, "failed": 0, "coverage": 85.0 }
}
```

`data` is free-form JSON and varies by event. Full PRD/architecture payloads are
emitted once as `info` events; compact summaries follow in `completed` events.
`GET /artifacts` scans backwards to find the newest event that actually carries
the full artifact.

### Event statuses

| Status | Emitted when |
| --- | --- |
| `working` | A node starts |
| `completed` | A node finishes successfully |
| `info` | A node produced a meaningful artifact or summary |
| `warning` | Non-fatal problem (rejected file, missing tests, no AI key) |
| `failed` | A node or workflow failed |
| `cancelled` | The run was cancelled |
| `waiting_for_approval` | The approval gate is blocking |
| `approved` / `rejected` | Human decision on execution |
| `running`, `paused`, `resumed`, `cancelling` | Runner lifecycle state |
| `feedback` | Human feedback was recorded |
| `needs_human` | Repair limit reached |

`agent` is one of `system`, `pm`, `architect`, `planner`, `frontend`,
`backend`, `reviewer`, `approval`, `tester`, `bug_analysis`.

### Streaming

`GET /api/projects/{id}/events` is a Server-Sent Events stream:

- replays persisted events with `id > after`;
- streams new events once per second;
- sends a `retry: 3000` directive and a `: keep-alive` comment every ~15s;
- supports `?once=true` to replay the backlog and close (snapshot mode used by
  tests);
- accepts `Authorization: Bearer …` or `?token=…` (EventSource cannot set
  headers);
- sets `X-Accel-Buffering: no`; nginx disables buffering and uses a long read
  timeout so events are not coalesced.

The dashboard subscribes with `EventSource` while a project is active and also
polls project/agent queries as a fallback. Raw polling is available at
`GET /api/projects/{id}/logs?after=<id>&limit=<n>`.

---

## 5. Human approval

The approval gate is the only point where a human decision is required.

### Semantics

- Controlled by `REQUIRE_APPROVAL` (default `true`).
- When false, the node immediately returns `{approved: true}`; no
  `approval_requests` row is created and no pause occurs.
- When true, the node:
  1. creates a blocking `Control` event;
  2. inserts an `approval_requests` row with `kind="execute_generated_code"`,
     `status="pending"`, `reason`, and `payload={"isolated": <bool>}`;
  3. emits `waiting_for_approval` and sets the project status;
  4. blocks until the human approves, rejects or cancels.
- The approval is recorded **once per run**. Repairs triggered by failing tests
  reuse `state["approved"]`, so the user is not asked again on every loop.
- On approval, `POST /approve` releases the blocked thread; the approval row
  becomes `approved`, `resolved_by` is the authenticated email (or `human`), and
  any feedback in the request is persisted and injected into the prompts.
- On rejection, the row becomes `rejected`, the control gate raises
  `WorkflowCancelled`, and the project becomes `cancelled`.
- If the backend restarted while the graph was waiting, approving resumes from
  the LangGraph checkpoint (when available), otherwise the run must be restarted.

### What is being approved

The reason string states whether code will run inside the Docker sandbox or on
the host. Approving means the Testing agent may execute generated pytest suites.
The `/config` and `/health` endpoints, the dashboard badge and the approval
payload all expose the current isolation mode.

### Escalation request

When the repair limit is reached, `escalate` writes a separate
`approval_requests` row with `kind="human_intervention"` and `status="pending"`.
This is informational: the project is already `needs_human`, and
`POST /approve` only accepts `execute_generated_code` while the status is
`waiting_for_approval`. Resume the work with `POST /rerun` after fixing the
underlying issue (or with a different brief/feedback).

---

## 6. Self-healing repair loop

After the approval, the Testing agent runs real pytest. The conditional routing
decides what happens next:

```
after_tests(state):
    if test_result.ok and review.approved:  → finalize
    elif repair_attempts >= MAX_REPAIR_ATTEMPTS: → escalate
    else:                                   → bug_analysis
```

`test_result.ok` requires:

- return code `0`,
- at least one passing test,
- zero failures and zero errors,
- no cancellation and no timeout.

`review.approved` is false when the reviewer found any `high` severity finding
(syntax errors, hardcoded secrets, `shell=True`, etc.).

### Repair cycle

1. `bug_analysis` asks the provider for a `BugReport` (owner, root cause, fix
   instructions), increments `repair_attempts`, and emits the root cause.
2. `after_bugs` routes to the named owner (`frontend` or `backend`).
3. The owning developer receives the bug report, the truncated failing output
   and its existing files, then rewrites the affected files in full and commits.
4. The reviewer re-reviews the new state; the project is not asked for approval
   again because the run is already approved.
5. The tester re-runs pytest **without rewriting tests** (tests are written once
   per run, so a developer cannot move the goalposts).
6. Steps 1–5 repeat until tests pass and the review is clean, or
   `MAX_REPAIR_ATTEMPTS` (default 3) is reached.

The tester also commits the state after each test run, so the Git history shows
the failing and passing iterations.

### Escalation

When the limit is reached, `escalate` emits a `needs_human` event, records a
`human_intervention` request with the latest test result and review, and sets
`final_status="needs_human"`. The runner marks the project `needs_human`; no
automatic further attempts occur.

### Why SIMULATED mode still exercises the loop

With no AI key, the deterministic templates inject a real contract bug:
`POST /items` returns `200` while the acceptance criteria require `201`. The
first pytest run therefore fails for real, the bug report is generated, the
backend template returns the corrected file, and the second run passes. This
proves the orchestration, execution and repair path without claiming AI output.

---

## 7. Pause, resume, cancel

These controls use thread-safe `threading.Event`s in a per-project `Control`
object.

| Action | Behaviour |
| --- | --- |
| **Pause** | Sets `projects.status="paused"` and clears the resume event. The node wrapper calls `gate()` before each node, so the run stops at the next node boundary. Emits `paused`. |
| **Resume** | Sets status `running` and releases the gate. If the worker thread died (e.g. restart), the runner resumes from the latest checkpoint. Emits `resumed`. |
| **Cancel** | Sets the cancel event, unblocks pause/approval waits, marks the project `cancelled`, and cancels pending approval requests. A running pytest subprocess is killed through the `cancel_check` callback. Emits `cancelling`. |

Cancel is cooperative: it takes effect at the next gate check or when the
sandbox poll notices the flag (at most a few hundred milliseconds).

---

## 8. Human feedback

`POST /api/projects/{id}/feedback` with `{message, agent}`:

1. Persists a `human_feedback` row.
2. If a checkpoint exists for the latest run, appends `[agent] message` to the
   graph `feedback` list so it is included in the next agent prompt.
3. Emits a `feedback` event.

On each new run, the 10 most recent feedback messages are loaded into the
initial state, so feedback survives reruns.

Feedback submitted together with an approval is persisted and injected at the
same time.

---

## 9. Failure handling and recovery

| Situation | Result |
| --- | --- |
| Node raises an exception | The wrapper records the execution as `failed`, emits `failed`, and re-raises. The runner sets the project `failed` with the error message and marks the run failed. |
| Graph stops with pending `next` nodes | Treated as unexpected: project `failed` with the pending node names. |
| Graph ends without `final_status` | Project `failed` with "Workflow ended without a final status". |
| Provider cannot produce valid structured output | Retried twice with backoff, then raised as `LLMError`; the run fails visibly. |
| Cancellation | `WorkflowCancelled` is handled separately and marks the run `cancelled`, not `failed`. |
| Server restart mid-run | `MemorySaver` checkpoints are process-local, so in-flight graphs cannot be resumed after a restart. Approval/resume fall back to the checkpoint path when the checkpoint is still available; otherwise use `rerun`. |

---

## 10. Loop-safety guarantees

- `MAX_REPAIR_ATTEMPTS` bounds the bug-fix cycle; the default is 3.
- The graph is compiled with `recursion_limit=120`.
- The planner is deterministic and cannot add unbounded work.
- Tests are written once per run; the repair loop only reruns them.
- Approval is honoured once per run and cannot re-trigger itself.
- The tester's `ok` flag and the reviewer's `approved` flag jointly gate
  `finalize`, so a run cannot complete with failing tests or a blocking review.
