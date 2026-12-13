"""LangGraph orchestration: shared state, parallel development, review, testing,
bug-fix routing, checkpoints and a human approval interrupt."""
from __future__ import annotations

import datetime as dt
from typing import TypedDict

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from sqlalchemy import select

from .. import agents
from ..config import settings
from ..database import session_scope
from ..models import AgentExecution, WorkflowExecution
from ..services.control import WorkflowCancelled, gate
from ..services.events import emit

PROGRESS = {
    "pm": 8,
    "architect": 22,
    "planner": 30,
    "frontend": 52,
    "backend": 52,
    "reviewer": 68,
    "approval": 74,
    "tester": 86,
    "bug_analysis": 60,
    "finalize": 100,
    "escalate": 100,
}


class State(TypedDict, total=False):
    project_id: int
    project_name: str
    requirements: str
    tech_preferences: dict
    workspace: str
    simulated: bool
    iteration: int
    prd: dict
    architecture: dict
    tasks: list
    frontend_files: list
    backend_files: list
    review: dict
    tests_written: bool
    approved: bool
    test_result: dict
    bug_report: dict
    repair_attempts: int
    feedback: list
    final_status: str


# Each developer writes a distinct state key, so no Annotated reducer is needed.


def _summary(name: str, result: dict) -> dict:
    if not isinstance(result, dict):
        return {}
    if name == "pm" and "prd" in result:
        prd = result["prd"]
        return {
            "overview": prd.get("overview", ""),
            "stories": len(prd.get("user_stories", [])),
            "acceptance_criteria": len(prd.get("acceptance_criteria", [])),
        }
    if name == "architect" and "architecture" in result:
        arch = result["architecture"]
        return {"stack": list(arch.get("stack", {}).values()), "endpoints": arch.get("api_endpoints", [])}
    if name == "reviewer" and "review" in result:
        return {
            "approved": result["review"].get("approved"),
            "findings": len(result["review"].get("findings", [])),
            "summary": result["review"].get("summary", ""),
        }
    if name == "tester" and "test_result" in result:
        res = result["test_result"]
        return {
            "passed": res.get("passed"),
            "failed": res.get("failed"),
            "errors": res.get("errors"),
            "coverage": res.get("coverage"),
            "isolated": res.get("isolated"),
        }
    if name == "bug_analysis":
        return result.get("bug_report") or {}
    if name == "finalize":
        return {"report": "docs/REPORT.md"}
    if name == "escalate":
        return {"status": "needs_human"}
    if name == "planner":
        return {"tasks": len(result.get("tasks", []))}
    return {key: value for key, value in result.items() if key.endswith("_files")}


def wrap(name: str, fn):
    """Execute one node with gating, audit records, status events and timing."""

    def run(state):
        project_id = state["project_id"]
        gate(project_id)
        started = dt.datetime.now(dt.timezone.utc)
        with session_scope() as session:
            execution = AgentExecution(
                project_id=project_id,
                agent_key=name,
                status="working",
                task=name.replace("_", " ").title(),
                progress=PROGRESS.get(name, 0),
            )
            session.add(execution)
            session.flush()
            execution_id = execution.id
            workflow = session.scalar(
                select(WorkflowExecution)
                .where(WorkflowExecution.project_id == project_id)
                .order_by(WorkflowExecution.id.desc())
            )
            if workflow:
                workflow.current_node = name
                session.add(workflow)
        emit(project_id, name, "working", f"{name} started", {"progress": PROGRESS.get(name, 0)})
        try:
            result = fn(state)
        except WorkflowCancelled:
            _finish(execution_id, "cancelled", started, {"message": "cancelled by user"})
            emit(project_id, name, "cancelled", "Cancelled by user")
            raise
        except Exception as exc:  # noqa: BLE001 - node failures become auditable events
            _finish(execution_id, "failed", started, {}, f"{type(exc).__name__}: {exc}")
            emit(project_id, name, "failed", f"{type(exc).__name__}: {exc}")
            raise
        summary = _summary(name, result)
        _finish(execution_id, "completed", started, summary)
        emit(project_id, name, "completed", f"{name} finished", summary)
        return result

    run.__name__ = f"node_{name}"
    return run


def _finish(
    execution_id: int,
    status: str,
    started: dt.datetime,
    output: dict | None = None,
    error: str | None = None,
) -> None:
    finished = dt.datetime.now(dt.timezone.utc)
    with session_scope() as session:
        execution = session.get(AgentExecution, execution_id)
        if not execution:
            return
        execution.status = status
        execution.finished_at = finished.replace(tzinfo=None)
        execution.duration_ms = int((finished - started).total_seconds() * 1000)
        execution.output = output or {}
        execution.error = (error or "")[:4000] or None
        session.add(execution)


def after_tests(state) -> str:
    result = state.get("test_result") or {}
    review = state.get("review") or {}
    if result.get("ok") and review.get("approved"):
        return "finalize"
    if state.get("repair_attempts", 0) >= settings.max_repairs:
        return "escalate"
    return "bug_analysis"


def after_bugs(state) -> str:
    bug = state.get("bug_report") or {}
    return bug.get("owner", "backend")


def build(require_approval: bool | None = None):
    approval_required = settings.require_approval if require_approval is None else require_approval

    def approval_node(state):
        if not approval_required:
            return {"approved": True}
        return agents.approval_gate(state)

    graph = StateGraph(State)
    nodes = [
        ("pm", agents.product_manager),
        ("architect", agents.architect),
        ("planner", agents.planner),
        ("frontend", agents.developer("frontend")),
        ("backend", agents.developer("backend")),
        ("reviewer", agents.reviewer),
        ("approval", approval_node),
        ("tester", agents.tester),
        ("bug_analysis", agents.bug_analysis),
        ("finalize", agents.finalize),
        ("escalate", agents.escalate),
    ]
    for name, fn in nodes:
        graph.add_node(name, wrap(name, fn))

    graph.add_edge(START, "pm")
    graph.add_edge("pm", "architect")
    graph.add_edge("architect", "planner")
    graph.add_edge("planner", "frontend")  # parallel fan-out
    graph.add_edge("planner", "backend")
    graph.add_edge("frontend", "reviewer")  # reviewer waits for both branches
    graph.add_edge("backend", "reviewer")
    graph.add_edge("reviewer", "approval")  # human-in-the-loop gate
    graph.add_edge("approval", "tester")
    graph.add_conditional_edges("tester", after_tests, ["finalize", "escalate", "bug_analysis"])
    graph.add_conditional_edges("bug_analysis", after_bugs, ["frontend", "backend"])
    graph.add_edge("finalize", END)
    graph.add_edge("escalate", END)

    return graph.compile(checkpointer=MemorySaver())


graph = build()
