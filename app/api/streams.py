"""Authenticated SSE. Use independent short-lived sessions for long connections."""
import asyncio
import json
import logging

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent.graph import run_genie
from app.api.auth import get_current_user
from app.api.schemas import ChatRequest
from app.db.models import Order, User
from app.db.session import _session_factory, get_db

router = APIRouter()
HEADERS = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}


def event(kind, data):
    return "data: " + json.dumps({"kind": kind, "data": data}) + "\n\n"


@router.post("/chat/stream")
async def chat(body: ChatRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    uid = user.id
    db.close()
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    def run():
        with _session_factory()() as session:
            try:
                result = run_genie(db=session, user=session.get(User, uid), **body.model_dump(),
                    on_tool=lambda tool: loop.call_soon_threadsafe(queue.put_nowait, ("tool", tool)))
                loop.call_soon_threadsafe(queue.put_nowait, ("result", result))
            except Exception:
                logging.getLogger(__name__).exception("Genie stream failed")
                loop.call_soon_threadsafe(queue.put_nowait, ("error", "Check your cart and orders before retrying."))

    async def generate():
        task = asyncio.create_task(asyncio.to_thread(run))
        yield event("status", "Checking your request")
        while True:
            kind, data = await queue.get()
            if kind == "result":
                # The graph generates a complete deterministic reply after its tool checks.
                for i in range(0, len(data["reply"]), 24):
                    yield event("text", data["reply"][i:i+24])
                    await asyncio.sleep(0.025)
            yield event(kind, data)
            if kind in ("result", "error"):
                break
        await task

    return StreamingResponse(generate(), media_type="text/event-stream", headers=HEADERS)


@router.get("/orders/stream/live")
async def order_stream(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    uid = user.id
    db.close()

    def snapshot():
        with _session_factory()() as session:
            rows = session.execute(select(Order.id, Order.status).where(Order.user_id == uid)
                                   .order_by(Order.created_at.desc()).limit(20))
            return {str(oid): status for oid, status in rows}

    async def generate():
        previous = None
        for tick in range(60):
            current = await asyncio.to_thread(snapshot)
            if current != previous:
                yield event("orders", current)
                previous = current
            elif tick % 5 == 0:
                yield ": keepalive\n\n"
            await asyncio.sleep(3)

    return StreamingResponse(generate(), media_type="text/event-stream", headers=HEADERS)
