"""Execution log + small persistence helpers shared by agents and routes."""
from __future__ import annotations

import datetime as dt

from sqlalchemy import select

from ..database import session_scope
from ..models import ExecutionLog, GeneratedFile, GitCommit, Project, utcnow


def iso(value: dt.datetime | None) -> str | None:
    return value.isoformat() + "Z" if value and value.tzinfo is None else (value.isoformat() if value else None)


def emit(
    project_id: int | None,
    agent: str,
    status: str,
    message: str = "",
    data: dict | None = None,
) -> int:
    with session_scope() as session:
        row = ExecutionLog(
            project_id=project_id, agent=agent, status=status, message=message[:8000], data=data
        )
        session.add(row)
        session.flush()
        return row.id


def serialize_event(event: ExecutionLog) -> dict:
    return {
        "id": event.id,
        "ts": iso(event.ts),
        "project_id": event.project_id,
        "agent": event.agent,
        "status": event.status,
        "message": event.message,
        "data": event.data,
    }


def set_status(project_id: int, status: str, error: str | None = None) -> None:
    with session_scope() as session:
        project = session.get(Project, project_id)
        if not project:
            return
        project.status = status
        if error is not None:
            project.error = error
        if status == "completed":
            project.completed_at = utcnow()
        session.add(project)


def record_file(project_id: int, path: str, role: str, size: int, commit_sha: str | None = None) -> None:
    with session_scope() as session:
        row = session.scalar(
            select(GeneratedFile).where(
                GeneratedFile.project_id == project_id, GeneratedFile.path == path
            )
        )
        if row:
            row.role = role or row.role
            row.size = size
            if commit_sha:
                row.commit_sha = commit_sha
            session.add(row)
        else:
            session.add(
                GeneratedFile(
                    project_id=project_id,
                    path=path,
                    role=role,
                    size=size,
                    commit_sha=commit_sha,
                )
            )


def record_commit(project_id: int, sha: str | None, message: str, author: str, files: list[str]) -> None:
    if not sha:
        return
    with session_scope() as session:
        existing = session.scalar(
            select(GitCommit).where(GitCommit.project_id == project_id, GitCommit.sha == sha)
        )
        if not existing:
            session.add(
                GitCommit(
                    project_id=project_id,
                    sha=sha,
                    message=message,
                    author=author,
                    files=files[:50],
                )
            )


def project_events(project_id: int, after: int = 0, agent: str | None = None, limit: int = 500):
    with session_scope() as session:
        query = (
            select(ExecutionLog)
            .where(ExecutionLog.project_id == project_id, ExecutionLog.id > after)
            .order_by(ExecutionLog.id)
            .limit(limit)
        )
        if agent:
            query = query.where(ExecutionLog.agent == agent)
        return [serialize_event(e) for e in session.scalars(query)]
