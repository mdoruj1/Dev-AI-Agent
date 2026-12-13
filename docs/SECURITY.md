# Security

DevTeam AI generates and executes code. This document describes the security
model, the controls that are actually implemented, and the limits you must
account for before exposing the platform to other people.

> **The most important statement in this document:** host-mode execution is
> **not a security boundary**. Generated code runs as the same OS user as the
> backend. Only enable the Docker sandbox, or run the platform in a disposable
> environment, when executing code you do not trust.

---

## 1. Trust boundaries

```
User browser ──(JWT / SSE)──► FastAPI backend ──► SQLite / PostgreSQL
                                   │
                                   ├──► workspace on disk (generated files + Git)
                                   ├──► host subprocess pytest  (weak boundary)
                                   └──► Docker sandbox pytest    (stronger boundary)
                                   │
                                   └──► LLM provider API (only when configured)
```

| Asset | Trust level |
| --- | --- |
| User requirements, attachments, feedback | Untrusted input |
| Model output / generated files | Untrusted code |
| Generated pytest suites | Untrusted code |
| Audit log and workflow state | Server-controlled |
| Environment variables (`SECRET_KEY`, API keys, DB URL) | Secret |
| Workspaces | Server-controlled directory, untrusted contents |

---

## 2. Authentication and authorisation

### Modes

| `AUTH_REQUIRED` | Behaviour |
| --- | --- |
| `false` (default) | Open local mode. Requests without a token are accepted as an anonymous user. A valid token is still honoured and scopes project access to that user. |
| `true` | Every protected endpoint requires a valid JWT (`401` otherwise). |

The public endpoints when auth is required are: `POST /api/auth/register`,
`POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/config`,
`GET /api/config`, `GET /api/health`, plus `/docs`, `/openapi.json` and `/`.

### Passwords

- Hashed with **PBKDF2-HMAC-SHA256**, 240,000 iterations, a random 16-byte salt
  per password, stored as `pbkdf2_sha256$<iterations>$<salt>$<hash>`.
- Verification uses `hmac.compare_digest` (constant time).
- Minimum length is 6 characters. This is deliberately low for a local demo;
  enforce a stronger policy (length, breach checks, MFA) before real use.

### Tokens

- **HS256 JWT** signed with `SECRET_KEY`.
- Claims: `sub` (user id), `email`, `iat`, `exp`.
- Default lifetime `JWT_EXPIRES_MIN=1440` minutes.
- Accepted from `Authorization: Bearer <token>` or, for SSE only, `?token=`.
- If `SECRET_KEY` is unset, an **ephemeral per-process key** is generated. All
  tokens become invalid when the process restarts. Set a stable, high-entropy
  key in any shared or persistent deployment.
- There is no server-side token revocation, refresh-token rotation, session list
  or logout endpoint. A token remains valid until it expires or the signing key
  changes. The frontend simply deletes it from local storage.

### Ownership

- Projects created by an authenticated user are linked to `projects.user_id`.
- `GET /api/projects`, `GET /api/stats` and project reads are scoped to the
  authenticated user.
- A project belonging to a different user returns `404` (not `403`) to avoid
  leaking its existence.
- Projects with `user_id = NULL` (created in open mode) can still be fetched
  directly by any authenticated user, but they are not included in an
  authenticated user's project list or dashboard statistics. Treat open-mode
  data as shared legacy data and claim/rebuild it deliberately if you switch
  auth on.
- There are no roles, administrators or per-endpoint permissions. Any
  authenticated user can start, cancel, approve or rerun their own projects.

### Registration abuse

There is no email verification, CAPTCHA, rate limiting or invite gate.
`POST /api/auth/register` creates an account immediately. On a shared
deployment, disable open registration at the reverse proxy or add your own
identity provider in front of the API.

### Demo account

When `SEED_DEMO_USER=true` (default), `demo@devteam.ai` / `demo1234` is created
and advertised by `GET /api/auth/config`. Disable it (`SEED_DEMO_USER=false`) and
change the credentials (`DEMO_EMAIL`, `DEMO_PASSWORD`) for any shared
deployment.

---

## 3. Browser security

- CORS is restricted to `CORS_ORIGINS` (default: the Vite origins
  `http://localhost:5173`, `http://127.0.0.1:5173`). Do not set `*` with
  credentials.
- The dashboard stores the JWT in `localStorage`. This is convenient but means a
  successful XSS can read it. Serve the dashboard with a strict Content Security
  Policy and treat generated Markdown as untrusted (it is rendered by
  `react-markdown`, which does not evaluate raw HTML by default).
- Authentication uses the `Authorization` header, not cookies, so the API is not
  susceptible to classic CSRF. If you switch to cookie-based auth, add CSRF
  protection.
- The UI does not embed generated HTML in iframes or use `dangerouslySetInnerHTML`
  for generated code.

---

## 4. Workspace path safety

`backend/app/tools/workspace.py` enforces the following on every write:

- The path is normalised to forward slashes, leading slashes are stripped, and
  empty or directory paths are rejected.
- `Path.resolve()` is applied so `..` traversal and escaping symlinks are
  detected; the resolved target must be strictly inside the project root.
- `.git` and `.env*` names are denied.
- Role boundaries are enforced:

| Role | May write |
| --- | --- |
| `frontend` | `frontend/**` |
| `backend` | `app/**`, `requirements.txt`, `pyproject.toml`, `README.md`, `docs/**`, `Dockerfile`, `docker-compose.yml` |
| `tester` | `tests/**`, `pytest.ini`, `conftest.py` |
| `system` | `docs/**`, `uploads/**` |

- A single file may not exceed 250,000 bytes, and content must be text.
- Reads resolve the path and require it to be a file inside the root. File
  listings exclude `.git`, `node_modules`, virtualenvs, caches, bytecode,
  databases and coverage artifacts.
- Git commits are local to each project; no remote is configured and no push is
  performed.

The role boundaries limit accidental cross-agent writes; they are **not** a
sandbox for the code that is written. Generated Python can still do anything the
execution user can do when pytest runs.

---

## 5. File uploads

`POST /api/projects/{id}/attachments`:

- Accepts at most **5 files** per request.
- Allowlist of extensions: `.txt`, `.md`, `.markdown`, `.json`, `.csv`, `.yaml`,
  `.yml`, `.log`. Executables, archives, images and HTML are rejected.
- Each file must be UTF-8 text and at most `MAX_UPLOAD_MB` (default 5 MB).
- The filename is reduced to its basename, non-alphanumeric characters are
  replaced, and the length is capped before storing under `uploads/` with a
  timestamp prefix. This prevents path traversal via the filename.
- Uploads are excluded from the ZIP export.
- Uploads are refused while a workflow is active.
- Attachment contents are included in the prompts sent to the configured LLM
  provider (up to 20,000 characters each). **Do not upload secrets.**

There is no antivirus scanning. The extension allowlist and text decoding are
the only content controls.

---

## 6. Code review checks

The reviewer combines deterministic static checks with an optional model review:

- Python syntax compilation errors → `high`.
- Likely hardcoded credential patterns (`api_key|secret|password|token = "…"`)
  → `high`.
- `subprocess(..., shell=True)` → `high`.
- `eval(` / `exec(` in Python → `medium`.
- `TODO` / `FIXME` markers → `low`.
- No `tests/` files → `medium`.

Any `high` finding blocks delivery and routes the project back to a developer.
These checks are intentionally lightweight and **not a substitute for a real
SAST/dependency scanner**. They can miss vulnerabilities and can produce false
positives.

---

## 7. Execution isolation

### Host mode (`DOCKER_EXECUTION_ENABLED=false`, default)

- Runs `python -m pytest` as a subprocess with the workspace as cwd.
- Environment is scrubbed: only `PATH`, Windows system variables, locale and
  user-profile paths are kept. `PYTHONPATH` is pinned to the workspace so the
  generated package is imported predictably.
- **No API keys, database URL, `SECRET_KEY` or other application secrets are
  passed to the subprocess.**
- `EXEC_TIMEOUT` (default 180s) kills long runs; the cancel flag kills them
  immediately.
- **Not isolated.** Generated tests have the same filesystem, network and OS-user
  privileges as the backend. They can read/write files outside the workspace,
  open network connections, spawn processes and consume CPU/disk. The scrubbed
  environment reduces accidental secret exposure but does not contain malicious
  code.

### Docker mode (`DOCKER_EXECUTION_ENABLED=true`)

Runs the curated `devteam-sandbox:latest` image with:

```
--network none
--memory 512m
--cpus 1
--pids-limit 256
--cap-drop ALL
--security-opt no-new-privileges
--tmpfs /tmp:rw,size=64m
-v <workspace>:/app
```

The image contains only the generated-project test dependencies (FastAPI,
httpx, pytest, pytest-cov). This is a substantially stronger boundary: no
network, no Linux capabilities, resource limits and a short-lived container.
Limitations:

- The workspace is mounted read/write, so generated code can modify its own
  workspace (and, through it, the Git repository). It cannot see the database or
  the application environment.
- The image is curated. If generated projects need extra OS packages, a human
  must extend and rebuild the image; the workflow does not install packages.
- Enabling Docker mode requires a Docker daemon and CLI on the backend host. If
  you mount `/var/run/docker.sock`, the backend effectively has root-equivalent
  Docker control. Prefer a dedicated worker/VM, a rootless daemon or a remote
  Docker endpoint over mounting the socket into a public-facing API.
- The default Compose stack does **not** mount the socket. It executes generated
  tests as a subprocess inside the backend container and reports `isolation:
  container`. That boundary has network access and is weaker than the dedicated
  sandbox.

### Approval gate

When `REQUIRE_APPROVAL=true` (default), **no generated code is executed until a
human approves**. The gate blocks before the first pytest run; repairs reuse the
same approval. When approval is disabled, execution happens automatically after
review. The approval reason and the `/config` endpoint state whether execution is
isolated.

---

## 8. LLM provider and prompt injection

- API keys are read from server environment variables and are never written to
  the database, logs, audit events or sandbox environment.
- When configured, prompts include the user's requirements, attachments, prior
  feedback, generated file contents and test output. Treat all of that as
  potentially sensitive before sending it to a third-party provider.
- The model controls file paths and code content. Role boundaries and path
  validation constrain **where** files can be written, but not **what** they
  contain. A prompt-injection attempt in a requirement or attachment could ask
  the model to write malicious code; the review checks, approval gate and
  execution isolation are the defensive layers.
- Structured outputs are validated with Pydantic. Invalid model output is
  retried and then fails the run rather than being silently accepted.
- In `mock` mode no external request is made at all.

---

## 9. Secrets and configuration

- `.env` files, SQLite databases, generated projects and build outputs are
  excluded by `.gitignore` and the workspace `.gitignore`.
- `SECRET_KEY` should be a long random value. The included Compose file falls
  back to `devteam-insecure-change-me-in-production` when unset; **change it**.
- Database credentials belong in `DATABASE_URL` (environment only).
- The demo password is public by design; disable or change it.
- Logs contain project names, requirement snippets and test output. Avoid
  putting secrets in requirements or attachments.
- Rotating `SECRET_KEY` invalidates all existing tokens. Rotating the demo or
  user password requires updating the account (there is no password-reset flow).

---

## 10. Production checklist

Before exposing DevTeam AI beyond a trusted machine:

1. Set a strong, stable `SECRET_KEY`.
2. Set `AUTH_REQUIRED=true` and create real accounts.
3. Set `SEED_DEMO_USER=false` (or change the demo credentials).
4. Restrict `CORS_ORIGINS` to your dashboard origin.
5. Terminate TLS at a reverse proxy; do not serve the API over plain HTTP.
6. Enable `DOCKER_EXECUTION_ENABLED=true` and use the sandbox image for generated
   code. Do not mount the Docker socket into a public API; use a dedicated
   worker or rootless/remote daemon.
7. Keep workspaces on a dedicated volume with least-privilege filesystem
   permissions and a retention/cleanup policy.
8. Put rate limiting and request-size limits at the proxy; registration is
   otherwise unthrottled.
9. Add a real identity provider, email verification and password policy if the
   platform is multi-tenant.
10. Add dependency and container scanning, pin and update images, and run a real
    SAST tool alongside the built-in review checks.
11. Protect the database and backups; PostgreSQL is recommended over SQLite for
    concurrent or multi-user use.
12. Monitor disk usage (workspaces and Git repos grow), test timeouts and failed
    workflows.
13. Add a Content Security Policy and consider httpOnly-cookie sessions instead
    of `localStorage` tokens.

---

## 11. Known limitations

- Host-mode execution is not a security boundary.
- Docker and Compose were not executed in the environment used to build this
  repository (no daemon available), so container startup is unverified here.
- Real LLM provider calls were not exercised (no API key); the `mock` path is
  the tested path.
- No rate limiting, account lockout, MFA, email verification, password reset or
  token revocation.
- No antivirus/content scanning for uploads.
- Static review checks are best-effort, not comprehensive.
- In-process background workers and `MemorySaver` checkpoints are not designed
  for horizontal scaling or durable restart recovery.
