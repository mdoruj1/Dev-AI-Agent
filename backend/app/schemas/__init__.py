"""Pydantic models: validated agent outputs and API request bodies."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

Owner = Literal["frontend", "backend"]
Priority = Literal["must", "should", "could", "wont"]
Severity = Literal["low", "medium", "high"]


# --------------------------------------------------------------------------- #
# Agent structured outputs
# --------------------------------------------------------------------------- #
class Task(BaseModel):
    id: str
    title: str
    owner: Owner
    priority: Priority = "must"
    description: str = ""


class PRD(BaseModel):
    overview: str
    problem_statement: str = ""
    objectives: list[str] = Field(default_factory=list)
    user_stories: list[str] = Field(default_factory=list)
    functional: list[str] = Field(default_factory=list)
    non_functional: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    open_questions: list[str] = Field(default_factory=list)
    backlog: list[Task] = Field(default_factory=list)


class Architecture(BaseModel):
    stack: dict[str, str]
    folder_structure: list[str] = Field(default_factory=list)
    api_endpoints: list[str] = Field(default_factory=list)
    db_schema: str = ""
    security_notes: list[str] = Field(default_factory=list)
    scalability_notes: list[str] = Field(default_factory=list)
    diagram_mermaid: str = ""


class GeneratedFile(BaseModel):
    path: str
    content: str


class CodeOutput(BaseModel):
    summary: str
    files: list[GeneratedFile]


class Finding(BaseModel):
    severity: Severity
    category: Literal["quality", "security", "performance", "architecture"] = "quality"
    file: str = ""
    message: str
    owner: Owner = "backend"


class ReviewReport(BaseModel):
    findings: list[Finding]
    summary: str


class BugReport(BaseModel):
    owner: Owner
    root_cause: str
    fix_instructions: str


# --------------------------------------------------------------------------- #
# API request bodies
# --------------------------------------------------------------------------- #
class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    requirements: str = Field(min_length=10, max_length=50_000)
    tech_preferences: dict[str, str] = Field(default_factory=dict)

    @field_validator("name", "requirements")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    requirements: str | None = Field(default=None, min_length=10, max_length=50_000)
    tech_preferences: dict[str, str] | None = None


class ApprovalIn(BaseModel):
    approve: bool
    feedback: str = Field(default="", max_length=5_000)


class FeedbackIn(BaseModel):
    message: str = Field(min_length=1, max_length=5_000)
    agent: str = Field(default="all", max_length=40)


class RegisterIn(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(min_length=6, max_length=200)
    name: str = Field(default="", max_length=120)


class LoginIn(BaseModel):
    email: str
    password: str


class AuthOut(BaseModel):
    token: str
    user: dict
