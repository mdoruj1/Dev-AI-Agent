"""Application configuration.

Every value can be provided through the environment (or a `.env` file in the
repository root).  Nothing is hard-coded that would leak a secret.
"""
from __future__ import annotations

import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_dotenv() -> None:
    """Minimal .env loader (avoids an extra runtime dependency)."""
    env_file = ROOT / ".env"
    if not env_file.exists():
        return
    for raw in env_file.read_text(errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.split(" #", 1)[0].strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv()


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _bool(name: str, default: bool) -> bool:
    return _env(name, str(default)).lower() in ("1", "true", "yes", "on")


def _provider() -> str:
    explicit = _env("AI_MODEL_PROVIDER").lower()
    if explicit:
        return explicit
    if _env("OPENAI_API_KEY"):
        return "openai"
    if _env("GEMINI_API_KEY"):
        return "gemini"
    return "mock"  # deterministic development mode, always labelled SIMULATED


class Settings:
    def __init__(self) -> None:
        self.provider = _provider()
        self.model = _env("AI_MODEL_NAME")
        self.temperature = float(_env("AI_TEMPERATURE", "0.2") or "0.2")
        self.openai_base_url = _env("OPENAI_BASE_URL") or None
        self.max_repairs = int(_env("MAX_REPAIR_ATTEMPTS", "3") or "3")
        self.docker = _bool("DOCKER_EXECUTION_ENABLED", False)
        self.sandbox_image = _env("SANDBOX_IMAGE") or "devteam-sandbox:latest"
        self.require_approval = _bool("REQUIRE_APPROVAL", True)
        self.database_url = _env("DATABASE_URL") or f"sqlite:///{ROOT / 'devteam.db'}"
        self.workspaces = Path(
            _env("WORKSPACES_DIR") or str(ROOT / "generated_projects")
        )
        self.exec_timeout = int(_env("EXEC_TIMEOUT", "180") or "180")
        self.secret_key = _env("SECRET_KEY")
        self.auth_required = _bool("AUTH_REQUIRED", False)
        self.jwt_expires_min = int(_env("JWT_EXPIRES_MIN", "1440") or "1440")
        self.cors_origins = [
            o.strip()
            for o in (
                _env("CORS_ORIGINS")
                or "http://localhost:5173,http://127.0.0.1:5173"
            ).split(",")
            if o.strip()
        ]
        self.max_upload_mb = int(_env("MAX_UPLOAD_MB", "5") or "5")
        self.mock_inject_bug = _bool("MOCK_INJECT_BUG", True)
        self.seed_demo = _bool("SEED_DEMO_USER", True)
        self.demo_email = _env("DEMO_EMAIL") or "demo@devteam.ai"
        self.demo_password = _env("DEMO_PASSWORD") or "demo1234"
        self.is_docker = Path("/.dockerenv").exists()
        if not self.secret_key:
            # Ephemeral per-process key. Tokens are invalid after a restart, which is
            # safe by default; set SECRET_KEY for stable login sessions.
            self.secret_key = secrets.token_urlsafe(48)
        self.workspaces.mkdir(parents=True, exist_ok=True)

    @property
    def simulated(self) -> bool:
        return self.provider == "mock"

    @property
    def isolated(self) -> bool:
        """Whether generated code executes in a container boundary."""
        return self.docker or self.is_docker


settings = Settings()
