"""Per-project execution control (pause / resume / cancel) shared by the runner,
graph node wrapper and sandbox process."""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field


class WorkflowCancelled(Exception):
    pass


@dataclass
class Control:
    resume_event: threading.Event = field(default_factory=threading.Event)
    cancelled: threading.Event = field(default_factory=threading.Event)
    approval_event: threading.Event = field(default_factory=threading.Event)
    approval_rejected: bool = False
    paused: bool = False
    thread: threading.Thread | None = None

    def __post_init__(self) -> None:
        self.resume_event.set()
        self.approval_event.set()

    def pause(self) -> None:
        self.paused = True
        self.resume_event.clear()

    def resume(self) -> None:
        self.paused = False
        self.resume_event.set()

    def request_approval(self) -> None:
        self.approval_rejected = False
        self.approval_event.clear()

    def approve(self) -> None:
        self.approval_rejected = False
        self.approval_event.set()

    def reject(self) -> None:
        self.approval_rejected = True
        self.approval_event.set()

    def cancel(self) -> None:
        self.cancelled.set()
        self.resume_event.set()  # unblock any waiting gate
        self.approval_event.set()

    @property
    def is_cancelled(self) -> bool:
        return self.cancelled.is_set()


_CONTROLS: dict[int, Control] = {}
_LOCK = threading.Lock()


def control_for(project_id: int) -> Control:
    with _LOCK:
        if project_id not in _CONTROLS:
            _CONTROLS[project_id] = Control()
        return _CONTROLS[project_id]


def reset_control(project_id: int) -> Control:
    """Start a fresh run with a non-cancelled control gate."""
    with _LOCK:
        _CONTROLS[project_id] = Control()
        return _CONTROLS[project_id]


def gate(project_id: int) -> None:
    """Block between nodes while paused; raise as soon as cancellation is requested."""
    control = control_for(project_id)
    if control.is_cancelled:
        raise WorkflowCancelled()
    while not control.resume_event.wait(timeout=0.4):
        if control.is_cancelled:
            raise WorkflowCancelled()
    if control.is_cancelled:
        raise WorkflowCancelled()


def cancel_check(project_id: int):
    """Callable handed to the sandbox so long test runs can be terminated."""
    control = control_for(project_id)
    return lambda: control.is_cancelled


def wait_for_idle(project_id: int, timeout: float = 10.0) -> None:
    control = control_for(project_id)
    deadline = time.monotonic() + timeout
    while control.thread and control.thread.is_alive() and time.monotonic() < deadline:
        control.thread.join(timeout=0.2)
