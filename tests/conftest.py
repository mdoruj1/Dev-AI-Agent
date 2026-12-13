"""Shared test configuration.

The environment is configured *before* importing the application so the engine
binds to a throwaway SQLite database and workspace directory for the whole test
session.
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="devteam-tests-"))
os.environ.update(
    {
        "DATABASE_URL": f"sqlite:///{(_TMP / 'test.db').as_posix()}",
        "WORKSPACES_DIR": str(_TMP / "workspaces"),
        "AI_MODEL_PROVIDER": "mock",
        "SECRET_KEY": "test-secret-key-for-devteam-ai-only",
        "AUTH_REQUIRED": "false",
        "REQUIRE_APPROVAL": "true",
        "MOCK_INJECT_BUG": "true",
        "SEED_DEMO_USER": "true",
        "DOCKER_EXECUTION_ENABLED": "false",
        "MAX_REPAIR_ATTEMPTS": "3",
        "DEMO_EMAIL": "demo@devteam.ai",
        "DEMO_PASSWORD": "demo1234",
    }
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def demo_headers(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/auth/login",
        json={"email": os.environ["DEMO_EMAIL"], "password": os.environ["DEMO_PASSWORD"]},
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


@pytest.fixture()
def new_project(client: TestClient, demo_headers: dict[str, str]):
    created: list[int] = []

    def factory(
        name: str = "Test issue tracker",
        requirements: str = (
            "Build an items API where users can create, list and read items. "
            "POST /items returns 201, blank titles are rejected with 422 and unknown ids return 404."
        ),
    ) -> dict:
        response = client.post(
            "/api/projects",
            json={"name": name, "requirements": requirements, "tech_preferences": {"backend": "FastAPI"}},
            headers=demo_headers,
        )
        assert response.status_code == 201, response.text
        body = response.json()
        created.append(body["id"])
        return body

    yield factory


def pytest_sessionfinish(session, exitstatus):  # noqa: ANN001, ARG001
    shutil.rmtree(_TMP, ignore_errors=True)
