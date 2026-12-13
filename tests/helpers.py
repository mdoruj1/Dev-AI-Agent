from __future__ import annotations

import time

from fastapi.testclient import TestClient


def wait_for_status(
    client: TestClient, project_id: int, statuses: set[str], timeout: float = 180.0
) -> dict:
    """Poll a project until it reaches one of the expected statuses."""
    deadline = time.monotonic() + timeout
    last: dict = {}
    while time.monotonic() < deadline:
        response = client.get(f"/api/projects/{project_id}")
        assert response.status_code == 200, response.text
        last = response.json()
        if last["status"] in statuses:
            return last
        if last["status"] in {"failed", "cancelled"} and last["status"] not in statuses:
            raise AssertionError(f"Workflow ended in {last['status']}: {last.get('error')}")
        time.sleep(0.25)
    raise AssertionError(f"Timed out waiting for {statuses}; last status was {last.get('status')}")
