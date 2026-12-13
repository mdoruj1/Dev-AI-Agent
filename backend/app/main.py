"""DevTeam AI — autonomous multi-agent software engineering platform."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import init_db
from .routes import auth, projects, stream, system

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="DevTeam AI",
    version="1.0.0",
    description=(
        "Autonomous multi-agent software engineering team: Product Manager, System Architect, "
        "Frontend Developer, Backend Developer, Code Reviewer and Testing Engineer, orchestrated "
        "by LangGraph."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(stream.router)
app.include_router(system.router)


@app.get("/", include_in_schema=False)
def root():
    return {
        "name": "DevTeam AI",
        "version": "1.0.0",
        "provider": settings.provider,
        "simulated": settings.simulated,
        "docs": "/docs",
        "health": "/api/health",
    }
