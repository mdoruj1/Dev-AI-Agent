"""End-to-end workflow tests against the real (SIMULATED-template) pipeline.

These tests exercise the whole LangGraph run: file generation, Git commits, the
human approval gate, real pytest execution, the bug-analysis repair loop and the
final report/ZIP. No agent output is fabricated by the test: assertions are made
against artifacts produced by the application.
"""
from __future__ import annotations

import io
import json
import zipfile

import pytest
from fastapi.testclient import TestClient

from tests.helpers import wait_for_status


@pytest.fixture(scope="session")
def completed_project(client: TestClient, demo_headers: dict[str, str]) -> int:
    created = client.post(
        "/api/projects",
        json={
            "name": "E2E items service",
            "requirements": (
                "Build an items API where users can create and list items. "
                "POST /items returns 201 and echoes the created item, "
                "blank titles are rejected with 422 and unknown ids return 404."
            ),
            "tech_preferences": {"backend": "FastAPI", "testing": "pytest"},
        },
        headers=demo_headers,
    )
    assert created.status_code == 201, created.text
    pid = created.json()["id"]

    assert client.post(f"/api/projects/{pid}/start", headers=demo_headers).status_code == 200
    waiting = wait_for_status(client, pid, {"waiting_for_approval"})
    assert waiting["progress"] >= 70

    approvals = client.get(f"/api/projects/{pid}/approvals", headers=demo_headers).json()
    assert approvals and approvals[0]["status"] == "pending"
    assert approvals[0]["kind"] == "execute_generated_code"

    approved = client.post(
        f"/api/projects/{pid}/approve",
        json={"approve": True, "feedback": "Proceed with the test run."},
        headers=demo_headers,
    )
    assert approved.status_code == 200, approved.text

    completed = wait_for_status(client, pid, {"completed"}, timeout=240)
    assert completed["error"] is None
    return pid


def test_project_completes_with_real_tests_and_review(
    client: TestClient, demo_headers: dict[str, str], completed_project: int
):
    pid = completed_project
    project = client.get(f"/api/projects/{pid}", headers=demo_headers).json()
    assert project["status"] == "completed"
    assert project["progress"] == 100
    assert project["run_no"] == 1
    assert project["files"] >= 6
    assert project["review"]["approved"] is True
    assert project["tests"]["passed"] == 5
    assert project["tests"]["failed"] == 0
    assert project["tests"]["coverage"] is not None

    runs = client.get(f"/api/projects/{pid}/tests", headers=demo_headers).json()
    assert len(runs) >= 2, "the repair loop must execute pytest at least twice"
    # The endpoint returns newest-first; order chronologically to reason about the loop.
    runs = sorted(runs, key=lambda run: run["id"])
    # The mock deliberately injects a contract bug, so the first run must fail and
    # the final run must pass. This proves the loop is real, not simulated output.
    assert runs[-1]["ok"] is True
    assert any(not run["ok"] for run in runs)
    assert runs[-1]["passed"] == 5
    assert "passed" in runs[-1]["output"].lower()
    assert runs[-1]["isolated"] is False

    reviews = client.get(f"/api/projects/{pid}/reviews", headers=demo_headers).json()
    assert reviews
    assert reviews[0]["approved"] is True

    tasks = client.get(f"/api/projects/{pid}/tasks", headers=demo_headers).json()
    assert tasks and all(task["status"] == "done" for task in tasks)

    approvals = client.get(f"/api/projects/{pid}/approvals", headers=demo_headers).json()
    assert approvals[0]["status"] == "approved"
    assert approvals[0]["resolved_by"] == "demo@devteam.ai"


def test_agents_and_activity_are_auditable(
    client: TestClient, demo_headers: dict[str, str], completed_project: int
):
    pid = completed_project
    agents = client.get(f"/api/projects/{pid}/agents", headers=demo_headers).json()
    keys = {agent["key"] for agent in agents["agents"]}
    assert keys == {"pm", "architect", "frontend", "backend", "reviewer", "tester"}
    assert all(agent["status"] == "completed" for agent in agents["agents"])

    tester = next(agent for agent in agents["agents"] if agent["key"] == "tester")
    assert tester["output"]["passed"] == 5
    assert tester["duration_ms"] is not None

    logs = client.get(f"/api/projects/{pid}/logs", headers=demo_headers).json()
    assert len(logs) > 20
    messages = [event["message"] for event in logs]
    assert any("Repair attempt 1" in message for message in messages)
    assert any("Workflow finished with status: completed" in message for message in messages)
    assert any(event["agent"] == "approval" and event["status"] == "approved" for event in logs)
    assert any(event["agent"] == "system" and event["status"] == "warning" for event in logs)


def test_artifacts_endpoint_returns_full_prd_and_architecture(
    client: TestClient, demo_headers: dict[str, str], completed_project: int
):
    pid = completed_project
    artifacts = client.get(f"/api/projects/{pid}/artifacts", headers=demo_headers).json()
    assert artifacts["prd"] is not None
    assert artifacts["architecture"] is not None
    assert artifacts["prd"]["overview"]
    assert artifacts["prd"]["acceptance_criteria"]
    assert artifacts["prd"]["backlog"]
    assert "POST /items" in artifacts["architecture"]["api_endpoints"]
    assert artifacts["architecture"]["stack"]
    assert any("Proceed with the test run" in item["message"] for item in artifacts["feedback"])


def test_files_commits_report_and_zip(
    client: TestClient, demo_headers: dict[str, str], completed_project: int
):
    pid = completed_project
    files = client.get(f"/api/projects/{pid}/files", headers=demo_headers).json()
    paths = {entry["path"] for entry in files["files"]}
    assert {"app/main.py", "tests/test_api.py", "frontend/index.html", "docs/REPORT.md"} <= paths
    roles = {entry["path"]: entry["role"] for entry in files["files"]}
    assert roles["app/main.py"] == "backend"
    assert roles["tests/test_api.py"] == "tester"

    assert files["git"]
    assert len(files["git"]) >= 4
    messages = [commit["message"] for commit in files["git"]]
    assert any(message.startswith("backend:") for message in messages)
    assert any(message.startswith("tester:") for message in messages)

    app_code = client.get(
        f"/api/projects/{pid}/files", params={"path": "app/main.py"}, headers=demo_headers
    ).json()["content"]
    assert "status_code=201" in app_code
    assert "SIMULATED" in app_code

    report = client.get(f"/api/projects/{pid}/report", headers=demo_headers)
    assert report.status_code == 200
    markdown = report.json()["markdown"]
    assert "Final Project Report" in markdown
    assert "SIMULATED RUN" in markdown
    assert "## 7. Testing results" in markdown
    assert "5" in markdown

    archive = client.get(f"/api/projects/{pid}/download", headers=demo_headers)
    assert archive.status_code == 200
    assert archive.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(archive.content)) as bundle:
        names = set(bundle.namelist())
        assert {"app/main.py", "tests/test_api.py", "docs/REPORT.md"} <= names
        assert b"status_code=201" in bundle.read("app/main.py")


def test_rejecting_approval_cancels_execution(
    client: TestClient, demo_headers: dict[str, str]
):
    created = client.post(
        "/api/projects",
        json={
            "name": "Rejected run",
            "requirements": "Build an items API with create and list endpoints and validation.",
        },
        headers=demo_headers,
    )
    pid = created.json()["id"]
    assert client.post(f"/api/projects/{pid}/start", headers=demo_headers).status_code == 200
    wait_for_status(client, pid, {"waiting_for_approval"})

    rejected = client.post(
        f"/api/projects/{pid}/approve",
        json={"approve": False, "feedback": "Do not execute this code."},
        headers=demo_headers,
    )
    assert rejected.status_code == 200
    final = wait_for_status(client, pid, {"cancelled"})
    assert final["status"] == "cancelled"

    runs = client.get(f"/api/projects/{pid}/tests", headers=demo_headers).json()
    assert runs == []
    approvals = client.get(f"/api/projects/{pid}/approvals", headers=demo_headers).json()
    assert approvals[0]["status"] == "rejected"


def test_sse_stream_emits_existing_events(
    client: TestClient, demo_headers: dict[str, str], completed_project: int
):
    """The SSE endpoint replays persisted events, so it can be asserted deterministically.

    Snapshot mode (``?once=true``) replays the backlog and closes the stream, which
    keeps the test deterministic instead of reading from an endless live feed.
    """
    pid = completed_project
    response = client.get(
        f"/api/projects/{pid}/events", params={"once": "true"}, headers=demo_headers
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    data_lines = [
        line for line in response.text.splitlines() if line.startswith("data:")
    ]
    assert data_lines, "the stream must replay at least one persisted event"
    event = json.loads(data_lines[0][len("data:") :].strip())
    assert event["project_id"] == pid
    assert "agent" in event
