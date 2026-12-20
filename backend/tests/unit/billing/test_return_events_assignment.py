"""Database-free realtime assignment authorization contracts."""
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

from nexora.billing.infrastructure.realtime.broker import Broker
from nexora.billing.presentation.http.v1.events_router import stream_frames


class Result:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def __iter__(self):
        return iter(self.rows)

    def scalar(self):
        return bool(self.rows)


class Database:
    def __init__(self, rows, assigned):
        self.rows = rows
        self.assigned = assigned

    async def session(self):
        yield self

    async def execute(self, query, params):
        sql = str(query)
        rows = self.rows
        if "id > :id" in sql:
            rows = [r for r in rows if r["id"] > params["id"]]
        if "u" in params:
            rows = [r for r in rows if str(r["id_usuario"]) == params["u"]
                    or (r["alcance"] == "AUXILIAR" and params["a"])]
        # Model the current-assignment predicate only when the query actually uses it.
        if "id_usuario_asignado" in sql:
            rows = [r for r in rows if params["a"]
                    or not r["datos"].get("id_devolucion")
                    or self.assigned.get(r["datos"]["id_devolucion"]) == params["u"]]
        if "event_id" in params:
            rows = [r for r in rows if r["id"] == params["event_id"]]
        return Result(rows)


def event(user, return_id, *, event_id=1, scope=None):
    return {"id": event_id, "id_usuario": user, "alcance": scope,
            "tipo": "return.updated", "datos": {"id_devolucion": str(return_id),
            "ciclo": 1, "tipo_registro": "ADMISION", "numero": "123", "estado": "PENDIENTE"}}


async def test_replay_revokes_old_recipient_and_keeps_new_advisor():
    old, new, ret = uuid4(), uuid4(), uuid4()
    rows = [event(old, ret), event(new, ret, event_id=2)]
    db = Database(rows, {str(ret): str(new)})
    broker = Broker(db)
    assert await broker.replay(db, broker.subscribe(old, False), 0) == []
    assert await broker.replay(db, broker.subscribe(new, False), 0) == [rows[1]]
    assert db.rows == rows  # authorization does not erase historical events


async def test_live_advisor_cannot_receive_other_assignment():
    old, new, ret = uuid4(), uuid4(), uuid4()
    db = Database([event(old, ret), event(new, ret, event_id=2)], {str(ret): str(new)})
    broker = Broker(db)
    former, current = broker.subscribe(old, False), broker.subscribe(new, False)
    await broker.poll_once()
    assert former.queue.empty()
    assert current.queue.get_nowait() == db.rows[1]
    assert broker.last_id == 2


async def test_queued_and_prefetched_events_are_rechecked_before_streaming():
    old, new, ret = uuid4(), uuid4(), uuid4()
    row = event(old, ret)
    db = Database([row], {str(ret): str(old)})
    broker = Broker(db)
    sub = broker.subscribe(old, False)
    await broker.poll_once()
    replay = await broker.replay(db, sub, 0)
    db.assigned[str(ret)] = str(new)
    checks = iter([False, True])
    request = SimpleNamespace(is_disconnected=_async(lambda: next(checks)))
    frames = [f async for f in stream_frames(request, broker, sub, replay, 0)]
    assert frames == ["event: ready\ndata: {}\n\n"]
    assert sub not in broker.subscribers


async def test_reassignment_emits_no_former_advisor_notice_or_return_details():
    from nexora.billing.application.returns import ReturnService

    old, new, creator, ret = uuid4(), uuid4(), uuid4(), uuid4()
    row = SimpleNamespace(id=ret, assigned_to=old, created_by=creator,
                          review_status="APROBADA", status="PENDIENTE", cycle=2)
    repo = SimpleNamespace(
        reasons_of=AsyncMock(return_value=[]),
        assignable_advisors=AsyncMock(return_value=True),
        user_name=AsyncMock(return_value="Same name"), event=Mock(),
        flush=AsyncMock(), notify=AsyncMock(), realtime=AsyncMock(),
        invalidate_returns=AsyncMock())
    service = ReturnService(repo, None, storage=None, root=None,
                            max_bytes=100, now=datetime.now)
    service._load = AsyncMock(return_value=row)
    assert await service.edit(ret, creator, {"id_asesor": new}) is row
    assert row.assigned_to == new
    assert row.created_by == creator and row.cycle == 2
    assert repo.notify.await_count == 1
    assert repo.notify.call_args.args[0] == new
    assert repo.realtime.await_count == 2
    assert all(old not in call.args[2] for call in repo.realtime.call_args_list)
    # The former advisor only learns that returns changed (no id, number, state or notice),
    # so an open list drops the reassigned row without exposing its details.
    repo.invalidate_returns.assert_awaited_once_with(old)
    repo.event.assert_called_once()


def _async(fn):
    async def call():
        return fn()
    return call


async def test_facturador_access_and_non_return_notifications_are_preserved():
    user, other, ret = uuid4(), uuid4(), uuid4()
    global_row = event(None, ret, scope="AUXILIAR")
    notice = {"id": 2, "id_usuario": user, "alcance": None,
              "tipo": "notification.created", "datos": {"id_notificacion": str(uuid4())}}
    db = Database([global_row, notice], {str(ret): str(other)})
    broker = Broker(db)
    facturador = broker.subscribe(user, True)
    advisor = broker.subscribe(user, False)
    assert await broker.replay(db, facturador, 0) == [global_row, notice]
    assert await broker.replay(db, advisor, 0) == [notice]
    await broker.poll_once()
    assert facturador.queue.get_nowait() == global_row
    assert facturador.queue.get_nowait() == notice
    assert advisor.queue.get_nowait() == notice
    assert advisor.queue.empty()
