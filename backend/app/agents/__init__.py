"""The six specialised agents plus planning, bug-analysis and delivery nodes.

Every agent receives a structured context, produces a validated Pydantic output
and may only touch its own folders in the workspace.  LangGraph is the only
coordinator: agents never talk to each other directly.
"""
from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

from sqlalchemy import select

from ..config import settings
from ..database import session_scope
from ..models import (
    AgentExecution,
    ApprovalRequest,
    CodeReview,
    DevelopmentTask,
    GeneratedFile,
    HumanFeedback,
    Project,
    TestResult,
)
from ..schemas import (
    Architecture,
    BugReport,
    CodeOutput,
    Finding,
    PRD,
    ReviewReport,
)
from ..services.control import WorkflowCancelled, cancel_check, control_for
from ..services.events import emit, record_commit, record_file, set_status
from ..services.llm import llm
from ..tools.sandbox import run_tests
from ..tools.workspace import Workspace, WorkspaceError

PROMPTS = {
    "pm": (
        "You are the PRODUCT MANAGER agent of an autonomous software team. "
        "Turn the user's natural-language requirements into a precise PRD. "
        "Capture the problem statement, business objectives, user stories, functional and "
        "non-functional requirements, testable acceptance criteria and a MoSCoW-prioritised "
        "backlog. Every backlog item must have owner 'frontend' or 'backend' and a stable id. "
        "List genuine ambiguities in open_questions rather than inventing facts."
    ),
    "architect": (
        "You are the SYSTEM ARCHITECT agent. Design a minimal, runnable architecture that "
        "satisfies the PRD. The generated project MUST be a FastAPI backend in app/ where "
        "app/main.py exposes a module-level `app`, a requirements.txt, and pytest tests in "
        "tests/. A React/TypeScript/Vite frontend may live in frontend/. Prefer SQLite or an "
        "in-memory store over external services. Define concrete API endpoints (method + path), "
        "a database schema, security notes, scalability notes and a Mermaid diagram. "
        "Keep the scope implementable by two developers in one iteration."
    ),
    "frontend": (
        "You are the FRONTEND DEVELOPER agent. Write COMPLETE files only under frontend/. "
        "Use React + TypeScript + Vite unless the PRD requires otherwise. Build reusable, "
        "accessible, responsive components, integrate the API contract, and implement "
        "loading, empty, error and success states. Include package.json, src/App.tsx, "
        "src/main.tsx and styles. Never write outside frontend/. Return every file in full."
    ),
    "backend": (
        "You are the BACKEND DEVELOPER agent. Write COMPLETE files only under app/ plus "
        "requirements.txt and README.md. Use FastAPI. Validate all input with Pydantic, "
        "handle errors with proper status codes, keep business logic explicit, never hardcode "
        "secrets, and expose `app` in app/main.py. If a bug report is provided, fix the root "
        "cause and return the full corrected files. Do not write tests; the Testing agent owns "
        "tests/."
    ),
    "tester": (
        "You are the TESTING agent. Write deterministic pytest tests under tests/ that cover "
        "EVERY acceptance criterion. Use fastapi.testclient.TestClient against app.main.app. "
        "Tests must not call external services, must not depend on execution order and must "
        "assert real behaviour. Return complete file contents."
    ),
    "reviewer": (
        "You are the CODE REVIEW agent. Review the generated code for correctness, code quality, "
        "duplication, security vulnerabilities (injection, secrets, unsafe exec), performance and "
        "architecture compliance. Report only real, actionable issues with the owning developer. "
        "Use severity=high only for blocking defects that must prevent delivery."
    ),
    "bugs": (
        "You are the BUG ANALYSIS step. Given failing test output, review findings and the code, "
        "identify the root cause and decide which developer (frontend|backend) owns the fix. "
        "Give precise, minimal fix instructions. Do not assign work that is outside the owner's "
        "allowed folders."
    ),
}


def _ws(state) -> Workspace:
    return Workspace(state["workspace"])


def _feedback(state) -> list[str]:
    return list(state.get("feedback") or [])


def _context(state, **extra) -> str:
    payload = {
        "requirements": state.get("requirements", ""),
        "tech_preferences": state.get("tech_preferences") or {},
        "feedback": _feedback(state),
        **extra,
    }
    return json.dumps(payload, default=str)[:120_000]


def _write(state, role: str, output: CodeOutput) -> list[str]:
    workspace = _ws(state)
    written: list[str] = []
    for item in output.files:
        try:
            path = workspace.write(item.path, item.content, role)
        except WorkspaceError as exc:
            emit(state["project_id"], role, "warning", f"Rejected file: {exc}")
            continue
        written.append(path)
        record_file(state["project_id"], path, role, len(item.content.encode("utf-8")))
    if written:
        sha = workspace.commit(f"{role}: {output.summary[:80]}", f"{role}-agent")
        record_commit(
            state["project_id"], sha, f"{role}: {output.summary[:80]}", f"{role}-agent", written
        )
        if sha:
            for path in written:
                record_file(
                    state["project_id"], path, role, (workspace.root / path).stat().st_size, sha
                )
    return written


def _mark_tasks(project_id: int, owner: str, status: str) -> None:
    with session_scope() as session:
        tasks = session.scalars(
            select(DevelopmentTask).where(
                DevelopmentTask.project_id == project_id, DevelopmentTask.owner == owner
            )
        )
        for task in tasks:
            task.status = status


# --------------------------------------------------------------------------- #
# Workflow nodes
# --------------------------------------------------------------------------- #
def product_manager(state):
    prd = llm.structured(
        PRD, PROMPTS["pm"], _context(state), "pm"
    )
    if not prd.backlog:
        prd.backlog = []
    emit(
        state["project_id"],
        "pm",
        "info",
        f"PRD ready: {len(prd.user_stories)} stories, {len(prd.acceptance_criteria)} acceptance criteria",
        {"prd": prd.model_dump()},
    )
    return {"prd": prd.model_dump()}


def architect(state):
    output = llm.structured(
        Architecture,
        PROMPTS["architect"],
        _context(state, prd=state["prd"]),
        "architect",
    )
    emit(
        state["project_id"],
        "architect",
        "info",
        f"Architecture ready: {len(output.api_endpoints)} endpoints",
        {"architecture": output.model_dump()},
    )
    return {"architecture": output.model_dump()}


def planner(state):
    """Deterministic task planner: converts the PRD backlog into tracked tasks."""
    backlog = state["prd"].get("backlog") or []
    tasks = []
    for index, item in enumerate(backlog, start=1):
        tasks.append(
            {
                "id": item.get("id") or f"T{index}",
                "title": item.get("title") or f"Task {index}",
                "owner": item.get("owner", "backend"),
                "priority": item.get("priority", "must"),
                "description": item.get("description", ""),
            }
        )
    if not tasks:
        tasks = [
            {"id": "B1", "title": "Backend implementation", "owner": "backend", "priority": "must", "description": ""},
            {"id": "F1", "title": "Frontend implementation", "owner": "frontend", "priority": "should", "description": ""},
        ]

    project_id = state["project_id"]
    iteration = state.get("iteration", 0)
    with session_scope() as session:
        existing = {
            t.ref
            for t in session.scalars(
                select(DevelopmentTask).where(
                    DevelopmentTask.project_id == project_id,
                    DevelopmentTask.iteration == iteration,
                )
            )
        }
        for item in tasks:
            if item["id"] in existing:
                continue
            session.add(
                DevelopmentTask(
                    project_id=project_id,
                    ref=item["id"],
                    title=item["title"],
                    owner=item["owner"],
                    priority=item["priority"],
                    status="pending",
                    iteration=iteration,
                )
            )
    emit(project_id, "planner", "info", f"{len(tasks)} development tasks planned", {"tasks": tasks})
    return {"tasks": tasks}


def developer(role: str):
    def run(state):
        bug = state.get("bug_report")
        mine = bool(bug and bug.get("owner") == role)
        architecture = state.get("architecture", {})
        extra = {
            "prd": state.get("prd"),
            "architecture": architecture,
            "tasks": [t for t in state.get("tasks", []) if t.get("owner") == role],
        }
        if mine:
            extra["bug_report"] = bug
            extra["failing_tests"] = (state.get("test_result") or {}).get("output", "")[-8000:]
            extra["existing_files"] = {
                path: text
                for path, text in _ws(state).read_all().items()
                if (role == "frontend" and path.startswith("frontend/"))
                or (role == "backend" and not path.startswith(("frontend/", "tests/")))
            }
        output = llm.structured(CodeOutput, PROMPTS[role], _context(state, **extra), role)
        files = _write(state, role, output)
        _mark_tasks(state["project_id"], role, "in_progress")
        emit(
            state["project_id"],
            role,
            "info",
            ("Fix: " if mine else "") + output.summary,
            {"files": files, "bug_fix": mine},
        )
        return {f"{role}_files": files}

    return run


_SECRET_RE = re.compile(r"(api[_-]?key|secret|password|token)\s*=\s*['\"][^'\"]{8,}", re.I)
_SHELL_RE = re.compile(r"shell\s*=\s*True")
_EVAL_RE = re.compile(r"\b(eval|exec)\s*\(")


def reviewer(state):
    workspace = _ws(state)
    files = workspace.read_all()
    findings: list[Finding] = []

    for path, text in files.items():
        if path.endswith(".py"):
            try:
                compile(text, path, "exec")
            except SyntaxError as exc:
                findings.append(
                    Finding(severity="high", file=path, message=f"SyntaxError: {exc}", owner="backend")
                )
        if _SECRET_RE.search(text):
            findings.append(
                Finding(
                    severity="high",
                    category="security",
                    file=path,
                    message="Possible hardcoded secret or credential",
                    owner="backend",
                )
            )
        if _SHELL_RE.search(text):
            findings.append(
                Finding(
                    severity="high",
                    category="security",
                    file=path,
                    message="subprocess called with shell=True",
                    owner="backend",
                )
            )
        if _EVAL_RE.search(text) and path.endswith(".py"):
            findings.append(
                Finding(
                    severity="medium",
                    category="security",
                    file=path,
                    message="eval/exec usage needs justification",
                    owner="backend",
                )
            )
        if "TODO" in text or "FIXME" in text:
            findings.append(
                Finding(
                    severity="low",
                    category="quality",
                    file=path,
                    message="Unresolved TODO/FIXME marker",
                    owner="backend" if not path.startswith("frontend/") else "frontend",
                )
            )
    if not any(path.startswith("tests/") for path in files):
        findings.append(
            Finding(
                severity="medium",
                category="architecture",
                file="tests/",
                message="No automated tests found",
                owner="backend",
            )
        )

    report = llm.structured(
        ReviewReport,
        PROMPTS["reviewer"],
        _context(state, files=files, architecture=state.get("architecture")),
        "reviewer",
    )
    findings.extend(report.findings)
    findings = findings[:60]
    blocking = any(f.severity == "high" for f in findings)
    review = {
        "findings": [f.model_dump() for f in findings],
        "summary": report.summary,
        "approved": not blocking,
    }
    with session_scope() as session:
        session.add(
            CodeReview(
                project_id=state["project_id"],
                iteration=state.get("iteration", 0),
                approved=review["approved"],
                findings=review["findings"],
                summary=review["summary"],
            )
        )
    emit(
        state["project_id"],
        "reviewer",
        "info",
        f"Review {'approved' if review['approved'] else 'blocked'} ({len(findings)} findings)",
        review,
    )
    return {"review": review}


def approval_gate(state):
    """Human-in-the-loop gate before generated code is executed.

    The gate blocks once per workflow run.  Repairs caused by failing tests are
    covered by the same approval, so the user is not asked again on every loop.
    """
    project_id = state["project_id"]
    if not settings.require_approval or state.get("approved"):
        return {"approved": True}
    control = control_for(project_id)
    control.request_approval()
    reason = (
        "Approve execution of the generated code "
        + ("inside the Docker sandbox" if settings.docker else "on the host (not isolated)")
        + ". The Testing agent will run pytest after approval."
    )
    with session_scope() as session:
        pending = session.scalar(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == project_id,
                ApprovalRequest.kind == "execute_generated_code",
                ApprovalRequest.status == "pending",
            )
        )
        if not pending:
            session.add(
                ApprovalRequest(
                    project_id=project_id,
                    kind="execute_generated_code",
                    status="pending",
                    reason=reason,
                    payload={"isolated": settings.isolated},
                )
            )
    emit(project_id, "approval", "waiting_for_approval", reason, {"isolated": settings.isolated})
    set_status(project_id, "waiting_for_approval")
    while not control.approval_event.wait(timeout=0.5):
        if control.is_cancelled:
            raise WorkflowCancelled()
    if control.is_cancelled or control.approval_rejected:
        raise WorkflowCancelled()
    with session_scope() as session:
        rows = session.scalars(
            select(HumanFeedback)
            .where(HumanFeedback.project_id == project_id)
            .order_by(HumanFeedback.id)
            .limit(20)
        ).all()
    existing = list(state.get("feedback") or [])
    for row in rows:
        line = f"[{row.agent_key}] {row.message}"
        if line not in existing:
            existing.append(line)
    set_status(project_id, "running")
    emit(project_id, "approval", "approved", "Human approved code execution")
    return {"approved": True, "feedback": existing}


def tester(state):
    workspace = _ws(state)
    project_id = state["project_id"]
    if not state.get("tests_written"):
        output = llm.structured(
            CodeOutput,
            PROMPTS["tester"],
            _context(state, acceptance=state["prd"].get("acceptance_criteria", []), code=workspace.read_all()),
            "tester",
        )
        written = _write(state, "tester", output)
        if not written:
            emit(project_id, "tester", "warning", "Testing agent produced no files")
    result = run_tests(workspace.root, cancel_check(project_id))
    if result.get("cancelled"):
        raise WorkflowCancelled()
    iteration = state.get("iteration", 0)
    with session_scope() as session:
        session.add(
            TestResult(
                project_id=project_id,
                iteration=iteration,
                passed=result["passed"],
                failed=result["failed"],
                errors=result["errors"],
                skipped=result["skipped"],
                coverage=result.get("coverage"),
                isolated=result["isolated"],
                ok=result["ok"],
                output=result["output"],
            )
        )
    sha = workspace.commit(
        f"tester: run #{state.get('repair_attempts', 0)} passed={result['passed']} failed={result['failed']}",
        "tester-agent",
    )
    record_commit(project_id, sha, "tester: test run", "tester-agent", [])
    emit(
        project_id,
        "tester",
        "info",
        "passed={passed} failed={failed} errors={errors} isolated={isolated}".format(**result),
        {**result, "commit": sha, "attempt": state.get("repair_attempts", 0)},
    )
    return {"tests_written": True, "test_result": result}


def bug_analysis(state):
    workspace = _ws(state)
    attempt = state.get("repair_attempts", 0) + 1
    bug = llm.structured(
        BugReport,
        PROMPTS["bugs"],
        _context(
            state,
            test_result=state.get("test_result"),
            review=state.get("review"),
            files=workspace.read_all(),
        ),
        "bugs",
    )
    emit(
        state["project_id"],
        "bug_analysis",
        "info",
        f"Repair attempt {attempt}: {bug.root_cause}",
        bug.model_dump(),
    )
    return {"bug_report": bug.model_dump(), "repair_attempts": attempt}


def finalize(state):
    workspace = _ws(state)
    project_id = state["project_id"]
    test_result = state.get("test_result") or {}
    review = state.get("review") or {}
    prd = state.get("prd") or {}
    architecture = state.get("architecture") or {}

    with session_scope() as session:
        project = session.get(Project, project_id)
        executions = session.scalars(
            select(AgentExecution)
            .where(AgentExecution.project_id == project_id)
            .order_by(AgentExecution.id)
        ).all()
        contributions = "\n".join(
            f"- **{e.agent_key}** — {e.status} — {(e.task or '')[:120]}"
            for e in executions[-24:]
        )
        tasks = session.scalars(
            select(DevelopmentTask).where(DevelopmentTask.project_id == project_id)
        ).all()
        for task in tasks:
            if task.status != "done":
                task.status = "done"
            task.completed_at = task.completed_at or dt.datetime.utcnow()
        iteration = project.iteration if project else state.get("iteration", 0)
        run_no = project.run_no if project else 0

    findings = review.get("findings", [])
    findings_md = "\n".join(
        f"- **{f.get('severity', 'low').upper()}** `{f.get('file', '')}` — {f.get('message', '')}"
        for f in findings
    ) or "- No blocking findings."

    simulated = state.get("simulated")
    header = "# Final Project Report\n\n"
    if simulated:
        header += (
            "> **SIMULATED RUN.** No AI provider key was configured. Agent deliverables were "
            "produced by deterministic development-mode templates, not by an LLM. Git history, "
            "test execution and review static checks are real.\n\n"
        )
    header += f"**Project:** {state.get('project_name', 'Generated project')}  \n"
    header += f"**Run:** {run_no} · **Iteration:** {iteration} · **Repair attempts:** {state.get('repair_attempts', 0)}\n\n"

    report = (
        header
        + "## 1. Overview\n"
        + f"{prd.get('overview', '')}\n\n"
        + "## 2. Original requirements\n"
        + f"{state.get('requirements', '')}\n\n"
        + "## 3. Implemented features\n"
        + "\n".join(f"- {item}" for item in prd.get("functional", []))
        + "\n\n## 4. Technology stack\n"
        + "\n".join(f"- **{k}**: {v}" for k, v in architecture.get("stack", {}).items())
        + "\n\n## 5. Architecture\n"
        + f"```mermaid\n{architecture.get('diagram_mermaid', '')}\n```\n\n"
        + f"Database: {architecture.get('db_schema', '')}\n\n"
        + "### API endpoints\n"
        + "\n".join(f"- `{endpoint}`" for endpoint in architecture.get("api_endpoints", []))
        + f"\n\n## 6. Agent contributions\n{contributions}\n\n"
        + "## 7. Testing results\n"
        + f"- Passed: **{test_result.get('passed', 0)}** · Failed: **{test_result.get('failed', 0)}** · "
        + f"Errors: **{test_result.get('errors', 0)}** · Skipped: **{test_result.get('skipped', 0)}**\n"
        + f"- Coverage: **{test_result.get('coverage') if test_result.get('coverage') is not None else 'n/a'}**\n"
        + f"- Isolation: **{test_result.get('isolation', 'host')}**\n\n"
        + "## 8. Code review findings\n"
        + f"{findings_md}\n\nReview summary: {review.get('summary', '')}\n\n"
        + "## 9. Known limitations\n"
        + "- Generated code is executed with the curated sandbox image; extra OS-level packages must be added by a human.\n"
        + "- The frontend is delivered as source code; automatically installing and building it is intentionally not performed.\n"
        + (f"- **This run is simulated**, because no AI key was configured.\n" if simulated else "")
        + "\n## 10. Deployment instructions\n"
        + "```bash\n"
        + "cd generated_projects/project_"
        + str(project_id)
        + "\n"
        + "python -m venv .venv && . .venv/bin/activate  # Windows: .venv\\Scripts\\activate\n"
        + "pip install -r requirements.txt\n"
        + "uvicorn app.main:app --host 0.0.0.0 --port 8000\n"
        + "```\n\n"
        + "See `docs/ARCHITECTURE.md` and `docs/API.md` for details.\n"
    )

    workspace.write("docs/REPORT.md", report, "system")
    workspace.write(
        "docs/ARCHITECTURE.md",
        "# Architecture\n\n"
        + "\n".join(f"- **{k}**: {v}" for k, v in architecture.get("stack", {}).items())
        + "\n\n## Diagram\n\n```mermaid\n"
        + architecture.get("diagram_mermaid", "")
        + "\n```\n\n## Database\n\n"
        + architecture.get("db_schema", "")
        + "\n\n## Security\n\n"
        + "\n".join(f"- {note}" for note in architecture.get("security_notes", []))
        + "\n",
        "system",
    )
    workspace.write(
        "docs/API.md",
        "# API\n\n"
        + "\n".join(f"- `{endpoint}`" for endpoint in architecture.get("api_endpoints", []))
        + "\n\nInteractive docs: `/docs`.\n",
        "system",
    )
    written = ["docs/REPORT.md", "docs/ARCHITECTURE.md", "docs/API.md"]
    for path in written:
        record_file(project_id, path, "system", (workspace.root / path).stat().st_size)
    sha = workspace.commit("system: final report and documentation", "system")
    record_commit(project_id, sha, "system: final report and documentation", "system", written)
    emit(project_id, "system", "info", "Final report generated", {"report": "docs/REPORT.md"})
    return {"final_status": "completed"}


def escalate(state):
    project_id = state["project_id"]
    reason = (
        f"Automatic repair limit reached after {state.get('repair_attempts', 0)} attempts. "
        "Human intervention is required."
    )
    emit(project_id, "system", "needs_human", reason)
    with session_scope() as session:
        pending = session.scalar(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == project_id,
                ApprovalRequest.kind == "human_intervention",
                ApprovalRequest.status == "pending",
            )
        )
        if not pending:
            session.add(
                ApprovalRequest(
                    project_id=project_id,
                    kind="human_intervention",
                    status="pending",
                    reason=reason,
                    payload={"test_result": state.get("test_result"), "review": state.get("review")},
                )
            )
    return {"final_status": "needs_human"}
