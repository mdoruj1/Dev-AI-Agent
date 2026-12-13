from __future__ import annotations

from app.tools.sandbox import _parse, run_tests


def test_parse_pytest_summary():
    output = "....F\n1 failed, 4 passed, 1 skipped, 2 errors in 0.42s"
    assert _parse(output) == {"passed": 4, "failed": 1, "errors": 2, "skipped": 1}


def test_parse_empty_output():
    assert _parse("") == {"passed": 0, "failed": 0, "errors": 0, "skipped": 0}


def test_run_tests_executes_real_pytest(tmp_path):
    (tmp_path / "test_math.py").write_text(
        "def test_addition():\n    assert 1 + 1 == 2\n", encoding="utf-8"
    )
    result = run_tests(tmp_path)
    assert result["returncode"] == 0, result["output"]
    assert result["passed"] == 1
    assert result["failed"] == 0
    assert result["ok"] is True
    assert result["isolated"] is False
    assert result["isolation"] == "host"


def test_run_tests_reports_failures(tmp_path):
    (tmp_path / "test_math.py").write_text(
        "def test_broken():\n    assert 1 + 1 == 3\n", encoding="utf-8"
    )
    result = run_tests(tmp_path)
    assert result["returncode"] != 0
    assert result["passed"] == 0
    assert result["failed"] == 1
    assert result["ok"] is False


def test_parent_pytest_config_cannot_shadow_generated_app(tmp_path):
    """Workspaces inside the repo must not inherit the repo's pytest.ini.

    The repository config adds `backend` to PYTHONPATH and duplicates `-q`, which
    would both import the platform's own `app` package and hide pytest's summary
    line. A generated project nested under such a parent must still be tested in
    isolation.
    """
    repo = tmp_path / "repo"
    workspace = repo / "generated_projects" / "project_1"
    workspace.mkdir(parents=True)
    (repo / "pytest.ini").write_text(
        "[pytest]\npythonpath = backend .\naddopts = -q\n", encoding="utf-8"
    )
    decoy = repo / "backend" / "app"
    decoy.mkdir(parents=True)
    (decoy / "__init__.py").write_text("", encoding="utf-8")
    (decoy / "main.py").write_text(
        "from fastapi import FastAPI\n"
        "decoy_app = FastAPI()\n"
        "@decoy_app.get('/decoy')\n"
        "def decoy():\n    return {}\n",
        encoding="utf-8",
    )
    app_dir = workspace / "app"
    app_dir.mkdir()
    (app_dir / "__init__.py").write_text("", encoding="utf-8")
    (app_dir / "main.py").write_text(
        "from fastapi import FastAPI\n"
        "app = FastAPI()\n"
        "@app.get('/health')\n"
        "def health():\n    return {'status': 'ok'}\n",
        encoding="utf-8",
    )
    (workspace / "tests").mkdir()
    (workspace / "tests" / "test_api.py").write_text(
        "from fastapi.testclient import TestClient\n"
        "from app.main import app\n"
        "client = TestClient(app)\n"
        "def test_health():\n    assert client.get('/health').json() == {'status': 'ok'}\n",
        encoding="utf-8",
    )

    result = run_tests(workspace)
    assert result["ok"] is True, result["output"]
    assert result["passed"] == 1
    assert not (workspace / ".devteam-pytest.ini").exists()
    assert not (workspace / ".coverage").exists()
