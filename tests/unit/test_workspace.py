from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

from app.tools.workspace import MAX_FILE_BYTES, Workspace, WorkspaceError


@pytest.fixture()
def workspace() -> Workspace:
    return Workspace(Path(tempfile.mkdtemp(prefix="ws-")))


def test_write_and_read_roundtrip(workspace: Workspace):
    path = workspace.write("app/main.py", "print('hello')\n", "backend")
    assert path == "app/main.py"
    assert workspace.read("app/main.py") == "print('hello')\n"


def test_backend_cannot_write_frontend(workspace: Workspace):
    with pytest.raises(WorkspaceError):
        workspace.write("frontend/src/App.tsx", "x", "backend")


def test_tester_owns_tests_directory(workspace: Workspace):
    assert workspace.write("tests/test_api.py", "def test_ok():\n    assert True\n", "tester")
    with pytest.raises(WorkspaceError):
        workspace.write("app/main.py", "x", "tester")


def test_system_role_cannot_write_app(workspace: Workspace):
    with pytest.raises(WorkspaceError):
        workspace.write("app/main.py", "x", "system")


def test_absolute_and_encoded_escape_attempts_blocked(workspace: Workspace):
    for candidate in ("/etc/passwd", "app/../../escape.py", "..\\escape.py"):
        with pytest.raises(WorkspaceError):
            workspace.write(candidate, "x", "backend")


def test_env_variants_are_protected(workspace: Workspace):
    with pytest.raises(WorkspaceError):
        workspace.write("app/.env.local", "SECRET=1", "backend")


def test_large_files_are_rejected(workspace: Workspace):
    with pytest.raises(WorkspaceError):
        workspace.write("app/big.py", "x" * (MAX_FILE_BYTES + 1), "backend")


def test_commit_creates_real_git_history(workspace: Workspace):
    workspace.write("app/main.py", "x = 1\n", "backend")
    sha = workspace.commit("backend: initial", "backend-agent")
    assert sha and len(sha) == 8
    history = workspace.history()
    assert history[0]["message"] == "backend: initial"
    assert history[0]["author"] == "backend-agent"
    assert "app/main.py" in history[0]["files"]

    # Committing an unchanged tree is a no-op rather than an empty commit.
    assert workspace.commit("nothing changed") is None


def test_gitignore_and_runtime_artifacts_are_not_listed(workspace: Workspace):
    (workspace.root / "__pycache__").mkdir()
    (workspace.root / "__pycache__" / "x.pyc").write_text("binary", encoding="utf-8")
    workspace.write("app/main.py", "x = 1\n", "backend")
    listed = workspace.list_files()
    assert "app/main.py" in listed
    assert not any("__pycache__" in path or path.endswith(".pyc") for path in listed)


def test_generated_code_from_workspace_is_importable(workspace: Workspace):
    workspace.write("app/__init__.py", "", "backend")
    workspace.write("app/main.py", "VALUE = 42\n", "backend")
    result = subprocess.run(
        [sys.executable, "-c", "from app.main import VALUE; print(VALUE)"],
        cwd=workspace.root,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "42"
