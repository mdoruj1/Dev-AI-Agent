from __future__ import annotations

import tempfile
from pathlib import Path

import pytest

from app.graph import after_bugs, after_tests
from app.tools.workspace import Workspace, WorkspaceError


def ws() -> Workspace:
    return Workspace(Path(tempfile.mkdtemp()))


def test_path_traversal_blocked():
    with pytest.raises(WorkspaceError):
        ws().write("../evil.py", "x", "backend")


def test_env_file_protected():
    with pytest.raises(WorkspaceError):
        ws().write("app/.env", "K=1", "backend")


def test_role_boundaries():
    with pytest.raises(WorkspaceError):
        ws().write("app/main.py", "x", "frontend")


def test_router_never_succeeds_with_failing_tests():
    state = {"test_result": {"ok": False}, "review": {"approved": True}, "repair_attempts": 0}
    assert after_tests(state) == "bug_analysis"


def test_router_escalates_at_limit():
    state = {"test_result": {"ok": False}, "review": {"approved": True}, "repair_attempts": 3}
    assert after_tests(state) == "escalate"


def test_router_blocks_on_high_review_finding():
    state = {"test_result": {"ok": True}, "review": {"approved": False}, "repair_attempts": 0}
    assert after_tests(state) == "bug_analysis"


def test_router_finalizes_only_when_tests_and_review_pass():
    state = {"test_result": {"ok": True}, "review": {"approved": True}, "repair_attempts": 0}
    assert after_tests(state) == "finalize"


def test_bug_owner_routing():
    assert after_bugs({"bug_report": {"owner": "frontend"}}) == "frontend"
    assert after_bugs({"bug_report": {"owner": "backend"}}) == "backend"
    assert after_bugs({}) == "backend"
