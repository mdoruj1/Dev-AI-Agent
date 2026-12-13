"""System configuration, health and dashboard statistics."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..graph import PROGRESS
from ..models import AgentExecution, ExecutionLog, Project, TestResult, WorkflowExecution
from ..security import current_user_optional
from ..services.events import iso, serialize_event
from ..services.llm import llm

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/config")
def config():
    return {
        "provider": settings.provider,
        "model": settings.model or ("template" if settings.simulated else "provider default"),
        "simulated": settings.simulated,
        "docker": settings.docker,
        "isolated": settings.isolated,
        "isolation": "docker" if settings.docker else ("container" if settings.is_docker else "host"),
        "require_approval": settings.require_approval,
        "auth_required": settings.auth_required,
        "max_repairs": settings.max_repairs,
        "demo_seeded": settings.seed_demo,
        "version": "1.0.0",
    }


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "database": "ok",
        "workspaces": str(settings.workspaces),
        "provider": settings.provider,
        "simulated": settings.simulated,
    }


@router.get("/stats")
def stats(db: Session = Depends(get_db), user=Depends(current_user_optional)):
    project_query = select(Project)
    if user is not None:
        project_query = project_query.where(Project.user_id == user.id)
    projects = db.scalars(project_query.order_by(Project.created_at.desc())).all()
    ids = [p.id for p in projects]

    def count_status(*statuses: str) -> int:
        return sum(1 for p in projects if p.status in statuses)

    executions = (
        db.scalar(
            select(func.count(AgentExecution.id)).where(AgentExecution.project_id.in_(ids))
        )
        or 0
        if ids
        else 0
    )
    tests_passed = 0
    tests_failed = 0
    coverage_samples: list[float] = []
    for pid in ids:
        latest = db.scalar(
            select(TestResult).where(TestResult.project_id == pid).order_by(TestResult.id.desc())
        )
        if latest:
            tests_passed += latest.passed
            tests_failed += latest.failed + latest.errors
            if latest.coverage is not None:
                coverage_samples.append(latest.coverage)

    completed = count_status("completed")
    failed = count_status("failed", "needs_human")
    finished = completed + failed
    success_rate = round(completed / finished * 100, 1) if finished else 0.0

    recent_query = select(ExecutionLog).order_by(ExecutionLog.id.desc()).limit(20)
    if ids:
        recent_query = recent_query.where(ExecutionLog.project_id.in_(ids))
    recent = list(reversed(db.scalars(recent_query).all()))
    names = {p.id: p.name for p in projects}

    def project_progress(project: Project) -> int:
        if project.status in ("completed", "failed", "needs_human", "cancelled"):
            return 100
        if project.status == "waiting_for_approval":
            return PROGRESS["approval"]
        run = db.scalar(
            select(WorkflowExecution)
            .where(WorkflowExecution.project_id == project.id)
            .order_by(WorkflowExecution.id.desc())
        )
        if run and run.current_node:
            return PROGRESS.get(run.current_node, 5)
        return 0

    return {
        "totals": {
            "projects": len(projects),
            "active": count_status("running", "paused", "waiting_for_approval"),
            "completed": completed,
            "failed": failed,
            "cancelled": count_status("cancelled"),
            "agent_executions": executions,
            "tests_passed": tests_passed,
            "tests_failed": tests_failed,
            "success_rate": success_rate,
            "avg_coverage": round(sum(coverage_samples) / len(coverage_samples), 1)
            if coverage_samples
            else None,
        },
        "recent_projects": [
            {
                "id": p.id,
                "name": p.name,
                "status": p.status,
                "simulated": p.simulated,
                "progress": project_progress(p),
                "created_at": iso(p.created_at),
            }
            for p in projects[:6]
        ],
        "recent_events": [
            {**serialize_event(event), "project_name": names.get(event.project_id, "")}
            for event in recent
        ],
        "provider": llm.describe(),
    }
