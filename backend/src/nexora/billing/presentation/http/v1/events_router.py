"""Authenticated resumable SSE (fetch with Authorization, not EventSource)."""
import asyncio
import json
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from nexora.identity_access.presentation.http.v1.dependencies.auth import PrincipalDep, SessionDep

events_router = APIRouter(prefix="/events", tags=["eventos"])


def frame(row):
    return f"id: {row['id']}\nevent: {row['tipo']}\ndata: {json.dumps(row['datos'])}\n\n"


async def stream_frames(request, broker, sub, replay, cursor, *, replay_capped=False):
    try:
        yield "event: ready\ndata: {}\n\n"
        for row in replay:
            if row["id"] > cursor:
                if await broker.authorized(sub, row):
                    yield frame(row)
                cursor = row["id"]
        if replay_capped:
            # Reconnect from the last delivered ID rather than jumping over stored events.
            return
        while not sub.dropped and not await request.is_disconnected():
            try:
                row = await asyncio.wait_for(sub.queue.get(), timeout=15)
            except TimeoutError:
                yield ": ping\n\n"
                continue
            if row["id"] > cursor:
                if await broker.authorized(sub, row):
                    yield frame(row)
                cursor = row["id"]
    finally:
        broker.unsubscribe(sub)


@events_router.get("/stream", summary="Eventos en tiempo real del usuario")
async def stream(
    request: Request, principal: PrincipalDep, session: SessionDep,
    after: Annotated[int | None, Query(ge=0)] = None,
    last_event_id: Annotated[str | None, Header()] = None,
):
    try:
        cursor = int(last_event_id) if last_event_id is not None else after
        if cursor is not None and cursor < 0:
            raise ValueError
    except ValueError:
        raise HTTPException(422, "El identificador del evento no es válido.") from None
    broker = request.app.state.realtime_broker
    from nexora.billing.presentation.http.v1.returns_router import _has_auxiliar_views

    sub = broker.subscribe(principal.user.id, _has_auxiliar_views(principal))
    try:
        # Establish the live boundary before querying replay; queued duplicates are discarded.
        await broker.poll_once()
        boundary = broker.last_id
        replay = []
        replay_cursor = cursor
        # Bound each connection to 5000 replayed events. The frontend does not map a
        # server resync frame yet; at the cap reconnect to continue from the last ID.
        cap = 5000
        while replay_cursor is not None and len(replay) < cap:
            batch = await broker.replay(session, sub, replay_cursor)
            batch = [row for row in batch if row["id"] > replay_cursor]
            if not batch:
                break
            for row in batch:
                if row["id"] > replay_cursor:
                    replay.append(row)
                    replay_cursor = row["id"]
                    if len(replay) == cap:
                        break
        return StreamingResponse(
            stream_frames(request, broker, sub, replay, boundary if cursor is None else cursor,
                          replay_capped=len(replay) == cap),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except BaseException:
        broker.unsubscribe(sub)
        raise
