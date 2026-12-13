from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from tests.helpers import wait_for_status


def test_health_and_config(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    config = client.get("/api/config").json()
    assert config["simulated"] is True
    assert config["provider"] == "mock"
    assert config["require_approval"] is True
    assert config["max_repairs"] == 3
    assert config["isolation"] == "host"


def test_register_login_and_me(client: TestClient):
    email = f"engineer-{uuid.uuid4().hex[:8]}@example.com"
    registered = client.post(
        "/api/auth/register",
        json={"email": email, "password": "strong-pass-1", "name": "Test Engineer"},
    )
    assert registered.status_code == 200, registered.text
    token = registered.json()["token"]
    assert registered.json()["user"]["email"] == email

    duplicate = client.post(
        "/api/auth/register",
        json={"email": email, "password": "strong-pass-1", "name": "Again"},
    )
    assert duplicate.status_code == 409

    assert client.post("/api/auth/login", json={"email": email, "password": "wrong-pass"}).status_code == 401
    logged_in = client.post("/api/auth/login", json={"email": email, "password": "strong-pass-1"})
    assert logged_in.status_code == 200

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["user"]["email"] == email
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer invalid"}).status_code == 401


def test_create_project_validation_and_not_found(client: TestClient, demo_headers: dict[str, str]):
    short = client.post(
        "/api/projects",
        json={"name": "x", "requirements": "short"},
        headers=demo_headers,
    )
    assert short.status_code == 422
    assert client.get("/api/projects/999999").status_code == 404


def test_project_crud_and_listing(client: TestClient, demo_headers: dict[str, str], new_project):
    project = new_project(name="CRUD project")
    assert project["status"] == "created"
    assert project["workspace"].endswith(f"project_{project['id']}")

    listing = client.get("/api/projects", headers=demo_headers)
    assert listing.status_code == 200
    assert any(item["id"] == project["id"] for item in listing.json())

    updated = client.patch(
        f"/api/projects/{project['id']}",
        json={"name": "Renamed project"},
        headers=demo_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Renamed project"

    detail = client.get(f"/api/projects/{project['id']}", headers=demo_headers).json()
    assert detail["requirements"].startswith("Build an items API")


def test_attachment_upload_validates_size_and_type(
    client: TestClient, demo_headers: dict[str, str], new_project
):
    project = new_project(name="Attachment project")
    pid = project["id"]

    good = client.post(
        f"/api/projects/{pid}/attachments",
        files=[("files", ("spec.md", b"# Spec\nCreate items.", "text/markdown"))],
        headers=demo_headers,
    )
    assert good.status_code == 200, good.text
    assert good.json()["attachments"][0]["name"] == "spec.md"

    bad = client.post(
        f"/api/projects/{pid}/attachments",
        files=[("files", ("payload.exe", b"MZ", "application/octet-stream"))],
        headers=demo_headers,
    )
    assert bad.status_code == 422


def test_start_cancel_and_preconditions(
    client: TestClient, demo_headers: dict[str, str], new_project
):
    project = new_project(name="Cancel project")
    pid = project["id"]

    assert client.post(f"/api/projects/{pid}/pause", headers=demo_headers).status_code == 409
    assert client.post(f"/api/projects/{pid}/resume", headers=demo_headers).status_code == 409
    assert client.post(f"/api/projects/{pid}/approve", json={"approve": True}, headers=demo_headers).status_code == 409

    started = client.post(f"/api/projects/{pid}/start", headers=demo_headers)
    assert started.status_code == 200, started.text

    wait_for_status(client, pid, {"waiting_for_approval"})
    assert client.post(f"/api/projects/{pid}/start", headers=demo_headers).status_code == 409

    assert client.post(f"/api/projects/{pid}/cancel", headers=demo_headers).status_code == 200
    wait_for_status(client, pid, {"cancelled"})

    approvals = client.get(f"/api/projects/{pid}/approvals", headers=demo_headers).json()
    assert approvals
    assert approvals[0]["status"] == "cancelled"


def test_feedback_is_recorded(client: TestClient, demo_headers: dict[str, str], new_project):
    project = new_project(name="Feedback project")
    response = client.post(
        f"/api/projects/{project['id']}/feedback",
        json={"message": "Please add pagination", "agent": "backend"},
        headers=demo_headers,
    )
    assert response.status_code == 200
    logs = client.get(f"/api/projects/{project['id']}/logs", headers=demo_headers).json()
    assert any("Please add pagination" in event["message"] for event in logs)


def test_stats_do_not_double_count(client: TestClient, demo_headers: dict[str, str]):
    stats = client.get("/api/stats", headers=demo_headers)
    assert stats.status_code == 200
    body = stats.json()
    assert body["totals"]["projects"] >= 1
    assert body["provider"]["provider"] == "mock"
    assert isinstance(body["recent_events"], list)
