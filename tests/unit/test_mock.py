from __future__ import annotations

from app import mock
from app.config import settings
from app.schemas import Architecture, BugReport, CodeOutput, PRD, ReviewReport


def test_mock_prd_covers_acceptance_criteria():
    prd = mock.respond(PRD, "pm", "Build me a tiny items service")
    assert isinstance(prd, PRD)
    assert prd.overview.startswith("[SIMULATED]")
    assert prd.acceptance_criteria
    assert {task.owner for task in prd.backlog} <= {"frontend", "backend"}


def test_mock_architecture_defines_endpoints():
    architecture = mock.respond(Architecture, "architect", "{}")
    assert "POST /items" in architecture.api_endpoints
    assert architecture.stack


def test_mock_backend_injects_a_bug_then_fixes_it(monkeypatch):
    monkeypatch.setattr(settings, "mock_inject_bug", True)
    first = mock.respond(CodeOutput, "backend", "{}")
    main = next(file for file in first.files if file.path == "app/main.py")
    buggy_line = next(line for line in main.content.splitlines() if "@app.post" in line)
    assert '"/items"' in buggy_line
    assert "status_code=201" not in buggy_line

    fixed = mock.respond(CodeOutput, "backend", '{"bug_report": {"owner": "backend"}}')
    fixed_main = next(file for file in fixed.files if file.path == "app/main.py")
    fixed_line = next(line for line in fixed_main.content.splitlines() if "@app.post" in line)
    assert '"/items"' in fixed_line
    assert "status_code=201" in fixed_line


def test_mock_without_bug_injection_is_clean(monkeypatch):
    monkeypatch.setattr(settings, "mock_inject_bug", False)
    output = mock.respond(CodeOutput, "backend", "{}")
    main = next(file for file in output.files if file.path == "app/main.py")
    assert "status_code=201" in main.content


def test_mock_review_and_bug_report_are_structured():
    review = mock.respond(ReviewReport, "reviewer", "{}")
    assert isinstance(review, ReviewReport)
    assert isinstance(review.findings, list)
    bug = mock.respond(BugReport, "bugs", "{}")
    assert bug.owner == "backend"
    assert bug.root_cause


def test_mock_frontend_and_tests_are_role_scoped():
    frontend = mock.respond(CodeOutput, "frontend", "{}")
    assert all(file.path.startswith("frontend/") for file in frontend.files)
    tester = mock.respond(CodeOutput, "tester", "{}")
    assert all(file.path.startswith("tests/") for file in tester.files)


def test_mock_refuses_unknown_schemas():
    import pytest
    from pydantic import BaseModel

    class UnknownSchema(BaseModel):
        value: str = ""

    with pytest.raises(ValueError):
        mock.respond(UnknownSchema, "unknown", "{}")
