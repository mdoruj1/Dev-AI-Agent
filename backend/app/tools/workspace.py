"""Controlled workspace: path-safe writes, per-role boundaries and Git history."""
from __future__ import annotations

import threading
from pathlib import Path

from git import Actor, Repo

DENY_NAMES = {".git", ".env", ".env.local", ".env.production"}
MAX_FILE_BYTES = 250_000
IGNORED_PARTS = {
    ".git",
    "__pycache__",
    ".pytest_cache",
    "node_modules",
    ".venv",
    "venv",
    "htmlcov",
}
IGNORED_SUFFIXES = {".pyc", ".pyo", ".db", ".sqlite", ".sqlite3", ".coverage"}

# Which paths each agent is allowed to create or modify.
ROLE_PREFIXES: dict[str, tuple[str, ...]] = {
    "frontend": ("frontend/",),
    "backend": (
        "app/",
        "requirements.txt",
        "pyproject.toml",
        "README.md",
        "docs/",
        "Dockerfile",
        "docker-compose.yml",
    ),
    "tester": ("tests/", "pytest.ini", "conftest.py"),
    "system": ("docs/", "uploads/"),
}

_GITIGNORE = """__pycache__/
*.pyc
.pytest_cache/
.venv/
venv/
node_modules/
*.db
*.sqlite
*.sqlite3
.coverage
coverage.json
htmlcov/
.env
.env.*
"""

_LOCK = threading.RLock()
_BOT = Actor("DevTeam AI", "devteam@localhost")


class WorkspaceError(Exception):
    pass


class Workspace:
    def __init__(self, path: str | Path):
        self.root = Path(path).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        with _LOCK:
            self.repo = Repo(self.root) if (self.root / ".git").exists() else Repo.init(self.root)
            ignore = self.root / ".gitignore"
            if not ignore.exists():
                ignore.write_text(_GITIGNORE, encoding="utf-8")

    # ------------------------------------------------------------------ files
    def _safe(self, rel: str, role: str) -> Path:
        rel = rel.replace("\\", "/").lstrip("/")
        if not rel or rel.endswith("/"):
            raise WorkspaceError(f"invalid path: {rel!r}")
        target = (self.root / rel).resolve()
        if target == self.root or self.root not in target.parents:
            raise WorkspaceError(f"path escapes workspace: {rel}")
        parts = target.relative_to(self.root).parts
        if any(part in DENY_NAMES or part.startswith(".env") for part in parts):
            raise WorkspaceError(f"protected path: {rel}")
        allowed = ROLE_PREFIXES.get(role, ())
        if not any(rel == prefix or rel.startswith(prefix) for prefix in allowed):
            raise WorkspaceError(f"{role} agent may not write {rel}")
        return target

    def write(self, rel: str, content: str, role: str) -> str:
        if not isinstance(content, str):
            raise WorkspaceError(f"content must be text: {rel}")
        if len(content.encode("utf-8")) > MAX_FILE_BYTES:
            raise WorkspaceError(f"file too large: {rel}")
        target = self._safe(rel, role)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="\n")
        return target.relative_to(self.root).as_posix()

    def read(self, rel: str) -> str:
        target = (self.root / rel).resolve()
        if self.root not in target.parents or not target.is_file():
            raise WorkspaceError(f"file not found: {rel}")
        return target.read_text(errors="ignore")

    def list_files(self) -> list[str]:
        files = []
        for path in self.root.rglob("*"):
            if not path.is_file():
                continue
            if any(part in IGNORED_PARTS for part in path.parts):
                continue
            if path.name.startswith(".coverage"):
                continue
            if path.suffix.lower() in IGNORED_SUFFIXES:
                continue
            files.append(path.relative_to(self.root).as_posix())
        return sorted(files)

    def read_all(self, max_total: int = 140_000, max_file: int = 45_000) -> dict[str, str]:
        out: dict[str, str] = {}
        used = 0
        for rel in self.list_files():
            if used >= max_total:
                break
            try:
                text = self.read(rel)
            except (WorkspaceError, UnicodeError, OSError):
                continue
            if "\x00" in text:
                continue
            text = text[:max_file]
            out[rel] = text
            used += len(text)
        return out

    # -------------------------------------------------------------------- git
    def commit(self, message: str, author: str = "DevTeam AI") -> str | None:
        with _LOCK:
            self.repo.git.add(A=True)
            if not self.repo.is_dirty(untracked_files=True) and self.repo.head.is_valid():
                return None
            try:
                sha = self.repo.index.commit(
                    message,
                    author=Actor(author, "devteam@localhost"),
                    committer=_BOT,
                )
            except Exception as exc:  # pragma: no cover - defensive
                raise WorkspaceError(f"git commit failed: {exc}") from exc
            return sha.hexsha[:8]

    def history(self, limit: int = 100) -> list[dict]:
        if not self.repo.head.is_valid():
            return []
        rows = []
        for commit in self.repo.iter_commits(max_count=limit):
            try:
                files = list(commit.stats.files)[:50]
            except Exception:  # pragma: no cover
                files = []
            rows.append(
                {
                    "sha": commit.hexsha[:8],
                    "message": commit.message.strip(),
                    "author": commit.author.name,
                    "ts": commit.committed_datetime.isoformat(),
                    "files": files,
                }
            )
        return rows
