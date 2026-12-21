"""WebSocket transport: auth, origin, live delivery after commit, replay and isolation."""

import asyncio
import json
import socket

import pytest
import uvicorn
import websockets

from tests.integration.test_billing_api import committed_billing_requests
from tests.integration.test_billing_returns_api import admin, billing_db, create, people, world
from tests.integration.test_billing_supports_api import nas

__all__ = ["admin", "billing_db", "committed_billing_requests", "nas", "people", "world"]


@pytest.fixture
async def ws_url(app):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(
        app, host="127.0.0.1", port=port, lifespan="off", log_level="warning"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.02)
    yield f"ws://127.0.0.1:{port}/api/v1/events/ws"
    server.should_exit = True
    await task


def token(headers):
    return headers["Authorization"].removeprefix("Bearer ")


async def connect(url, headers, after=None):
    ws = await websockets.connect(url, origin="http://localhost:5173")
    await ws.send(json.dumps({"type": "auth", "token": token(headers), "after": after}))
    assert json.loads(await asyncio.wait_for(ws.recv(), 5)) == {"type": "ready"}
    return ws


async def next_event(ws, kind):
    while True:
        message = json.loads(await asyncio.wait_for(ws.recv(), 10))
        if message.get("type") == kind:
            return message


async def test_rejects_bad_token_and_foreign_origin(ws_url):
    ws = await websockets.connect(ws_url, origin="http://localhost:5173")
    await ws.send(json.dumps({"type": "auth", "token": "nope"}))
    with pytest.raises(websockets.ConnectionClosed) as closed:
        await asyncio.wait_for(ws.recv(), 5)
    assert closed.value.rcvd.code == 4401
    # A foreign origin is refused during the handshake, before any frame is exchanged.
    with pytest.raises(websockets.InvalidStatus) as refused:
        await websockets.connect(ws_url, origin="http://evil.example")
    assert refused.value.response.status_code == 403


async def test_creation_reaches_creator_without_reload_and_replays(
    client, world, ws_url, committed_billing_requests,
):
    ws = await connect(ws_url, world["aux"])
    responsible = await connect(ws_url, world["adv"])
    other = await connect(ws_url, world["other"])
    async with committed_billing_requests(1):
        created = await create(client, world)
    event = await next_event(ws, "return.created")
    assert event["data"]["id_devolucion"] == created
    # The responsible advisor gets it live too, without reloading anything.
    assert (await next_event(responsible, "return.created"))["data"]["id_devolucion"] == created
    # A user without access to the return receives nothing, only heartbeats.
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(next_event(other, "return.created"), 1)
    # Reconnect from the cursor replays nothing already delivered (no duplicates).
    last = event["id"]
    while True:  # approval publishes more events; drain to the last delivered ID
        try:
            last = (await asyncio.wait_for(next_event(ws, "return.created"), 1))["id"]
        except TimeoutError:
            break
    await ws.close()
    again = await connect(ws_url, world["aux"], after=last)
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(next_event(again, "return.created"), 1)
    # Reconnect from the start replays the first event once, in order.
    replay = await connect(ws_url, world["aux"], after=0)
    assert (await next_event(replay, "return.created"))["id"] == event["id"]
    for socket_ in (again, replay, other, responsible):
        await socket_.close()


async def closed_code(ws):
    with pytest.raises(websockets.ConnectionClosed) as closed:
        while True:
            await asyncio.wait_for(ws.recv(), 10)
    return closed.value.rcvd.code


async def test_rejects_oversized_flooding_and_excess_connections(world, ws_url):
    big = await websockets.connect(ws_url, origin="http://localhost:5173")
    await big.send(json.dumps({"type": "auth", "token": "x" * 20000}))
    assert await closed_code(big) == 4401  # oversized first frame is "not authenticated"

    flood = await connect(ws_url, world["aux"])
    for _ in range(40):
        await flood.send(json.dumps({"type": "noise", "pad": "x" * 100}))
    assert await closed_code(flood) == 1008

    sockets = [await connect(ws_url, world["adv"]) for _ in range(10)]
    extra = await websockets.connect(ws_url, origin="http://localhost:5173")
    await extra.send(json.dumps({"type": "auth", "token": token(world["adv"])}))
    assert await closed_code(extra) == 1008
    for socket_ in sockets:
        await socket_.close()
