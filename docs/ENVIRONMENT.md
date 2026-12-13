# Environment and deployment

Every setting is optional. DevTeam AI starts in a safe, clearly-labelled
SIMULATED mode with SQLite and host test execution when nothing is configured.

---

## 1. How configuration is loaded

1. Real process environment variables (highest priority).
2. A `.env` file **in the repository root** (`F:\Dev AI\.env` in this checkout).
   The minimal built-in loader only fills keys that are not already present in
   the environment, strips surrounding quotes, and treats ` #` as an inline
   comment marker.
3. Built-in defaults.

Copy `.env.example` to `.env` to start customising:

```bash
cp .env.example .env
```

Do not commit `.env`; it is ignored by `.gitignore`.

The settings object is created once at import time (`backend/app/config.py`).
Changing environment variables requires restarting the backend.

Environment variables prefixed `VITE_` are read by Vite at **frontend build
time**, not by the backend. The only one used here is
`VITE_PROXY_TARGET` (default `http://127.0.0.1:8000`).

---

## 2. Complete reference

### AI provider

| Variable | Default | Description |
| --- | --- | --- |
| `AI_MODEL_PROVIDER` | auto | `openai`, `gemini` or `mock`. Blank auto-detects: `OPENAI_API_KEY`, then `GEMINI_API_KEY`, otherwise `mock`. An unknown value fails agent calls with `LLMError`. |
| `AI_MODEL_NAME` | provider default | OpenAI default `gpt-4o`; Gemini default `gemini-2.5-pro`; mock reports `template`. |
| `AI_TEMPERATURE` | `0.2` | Sampling temperature. |
| `OPENAI_API_KEY` | — | Enables the OpenAI provider when no explicit provider is set. |
| `OPENAI_BASE_URL` | — | Optional base URL for OpenAI-compatible gateways/proxies. |
| `GEMINI_API_KEY` | — | Enables the Gemini provider when no explicit provider is set. |

`mock` performs **no network calls**. Agent deliverables are deterministic
templates from `backend/app/mock.py`, and every surface labels them
`SIMULATED`. Git commits, file writes, static review checks and pytest execution
remain real.

OpenAI-compatible example:

```env
AI_MODEL_PROVIDER=openai
AI_MODEL_NAME=gpt-4o
OPENAI_API_KEY=sk-...
# OPENAI_BASE_URL=https://your-gateway.example.com/v1
AI_TEMPERATURE=0.2
```

### Database

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///<repo>/devteam.db` | SQLAlchemy URL. PostgreSQL example: `postgresql+psycopg://devteam:devteam@localhost:5432/devteam`. |

SQLite connections enable WAL journaling and foreign keys. PostgreSQL uses
`pool_pre_ping`. The `psycopg` (v3) driver is included in
`backend/requirements.txt`.

On startup the app calls `init_db()`: `Base.metadata.create_all()` plus seeding
the six agent definitions and the optional demo user. Alembic is the versioned
path and is what the Docker image runs before serving.

```bash
# Apply the schema (recommended over implicit create_all)
python -m alembic -c backend/alembic.ini upgrade head

# Create a migration after changing models
python -m alembic -c backend/alembic.ini revision --autogenerate -m "describe change"

# Verify there is no drift between models and migrations
python -m alembic -c backend/alembic.ini check
```

Alembic reads `DATABASE_URL` through the application settings and enables batch
mode automatically for SQLite.

### Security and auth

| Variable | Default | Description |
| --- | --- | --- |
| `SECRET_KEY` | ephemeral | JWT signing key. If unset, a random per-process key is generated, so tokens do not survive a restart. Set a long random value in any shared deployment. |
| `AUTH_REQUIRED` | `false` | `false` = open local mode. `true` = every protected API call needs a valid JWT. |
| `JWT_EXPIRES_MIN` | `1440` | Token lifetime in minutes (24 hours). |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated browser origins allowed to call the API. |
| `SEED_DEMO_USER` | `true` | Create the demo account on startup when missing. |
| `DEMO_EMAIL` | `demo@devteam.ai` | Demo account email. |
| `DEMO_PASSWORD` | `demo1234` | Demo account password (minimum 6 characters). |

For a shared deployment:

```env
SECRET_KEY=<64+ random characters>
AUTH_REQUIRED=true
SEED_DEMO_USER=false
CORS_ORIGINS=https://devteam.example.com
```

### Workflow

| Variable | Default | Description |
| --- | --- | --- |
| `REQUIRE_APPROVAL` | `true` | Block before executing generated code. When `false`, the Testing agent runs as soon as review completes. |
| `MAX_REPAIR_ATTEMPTS` | `3` | Repair cycles before escalating to `needs_human`. |
| `MOCK_INJECT_BUG` | `true` | In SIMULATED mode, deliberately ship a `201` contract bug so the real repair loop is exercised. Set `false` to have the first mock test run pass. Has no effect on real providers. |

The approval gate also applies to manual reruns. Repairs within a run reuse the
same approval. See [WORKFLOW.md](WORKFLOW.md#5-human-approval).

### Sandbox and execution

| Variable | Default | Description |
| --- | --- | --- |
| `DOCKER_EXECUTION_ENABLED` | `false` | `true` runs generated pytest suites in `SANDBOX_IMAGE` with no network, CPU/memory/PID limits and all capabilities dropped. |
| `SANDBOX_IMAGE` | `devteam-sandbox:latest` | Image used when Docker execution is enabled. Build with the `sandbox` Compose service or `docker build -f docker/Dockerfile.sandbox -t devteam-sandbox:latest .` |
| `EXEC_TIMEOUT` | `180` | Per-suite timeout in seconds. Timed-out runs are killed and reported as failed. |

When Docker execution is enabled but the daemon/CLI is unavailable, the test
runner returns `errors: 1` with a clear "Could not start test runner" message
rather than pretending tests passed.

The app detects `/.dockerenv` to report `isolation: container` when it is itself
running in Docker but executing tests as an in-process subprocess. Host mode is
always reported as `isolation: host`, `isolated: false`.

### Storage and uploads

| Variable | Default | Description |
| --- | --- | --- |
| `WORKSPACES_DIR` | `<repo>/generated_projects` | Root for per-project workspaces and Git repositories (`project_<id>`). Created on startup. |
| `MAX_UPLOAD_MB` | `5` | Maximum size per uploaded attachment, in megabytes. |

Workspaces are real directories with a real Git repository each. Back up the
volume if you need to retain generated projects; the database stores metadata,
not the files.

### Docker Compose only

These are read by `docker-compose.yml` (and `.env`), not by `config.py`:

| Variable | Default | Description |
| --- | --- | --- |
| `POSTGRES_USER` | `devteam` | PostgreSQL user. |
| `POSTGRES_PASSWORD` | `devteam` | PostgreSQL password. **Change for shared use.** |
| `POSTGRES_DB` | `devteam` | Database name. |
| `WEB_PORT` | `8080` | Host port for the nginx-served dashboard. |

Compose also passes the AI, security, workflow and sandbox variables through to
the backend, and fixes `WORKSPACES_DIR=/data/workspaces` inside the container.

---

## 3. Local development

### Backend

```bash
python -m pip install -r backend/requirements.txt

# Optional: create .env first
cp .env.example .env

# Apply migrations
python -m alembic -c backend/alembic.ini upgrade head

# Run from the backend directory so `app` is importable
cd backend
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

| URL | Purpose |
| --- | --- |
| <http://127.0.0.1:8000/api/health> | Health + database check |
| <http://127.0.0.1:8000/api/config> | Provider/isolation capabilities |
| <http://127.0.0.1:8000/docs> | Swagger UI |
| <http://127.0.0.1:8000/openapi.json> | OpenAPI schema |

The demo account (`demo@devteam.ai` / `demo1234`) is seeded on first startup.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` to
`http://127.0.0.1:8000`; override with `VITE_PROXY_TARGET`:

```bash
VITE_PROXY_TARGET=http://127.0.0.1:9000 npm run dev
```

Production build:

```bash
npm run build      # tsc --noEmit && vite build, output in dist/
npm run preview
```

---

## 4. Docker Compose

```bash
cp .env.example .env
# Edit SECRET_KEY and, optionally, an AI key
docker compose up --build
```

Open <http://localhost:8080>.

What happens:

- `db` runs PostgreSQL 16 with a health check and the `devteam-db` volume.
- `backend` builds `backend/Dockerfile`, installs git + Python dependencies,
  runs `alembic upgrade head`, then serves uvicorn on port 8000.
- `frontend` builds the React app with Node 22 and serves it with nginx on port
  80, exposed as `WEB_PORT`.
- `sandbox` is a **build-only** service. It produces `devteam-sandbox:latest` and
  exits; it is not a long-running dependency.
- Workspaces live in the `devteam-workspaces` volume at `/data/workspaces`.
- nginx proxies `/api`, `/docs` and `/openapi.json` to the backend and disables
  buffering for SSE.

Generated tests execute inside the backend container by default
(`DOCKER_EXECUTION_ENABLED=false`, reported as `isolation: container`). To use
dedicated no-network sandbox containers instead:

1. Set `DOCKER_EXECUTION_ENABLED=true`.
2. Install a Docker CLI in the backend image (not included by default).
3. Mount the daemon socket into the backend (uncomment the two lines in
   `docker-compose.yml`) or point the backend at a dedicated Docker host.

Mounting `/var/run/docker.sock` grants the backend effective root-equivalent
control of the host. Prefer a dedicated worker or rootless/remote daemon. See
[SECURITY.md](SECURITY.md#7-execution-isolation).

> Docker was **not available** in the environment used to build this repository.
> The Dockerfiles and Compose file are complete and statically consistent, but
> container startup was not executed or verified here. Local host execution is
> fully tested end to end.

---

## 5. Test environments

The backend tests configure their own environment in `tests/conftest.py`
**before** importing the app:

- throwaway SQLite database in a temp directory;
- throwaway workspace directory;
- `AI_MODEL_PROVIDER=mock`, `REQUIRE_APPROVAL=true`, `MOCK_INJECT_BUG=true`,
  `MAX_REPAIR_ATTEMPTS=3`;
- fixed test `SECRET_KEY` and seeded demo user;
- the temp directory is removed at session end.

```bash
python -m pytest                      # full suite
python -m pytest tests/unit           # fast units
python -m pytest tests/integration    # API surface
python -m pytest tests/e2e            # real lifecycle incl. repair loop
```

Playwright (`frontend/playwright.config.ts`) starts its own backend and Vite:

- backend on `127.0.0.1:8000` with an isolated SQLite DB under
  `generated_projects/e2e/e2e-<run>.db` and workspace `ws-<run>`;
- Vite on `127.0.0.1:5173`;
- `reuseExistingServer` is enabled locally (disabled in CI);
- Chromium only, one worker, 240s per test.

```bash
cd frontend
npx playwright install chromium
npm run e2e
```

Generated e2e databases/workspaces are ignored by `.gitignore` and can be
deleted safely.

---

## 6. Operations notes

### Disk

Each project owns a workspace, a `.git` directory and test artifacts. Coverage
and bytecode are cleaned, but repositories and generated `node_modules` (if a
generated project installed them) are not. Monitor `WORKSPACES_DIR` and set a
retention policy appropriate to your use.

### Concurrency and scaling

The workflow runner uses in-process daemon threads and LangGraph `MemorySaver`
checkpoints. This is ideal for a single instance but does not survive a restart
mid-run and does not coordinate across replicas. For horizontal scaling:

- move the runner to a dedicated worker;
- use a persistent LangGraph checkpointer (Postgres/Redis);
- store workspaces on shared storage;
- keep the API stateless except for the database.

### Backups

- PostgreSQL: normal database backup plus the workspace volume.
- SQLite: back up `devteam.db` (WAL files may exist) and the workspace volume.

### Logs

The backend logs to stdout (`uvicorn`), including workflow failures with
tracebacks. The `execution_logs` table is the user-visible audit trail and is
also available through `GET /api/projects/{id}/logs` and the SSE stream.

### Health and readiness

`GET /api/health` checks the database and returns the provider/simulation state.
The Compose backend health check uses it. `GET /api/config` is useful for
verifying that the expected provider and isolation mode are active.

---

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Dashboard shows `SIMULATED` when you expected a model | No key or explicit `mock` provider | Set `AI_MODEL_PROVIDER` and the matching API key, then restart the backend |
| Login stops working after a restart | `SECRET_KEY` was unset, so an ephemeral key was used | Set a stable `SECRET_KEY` |
| `401 Authentication required` | `AUTH_REQUIRED=true` and no valid token | Log in; send `Authorization: Bearer …` |
| Tests report `Could not start test runner (docker)` | Docker execution enabled but no daemon/CLI | Start Docker, install the CLI in the backend image, or set `DOCKER_EXECUTION_ENABLED=false` |
| Generated tests import the wrong `app` | A parent `pytest.ini` shadowed the workspace | Already handled: the runner pins `-c` to the workspace config and sets `PYTHONPATH` |
| Workflow stuck at `waiting_for_approval` | Human approval required | Approve/reject in the UI or `POST /api/projects/{id}/approve` |
| Workflow ends `needs_human` | `MAX_REPAIR_ATTEMPTS` reached | Inspect the report/logs, fix the brief or feedback, then `POST /rerun` |
| `409` when editing or uploading | Project is active | Wait for completion/cancel, or rerun after edits |
| PostgreSQL connection error | Wrong URL, driver or database not ready | Use `postgresql+psycopg://…`; `psycopg` is in requirements; check health |
| Alembic says no such table | Migrations not applied | `python -m alembic -c backend/alembic.ini upgrade head` |
| SSE events do not appear behind a proxy | Proxy buffering | Disable buffering and raise read timeouts (see `frontend/nginx.conf`) |
| Browser CORS error | Origin not in `CORS_ORIGINS` | Add the exact scheme/host/port and restart |
