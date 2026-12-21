"""Realtime return contract through the authenticated HTTP API."""

import asyncio
from types import SimpleNamespace
from uuid import UUID, uuid4

from sqlalchemy import text

from nexora.billing.infrastructure.realtime.broker import Broker
from nexora.billing.infrastructure.realtime.outbox import append, payload
from nexora.billing.presentation.http.v1.events_router import stream, stream_frames
from tests.integration.test_billing_api import committed_billing_requests
from tests.integration.test_billing_returns_api import (
    NOTICES,
    RETURNS,
    admin,
    billing_db,
    complete_cycle,
    create,
    create_body,
    people,
    upload,
    world,
)
from tests.integration.test_billing_supports_api import nas, pdf

__all__ = ["admin", "billing_db", "committed_billing_requests", "nas", "people", "world"]


async def test_concurrent_create_commits_one_return_notification_and_event_set(
    client, world, people, billing_db, committed_billing_requests, admin,
):
    body = create_body(world)
    async with committed_billing_requests() as backend_pids:
        responses = await asyncio.wait_for(asyncio.gather(
            client.post(RETURNS, headers=world["aux"], json=body),
            client.post(RETURNS, headers=world["aux"], json=body),
        ), timeout=30)
    assert len(backend_pids) == 2
    assert len(set(backend_pids)) == 2, "Requests must use distinct PostgreSQL connections"
    assert sorted(r.status_code for r in responses) == [201, 409], [
        (r.status_code, r.text) for r in responses
    ]
    winner = next(r for r in responses if r.status_code == 201)
    loser = next(r for r in responses if r.status_code == 409)
    assert loser.json() == {"detail": "El registro ya tiene una devolución en curso."}
    return_id = winner.json()["id"]
    returns = (await client.get(RETURNS, headers=world["aux"])).json()
    assert returns["total"] == 1
    assert [r["id"] for r in returns["items"]] == [return_id]
    assert (await client.get(NOTICES, headers=world["adv"])).json() == {
        "no_leidas": 0, "items": [],
    }
    reviewer_id = UUID((await client.get(
        "/api/v1/auth/me", headers=world["reviewer"]
    )).json()["usuario"]["id"])
    notices = (await client.get(NOTICES, headers=world["reviewer"])).json()
    assert notices["no_leidas"] == 1 and len(notices["items"]) == 1
    assert notices["items"][0]["tipo"] == "DEVOLUCION_POR_REVISAR"
    notice = notices["items"][0]
    assert notice["ruta"].endswith(return_id)
    assert (await client.get(NOTICES, headers=world["other"])).json() == {
        "no_leidas": 0, "items": [],
    }
    # The setup transaction is committed: this independent read sees durable rows,
    # including every recipient, rather than only the current user's replay window.
    events = (await billing_db.execute(text(
        "SELECT id, tipo, id_usuario, alcance, datos FROM billing.eventos_tiempo_real "
        "WHERE datos->>'id_devolucion' = :id ORDER BY id"
    ), {"id": return_id})).mappings().all()
    admin_id = UUID((await client.get(
        "/api/v1/auth/me", headers=admin
    )).json()["usuario"]["id"])
    assert [e["tipo"] for e in events] == [
        "notification.created", "notification.created", "return.created"
    ]
    assert {e["id_usuario"] for e in events[:2]} == {admin_id, reviewer_id}
    assert [e["alcance"] for e in events] == [None, None, "AUXILIAR"]
    assert events[-1]["id_usuario"] is None
    admin_notices = (await client.get(NOTICES, headers=admin)).json()
    assert admin_notices["no_leidas"] == len(admin_notices["items"]) == 1
    assert admin_notices["items"][0]["tipo"] == "DEVOLUCION_POR_REVISAR"
    assert (await client.get(NOTICES, headers=world["aux"])).json() == {
        "no_leidas": 0, "items": [],
    }
    notifications = (await billing_db.execute(text(
        "SELECT id_usuario, datos FROM billing.eventos_tiempo_real "
        "WHERE tipo = 'notification.created' ORDER BY id"
    ))).mappings().all()
    assert len(notifications) == 2
    assert {e["id_usuario"] for e in notifications} == {admin_id, reviewer_id}
    assert {e["datos"]["id_notificacion"] for e in notifications} == {
        notice["id"], admin_notices["items"][0]["id"],
    }
    creation_cursor = (await billing_db.execute(text(
        "SELECT max(id) FROM billing.eventos_tiempo_real"
    ))).scalar_one()
    approved = await client.post(f"{RETURNS}/{return_id}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    approved_events = (await billing_db.execute(text(
        "SELECT tipo, id_usuario, alcance FROM billing.eventos_tiempo_real "
        "WHERE id > :cursor ORDER BY id"
    ), {"cursor": creation_cursor})).mappings().all()
    assert [(e["tipo"], e["id_usuario"], e["alcance"]) for e in approved_events] == [
        ("notification.created", people[2], None),
        ("return.created", people[2], None),
        ("return.created", None, "AUXILIAR"),
        ("radicador.changed", None, "CATALOGOS"),
        ("return.assigned", people[2], None),
    ]
    advisor_notices = (await client.get(NOTICES, headers=world["adv"])).json()
    assert advisor_notices["no_leidas"] == len(advisor_notices["items"]) == 1
    assert advisor_notices["items"][0]["datos"]["id_devolucion"] == return_id
    assert all(e["datos"]["ciclo"] == 1 for e in events)


async def test_notification_metadata_and_read(client, world):
    return_id = await create(client, world)
    notices = (await client.get(NOTICES, headers=world["adv"])).json()
    item = notices["items"][0]
    assert item["titulo"] == "Nueva devolución asignada"
    assert item["mensaje"] == "Se ha registrado una devolución para la admisión 79308."
    assert item["datos"] == {
        "tipo_registro": "ADMISION", "numero": "79308",
        "paciente": world["record"]["paciente"], "empresa": "EPS Norte",
        "id_devolucion": return_id, "ciclo": 1,
    }
    assert (
        await client.post(f"{NOTICES}/{item['id']}/read", headers=world["adv"])
    ).status_code == 204
    assert (await client.get(NOTICES, headers=world["adv"])).json()["no_leidas"] == 0
    assert (
        await client.post(f"{NOTICES}/read-all", headers=world["adv"])
    ).status_code == 204


async def test_stream_requires_auth_and_rejected_create_preserves_notices(client, world):
    assert (
        await client.get("/api/v1/events/stream")
    ).status_code == 401
    body = create_body(world)
    assert (
        await client.post(RETURNS, headers=world["aux"], json={**body, "motivos": []})
    ).status_code == 422
    assert (await client.get(NOTICES, headers=world["adv"])).json() == {"no_leidas": 0, "items": []}
    await create(client, world)
    assert (
        await client.post(RETURNS, headers=world["aux"], json=body)
    ).status_code == 409
    assert (await client.get(NOTICES, headers=world["adv"])).json()["no_leidas"] == 1


async def test_event_lifecycle_and_recipient_isolation(client, world, billing_db, people):
    class Database:
        async def session(self):
            yield billing_db

    broker = Broker(Database())
    user_id = people[2]
    sub = broker.subscribe(user_id, False)
    auxiliary = broker.subscribe(uuid4(), True)
    other = broker.subscribe(uuid4(), False)
    registered = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert registered.status_code == 201, registered.text
    return_id = registered.json()["id"]
    assert await broker.replay(billing_db, sub, 0) == []
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, 0)] == [
        "return.created"
    ]
    approved = await client.post(f"{RETURNS}/{return_id}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    await broker.poll_once()
    initial = await broker.replay(billing_db, sub, 0)
    assert [r["tipo"] for r in initial] == [
        "notification.created", "return.created", "return.assigned"
    ]
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, 0)] == [
        "return.created", "return.created"
    ]
    assert await broker.replay(billing_db, other, 0) == []
    cursor = initial[-1]["id"]
    assert await broker.replay(billing_db, sub, cursor) == []
    assert (
        await upload(client, world, return_id, {"tipo_soporte": "HEV"}, pdf("fix"))
    ).status_code == 201
    await complete_cycle(client, world, return_id)
    assert (
        await client.post(f"{RETURNS}/{return_id}/resend", headers=world["adv"])
    ).status_code == 200
    url = f"{RETURNS}/{return_id}"
    before = (await client.get(url, headers=world["aux"])).json()
    history = (await client.get(url + "/history", headers=world["aux"])).json()
    counts = (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json()
    notices = (await client.get(NOTICES, headers=world["adv"])).json()
    events = await broker.replay(billing_db, sub, cursor)
    denied = await client.post(url + "/accept", headers=world["aux"])
    assert denied.status_code == 403
    assert denied.json() == {"detail": "No puede revisar una devolución que usted registró."}
    assert (await client.get(url, headers=world["aux"])).json() == before
    assert (await client.get(url + "/history", headers=world["aux"])).json() == history
    assert (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json() == counts
    assert (await client.get(NOTICES, headers=world["adv"])).json() == notices
    assert await broker.replay(billing_db, sub, cursor) == events
    # The reviewer also holds facturacion.devoluciones.crear, but is not the creator.
    accepted = await client.post(url + "/accept", headers=world["reviewer"])
    assert accepted.status_code == 200, accepted.text
    assert (
        await client.post(f"{RETURNS}/{return_id}/close", headers=world["aux"])
    ).status_code == 200
    later = await broker.replay(billing_db, sub, cursor)
    assert [r["tipo"] for r in later] == [
        "return.updated", "return.resent", "notification.created",
        "return.accepted", "return.closed"
    ]
    for row in initial + later:
        assert set(row["datos"]) == {
            "tipo", "id_devolucion", "ciclo", "tipo_registro", "numero", "estado",
            "id_notificacion"
        } | ({"id_registro"} if row["tipo"].startswith("return.") else set())
        assert row["datos"]["id_devolucion"] == return_id
    notice = (await client.get(NOTICES, headers=world["adv"])).json()["items"][0]
    await client.post(f"{NOTICES}/{notice['id']}/read", headers=world["adv"])
    await client.post(f"{NOTICES}/read-all", headers=world["adv"])
    read = await broker.replay(billing_db, sub, later[-1]["id"])
    assert [r["datos"]["todas"] for r in read] == [False, True]
    assert read[0]["datos"]["ids"] == [notice["id"]]
    assert await broker.replay(billing_db, auxiliary, read[0]["id"] - 1) == []
    assert await broker.replay(billing_db, other, 0) == []


async def test_edit_and_reassign_event_recipients(client, world, billing_db, people, admin):
    broker = Broker(None)
    old = broker.subscribe(people[2], False)
    # AUX_FACTURACION holds crear: mirror the endpoint's Facturador classification.
    creator = broker.subscribe(people[0], True)
    auxiliary = broker.subscribe(uuid4(), True)
    target = (await client.get("/api/v1/auth/me", headers=world["other"])).json()["usuario"]["id"]

    new = broker.subscribe(UUID(target), False)
    unrelated = broker.subscribe(uuid4(), False)
    return_id = await create(client, world)
    cursor = (await broker.replay(billing_db, old, 0))[-1]["id"]
    response = await client.patch(f"{RETURNS}/{return_id}", headers=world["reviewer"],
                                  json={"observacion": "Observación editada"})
    assert response.status_code == 200, response.text
    rows = await broker.replay(billing_db, old, cursor)
    assert [r["tipo"] for r in rows] == ["notification.created", "return.updated"]
    # A Facturador creator receives both its direct event and the global-scope event.
    creator_rows = await broker.replay(billing_db, creator, cursor)
    assert [(r["tipo"], r["id_usuario"], r["alcance"]) for r in creator_rows] == [
        ("return.updated", people[0], None), ("return.updated", None, "AUXILIAR")
    ]
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, cursor)] == [
        "return.updated"
    ]
    assert await broker.replay(billing_db, new, cursor) == []
    cursor = (await broker.replay(billing_db, auxiliary, cursor))[-1]["id"]
    response = await client.patch(f"{RETURNS}/{return_id}", headers=admin,
                                  json={"id_asesor": target})
    assert response.status_code == 200, response.text
    assert [r["tipo"] for r in await broker.replay(billing_db, new, cursor)] == [
        "notification.created", "return.assigned", "return.updated"
    ]
    # The former advisor only gets a data-free invalidation so an open list refreshes by itself.
    def only_invalidation(rows):
        assert [(r["tipo"], r["datos"]["id_devolucion"], r["datos"]["numero"], r["datos"]["estado"])
                for r in rows] == [("return.updated", None, None, None)]

    only_invalidation(await broker.replay(billing_db, old, cursor))
    # Current assignment still revokes every event carrying return data delivered earlier.
    only_invalidation(await broker.replay(billing_db, old, 0))
    creator_rows = await broker.replay(billing_db, creator, cursor)
    assert [(r["tipo"], r["id_usuario"], r["alcance"]) for r in creator_rows] == [
        ("return.updated", people[0], None), ("return.updated", None, "AUXILIAR")
    ]
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, cursor)] == [
        "return.updated"
    ]
    assert await broker.replay(billing_db, unrelated, 0) == []


async def test_generator_ready_replay_dedup_heartbeat_and_cleanup(monkeypatch):
    class Request:
        async def is_disconnected(self):
            return False

    broker = Broker(None)
    sub = broker.subscribe(uuid4(), False)
    row = {"id": 42, "tipo": "return.created", "alcance": None,
           "id_usuario": sub.user_id, "datos": {"tipo": "return.created"}}
    await sub.queue.put(row)
    gen = stream_frames(Request(), broker, sub, [row], 41)
    assert await anext(gen) == "event: ready\ndata: {}\n\n"
    assert await anext(gen) == 'id: 42\nevent: return.created\ndata: {"tipo": "return.created"}\n\n'
    original = asyncio.wait_for

    async def timeout(awaitable, timeout):
        assert timeout == 15
        if not sub.queue.empty():
            return await awaitable
        awaitable.close()
        raise TimeoutError

    # The queued duplicate must be discarded before the idle heartbeat.
    monkeypatch.setattr(asyncio, "wait_for", timeout)
    assert await anext(gen) == ": ping\n\n"
    monkeypatch.setattr(asyncio, "wait_for", original)
    await gen.aclose()
    assert sub not in broker.subscribers


async def test_new_cycle_and_failed_create_event_sets(client, world, billing_db, people):
    broker = Broker(None)
    advisor = broker.subscribe(people[2], False)
    creator = broker.subscribe(people[0], False)
    auxiliary = broker.subscribe(uuid4(), True)
    return_id = await create(client, world)
    initial = await broker.replay(billing_db, advisor, 0)
    assert len(initial) == 3
    assert (
        await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    ).status_code == 409
    assert await broker.replay(billing_db, advisor, 0) == initial
    assert (
        await upload(client, world, return_id, {"tipo_soporte": "HEV"}, pdf("cycle"))
    ).status_code == 201
    await complete_cycle(client, world, return_id)
    assert (
        await client.post(f"{RETURNS}/{return_id}/resend", headers=world["adv"])
    ).status_code == 200
    before = max(
        (await broker.replay(billing_db, advisor, 0))[-1]["id"],
        (await broker.replay(billing_db, auxiliary, 0))[-1]["id"],
    )
    result = await client.post(
        f"{RETURNS}/{return_id}/new-return", headers=world["aux"],
        json={"motivos": world["reasons"], "observacion": "Continúa ilegible"},
    )
    assert result.status_code == 200, result.text
    new_id = result.json()["id"]
    rows = await broker.replay(billing_db, advisor, before)
    assert [r["tipo"] for r in rows] == [
        "return.closed"
    ]
    assert [r["datos"]["id_devolucion"] for r in rows] == [return_id]
    assert [r["datos"]["ciclo"] for r in rows] == [1]
    assert await broker.replay(billing_db, creator, before) == []
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, before)] == [
        "return.created", "return.closed"
    ]
    cursor = (await broker.replay(billing_db, auxiliary, before))[-1]["id"]
    approved = await client.post(f"{RETURNS}/{new_id}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    rows = await broker.replay(billing_db, advisor, cursor)
    assert [r["tipo"] for r in rows] == [
        "notification.created", "return.created", "return.assigned"
    ]
    assert [r["datos"]["id_devolucion"] for r in rows] == [new_id] * 3
    assert [r["datos"]["ciclo"] for r in rows] == [2] * 3
    assert [r["tipo"] for r in await broker.replay(billing_db, auxiliary, cursor)] == [
        "return.created"
    ]
    assert await broker.replay(billing_db, creator, cursor) == []


async def test_endpoint_replays_multiple_batches(people, billing_db, monkeypatch):
    # Seed people before billing_db captures the connection: seeding commits the session.
    class Request:
        async def is_disconnected(self):
            return False

    broker = Broker(None)
    async def poll_once():
        pass

    monkeypatch.setattr(broker, "poll_once", poll_once)
    request = Request()
    request.app = SimpleNamespace(state=SimpleNamespace(realtime_broker=broker))
    ids = []
    for _ in range(206):
        ids.append(await append(billing_db, "return.updated", payload("return.updated"),
                                user_id=people[2]))
    principal = SimpleNamespace(user=SimpleNamespace(id=people[2]),
                                roles={"AUX_ASESORES"}, has_permission=lambda _: False)
    response = await stream(request, principal, billing_db, after=None,
                            last_event_id=str(ids[0]))
    frames = response.body_iterator
    assert await anext(frames) == "event: ready\ndata: {}\n\n"
    try:
        actual = []
        for _ in ids[1:]:
            value = await asyncio.wait_for(anext(frames), timeout=1)
            actual.append(int(value.splitlines()[0].removeprefix("id: ")))
        assert actual == ids[1:]
    finally:
        await frames.aclose()
    assert broker.subscribers == set()


async def test_endpoint_header_replay_and_headers(client, world, billing_db, people):
    class Database:
        async def session(self):
            yield billing_db

    class Request:
        app = SimpleNamespace(state=SimpleNamespace(realtime_broker=Broker(Database())))

        async def is_disconnected(self):
            return False

    await create(client, world)
    broker = Request.app.state.realtime_broker
    sub = broker.subscribe(people[2], False)
    rows = await broker.replay(billing_db, sub, 0)
    broker.unsubscribe(sub)
    principal = SimpleNamespace(
        user=SimpleNamespace(id=people[2]), roles={"AUX_ASESORES"},
        has_permission=lambda _: False
    )
    response = await stream(Request(), principal, billing_db, after=None,
                            last_event_id=str(rows[0]["id"]))
    assert response.media_type == "text/event-stream"
    assert response.headers["Cache-Control"] == "no-cache"
    assert response.headers["X-Accel-Buffering"] == "no"
    frames = response.body_iterator
    assert await anext(frames) == "event: ready\ndata: {}\n\n"
    assert (await anext(frames)).startswith(f"id: {rows[1]['id']}\nevent: return.created\n")
    assert (await anext(frames)).startswith(f"id: {rows[2]['id']}\nevent: return.assigned\n")
    await frames.aclose()
    assert broker.subscribers == set()


async def test_resource_change_live_replay_and_rollback(client, world, billing_db, people, admin):
    class Database:
        async def session(self):
            yield billing_db

    from nexora.identity_access.infrastructure.persistence.administration_repository import (
        SqlAlchemyAdministrationRepository,
    )

    repository = SqlAlchemyAdministrationRepository(billing_db)
    permission = await repository.get_permission_by_code("facturacion.catalogos.ver")
    # Two authorized users, plus an explicitly revoked user.
    await repository.set_user_permission(people[2], permission.id, "otorgado", people[0])
    denied_id = UUID((await client.get(
        "/api/v1/auth/me", headers=world["other"]
    )).json()["usuario"]["id"])
    await repository.set_user_permission(denied_id, permission.id, "revocado", people[0])
    admin_id = UUID((await client.get(
        "/api/v1/auth/me", headers=admin
    )).json()["usuario"]["id"])
    broker = Broker(Database())
    allowed = broker.subscribe(people[2], False)
    second = broker.subscribe(admin_id, True)
    denied = broker.subscribe(denied_id, False)
    cursor = (await billing_db.execute(text(
        "SELECT coalesce(max(id), 0) FROM billing.eventos_tiempo_real"
    ))).scalar_one()
    response = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert response.status_code == 201, response.text
    return_id = response.json()["id"]
    expected = {"tipo_registro": "ADMISION", "id_registro": world["record"]["id"],
                "causa": "return.created"}
    for sub in (allowed, second):
        rows = await broker.replay(billing_db, sub, cursor)
        resource = [r for r in rows if r["tipo"] == "radicador.changed"]
        assert len(resource) == 1
        assert resource[0]["datos"] == expected
        assert resource[0]["alcance"] == "CATALOGOS"
        assert resource[0]["id_usuario"] is None
    assert await broker.replay(billing_db, denied, cursor) == []
    await broker.poll_once()
    for sub in (allowed, second):
        queued = []
        while not sub.queue.empty():
            queued.append(sub.queue.get_nowait())
        assert [r["datos"] for r in queued if r["id"] > cursor
                and r["tipo"] == "radicador.changed"] == [expected]
    assert denied.queue.empty()
    for who, total in (("aux", 1), ("third", 0)):
        mine = (await client.get(
            RETURNS, headers=world[who], params={"vista": "mias"}
        )).json()
        assert mine["total"] == total
        assert (await client.get(
            RETURNS + "/counts", headers=world[who]
        )).json()["mias"] == total
    stored = (await billing_db.execute(text(
        "SELECT datos FROM billing.eventos_tiempo_real "
        "WHERE tipo = 'return.created' AND datos->>'id_devolucion' = :id"
    ), {"id": return_id})).scalars().all()
    assert len(stored) == 1 and stored[0]["id_registro"] == world["record"]["id"]
    before = await broker.replay(billing_db, second, cursor)
    failed = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert failed.status_code == 409
    assert await broker.replay(billing_db, second, cursor) == before
    approved = await client.post(f"{RETURNS}/{return_id}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    rows = await broker.replay(billing_db, second, before[-1]["id"])
    assert [r["datos"]["causa"] for r in rows if r["tipo"] == "radicador.changed"] == [
        "return.approved"
    ]
    await complete_cycle(client, world, return_id)
    for operation, actor in (("resend", "adv"), ("accept", "reviewer"), ("close", "aux")):
        cursor = (await billing_db.execute(text(
            "SELECT max(id) FROM billing.eventos_tiempo_real"
        ))).scalar_one()
        response = await client.post(f"{RETURNS}/{return_id}/{operation}", headers=world[actor])
        assert response.status_code == 200, response.text
        rows = await broker.replay(billing_db, second, cursor)
        assert len([r for r in rows if r["tipo"] == "radicador.changed"]) == 1


async def test_catalog_crud_resource_events(client, billing_db, admin):
    url = "/api/v1/billing/catalogs/estados-gestion"
    body = {"codigo": "RESOURCE_TEST", "nombre": "Resource test",
            "descripcion": None, "activo": True}
    created = await client.post(url, headers=admin, json=body)
    assert created.status_code == 201, created.text
    item_id = created.json()["id"]
    updated = await client.put(f"{url}/{item_id}", headers=admin,
                               json={**body, "nombre": "Resource updated"})
    assert updated.status_code == 200, updated.text
    deleted = await client.delete(f"{url}/{item_id}", headers=admin)
    assert deleted.status_code == 204, deleted.text
    rows = (await billing_db.execute(text(
        "SELECT alcance, id_usuario, datos FROM billing.eventos_tiempo_real "
        "WHERE tipo = 'catalog.changed' ORDER BY id"
    ))).mappings().all()
    assert [r["datos"] for r in rows] == [
        {"catalogo": "estados-gestion", "causa": cause}
        for cause in ("created", "updated", "deleted")
    ]
    assert all(r["alcance"] == "CATALOGOS" and r["id_usuario"] is None for r in rows)


async def test_transaction_resource_identifies_only_its_record(
    client, world, billing_db, admin, people,
):
    from tests.integration.test_billing_supports_api import find

    await billing_db.execute(text(
        "UPDATE billing.transacciones SET numero_factura = NULL"
    ))
    record = (await find(client, admin, "277923", "transaccion")).json()
    for support in ("LDP", "HEV", "OPF", "PDX"):
        response = await client.post(
            f"/api/v1/billing/supports/transaccion/{record['id']}/files",
            headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": support, "nombre": "x.pdf", "entregar": "false"},
            content=pdf(support),
        )
        assert response.status_code == 201, response.text
    assert (await client.post(
        f"/api/v1/billing/supports/transaccion/{record['id']}/deliver", headers=admin
    )).status_code == 204
    await billing_db.execute(text(
        "UPDATE billing.transacciones SET id_usuario_envia = :u WHERE id_transaccion = :id"
    ), {"u": people[2], "id": UUID(record["id"])})
    response = await client.post(RETURNS, headers=world["aux"], json={
        **create_body(world), "tipo": "transaccion", "id_registro": record["id"],
    })
    assert response.status_code == 201, response.text
    rows = (await billing_db.execute(text(
        "SELECT alcance, id_usuario, datos FROM billing.eventos_tiempo_real "
        "WHERE tipo = 'radicador.changed' AND datos->>'causa' = 'return.created'"
    ))).mappings().all()
    assert len(rows) == 1
    assert rows[0]["datos"] == {"tipo_registro": "TRANSACCION",
                               "id_registro": record["id"], "causa": "return.created"}
    assert rows[0]["alcance"] == "CATALOGOS" and rows[0]["id_usuario"] is None
    for who, total in (("aux", 1), ("third", 0)):
        assert (await client.get(
            RETURNS, headers=world[who], params={"vista": "mias"}
        )).json()["total"] == total
        assert (await client.get(
            RETURNS + "/counts", headers=world[who]
        )).json()["mias"] == total
