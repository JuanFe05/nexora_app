"""Authenticated resumable SSE (fetch with Authorization, not EventSource)."""
import asyncio
import json
import logging
import time
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from nexora.identity_access.presentation.http.v1.dependencies.auth import PrincipalDep, SessionDep

events_router = APIRouter(prefix="/events", tags=["eventos"])


def frame(row):
    return f"id: {row['id']}\nevent: {row['tipo']}\ndata: {json.dumps(row['datos'])}\n\n"


REPLAY_CAP = 5000


async def collect_replay(broker, session, sub, cursor):
    """Authorized events after `cursor`, bounded per connection to REPLAY_CAP."""
    replay = []
    replay_cursor = cursor
    while replay_cursor is not None and len(replay) < REPLAY_CAP:
        batch = [row for row in await broker.replay(session, sub, replay_cursor)
                 if row["id"] > replay_cursor]
        if not batch:
            break
        for row in batch:
            replay.append(row)
            replay_cursor = row["id"]
            if len(replay) == REPLAY_CAP:
                break
    return replay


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
        replay = await collect_replay(broker, session, sub, cursor)
        cap = REPLAY_CAP
        return StreamingResponse(
            stream_frames(request, broker, sub, replay, boundary if cursor is None else cursor,
                          replay_capped=len(replay) == cap),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except BaseException:
        broker.unsubscribe(sub)
        raise


# --- WebSocket transport -------------------------------------------------------------------
# Same outbox/broker as the SSE stream: events exist only after the PostgreSQL commit, are
# authorized per row (current permission/assignment) and replayed from the client's cursor.
# The browser cannot set an Authorization header on a WebSocket, so the access token travels
# in the first frame (never in the URL, which proxies log) and is re-validated periodically.
WS_AUTH_TIMEOUT = 10
WS_REVALIDATE_SECONDS = 30
WS_PING_SECONDS = 15
WS_UNAUTHORIZED = 4401
WS_FORBIDDEN = 4403
WS_RESYNC = 4000  # client must resync from the database, then reconnect
logger = logging.getLogger("nexora.realtime.ws")


def _ws_event(row):
    return {"id": row["id"], "type": row["tipo"], "data": row["datos"]}


async def _ws_authenticate(websocket, token):
    from nexora.identity_access.presentation.http.v1.dependencies.auth import (
        get_authenticate_use_case,
    )

    container = websocket.app.state.container
    async for session in container.database.session():
        principal = await get_authenticate_use_case(container, session).execute(token)
        if principal.user.password_change_required:
            raise PermissionError
        return principal
    raise PermissionError


@events_router.websocket("/ws")
async def events_ws(websocket: WebSocket):
    origin = websocket.headers.get("origin")
    allowed = websocket.app.state.container.settings.allowed_origins
    if origin is not None and origin not in allowed:
        await websocket.close(code=WS_FORBIDDEN)
        return
    await websocket.accept()
    broker = websocket.app.state.realtime_broker
    sub = None
    try:
        try:
            first = await asyncio.wait_for(websocket.receive_json(), WS_AUTH_TIMEOUT)
            token = first["token"]
            cursor = first.get("after")
            if first.get("type") != "auth" or not isinstance(token, str) or (
                cursor is not None and (not isinstance(cursor, int) or cursor < 0)
            ):
                raise ValueError
            principal = await _ws_authenticate(websocket, token)
        except (TimeoutError, WebSocketDisconnect):
            await websocket.close(code=WS_UNAUTHORIZED)
            return
        except Exception:  # noqa: BLE001 - any failure means "not authenticated"
            await websocket.close(code=WS_UNAUTHORIZED)
            return
        from nexora.billing.presentation.http.v1.returns_router import _has_auxiliar_views

        auxiliary = _has_auxiliar_views(principal)
        sub = broker.subscribe(principal.user.id, auxiliary)
        await broker.poll_once()
        boundary = broker.last_id
        replay = []
        async for session in websocket.app.state.container.database.session():
            replay = await collect_replay(broker, session, sub, cursor)
        capped = len(replay) == REPLAY_CAP
        cursor = boundary if cursor is None else cursor
        await websocket.send_json({"type": "ready"})
        for row in replay:
            if row["id"] > cursor and await broker.authorized(sub, row):
                await websocket.send_json(_ws_event(row))
            cursor = max(cursor, row["id"])
        if capped:
            await websocket.close(code=WS_RESYNC)
            return
        await _ws_pump(websocket, broker, sub, token, cursor)
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        logger.exception("realtime websocket failed")
    finally:
        if sub is not None:
            broker.unsubscribe(sub)


async def _ws_pump(websocket, broker, sub, token, cursor):
    inbox: asyncio.Queue = asyncio.Queue()

    async def reader():
        try:
            while True:
                await inbox.put(await websocket.receive_json())
        except Exception:  # noqa: BLE001 - disconnect or malformed frame ends the connection
            await inbox.put(None)

    reader_task = asyncio.create_task(reader())
    last_check = time.monotonic()
    try:
        while not sub.dropped:
            get_event = asyncio.ensure_future(sub.queue.get())
            get_msg = asyncio.ensure_future(inbox.get())
            done, pending = await asyncio.wait(
                {get_event, get_msg}, timeout=WS_PING_SECONDS,
                return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            if get_msg in done:
                message = get_msg.result()
                if message is None:
                    return
                if message.get("type") == "auth" and isinstance(message.get("token"), str):
                    token = message["token"]  # in-band token refresh, validated below
                    last_check = 0.0
            if get_event in done:
                row = get_event.result()
                if row["id"] > cursor:
                    if await broker.authorized(sub, row):
                        await websocket.send_json(_ws_event(row))
                    cursor = row["id"]
            elif get_msg not in done:
                await websocket.send_json({"type": "ping"})
            if time.monotonic() - last_check >= WS_REVALIDATE_SECONDS:
                try:
                    principal = await _ws_authenticate(websocket, token)
                except Exception:  # noqa: BLE001 - expired token or revoked session
                    await websocket.close(code=WS_UNAUTHORIZED)
                    return
                if str(principal.user.id) != sub.user_id:
                    await websocket.close(code=WS_UNAUTHORIZED)
                    return
                from nexora.billing.presentation.http.v1.returns_router import _has_auxiliar_views

                sub.auxiliary = _has_auxiliar_views(principal)
                last_check = time.monotonic()
        if sub.dropped:
            await websocket.close(code=WS_RESYNC)  # queue overflow: resync from the database
    finally:
        reader_task.cancel()
