"""Project lifecycle, agent status, artifacts, testing, review and export APIs."""
from __future__ import annotations

import io
import re
import zipfile
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..graph import PROGRESS
from ..models import (
    Agent,
    AgentExecution,
    ApprovalRequest,
    CodeReview,
    DevelopmentTask,
    ExecutionLog,
    GeneratedFile,
    GitCommit,
    HumanFeedback,
    Project,
    Requirement,
    TestResult,
    WorkflowExecution,
)
from ..schemas import ApprovalIn, FeedbackIn, ProjectCreate, ProjectUpdate
from ..security import current_user_optional
from ..services import runner
from ..services.events import emit, iso, project_events, record_file
from ..tools.workspace import Workspace, WorkspaceError

router = APIRouter(prefix="/api/projects", tags=["projects"])

ACTIVE = ("running", "paused", "waiting_for_approval")
UPLOAD_EXTENSIONS = {".txt", ".md", ".markdown", ".json", ".csv", ".yaml", ".yml", ".log"}
_UPLOAD_NAME = re.compile(r"[^A-Za-z0-9._-]+")


def _get_project(pid: int, db: Session, user) -> Project:
    project = db.get(Project, pid)
    if not project:
        raise HTTPException(404, "Project not found")
    if user is not None and project.user_id not in (None, user.id):
        raise HTTPException(404, "Project not found")
    return project


def _latest(db: Session, model, pid: int):
    return db.scalar(
        select(model).where(model.project_id == pid).order_by(model.id.desc())
    )


def _progress(project: Project, db: Session) -> int:
    if project.status == "completed":
        return 100
    if project.status in ("failed", "needs_human", "cancelled"):
        return 100
    run = db.scalar(
        select(WorkflowExecution)
        .where(WorkflowExecution.project_id == project.id)
        .order_by(WorkflowExecution.id.desc())
    )
    if project.status == "waiting_for_approval":
        return PROGRESS["approval"]
    if run and run.current_node:
        return PROGRESS.get(run.current_node, 5)
    execution = _latest(db, AgentExecution, project.id)
    return execution.progress if execution else 0


def _project_summary(project: Project, db: Session) -> dict:
    latest_test = _latest(db, TestResult, project.id)
    latest_review = _latest(db, CodeReview, project.id)
    latest_run = db.scalar(
        select(WorkflowExecution)
        .where(WorkflowExecution.project_id == project.id)
        .order_by(WorkflowExecution.id.desc())
    )
    task_rows = db.scalars(select(DevelopmentTask).where(DevelopmentTask.project_id == project.id)).all()
    return {
        "id": project.id,
        "name": project.name,
        "status": project.status,
        "simulated": project.simulated,
        "iteration": project.iteration,
        "run_no": project.run_no,
        "progress": _progress(project, db),
        "current_node": latest_run.current_node if latest_run else "",
        "created_at": iso(project.created_at),
        "updated_at": iso(project.updated_at),
        "completed_at": iso(project.completed_at),
        "files": db.scalar(
            select(func.count(GeneratedFile.id)).where(GeneratedFile.project_id == project.id)
        )
        or 0,
        "tasks_done": sum(1 for task in task_rows if task.status == "done"),
        "tasks_total": len(task_rows),
        "tests": {
            "passed": latest_test.passed,
            "failed": latest_test.failed,
            "errors": latest_test.errors,
            "coverage": latest_test.coverage,
            "isolated": latest_test.isolated,
        }
        if latest_test
        else None,
        "review": {"approved": latest_review.approved, "findings": len(latest_review.findings or [])}
        if latest_review
        else None,
    }


def _detail(project: Project, db: Session) -> dict:
    data = _project_summary(project, db)
    data.update(
        {
            "requirements": project.requirements,
            "tech_preferences": project.tech_preferences or {},
            "error": project.error,
            "workspace": project.workspace,
        }
    )
    return data


@router.post("", status_code=201)
def create_project(
    body: ProjectCreate,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = Project(
        user_id=user.id if user else None,
        name=body.name,
        requirements=body.requirements,
        tech_preferences=body.tech_preferences,
        status="created",
    )
    db.add(project)
    db.flush()
    project.workspace = str(settings.workspaces / f"project_{project.id}")
    db.add(Requirement(project_id=project.id, original_text=body.requirements, attachments=[]))
    db.commit()
    Workspace(project.workspace)
    emit(
        project.id,
        "system",
        "info",
        f"Project created{' (SIMULATED mode)' if settings.simulated else ''}",
        {"name": project.name},
    )
    return _detail(project, db)


@router.get("")
def list_projects(
    status: str | None = None,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    query = select(Project).order_by(Project.created_at.desc())
    if user is not None:
        query = query.where(Project.user_id == user.id)
    if status:
        query = query.where(Project.status == status)
    return [_project_summary(project, db) for project in db.scalars(query).all()]


@router.get("/{pid}")
def get_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    return _detail(_get_project(pid, db, user), db)


@router.patch("/{pid}")
def update_project(
    pid: int,
    body: ProjectUpdate,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = _get_project(pid, db, user)
    if project.status in ACTIVE:
        raise HTTPException(409, "Cannot edit a project while its workflow is active")
    if body.name is not None:
        project.name = body.name
    if body.requirements is not None:
        project.requirements = body.requirements
        requirement = db.scalar(select(Requirement).where(Requirement.project_id == pid))
        if requirement:
            requirement.original_text = body.requirements
            db.add(requirement)
    if body.tech_preferences is not None:
        project.tech_preferences = body.tech_preferences
    db.add(project)
    db.commit()
    emit(pid, "system", "info", "Project requirements updated by human")
    return _detail(project, db)


@router.post("/{pid}/start")
def start_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    try:
        runner.start(pid)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"status": "running", "id": pid, "simulated": project.simulated}


@router.post("/{pid}/rerun")
def rerun_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    if project.status in ACTIVE:
        raise HTTPException(409, "Workflow is already active")
    with db:
        for request in db.scalars(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == pid, ApprovalRequest.status == "pending"
            )
        ):
            request.status = "cancelled"
            request.resolved_by = "rerun"
    try:
        runner.start(pid, force=True)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"status": "running", "id": pid}


@router.post("/{pid}/pause")
def pause_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    try:
        runner.pause(pid)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"status": "paused"}


@router.post("/{pid}/resume")
def resume_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    try:
        runner.resume(pid)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"status": "running"}


@router.post("/{pid}/cancel")
def cancel_project(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    runner.cancel(pid)
    return {"status": "cancelled"}


@router.post("/{pid}/approve")
def approve_project(
    pid: int,
    body: ApprovalIn,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = _get_project(pid, db, user)
    if project.status != "waiting_for_approval":
        raise HTTPException(409, "Nothing is awaiting approval")
    try:
        runner.approve(pid, body.approve, body.feedback, user.email if user else "human")
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"status": "running" if body.approve else "cancelled"}


@router.post("/{pid}/feedback")
def project_feedback(
    pid: int,
    body: FeedbackIn,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = _get_project(pid, db, user)
    runner.apply_feedback(pid, body.message, body.agent)
    return {"status": "recorded", "project_status": project.status}


@router.get("/{pid}/approvals")
def approvals(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    rows = db.scalars(
        select(ApprovalRequest)
        .where(ApprovalRequest.project_id == pid)
        .order_by(ApprovalRequest.id.desc())
    ).all()
    return [
        {
            "id": row.id,
            "kind": row.kind,
            "status": row.status,
            "reason": row.reason,
            "payload": row.payload,
            "created_at": iso(row.created_at),
            "resolved_at": iso(row.resolved_at),
            "resolved_by": row.resolved_by,
        }
        for row in rows
    ]


@router.get("/{pid}/agents")
def agents(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    definitions = db.scalars(select(Agent).order_by(Agent.id)).all()
    executions = db.scalars(
        select(AgentExecution)
        .where(AgentExecution.project_id == pid)
        .order_by(AgentExecution.id.desc())
    ).all()
    latest: dict[str, AgentExecution] = {}
    for execution in executions:
        latest.setdefault(execution.agent_key, execution)
    run = db.scalar(
        select(WorkflowExecution)
        .where(WorkflowExecution.project_id == pid)
        .order_by(WorkflowExecution.id.desc())
    )
    output = []
    for definition in definitions:
        execution = latest.get(definition.key)
        status = execution.status if execution else ("queued" if project.status in ACTIVE else "idle")
        if project.status == "waiting_for_approval" and definition.key == "tester":
            status = "waiting_for_approval"
        output.append(
            {
                "key": definition.key,
                "name": definition.name,
                "role": definition.role,
                "description": definition.description,
                "status": status,
                "progress": 100 if status == "completed" else (execution.progress if execution else 0),
                "task": execution.task if execution else "",
                "duration_ms": execution.duration_ms if execution else None,
                "started_at": iso(execution.started_at) if execution else None,
                "finished_at": iso(execution.finished_at) if execution else None,
                "output": execution.output if execution else None,
                "error": execution.error if execution else None,
            }
        )
    return {
        "project_id": pid,
        "project_status": project.status,
        "current_node": run.current_node if run else "",
        "iteration": project.iteration,
        "progress": _progress(project, db),
        "agents": output,
    }


@router.get("/{pid}/tasks")
def tasks(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    rows = db.scalars(
        select(DevelopmentTask)
        .where(DevelopmentTask.project_id == pid)
        .order_by(DevelopmentTask.iteration, DevelopmentTask.id)
    ).all()
    return [
        {
            "id": row.id,
            "ref": row.ref,
            "title": row.title,
            "owner": row.owner,
            "priority": row.priority,
            "status": row.status,
            "iteration": row.iteration,
            "completed_at": iso(row.completed_at),
        }
        for row in rows
    ]


@router.get("/{pid}/files")
def files(
    pid: int,
    path: str | None = None,
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = _get_project(pid, db, user)
    workspace = Workspace(project.workspace)
    if path:
        try:
            return {"path": path, "content": workspace.read(path)}
        except WorkspaceError as exc:
            raise HTTPException(404, str(exc)) from exc
    metadata = {
        row.path: row
        for row in db.scalars(select(GeneratedFile).where(GeneratedFile.project_id == pid)).all()
    }
    entries = []
    for rel in workspace.list_files():
        full = workspace.root / rel
        row = metadata.get(rel)
        entries.append(
            {
                "path": rel,
                "size": full.stat().st_size,
                "role": row.role if row else "",
                "commit": row.commit_sha if row else "",
                "updated_at": iso(datetime.utcfromtimestamp(full.stat().st_mtime)),
            }
        )
    return {"files": entries, "git": workspace.history(), "root": f"project_{pid}"}


@router.get("/{pid}/commits")
def commits(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    return Workspace(project.workspace).history()


@router.get("/{pid}/tests")
def tests(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    rows = db.scalars(
        select(TestResult).where(TestResult.project_id == pid).order_by(TestResult.id.desc())
    ).all()
    return [
        {
            "id": row.id,
            "iteration": row.iteration,
            "passed": row.passed,
            "failed": row.failed,
            "errors": row.errors,
            "skipped": row.skipped,
            "coverage": row.coverage,
            "isolated": row.isolated,
            "ok": row.ok,
            "output": row.output,
            "created_at": iso(row.created_at),
        }
        for row in rows
    ]


@router.get("/{pid}/reviews")
def reviews(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    rows = db.scalars(
        select(CodeReview).where(CodeReview.project_id == pid).order_by(CodeReview.id.desc())
    ).all()
    return [
        {
            "id": row.id,
            "iteration": row.iteration,
            "approved": row.approved,
            "findings": row.findings or [],
            "summary": row.summary,
            "created_at": iso(row.created_at),
        }
        for row in rows
    ]


@router.get("/{pid}/logs")
def logs(
    pid: int,
    after: int = 0,
    limit: int = Query(default=500, ge=1, le=2000),
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    _get_project(pid, db, user)
    return project_events(pid, after=after, limit=limit)


def _artifact(db: Session, pid: int, agent: str, key: str) -> dict | None:
    """Find the newest log event that carries the full artifact payload.

    Agents emit the complete PRD/architecture in an ``info`` event, followed by a
    compact ``completed`` summary. The newest event for the agent therefore does
    not necessarily contain the artifact, so scan backwards for it.
    """
    rows = db.scalars(
        select(ExecutionLog)
        .where(ExecutionLog.project_id == pid, ExecutionLog.agent == agent)
        .order_by(ExecutionLog.id.desc())
        .limit(200)
    ).all()
    for row in rows:
        if isinstance(row.data, dict) and isinstance(row.data.get(key), dict):
            return row.data[key]
    return None


@router.get("/{pid}/artifacts")
def artifacts(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    _get_project(pid, db, user)
    feedback = db.scalars(
        select(HumanFeedback)
        .where(HumanFeedback.project_id == pid)
        .order_by(HumanFeedback.id.desc())
        .limit(10)
    ).all()
    return {
        "prd": _artifact(db, pid, "pm", "prd"),
        "architecture": _artifact(db, pid, "architect", "architecture"),
        "feedback": [
            {"message": row.message, "agent": row.agent_key, "created_at": iso(row.created_at)}
            for row in feedback
        ],
    }


@router.get("/{pid}/report")
def report(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    path = Path(project.workspace) / "docs" / "REPORT.md"
    if not path.exists():
        raise HTTPException(404, "The final report is not available yet")
    return {"markdown": path.read_text(encoding="utf-8", errors="ignore")}


@router.get("/{pid}/download")
def download(pid: int, db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project = _get_project(pid, db, user)
    workspace = Workspace(project.workspace)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for rel in workspace.list_files():
            if rel.startswith("uploads/"):
                continue
            archive.write(workspace.root / rel, rel)
    return Response(
        buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=project_{pid}.zip"},
    )


@router.post("/{pid}/attachments")
async def upload_attachments(
    pid: int,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = _get_project(pid, db, user)
    if project.status in ACTIVE:
        raise HTTPException(409, "Attachments must be added before the workflow starts")
    if len(files) > 5:
        raise HTTPException(422, "At most 5 attachments are allowed")
    workspace = Workspace(project.workspace)
    requirement = db.scalar(select(Requirement).where(Requirement.project_id == pid))
    if not requirement:
        requirement = Requirement(project_id=pid, original_text=project.requirements, attachments=[])
        db.add(requirement)
    attachments = list(requirement.attachments or [])
    stored = []
    for upload in files:
        name = Path(upload.filename or "upload.txt").name
        if Path(name).suffix.lower() not in UPLOAD_EXTENSIONS:
            raise HTTPException(422, f"Unsupported attachment type: {name}. Use text-based files.")
        safe = _UPLOAD_NAME.sub("_", name)[:120]
        raw = await upload.read()
        if len(raw) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"{name} exceeds {settings.max_upload_mb} MB")
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(422, f"{name} must be UTF-8 text") from exc
        rel = f"uploads/{int(datetime.utcnow().timestamp())}_{safe}"
        workspace.write(rel, text, "system")
        record_file(pid, rel, "system", len(raw))
        attachments.append({"name": name, "path": rel, "size": len(raw)})
        stored.append({"name": name, "path": rel, "size": len(raw)})
    requirement.attachments = attachments
    db.add(requirement)
    db.commit()
    emit(pid, "system", "info", f"{len(stored)} attachment(s) uploaded", {"attachments": stored})
    return {"attachments": attachments}
