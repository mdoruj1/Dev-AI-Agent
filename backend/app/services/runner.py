"""Workflow runner: background threads, approval interrupts, pause/resume/cancel."""
from __future__ import annotations

import logging
import threading

from sqlalchemy import select

from ..config import settings
from ..database import session_scope
from ..graph import graph
from ..models import ApprovalRequest, HumanFeedback, Project, Requirement, WorkflowExecution, utcnow
from ..services.control import WorkflowCancelled, control_for, reset_control
from ..services.events import emit, set_status
from ..services.llm import llm
from ..tools.workspace import Workspace

log = logging.getLogger("devteam.runner")


def thread_id_for(project: Project) -> str:
    return f"project-{project.id}-run-{project.run_no}"


def _config(thread_id: str) -> dict:
    return {"configurable": {"thread_id": thread_id}, "recursion_limit": 120}


def _latest_run(project_id: int) -> WorkflowExecution | None:
    with session_scope() as session:
        return session.scalar(
            select(WorkflowExecution)
            .where(WorkflowExecution.project_id == project_id)
            .order_by(WorkflowExecution.id.desc())
        )


def _update_run(thread_id: str, **fields) -> None:
    with session_scope() as session:
        run = session.scalar(select(WorkflowExecution).where(WorkflowExecution.thread_id == thread_id))
        if not run:
            return
        for key, value in fields.items():
            setattr(run, key, value)
        session.add(run)


def _drive(project_id: int, inp: dict | None, thread_id: str) -> None:
    control = control_for(project_id)
    try:
        if inp is not None:
            set_status(project_id, "running")
        for _ in graph.stream(inp, _config(thread_id), stream_mode="updates"):
            pass
        snapshot = graph.get_state(_config(thread_id))
        if snapshot.next:
            # No LangGraph interrupts are configured; a pending next node means
            # the graph stopped unexpectedly.
            message = f"Workflow stopped before node(s): {', '.join(snapshot.next)}"
            set_status(project_id, "failed", error=message)
            emit(project_id, "system", "failed", message)
            _update_run(thread_id, status="failed", finished_at=utcnow())
        else:
            final = (snapshot.values or {}).get("final_status") or "failed"
            if final == "completed":
                set_status(project_id, "completed")
            elif final == "needs_human":
                set_status(project_id, "needs_human")
            else:
                set_status(project_id, "failed", error="Workflow ended without a final status")
                final = "failed"
            emit(project_id, "system", final, f"Workflow finished with status: {final}")
            _update_run(thread_id, status=final, finished_at=utcnow(), current_node="")
    except Exception as exc:  # noqa: BLE001
        if isinstance(exc, WorkflowCancelled):
            set_status(project_id, "cancelled")
            emit(project_id, "system", "cancelled", "Workflow cancelled by user")
            _update_run(thread_id, status="cancelled", finished_at=utcnow())
        else:
            log.exception("Workflow failed for project %s", project_id)
            message = f"{type(exc).__name__}: {exc}"
            set_status(project_id, "failed", error=message[:4000])
            emit(project_id, "system", "failed", message)
            _update_run(thread_id, status="failed", finished_at=utcnow(), error=message[:4000])
    finally:
        control.thread = None


def start(project_id: int, sync: bool = False, force: bool = False) -> str:
    with session_scope() as session:
        project = session.get(Project, project_id)
        if not project:
            raise ValueError("project not found")
        if project.status in ("running", "paused", "waiting_for_approval"):
            raise ValueError("project is already active")
        if project.status == "completed" and not force:
            raise ValueError("project already completed; use rerun")
        project.run_no += 1
        project.iteration = project.run_no
        project.status = "running"
        project.error = None
        project.simulated = llm.simulated
        if not project.workspace:
            project.workspace = str(settings.workspaces / f"project_{project_id}")
        workspace = Workspace(project.workspace)
        requirement = session.scalar(
            select(Requirement).where(Requirement.project_id == project_id)
        )
        if not requirement:
            requirement = Requirement(
                project_id=project_id, original_text=project.requirements, attachments=[]
            )
            session.add(requirement)
            session.flush()
        attachments = requirement.attachments or []
        requirements_text = project.requirements
        if attachments:
            blocks = ["\n\n## Attached documents"]
            for attachment in attachments[:5]:
                try:
                    content = workspace.read(attachment.get("path", ""))[:20_000]
                except Exception:  # noqa: BLE001 - missing upload should not block the run
                    continue
                blocks.append(f"\n### {attachment.get('name', 'attachment')}\n{content}")
            requirements_text += "\n".join(blocks)
        previous_feedback = session.scalars(
            select(HumanFeedback)
            .where(HumanFeedback.project_id == project_id)
            .order_by(HumanFeedback.id.desc())
            .limit(10)
        ).all()
        feedback = [
            f"[{row.agent_key}] {row.message}" for row in reversed(previous_feedback)
        ]
        thread_id = thread_id_for(project)
        session.add(
            WorkflowExecution(
                project_id=project_id,
                status="running",
                current_node="",
                iteration=project.iteration,
                thread_id=thread_id,
            )
        )
        state = {
            "project_id": project_id,
            "project_name": project.name,
            "requirements": requirements_text,
            "tech_preferences": project.tech_preferences or {},
            "workspace": str(workspace.root),
            "simulated": llm.simulated,
            "iteration": project.iteration,
            "feedback": feedback,
            "repair_attempts": 0,
        }
        session.add(project)

    if llm.simulated:
        emit(
            project_id,
            "system",
            "warning",
            "DEVELOPMENT MODE: no AI API key configured. Agent outputs are SIMULATED "
            "deterministic templates, not AI. Git, tests and sandbox execution are real.",
        )
    emit(project_id, "system", "running", f"Workflow run #{state['iteration']} started")

    control = reset_control(project_id)
    thread = threading.Thread(target=_drive, args=(project_id, state, thread_id), daemon=True)
    control.thread = thread
    thread.start()
    if sync:
        thread.join()
    return thread_id


def apply_feedback(project_id: int, message: str, agent: str = "all") -> None:
    with session_scope() as session:
        session.add(HumanFeedback(project_id=project_id, agent_key=agent, message=message))
    run = _latest_run(project_id)
    if run:
        try:
            config = _config(run.thread_id)
            snapshot = graph.get_state(config)
            if snapshot and snapshot.values:
                feedback = list(snapshot.values.get("feedback") or [])
                line = f"[{agent}] {message}"
                if line not in feedback:
                    feedback.append(line)
                graph.update_state(config, {"feedback": feedback})
        except Exception:  # noqa: BLE001 - feedback is still persisted for the next run
            log.warning("Could not inject feedback into graph state", exc_info=True)
    emit(project_id, "system", "feedback", f"Human feedback recorded: {message[:200]}", {"agent": agent})


def approve(project_id: int, approve: bool, feedback: str = "", resolved_by: str = "human") -> None:
    with session_scope() as session:
        request = session.scalar(
            select(ApprovalRequest)
            .where(ApprovalRequest.project_id == project_id, ApprovalRequest.status == "pending")
            .order_by(ApprovalRequest.id.desc())
        )
        if not request:
            raise ValueError("nothing awaiting approval")
        if request.kind != "execute_generated_code":
            raise ValueError("the pending request is not an execution approval")
        request.status = "approved" if approve else "rejected"
        request.resolved_at = utcnow()
        request.resolved_by = resolved_by
        session.add(request)
        if feedback:
            session.add(
                HumanFeedback(project_id=project_id, agent_key="all", message=feedback)
            )

    control = control_for(project_id)
    if not approve:
        emit(project_id, "system", "rejected", f"Execution rejected: {feedback[:300]}")
        if control.thread and control.thread.is_alive():
            control.reject()
        else:
            control.cancel()
            set_status(project_id, "cancelled")
        return

    emit(project_id, "system", "approved", "Execution approved by human")
    if control.thread and control.thread.is_alive():
        # The approval node is blocked on this run; release it.
        control.approve()
        return

    # Server restarted while waiting for approval: continue from the checkpoint.
    run = _latest_run(project_id)
    if not run:
        raise ValueError("workflow run not found")
    if feedback:
        apply_feedback(project_id, feedback, "all")
    try:
        config = _config(run.thread_id)
        snapshot = graph.get_state(config)
        if snapshot and snapshot.values:
            graph.update_state(config, {"approved": True})
    except Exception:  # noqa: BLE001
        log.warning("Could not mark checkpoint as approved", exc_info=True)
    control = reset_control(project_id)
    thread = threading.Thread(target=_drive, args=(project_id, None, run.thread_id), daemon=True)
    control.thread = thread
    set_status(project_id, "running")
    thread.start()


def pause(project_id: int) -> None:
    with session_scope() as session:
        project = session.get(Project, project_id)
        if not project or project.status != "running":
            raise ValueError("only a running workflow can be paused")
        project.status = "paused"
        session.add(project)
    control_for(project_id).pause()
    emit(project_id, "system", "paused", "Pause requested; it takes effect at the next workflow step")


def resume(project_id: int) -> None:
    with session_scope() as session:
        project = session.get(Project, project_id)
        if not project or project.status != "paused":
            raise ValueError("workflow is not paused")
        project.status = "running"
        session.add(project)
    control = control_for(project_id)
    if control.thread and control.thread.is_alive():
        control.resume()
        emit(project_id, "system", "resumed", "Workflow resumed")
        return
    # Server restarted: continue from the last LangGraph checkpoint.
    run = _latest_run(project_id)
    if not run:
        raise ValueError("no checkpoint available; rerun the project")
    control.resume()
    thread = threading.Thread(target=_drive, args=(project_id, None, run.thread_id), daemon=True)
    control.thread = thread
    thread.start()
    emit(project_id, "system", "resumed", "Workflow resumed from checkpoint")


def cancel(project_id: int) -> None:
    control = control_for(project_id)
    control.cancel()
    with session_scope() as session:
        project = session.get(Project, project_id)
        if project:
            project.status = "cancelled"
            session.add(project)
        approvals = session.scalars(
            select(ApprovalRequest).where(
                ApprovalRequest.project_id == project_id, ApprovalRequest.status == "pending"
            )
        )
        for request in approvals:
            request.status = "cancelled"
            request.resolved_at = utcnow()
            request.resolved_by = "human"
            session.add(request)
    emit(project_id, "system", "cancelling", "Cancellation requested")
