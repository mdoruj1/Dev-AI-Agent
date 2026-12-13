"""Seed reference data: the six agents and an optional demo account."""
from __future__ import annotations

from sqlalchemy import select

from ..config import settings
from ..database import session_scope
from ..models import Agent, User
from ..security import find_user, hash_password

AGENTS = [
    {
        "key": "pm",
        "name": "Product Manager",
        "role": "Requirements, PRD and backlog",
        "description": "Turns natural-language requirements into a PRD, user stories, acceptance criteria and a prioritised backlog.",
    },
    {
        "key": "architect",
        "name": "System Architect",
        "role": "Architecture and API contracts",
        "description": "Chooses the stack, designs the architecture, API endpoints, database schema and folder structure.",
    },
    {
        "key": "frontend",
        "name": "Frontend Developer",
        "role": "React / TypeScript implementation",
        "description": "Implements the user interface against the agreed API contract with loading, error and success states.",
    },
    {
        "key": "backend",
        "name": "Backend Developer",
        "role": "FastAPI / database implementation",
        "description": "Implements the API, validation, persistence and business logic, including fixes for assigned bugs.",
    },
    {
        "key": "reviewer",
        "name": "Code Reviewer",
        "role": "Quality, security and architecture review",
        "description": "Reviews every generated file, runs static checks and can block the delivery on high-severity findings.",
    },
    {
        "key": "tester",
        "name": "Testing Engineer",
        "role": "Test design and execution",
        "description": "Writes pytest coverage for acceptance criteria, executes it in the sandbox and reports reproducible failures.",
    },
]


def seed() -> None:
    with session_scope() as session:
        existing = {a.key for a in session.scalars(select(Agent))}
        for spec in AGENTS:
            if spec["key"] not in existing:
                session.add(Agent(**spec))
        if settings.seed_demo and not find_user(session, settings.demo_email):
            try:
                pw_hash = hash_password(settings.demo_password)
            except ValueError:  # pragma: no cover - defensive
                pw_hash = hash_password("demo1234")
            session.add(
                User(
                    email=settings.demo_email.lower(),
                    name="Demo Engineer",
                    password_hash=pw_hash,
                )
            )
