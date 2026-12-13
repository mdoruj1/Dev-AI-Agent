"""Server-Sent Events stream for live workflow updates."""
from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Project
from ..security import current_user_optional
from ..services.events import project_events

router = APIRouter(prefix="/api/projects", tags=["events"])


@router.get("/{pid}/events")
async def event_stream(
    pid: int,
    request: Request,
    after: int = Query(default=0, ge=0),
    once: bool = Query(default=False, description="Replay persisted events and close (snapshot mode)."),
    db: Session = Depends(get_db),
    user=Depends(current_user_optional),
):
    project = db.get(Project, pid)
    if not project or (user is not None and project.user_id not in (None, user.id)):
        raise HTTPException(404, "Project not found")

    async def generate():
        last = after
        heartbeat = 0
        yield "retry: 3000\n\n"
        while True:
            if await request.is_disconnected():
                break
            events = await asyncio.to_thread(project_events, pid, last, None, 200)
            for event in events:
                last = max(last, event["id"])
                yield f"id: {event['id']}\ndata: {json.dumps(event, default=str)}\n\n"
            if once:
                break
            heartbeat += 1
            if heartbeat % 15 == 0:
                yield ": keep-alive\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
