"""Sandboxed test execution.

Host mode is supported for development but is explicitly reported as
`isolated: false`.  Docker mode runs generated code in a short-lived container
with no network, CPU/memory/PID limits and all capabilities dropped.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from importlib.util import find_spec
from pathlib import Path

from ..config import settings


_PROJECT_CONFIGS = ("pytest.ini", "pyproject.toml", "setup.cfg", "tox.ini")


def _pytest_args(with_coverage: bool, config: str) -> list[str]:
    # Do not add ``-q``: generated projects may set it in their own config and a
    # duplicated flag suppresses pytest's final "X passed" summary, which the
    # runner parses. ``-c`` pins the config to this workspace so a parent
    # ``pytest.ini`` (e.g. this repository's) cannot shadow the generated ``app``.
    args = ["--tb=short", "-p", "no:cacheprovider", "-c", config]
    if with_coverage:
        args += ["--cov=app", "--cov-report=json:coverage.json"]
    return args


def _config_for(root: Path, container: bool) -> str:
    """Return an explicit pytest config path for the workspace.

    Generated projects that ship their own config keep it; otherwise a minimal
    config is written (and later removed) so pytest does not discover unrelated
    configuration in parent directories.
    """
    for name in _PROJECT_CONFIGS:
        if (root / name).exists():
            return f"/app/{name}" if container else str(root / name)
    marker = root / ".devteam-pytest.ini"
    marker.write_text("[pytest]\n", encoding="utf-8")
    return "/app/.devteam-pytest.ini" if container else str(marker)


def _host_command(root: Path, with_coverage: bool, config: str) -> list[str]:
    return [sys.executable, "-m", "pytest", *_pytest_args(with_coverage, config)]


def _docker_command(root: Path, with_coverage: bool, config: str) -> list[str]:
    mount = f"{root}:/app"
    return [
        "docker",
        "run",
        "--rm",
        "--network",
        "none",
        "--memory",
        "512m",
        "--cpus",
        "1",
        "--pids-limit",
        "256",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--tmpfs",
        "/tmp:rw,size=64m",
        "-e",
        "PYTHONDONTWRITEBYTECODE=1",
        "-e",
        "PYTHONPATH=/app",
        "-v",
        mount,
        "-w",
        "/app",
        settings.sandbox_image,
        "python",
        "-m",
        "pytest",
        *_pytest_args(with_coverage, config),
    ]


def _parse(output: str) -> dict:
    def count(pattern: str) -> int:
        match = re.search(rf"(\d+) {pattern}", output)
        return int(match.group(1)) if match else 0

    return {
        "passed": count("passed"),
        "failed": count("failed"),
        "errors": count(r"errors?"),
        "skipped": count("skipped"),
    }


def _cleanup(root: Path) -> None:
    """Remove runner-only artifacts so they never leak into the Git workspace."""
    for name in (".devteam-pytest.ini", ".coverage"):
        try:
            (root / name).unlink()
        except FileNotFoundError:
            pass
        except OSError:
            pass


def _read_coverage(root: Path) -> float | None:
    path = root / "coverage.json"
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text())
        total = float(data.get("totals", {}).get("percent_covered", 0))
    except Exception:
        total = None
    try:
        path.unlink()
    except OSError:
        pass
    return total


def run_tests(root: Path, cancel_check=None) -> dict:
    root = Path(root).resolve()
    docker = settings.docker
    with_coverage = docker or find_spec("pytest_cov") is not None
    config = _config_for(root, container=docker)

    if docker:
        cmd = _docker_command(root, with_coverage, config)
        isolated = True
        isolation = "docker"
        env = None
    else:
        cmd = _host_command(root, with_coverage, config)
        isolated = settings.is_docker
        isolation = "container" if settings.is_docker else "host"
        # Scrubbed environment: no API keys or host secrets are exposed. The
        # user-profile variables are needed so Python can locate user-installed
        # test packages; they contain paths, not credentials.
        keep = (
            "PATH",
            "SYSTEMROOT",
            "TEMP",
            "TMP",
            "LANG",
            "APPDATA",
            "LOCALAPPDATA",
            "USERPROFILE",
            "HOMEDRIVE",
            "HOMEPATH",
        )
        env = {key: os.environ[key] for key in keep if key in os.environ}
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        # Make the generated package importable regardless of pytest's rootdir.
        env["PYTHONPATH"] = str(root)

    started = time.monotonic()
    cancelled = False
    timed_out = False
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=root,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
    except FileNotFoundError as exc:
        _cleanup(root)
        return {
            "passed": 0,
            "failed": 0,
            "errors": 1,
            "skipped": 0,
            "coverage": None,
            "returncode": 127,
            "output": f"Could not start test runner ({isolation}): {exc}",
            "isolated": isolated,
            "isolation": isolation,
            "ok": False,
            "cancelled": False,
            "timed_out": False,
            "duration_ms": 0,
        }

    output = ""
    deadline = started + settings.exec_timeout
    while True:
        try:
            output, _ = proc.communicate(timeout=0.5)
            break
        except subprocess.TimeoutExpired:
            if cancel_check and cancel_check():
                cancelled = True
                proc.kill()
                output, _ = proc.communicate()
                break
            if time.monotonic() > deadline:
                timed_out = True
                proc.kill()
                output, _ = proc.communicate()
                break

    duration_ms = int((time.monotonic() - started) * 1000)
    output = (output or "")[-10_000:]
    counts = _parse(output)
    coverage = _read_coverage(root)
    ok = (
        proc.returncode == 0
        and counts["passed"] > 0
        and counts["failed"] == 0
        and counts["errors"] == 0
        and not cancelled
        and not timed_out
    )
    if timed_out:
        output += f"\nTIMEOUT after {settings.exec_timeout}s"
    if cancelled:
        output += "\nCANCELLED by user"
    _cleanup(root)
    return {
        **counts,
        "coverage": coverage,
        "returncode": proc.returncode,
        "output": output,
        "isolated": isolated,
        "isolation": isolation,
        "ok": ok,
        "cancelled": cancelled,
        "timed_out": timed_out,
        "duration_ms": duration_ms,
    }
