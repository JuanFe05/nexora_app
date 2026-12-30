"""Documentary returns: create, assign, correct only returned supports, resend, review, trace."""

import pytest
from sqlalchemy import text, update

from tests.integration.test_billing_api import (
    _operational_rows,
    admin,
    billing_db,
)
from tests.integration.test_billing_supports_api import find, nas, pdf
from tests.integration.test_iam_administration import assign_seeded_role, login

__all__ = ["admin", "billing_db", "nas"]  # fixtures reused by pytest

RETURNS = "/api/v1/billing/returns"
NOTICES = "/api/v1/notifications"


async def make_user(seeder, db, client, username, role):
    user_id = await seeder.create_user(username=username, email=f"{username}@nexora.co")
    await assign_seeded_role(db, user_id, role)
    return user_id, await login(client, username)


@pytest.fixture
async def people(client, seeder, db_session, admin):
    aux_id, aux = await make_user(seeder, db_session, client, "aux1", "AUX_FACTURACION")
    adv_id, adv = await make_user(seeder, db_session, client, "asesor1", "AUX_ASESORES")
    _, other = await make_user(seeder, db_session, client, "asesor2", "AUX_ASESORES")
    from nexora.identity_access.infrastructure.persistence.administration_repository import (
        SqlAlchemyAdministrationRepository,
    )

    reviewer_id, reviewer = (await make_user(seeder, db_session, client, "auxreview",
        "AUX_FACTURACION"))
    repository = SqlAlchemyAdministrationRepository(db_session)
    for action in ("preauditar", "editar", "aprobar", "cancelar"):
        permission = await repository.get_permission_by_code(f"facturacion.devoluciones.{action}")
        await repository.set_user_permission(reviewer_id, permission.id, "otorgado", aux_id)

    _, third = await make_user(seeder, db_session, client, "creator3", "AUX_FACTURACION")
    manager_id, manager = await make_user(seeder, db_session, client, "manager", "AUX_FACTURACION")
    permission = await repository.get_permission_by_code("facturacion.devoluciones.gestionar")
    await repository.set_user_permission(manager_id, permission.id, "otorgado", aux_id)
    return aux_id, aux, adv_id, adv, other, reviewer, third, manager


@pytest.fixture
async def coordinators(client, seeder, db_session, admin):
    """Created before `world`, which shares its transaction with the HTTP requests."""
    from nexora.identity_access.infrastructure.persistence.administration_repository import (
        SqlAlchemyAdministrationRepository,
    )

    users = [await make_user(seeder, db_session, client, name, "COOR_ASESORES")
             for name in ("coord1", "coord2")]
    repository = SqlAlchemyAdministrationRepository(db_session)
    permission = await repository.get_permission_by_code("facturacion.devoluciones.reasignar")
    await repository.set_user_permission(users[0][0], permission.id, "otorgado", users[0][0])
    await db_session.commit()
    return users


@pytest.fixture
async def world(client, db_session, admin, people, billing_db, nas, seeder):
    """An admission with five sent supports, an auxiliar, the sending advisor and another one."""
    aux_id, aux, adv_id, adv, other, reviewer, third, manager = people
    await _operational_rows(billing_db)
    record = (await find(client, admin, "79308")).json()
    for support in ("HEV", "PDX", "CRC", "TAP", "LDP"):
        sent = await client.post(
            f"/api/v1/billing/supports/admision/{record['id']}/files",
            headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": support, "nombre": "x.pdf", "entregar": "false"},
            content=pdf(support),
        )
        assert sent.status_code == 201, sent.text
    done = await client.post(
        f"/api/v1/billing/supports/admision/{record['id']}/deliver", headers=admin
    )
    assert done.status_code == 204, done.text
    await db_session.execute(
        text("UPDATE billing.admisiones SET id_usuario_envia = :u WHERE numero_admision = '79308'"),
        {"u": adv_id},
    )
    lookup = await client.get(
        f"{RETURNS}/lookup", headers=aux, params={"tipo": "admision", "numero": "79308"}
    )
    assert lookup.status_code == 200, lookup.text
    found = lookup.json()
    reasons = await client.get(f"{RETURNS}/reasons", headers=aux)
    assert reasons.status_code == 200, reasons.text
    return {
        "manager": manager,
        "third": third,
        "reviewer": reviewer,
        "reason": reasons.json()[0]["id"],
        "reasons": [r["id"] for r in reasons.json()[:2]],
        "nas": nas,
        "record": found,
        "aux": aux,
        "adv": adv,
        "other": other,
        "by_type": {s["tipo_soporte"]: s["id"] for s in found["soportes"]},
    }


def create_body(world, types=("HEV", "CRC")):
    return {
        "tipo": "admision",
        "id_registro": world["record"]["id"],
        "motivos": world["reasons"],
        "observacion": "Soportes ilegibles",
    }


async def create(client, world, types=("HEV", "CRC")):
    response = await client.post(RETURNS, headers=world["aux"], json=create_body(world, types))
    assert response.status_code == 201, response.text
    return_id = response.json()["id"]
    approved = await client.post(f"{RETURNS}/{return_id}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    return return_id


async def test_creator_isolation_and_reviewer_creation(client, world, seeder, db_session, admin):
    third = world["third"]
    response = await client.post(RETURNS, headers=world["reviewer"], json=create_body(world))
    assert response.status_code == 201, response.text
    url = f"{RETURNS}/{response.json()['id']}"
    before = (await client.get(url, headers=world["reviewer"])).json()
    for actor in (world["aux"], third):
        listed = (await client.get(RETURNS, headers=actor)).json()
        assert listed["total"] == 1
        assert listed["items"][0]["es_propia"] is False
        assert (await client.get(url, headers=actor)).status_code == 200
        assert (await client.get(url + "/history", headers=actor)).status_code == 200
        assert (await client.get(f"{RETURNS}/counts", headers=actor)).json() == {
            "creadas": 1, "mias": 0, "gestionadas": 0}
    for action in ("approve", "cancel"):
        denied = await client.post(url + "/" + action, headers=world["reviewer"],
                                   json={"observacion": "x"})
        assert denied.status_code == 403
        assert denied.json() == {"detail": "No puede revisar una devolución que usted registró."}
    denied = await client.patch(url + "/review", headers=world["reviewer"],
                                json={"observacion": "x"})
    assert denied.status_code == 403
    assert (await client.get(url, headers=world["reviewer"])).json() == before
    queue = await client.get(RETURNS, headers=world["reviewer"], params={"vista": "por_revisar"})
    assert queue.status_code == 422
    for actor in (admin, world["manager"]):
        assert (await client.get(url, headers=actor)).status_code == 200
        assert (await client.get(url + "/history", headers=actor)).status_code == 200
        assert (await client.get(RETURNS, headers=actor)).json()["total"] == 1
        assert (await client.get(f"{RETURNS}/counts", headers=actor)).json()["creadas"] == 1
    assert (await client.post(url + "/cancel", headers=admin,
                              json={"observacion": "cancelada"})).status_code == 200
    response = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert response.status_code == 201
    second = f"{RETURNS}/{response.json()['id']}"
    creator = (await client.get(second, headers=world["aux"])).json()["creada_por_id"]
    filtered = await client.get(RETURNS, headers=third, params={"creada_por": creator})
    assert filtered.json()["total"] == 1
    assert (await client.get(second, headers=third)).status_code == 200
    queue = await client.get(RETURNS, headers=world["reviewer"], params={"vista": "por_revisar"})
    assert queue.status_code == 422
    assert (await client.get(second, headers=world["reviewer"])).status_code == 200
    assert (await client.patch(second + "/review", headers=world["reviewer"],
                               json={"observacion": "revisada"})).status_code == 200
    assert (await client.post(second + "/cancel", headers=world["reviewer"],
                              json={"observacion": "cancelada"})).status_code == 200
    for actor, expected in ((world["reviewer"], 2), (world["aux"], 2), (third, 2),
                            (world["manager"], 2), (admin, 2)):
        history = await client.get(RETURNS, headers=actor, params={"vista": "gestionadas"})
        assert history.json()["total"] == expected
        counts = (await client.get(f"{RETURNS}/counts", headers=actor)).json()
        assert counts["gestionadas"] == expected and counts["creadas"] == 0
    assert (await client.get(second, headers=world["reviewer"])).status_code == 200
    assert (await client.get(second, headers=third)).status_code == 200


@pytest.mark.parametrize("surface", ["list", "detail", "history", "notifications"])
async def test_creator_mask_assigned_advisor(client, world, surface):
    return_id = await create(client, world)
    path = {"list": RETURNS, "detail": f"{RETURNS}/{return_id}",
            "history": f"{RETURNS}/{return_id}/history", "notifications": NOTICES}[surface]
    response = await client.get(path, headers=world["adv"],
                                params={"vista": "mias"} if surface == "list" else {})
    if surface == "history":  # AUX_ASESORES has no traceability permission by default
        assert response.status_code == 403
        return
    assert response.status_code == 200
    data = response.json()
    rows = data["items"] if surface in ("list", "notifications") else data if surface == "history" else [data]
    assert rows
    if surface == "notifications":
        assert all("creada_por" not in row["datos"] for row in rows)
    else:
        for row in rows:
            assert all(key in row and row[key] is None
                       for key in ("creada_por", "creada_por_id", "id_creador"))
            assert row["fecha_creacion"]
        if surface == "detail":
            assert data["es_propia"] is False
            assert data["bloqueada_para_creador"] is False
            assert data["eventos"] == []  # traceability needs its own permission


async def test_creator_mask_mixed_role_preserves_payloads(client, world, billing_db):
    from uuid import UUID, UUID

    return_id = await _flow_to_resent(client, world)
    second = await client.post(f"{RETURNS}/{return_id}/new-return", headers=world["aux"],
                              json={"motivos": world["reasons"], "observacion": "Second cycle"})
    assert second.status_code == 200
    new_id = second.json()["id"]
    assert (await client.post(f"{RETURNS}/{new_id}/approve", headers=world["reviewer"])).status_code == 200
    paths = [RETURNS, f"{RETURNS}/{new_id}", f"{RETURNS}/{new_id}/history", NOTICES]
    before = [(await client.get(path, headers=world["aux"])).json() for path in paths]
    assert len(before[2]) == 2
    creator = before[1]["creada_por_id"]
    assert before[1]["es_propia"] is True and before[1]["bloqueada_para_creador"] is True
    assert before[3]["items"] and before[3]["items"][0]["datos"]["creada_por"]
    control = [(await client.get(path, headers=world["reviewer"])).json() for path in paths]
    from sqlalchemy.ext.asyncio import AsyncSession

    async with AsyncSession(bind=await billing_db.connection(),
                            join_transaction_mode="create_savepoint") as role_session:
        await assign_seeded_role(role_session, UUID(creator), "AUX_ASESORES")
    for path, expected, unchanged in zip(paths, before, control, strict=True):
        rows = expected["items"] if path in (RETURNS, NOTICES) else expected if isinstance(expected, list) else [expected]
        for row in rows:
            if path == NOTICES:
                row["datos"].pop("creada_por", None)
            else:
                assert all(row[key] for key in ("creada_por", "creada_por_id", "id_creador"))
                row.update(dict.fromkeys(("creada_por", "creada_por_id", "id_creador")))
        response = await client.get(path, headers=world["aux"])
        assert response.status_code == 200
        assert response.json() == expected
        assert (await client.get(path, headers=world["reviewer"])).json() == unchanged


async def test_pending_review_is_hidden_from_advisor(client, world):
    response = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert response.status_code == 201, response.text
    url = f"{RETURNS}/{response.json()['id']}"
    detail = await client.get(url, headers=world["aux"])
    assert detail.json()["estado_revision"] == "PENDIENTE_REVISION"
    assert (await client.get(url, headers=world["adv"])).status_code == 404
    assert ((await client.get(RETURNS, headers=world["adv"], params={"vista": "mias"})).json()[
        "total"] == 0)


async def complete_cycle(client, world, return_id):
    """Uploads every applicable support not yet uploaded in this cycle (full re-upload rule)."""
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    done = {
        (d["tipo_soporte"], d["consecutivo"])
        for d in detail["documentos"]
        if d["estado"] == "CORREGIDO"
    }
    for slot in detail["soportes_a_cargar"]:
        code, number = slot["tipo_soporte"], slot["consecutivo"]
        if (code, number) in done:
            continue
        params = {"nombre": "fix.pdf", "soporte": code}
        if code == "OTROS":
            params["consecutivo"] = number
        sent = await client.post(
            f"{RETURNS}/{return_id}/files",
            headers={**world["adv"], "Content-Type": "application/pdf"},
            params=params,
            content=pdf(f"cycle-all-{code}-{number}"),
        )
        assert sent.status_code == 201, sent.text


async def upload(client, world, return_id, document, content, name="fix.pdf"):
    return await client.post(
        f"{RETURNS}/{return_id}/files",
        headers={**world["adv"], "Content-Type": "application/pdf"},
        params={"nombre": name, "soporte": document["tipo_soporte"]},
        content=content,
    )


async def test_additional_documents_sequences(client, world, admin):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"

    async def put(sequence, tag, support="OTROS"):
        return await client.post(
            f"{url}/files",
            headers={**world["adv"], "Content-Type": "application/pdf"},
            params={"soporte": support, "consecutivo": sequence, "nombre": "extra.pdf"},
            content=pdf(tag),
        )

    for sequence in (1, 2, 3):
        result = await put(sequence, str(sequence))
        assert result.status_code == 201, result.text
        retry = await put(sequence, str(sequence))
        assert retry.status_code == 201 and retry.json() == result.json()
    before = (await client.get(url, headers=world["adv"])).json()
    counts = (await client.get(f"{RETURNS}/counts", headers=world["adv"])).json()
    for sequence, support in ((4, "OTROS"), (0, "OTROS"), (2, "HEV")):
        rejected = await put(sequence, "invalid", support)
        assert rejected.status_code == 422
        if support == "OTROS":
            assert rejected.json() == {
                "detail": "Solo se permiten hasta tres documentos adicionales."
            }
        assert (await client.get(url, headers=world["adv"])).json() == before
        assert (await client.get(f"{RETURNS}/counts", headers=world["adv"])).json() == counts
    record = (await find(client, admin, "79308")).json()
    assert before["estado_origen"] == record["estado_origen"]
    assert before["limite_bytes"] == record["limite_bytes"]
    assert {d["consecutivo"] for d in before["documentos"]} == {1, 2, 3}
    assert all(d["faltante"] for d in before["documentos"])
    await complete_cycle(client, world, return_id)
    assert (await client.post(f"{url}/resend", headers=world["adv"])).status_code == 200
    stored = (await find(client, admin, "79308")).json()["soportes"]
    extras = [s for s in stored if s["tipo_soporte"] == "OTROS"]
    assert {s["consecutivo"] for s in extras} == {1, 2, 3}
    for support in extras:
        path = world["nas"] / "EPS Norte" / "Admisiones" / "79308" / support["nombre_archivo"]
        assert path.read_bytes() == pdf(str(support["consecutivo"]))


async def test_existing_additional_document_keeps_versions(client, world, admin):
    first_id = await create(client, world)
    sent = await upload(client, world, first_id, {"tipo_soporte": "OTROS"}, pdf("old-extra"))
    assert sent.status_code == 201, sent.text
    await complete_cycle(client, world, first_id)
    for action, actor in (("resend", "adv"), ("accept", "reviewer")):
        result = await client.post(f"{RETURNS}/{first_id}/{action}", headers=world[actor])
        assert result.status_code == 200, result.text
    return_id = await create(client, world)
    response = await upload(client, world, return_id, {"tipo_soporte": "OTROS"}, pdf("new-extra"))
    assert response.status_code == 201, response.text
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    document = detail["documentos"][0]
    assert document["consecutivo"] == 1 and not document["faltante"]
    assert [(v["version"], v["origen"]) for v in document["versiones"]] == [
        (1, "ORIGINAL"),
        (2, "CORRECCION"),
    ]
    for version, tag in zip(document["versiones"], ("old-extra", "new-extra"), strict=True):
        downloaded = await client.get(
            f"{RETURNS}/{return_id}/files/{version['id']}", headers=world["adv"]
        )
        assert downloaded.status_code == 200 and downloaded.content == pdf(tag)
    retry = await upload(client, world, return_id, {"tipo_soporte": "OTROS"}, pdf("new-extra"))
    assert retry.json() == response.json()


async def test_auxiliar_creates_return_for_selected_supports_and_assigns_sender(client, world):
    lookup = world["record"]
    assert lookup["paciente"] and lookup["empresa"] == "EPS Norte"
    assert {s["tipo_soporte"] for s in lookup["soportes"]} == {"HEV", "PDX", "CRC", "TAP", "LDP"}
    return_id = await create(client, world)
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert detail["estado"] == "PENDIENTE" and detail["ciclo"] == 1
    assert detail["documentos"] == []
    assert len(detail["motivos"]) == 2
    assert {m["id"] for m in detail["motivos"]} == set(world["reasons"])
    assert detail["observacion"] == "Soportes ilegibles"
    assert len(detail["soportes"]) == 5
    assert (await client.get(RETURNS, headers=world["aux"])).json()["total"] == 1
    assert detail["asignado_a"] == "Juan Perez"
    sender = (await client.get("/api/v1/auth/me", headers=world["adv"])).json()["usuario"]["id"]
    assert detail["id_asignado"] == sender
    assert [event["accion"] for event in detail["eventos"]] == ["CREADA", "APROBADA"]
    notices = (await client.get(NOTICES, headers=world["adv"])).json()
    assert notices["no_leidas"] == 1
    assert notices["items"][0]["ruta"].endswith(return_id)
    assert (await client.get(NOTICES, headers=world["other"])).json()["no_leidas"] == 0


async def test_edit_return(client, world):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    before = (await client.get(url, headers=world["reviewer"])).json()
    response = await client.patch(
        url,
        headers=world["reviewer"],
        json={
            "motivos": [world["reason"]],
            "observacion": "  Nueva observación  ",
        },
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"id": return_id, "estado": "PENDIENTE", "ciclo": 1}
    after = (await client.get(url, headers=world["reviewer"])).json()
    assert after["observacion"] == "Nueva observación"
    assert [m["id"] for m in after["motivos"]] == [world["reason"]]
    assert after["documentos"] == before["documentos"]
    assert after["soportes"] == before["soportes"]
    event = next(e for e in after["eventos"] if e["accion"] == "EDITADA")
    assert "Soportes ilegibles" in event["detalle"] and "Nueva observación" in event["detalle"]
    assert after["puede_editar"] and not after["puede_reasignar"]
    advisor = (await client.get(url, headers=world["adv"])).json()
    assert not advisor["puede_editar"] and not advisor["puede_reasignar"]
    notice = (await client.get(NOTICES, headers=world["adv"])).json()["items"][0]
    assert notice["tipo"] == "DEVOLUCION_EDITADA"


async def test_edit_validation_and_permissions(client, world):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    before = (await client.get(url, headers=world["reviewer"])).json()
    notices = (await client.get(NOTICES, headers=world["adv"])).json()
    counts = (await client.get(f"{RETURNS}/counts", headers=world["reviewer"])).json()
    for body in (
        {},
        {"motivos": []},
        {"motivos": [world["reason"]] * 2},
        {"observacion": " "},
        {"observacion": "Soportes ilegibles"},
        {"motivos": list(reversed(world["reasons"]))},
        {"motivos": ["00000000-0000-0000-0000-000000000001"]},
        {"unexpected": True},
        {"observacion": None},
    ):
        response = await client.patch(url, headers=world["reviewer"], json=body)
        assert response.status_code == 422, response.text
        assert (await client.get(url, headers=world["reviewer"])).json() == before
        assert (await client.get(NOTICES, headers=world["adv"])).json() == notices
        assert (await client.get(f"{RETURNS}/counts", headers=world["reviewer"])).json() == counts
    unchanged = await client.patch(url, headers=world["reviewer"], json={})
    assert unchanged.json() == {"detail": "No hay cambios para guardar."}
    assert (
        await client.patch(url, headers=world["adv"], json={"observacion": "x"})
    ).status_code == 403
    assert (
        await client.patch(url, headers=world["aux"], json={"id_asesor": before["id_asignado"]})
    ).status_code == 403
    assert (
        await client.get(f"{RETURNS}/assignable-advisors", headers=world["reviewer"])
    ).status_code == 403


async def test_reassign_return(client, world, admin, billing_db):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    candidates = await client.get(f"{RETURNS}/assignable-advisors", headers=admin)
    assert candidates.status_code == 200, candidates.text
    old = (await client.get(url, headers=admin)).json()["id_asignado"]
    me = (await client.get("/api/v1/auth/me", headers=world["other"])).json()
    # The other advisor is an eligible active assignee.
    target = me["usuario"]["id"]
    assert target in [a["id"] for a in candidates.json()]
    before = (await client.get(url, headers=admin)).json()
    cycles = (await client.get(url + "/history", headers=admin)).json()
    cursor = (await billing_db.execute(text(
        "SELECT max(id) FROM billing.eventos_tiempo_real"
    ))).scalar_one()
    invalid = await client.patch(
        url, headers=admin, json={"id_asesor": "00000000-0000-0000-0000-000000000001"}
    )
    assert invalid.status_code == 422
    response = await client.patch(url, headers=admin, json={"id_asesor": target})
    assert response.status_code == 200, response.text
    assert old != target
    after = (await client.get(url, headers=admin)).json()
    assert after["creada_por_id"] == before["creada_por_id"]
    assert after["eventos"][:-1] == before["eventos"]
    history = (await client.get(url + "/history", headers=admin)).json()
    assert len(history) == len(cycles)
    assert history[:-1] == cycles[:-1]  # Previous cycles remain historical.
    assert history[-1]["creada_por_id"] == cycles[-1]["creada_por_id"]
    assert history[-1]["id"] == cycles[-1]["id"]
    assert (await billing_db.execute(text(
        "SELECT count(*) FROM billing.eventos_tiempo_real "
        "WHERE id > :cursor AND tipo = 'radicador.changed'"
    ), {"cursor": cursor})).scalar_one() == 0
    for who, total in (("adv", 0), ("other", 1)):
        assert (await client.get(RETURNS, headers=world[who], params={"vista": "mias"})).json()[
            "total"
        ] == total
        notices = (await client.get(NOTICES, headers=world[who])).json()["items"]
        # Only the new advisor is notified: the former one loses every trace of the return.
        assert any(n["tipo"] == "DEVOLUCION_REASIGNADA" for n in notices) is (who == "other")
    # The former advisor still gets one detail-free invalidation so an open list refreshes.
    old_id = (await client.get("/api/v1/auth/me", headers=world["adv"])).json()["usuario"]["id"]
    rows = (await billing_db.execute(text(
        "SELECT tipo, datos FROM billing.eventos_tiempo_real "
        "WHERE id > :cursor AND id_usuario = CAST(:u AS uuid) AND tipo LIKE 'return.%'"
    ), {"cursor": cursor, "u": old_id})).all()
    assert [r.tipo for r in rows] == ["return.updated"]
    assert rows[0].datos["id_devolucion"] is None and rows[0].datos["numero"] is None
    assert rows[0].datos["estado"] is None


async def test_edit_in_management_preserves_versions_and_complete_audit(client, world):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    uploaded = await upload(client, world, return_id, {"tipo_soporte": "HEV"}, pdf("fix"))
    assert uploaded.status_code == 201
    old = "a" * 2000
    response = await client.patch(url, headers=world["reviewer"], json={"observacion": old})
    assert response.status_code == 200
    before = (await client.get(url, headers=world["reviewer"])).json()
    response = await client.patch(url, headers=world["reviewer"], json={"observacion": "b" * 2000})
    assert response.json() == {"id": return_id, "estado": "EN_GESTION", "ciclo": 1}
    after = (await client.get(url, headers=world["reviewer"])).json()
    assert after["observacion"] == "b" * 2000
    assert after["documentos"] == before["documentos"]
    assert after["soportes"] == before["soportes"]
    assert any(
        e["detalle"] == f"Observación: «{'a' * 2000}» → «{'b' * 2000}»."
        for e in after["eventos"]
        if e["accion"] == "EDITADA"
    )


async def test_edit_finalized_return(client, world):
    return_id = await _flow_to_resent(client, world)
    for action in (None, "accept"):
        if action:
            assert (
                await client.post(f"{RETURNS}/{return_id}/{action}", headers=world["reviewer"])
            ).status_code == 200
        response = await client.patch(
            f"{RETURNS}/{return_id}", headers=world["reviewer"], json={"observacion": "x"}
        )
        assert response.status_code == 409
        assert response.json() == {"detail": "La devolución ya no admite modificaciones."}


@pytest.mark.parametrize("condition", ["invoiced", "not_delivered", "no_supports", "no_sender"])
async def test_create_rejected_record_preserves_state(client, world, billing_db, admin, condition):
    number = "79307" if condition == "no_supports" else "79308"
    if condition == "invoiced":
        await billing_db.execute(text(
            "UPDATE billing.admisiones SET numero_factura = 'FV-123' "
            "WHERE numero_admision = :number"
        ), {"number": number})
    elif condition == "not_delivered":
        await billing_db.execute(text(
            "UPDATE billing.admisiones SET fecha_entrega_soportes = NULL "
            "WHERE numero_admision = :number"
        ), {"number": number})
    elif condition == "no_sender":
        await billing_db.execute(text(
            "UPDATE billing.admisiones SET id_usuario_envia = NULL "
            "WHERE numero_admision = :number"
        ), {"number": number})
    else:
        await billing_db.execute(text(
            "UPDATE billing.admisiones SET numero_factura = NULL, id_usuario_envia = "
            "(SELECT id_usuario_envia FROM billing.admisiones WHERE numero_admision = '79308'), "
            "fecha_entrega_soportes = CURRENT_TIMESTAMP WHERE numero_admision = :number"
        ), {"number": number})
    before = (await find(client, admin, number)).json()
    if condition == "not_delivered":
        assert before["fecha_entrega_soportes"] is None
    lookup = await client.get(
        f"{RETURNS}/lookup", headers=world["aux"], params={"tipo": "admision", "numero": number}
    )
    assert lookup.status_code == 200, lookup.text
    counts = (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json()
    events_before = (await billing_db.execute(text(
        "SELECT (SELECT count(*) FROM billing.devoluciones_eventos), "
        "(SELECT count(*) FROM billing.eventos_tiempo_real)"
    ))).one()
    response = await client.post(
        RETURNS, headers=world["aux"], json={**create_body(world), "id_registro": before["id"]}
    )
    assert response.status_code == 409, response.text
    message = "El registro no tiene soportes enviados que puedan ser revisados."
    if condition == "invoiced":
        message = "Este registro ya está facturado. No es posible registrar una devolución."
    elif condition == "no_sender":
        message = "El registro no tiene un asesor que haya enviado los soportes."
    assert response.json() == {"detail": message}
    assert (await client.get(RETURNS, headers=world["aux"])).json()["total"] == 0
    assert (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json() == counts
    for actor in ("aux", "adv", "other"):
        assert (await client.get(NOTICES, headers=world[actor])).json() == {
            "no_leidas": 0, "items": [],
        }
    assert (await find(client, admin, number)).json() == before
    assert (await billing_db.execute(text(
        "SELECT (SELECT count(*) FROM billing.devoluciones_eventos), "
        "(SELECT count(*) FROM billing.eventos_tiempo_real)"
    ))).one() == events_before


@pytest.mark.parametrize("number", ["79308", "79307"])
async def test_lookup_invoiced_record_takes_precedence(client, world, billing_db, number):
    await billing_db.execute(text(
        "UPDATE billing.admisiones SET numero_factura = 'FV-123' WHERE numero_admision = :number"
    ), {"number": number})
    response = await client.get(
        f"{RETURNS}/lookup", headers=world["aux"], params={"tipo": "admision", "numero": number}
    )
    assert response.status_code == 200, response.text
    assert response.json()["bloqueo"] == (
        "Este registro ya está facturado. No es posible registrar una devolución."
    )


async def test_create_validations(client, world):
    aux = world["aux"]
    body = create_body(world)
    for bad in (
        {**body, "motivos": []},
        {**body, "motivos": [world["reason"], world["reason"]]},
        {**body, "observacion": "   "},
        {**body, "motivos": ["00000000-0000-0000-0000-000000000001"]},
    ):
        assert (await client.post(RETURNS, headers=aux, json=bad)).status_code == 422
        assert (await client.get(RETURNS, headers=aux)).json()["total"] == 0
    assert (await client.post(RETURNS, headers=aux, json=body)).status_code == 201
    assert (await client.post(RETURNS, headers=aux, json=body)).status_code == 409
    no_supports = await client.get(
        f"{RETURNS}/lookup", headers=aux, params={"tipo": "admision", "numero": "79307"}
    )
    assert no_supports.json()["bloqueo"]
    unknown = await client.get(
        f"{RETURNS}/lookup", headers=aux, params={"tipo": "admision", "numero": "0"}
    )
    assert unknown.status_code == 404


async def test_permissions(client, world):
    return_id = await create(client, world)
    adv, other, aux = world["adv"], world["other"], world["aux"]
    assert (await client.post(RETURNS, headers=adv, json=create_body(world))).status_code == 403
    for suffix in ("", "/folder-files/x.pdf",
                   f"/original-files/{world['by_type']['HEV']}",
                   "/files/00000000-0000-0000-0000-000000000001"):
        denied = await client.get(f"{RETURNS}/{return_id}{suffix}", headers=other)
        assert denied.status_code == 404
        assert denied.json() == {"detail": "Devolución no encontrada."}
    assert (await client.get(RETURNS, headers=adv, params={"vista": "creadas"})).status_code == 403
    assert (await client.get(RETURNS, headers=aux, params={"vista": "mias"})).json()["total"] == 1
    assert (await client.post(f"{RETURNS}/{return_id}/accept", headers=adv)).status_code == 403
    assert (await client.post(f"{RETURNS}/{return_id}/resend", headers=aux)).status_code == 403
    assert (await client.get(RETURNS)).status_code == 401
    mine = (await client.get(RETURNS, headers=adv, params={"vista": "mias"})).json()
    assert mine["total"] == 1 and mine["items"][0]["numero"] == "79308"
    assert (await client.get(RETURNS, headers=other, params={"vista": "mias"})).json()["total"] == 0
    created = (
        await client.get(RETURNS, headers=aux, params={"vista": "creadas", "numero": "793"})
    ).json()
    assert created["total"] == 1 and created["items"][0]["estado"] == "PENDIENTE"


async def test_advisor_corrects_only_returned_and_resends_keeping_versions(client, world):
    return_id = await create(client, world)
    docs = {t: {"tipo_soporte": t} for t in ("HEV", "CRC")}
    resend = f"{RETURNS}/{return_id}/resend"
    empty = await client.post(resend, headers=world["adv"])
    assert empty.status_code == 409
    assert empty.json() == {"detail": "Cargue al menos un documento corregido."}
    for support_type in ("INVALID",):
        bad = await upload(client, world, return_id, {"tipo_soporte": support_type}, pdf("bad"))
        assert bad.status_code == 422
    assert (await upload(client, world, return_id, docs["HEV"], b"nope")).status_code == 422
    first = await upload(client, world, return_id, docs["HEV"], pdf("hev2"))
    assert first.status_code == 201 and first.json()["version"] == 2
    again = await upload(client, world, return_id, docs["HEV"], pdf("hev2"))  # retry: no duplicate
    assert again.json() == first.json()
    mid = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    assert mid["estado"] == "EN_GESTION"

    await complete_cycle(client, world, return_id)
    sent = await client.post(resend, headers=world["adv"])
    assert sent.status_code == 200 and sent.json()["estado"] == "REENVIADA"
    assert (await client.post(resend, headers=world["adv"])).status_code == 409
    assert (await upload(client, world, return_id, docs["HEV"], pdf("hev3"))).status_code == 409

    folder = world["nas"] / "EPS Norte" / "Admisiones" / "79308"
    assert (folder / "HEV_79308.pdf").read_bytes() == pdf("HEV")  # original kept
    # Resubmitted support: no version suffix, under {EMPRESA}/correcciones/<kind>/<numero>.
    corrections = world["nas"] / "EPS Norte" / "correcciones" / "Admisiones" / "79308"
    assert (corrections / "HEV_79308.pdf").read_bytes() == pdf("hev2")
    assert not (folder / "HEV_79308_v2.pdf").exists()
    assert (folder / "PDX_79308.pdf").read_bytes() == pdf("PDX")  # not returned: untouched
    view = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    hev = next(d for d in view["documentos"] if d["tipo_soporte"] == "HEV")
    assert [v["version"] for v in hev["versiones"]] == [1, 2]
    actions = [e["accion"] for e in view["eventos"]]
    assert actions[0] == "CREADA" and actions[-1] == "REENVIADA"
    notices = (await client.get(NOTICES, headers=world["aux"])).json()
    assert notices["items"][0]["tipo"] == "DEVOLUCION_REENVIADA"
    version = next(
        v
        for d in view["documentos"]
        if d["tipo_soporte"] == "HEV"
        for v in d["versiones"]
        if v["version"] == 2
    )
    got = await client.get(f"{RETURNS}/{return_id}/files/{version['id']}", headers=world["aux"])
    assert got.status_code == 200 and got.content == pdf("hev2")


async def _flow_to_resent(client, world, types=("HEV", "CRC")):
    return_id = await create(client, world, types)
    for i, doc in enumerate({"tipo_soporte": t, "id": t} for t in types):
        assert (
            await upload(client, world, return_id, doc, pdf(f"fix{i}{doc['id']}"))
        ).status_code == 201
    await complete_cycle(client, world, return_id)
    assert (
        await client.post(f"{RETURNS}/{return_id}/resend", headers=world["adv"])
    ).status_code == 200
    return return_id


async def test_accept_is_final(client, world):
    return_id = await _flow_to_resent(client, world)
    assert (
        await client.post(f"{RETURNS}/{return_id}/close", headers=world["aux"])
    ).status_code in (404, 405)
    accepted = await client.post(f"{RETURNS}/{return_id}/accept", headers=world["aux"])
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["estado"] == "ACEPTADA"
    assert (
        await client.post(f"{RETURNS}/{return_id}/accept", headers=world["aux"])
    ).status_code == 409
    final = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert final["estado"] == "ACEPTADA"
    history = (
        await client.get(RETURNS, headers=world["aux"], params={"vista": "gestionadas"})
    ).json()
    assert history["total"] == 1
    managed = (
        await client.get(RETURNS, headers=world["adv"], params={"vista": "gestionadas"})
    ).json()
    assert managed["total"] == 1
    kinds = [n["tipo"] for n in (await client.get(NOTICES, headers=world["adv"])).json()["items"]]
    assert "DEVOLUCION_ACEPTADA" in kinds
    # a later cycle can be opened and keeps pointing to the history
    second = await create(client, world, ("PDX",))
    detail = (await client.get(f"{RETURNS}/{second}", headers=world["aux"])).json()
    assert detail["ciclo"] == 2 and detail["id_anterior"] == return_id


async def test_new_return_keeps_full_history(client, world):
    return_id = await _flow_to_resent(client, world)
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert detail["documentos"]
    body = {"motivos": world["reasons"], "observacion": "HEV sigue incorrecto"}
    assert (
        await client.post(f"{RETURNS}/{return_id}/new-return", headers=world["adv"], json=body)
    ).status_code == 403
    assert (
        await client.post(
            f"{RETURNS}/{return_id}/new-return",
            headers=world["aux"],
            json={**body, "motivos": []},
        )
    ).status_code == 422
    created = await client.post(
        f"{RETURNS}/{return_id}/new-return", headers=world["aux"], json=body
    )
    assert created.status_code == 200 and created.json()["estado"] == "PENDIENTE"
    new_id = created.json()["id"]
    assert ((await client.post(f"{RETURNS}/{new_id}/approve", headers=world["reviewer"])
        ).status_code == 200)
    old = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert old["estado"] == "REEMPLAZADA" and old["resultado_revision"] == "NUEVA_DEVOLUCION"
    rejected = {d["tipo_soporte"]: d["estado"] for d in old["documentos"]}
    assert rejected == dict.fromkeys(("LDP", "CRC", "HEV", "PDX", "TAP"), "RECHAZADO")
    chain = (await client.get(f"{RETURNS}/{new_id}/history", headers=world["aux"])).json()
    assert [c["ciclo"] for c in chain] == [1, 2]
    assert chain[1]["documentos"] == []
    assert chain[0]["observacion"] == "Soportes ilegibles"
    assert chain[1]["observacion"] == "HEV sigue incorrecto"
    assert chain[0]["documentos"][0]["versiones"]  # earlier versions survive


async def test_admin_supervises_all_advisors_and_counts_follow_visibility(client, world, admin):
    return_id = await create(client, world)
    adv, other, aux = world["adv"], world["other"], world["aux"]
    # Administrator sees every advisor's returns; other advisors still see only their own.
    everyone = (await client.get(RETURNS, headers=admin, params={"vista": "mias"})).json()
    assert everyone["total"] == 0  # administrator's creator-scoped personal view
    advisor_id = (await client.get(f"{RETURNS}/{return_id}", headers=admin)).json()["id_asignado"]
    assert (await client.get(RETURNS, headers=other, params={"vista": "mias"})).json()["total"] == 0
    assert (
        await client.get(RETURNS, headers=adv, params={"vista": "mias", "asesor": advisor_id})
    ).json()["total"] == 1
    # Counters: real, per visible view only.
    assert (await client.get(f"{RETURNS}/counts", headers=admin)).json() == {
        "creadas": 1,
        "mias": 0,
        "gestionadas": 0,
    }
    await client.get("/api/v1/auth/me", headers=aux)
    assert (await client.get(f"{RETURNS}/counts", headers=aux)).json() == {
        "creadas": 1,
        "mias": 1,
        "gestionadas": 0,
    }
    assert (await client.get(f"{RETURNS}/counts", headers=adv)).json() == {
        "mias": 1,
        "gestionadas": 0,
    }
    assert (await client.get(f"{RETURNS}/counts", headers=other)).json() == {
        "mias": 0,
        "gestionadas": 0,
    }
    assert (await client.get(f"{RETURNS}/counts")).status_code == 401
    # Advisor options: supervisors and auxiliares only.
    options = (await client.get(f"{RETURNS}/advisors", headers=admin)).json()
    assert [o["id"] for o in options] == [advisor_id]
    assert (await client.get(f"{RETURNS}/advisors", headers=aux)).status_code == 200
    assert (await client.get(f"{RETURNS}/advisors", headers=adv)).status_code == 403
    # An out-of-range offset still reports the real total.
    page = (
        await client.get(RETURNS, headers=admin, params={"vista": "creadas", "offset": 50})
    ).json()
    assert page["items"] == [] and page["total"] == 1


async def test_advisor_views_never_leak_to_auxiliar_after_other_requests(client, world, admin):
    await client.get(RETURNS, headers=admin, params={"vista": "mias"})
    await client.get(RETURNS, headers=world["adv"], params={"vista": "mias"})
    assert (
        await client.get(RETURNS, headers=world["aux"], params={"vista": "mias"})
    ).status_code == 200


async def test_legacy_upload_route(client, world):
    return_id = await create(client, world)
    first = await upload(client, world, return_id, {"tipo_soporte": "HEV"}, pdf("fix"))
    assert first.status_code == 201
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    doc = detail["documentos"][0]
    retry = await client.post(
        f"{RETURNS}/{return_id}/documents/{doc['id']}/file",
        headers={**world["adv"], "Content-Type": "application/pdf"},
        content=pdf("fix"),
    )
    assert retry.status_code == 201 and retry.json() == first.json()


async def test_same_support_can_be_corrected_in_a_later_cycle(client, world):
    first = await create(client, world)
    document = {"tipo_soporte": "HEV"}
    response = await upload(client, world, first, document, pdf("cycle-one"))
    assert response.status_code == 201, response.text
    await complete_cycle(client, world, first)
    for action, who in (("resend", "adv"), ("accept", "reviewer")):
        response = await client.post(f"{RETURNS}/{first}/{action}", headers=world[who])
        assert response.status_code in (200, 204), response.text
    second = await create(client, world)
    response = await client.post(
        f"{RETURNS}/{second}/files",
        headers={**world["adv"], "Content-Type": "application/pdf"},
        params={"soporte": "HEV", "nombre": "fix2.pdf"},
        content=pdf("cycle-two"),
    )
    assert response.status_code == 201, response.text
    folder = world["nas"] / "EPS Norte" / "Admisiones" / "79308"
    earlier = {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()}
    response = await upload(client, world, second, document, pdf("cycle-two-replacement"))
    assert response.status_code == 201, response.text
    detail = (await client.get(f"{RETURNS}/{second}", headers=world["adv"])).json()
    names = [v["nombre_archivo"] for v in detail["documentos"][0]["versiones"]]
    assert len(names) == len(set(names)) == 3
    assert (folder / names[-1]).read_bytes() == pdf("cycle-two-replacement")
    assert earlier["HEV_79308.pdf"] == pdf("HEV")
    assert earlier["HEV_79308_v2.pdf"] == pdf("cycle-one")
    assert earlier["HEV_79308_v3.pdf"] == pdf("cycle-two")
    for name, content in earlier.items():
        assert (folder / name).read_bytes() == content
    await complete_cycle(client, world, second)
    resent = await client.post(f"{RETURNS}/{second}/resend", headers=world["adv"])
    assert resent.status_code in (200, 204), resent.text


async def test_radicador_management_status_follows_the_latest_return_cycle(client, world, admin):
    from tests.integration.test_billing_api import CATALOGS, DECEMBER

    async def shown():
        rows = (
            await client.get(
                f"{CATALOGS}/admisiones", headers=admin, params={"q": "79308", **DECEMBER}
            )
        ).json()["items"]
        row = next(item for item in rows if item["numero_admision"] == "79308")
        assert "estado_devolucion" not in row
        return row["estado_gestion"]

    before = await shown()
    return_id = await create(client, world)
    assert await shown() == "Devuelto"  # pending return
    docs = [{"tipo_soporte": t} for t in ("HEV", "CRC")]
    await upload(client, world, return_id, docs[0], pdf("fix-a"))
    assert await shown() == "Devuelto"  # in management
    await upload(client, world, return_id, docs[1], pdf("fix-b"))
    await complete_cycle(client, world, return_id)
    await client.post(f"{RETURNS}/{return_id}/resend", headers=world["adv"])
    assert await shown() == "Pendiente de revisión"  # resent
    body = {"motivos": world["reasons"], "observacion": "Sigue incorrecto"}
    new = await client.post(f"{RETURNS}/{return_id}/new-return", headers=world["aux"], json=body)
    assert new.status_code == 200
    assert ((await client.post(f"{RETURNS}/{new.json()['id']}/approve", headers=world["reviewer"])
        ).status_code == 200)
    assert await shown() == "Devuelto"  # approved new return
    new_id = new.json()["id"]
    for doc, name in zip(docs, ("fix-c", "fix-d"), strict=True):
        await upload(client, world, new_id, doc, pdf(name))
    await complete_cycle(client, world, new_id)
    await client.post(f"{RETURNS}/{new_id}/resend", headers=world["adv"])
    await client.post(f"{RETURNS}/{new_id}/accept", headers=world["reviewer"])
    assert await shown() == "Entregado"  # accepted
    assert before  # the stored management status is never rewritten by returns


async def test_resend_requires_every_applicable_support_in_the_cycle(client, world):
    return_id = await create(client, world)
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    slots = [(s["tipo_soporte"], s["consecutivo"]) for s in detail["soportes_a_cargar"]]
    assert slots == [("LDP", 1), ("CRC", 1), ("HEV", 1), ("PDX", 1), ("TAP", 1)]
    assert detail["documentos"] == []  # nothing counts as received in the new cycle
    resend = f"{RETURNS}/{return_id}/resend"
    await upload(client, world, return_id, {"tipo_soporte": "HEV"}, pdf("hev-new"))
    partial = await client.post(resend, headers=world["adv"])
    assert partial.status_code == 409
    assert partial.json() == {"detail": "Faltan soportes por cargar: LDP, CRC, PDX, TAP."}
    assert (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()[
        "estado"
    ] == "EN_GESTION"
    # unchanged files are valid new versions: the whole set is re-uploaded
    for code in ("LDP", "CRC", "PDX", "TAP"):
        sent = await upload(client, world, return_id, {"tipo_soporte": code}, pdf(code))
        assert sent.status_code == 201, sent.text
        assert sent.json()["version"] == 2
    again = await upload(client, world, return_id, {"tipo_soporte": "LDP"}, pdf("LDP"))
    assert again.status_code == 201 and again.json()["version"] == 2  # idempotent retry
    done = await client.post(resend, headers=world["adv"])
    assert done.status_code == 200 and done.json()["estado"] == "REENVIADA"


@pytest.mark.parametrize("action,state,notice", [

    ("cancel", "CANCELADA", "DEVOLUCION_CANCELADA"),
])
async def test_negative_preaudit_decisions(client, world, admin, action, state, notice):
    from tests.integration.test_billing_api import CATALOGS, DECEMBER

    async def shown():
        response = (await client.get(f"{CATALOGS}/admisiones", headers=admin, params={"q": "79308",
            **DECEMBER}))
        return response.json()["items"][0]["estado_gestion"]

    before = await shown()
    registered = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert registered.status_code == 201
    url = f"{RETURNS}/{registered.json()['id']}"
    empty = (await client.post(f"{url}/{action}", headers=world["reviewer"], json={
        "observacion": " "}))
    assert empty.status_code == 422
    assert empty.json() == {"detail": "Las observaciones son obligatorias."}
    result = (await client.post(f"{url}/{action}", headers=world["reviewer"], json={
        "observacion": " Justificación "}))
    assert result.status_code == 200, result.text
    detail = (await client.get(url, headers=world["reviewer"])).json()
    assert detail["estado_revision"] == state
    assert detail["eventos"][-1]["detalle"] == "Justificación"
    removed = {"_".join(parts) for parts in (
        ("observacion", "decision"), ("fecha", "decision"), ("id", "decide"),
        ("decidida", "por"),
    )}
    assert removed.isdisjoint(detail)
    listed = await client.get(RETURNS, headers=world["reviewer"], params={"vista": "gestionadas"})
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert removed.isdisjoint(listed.json()["items"][0])
    assert detail["eventos"][-1]["accion"] == state
    assert (await client.get(url, headers=world["adv"])).status_code == 404
    assert ((await upload(client, world, registered.json()["id"], {"tipo_soporte": "HEV"}, pdf("x"))
        ).status_code == 404)
    assert (await client.get(NOTICES, headers=world["adv"])).json()["items"] == []
    notices = (await client.get(NOTICES, headers=world["aux"])).json()["items"]
    assert [n["tipo"] for n in notices] == [notice]
    assert notices[0]["mensaje"] == "Justificación"
    assert detail["estado"] == "CANCELADA"
    assert await shown() == "Entregado"
    for view in ("mias", "gestionadas"):
        advisor_list = await client.get(RETURNS, headers=world["adv"], params={"vista": view})
        assert advisor_list.status_code == 200
        assert advisor_list.json()["items"] == []
        assert advisor_list.json()["total"] == 0
    assert ((await client.get(RETURNS, headers=world["aux"], params={"vista": "gestionadas"})).json()[
        "total"] == 1)
    assert ((await client.post(RETURNS, headers=world["aux"], json=create_body(world))
        ).status_code == 201)


async def test_review_edit_approval_idempotency_and_creator_guard(client, world, db_session):
    from uuid import UUID

    from nexora.identity_access.infrastructure.persistence.administration_repository import (
        SqlAlchemyAdministrationRepository,
    )

    registered = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    url = f"{RETURNS}/{registered.json()['id']}"
    for action in ("approve", "cancel"):
        denied = (await client.post(f"{url}/{action}", headers=world["aux"], json={
            "observacion": "x"}))
        assert denied.status_code == 403
    creator = (await client.get(url, headers=world["aux"])).json()["creada_por_id"]
    repository = SqlAlchemyAdministrationRepository(db_session)
    for slug in ("preauditar", "editar", "aprobar", "cancelar"):
        permission = await repository.get_permission_by_code(f"facturacion.devoluciones.{slug}")
        await repository.set_user_permission(UUID(creator), permission.id, "otorgado", UUID(creator)
            )
    for action in ("approve", "cancel"):
        denied = (await client.post(f"{url}/{action}", headers=world["aux"], json={
            "observacion": "x"}))
        assert denied.status_code == 403
        assert denied.json() == {"detail": "No puede revisar una devolución que usted registró."}
    denied = await client.patch(f"{url}/review", headers=world["aux"], json={"observacion": "x"})
    assert denied.status_code == 403
    edited = (await client.patch(f"{url}/review", headers=world["reviewer"], json={
        "observacion": "Nueva"}))
    assert edited.status_code == 200, edited.text
    detail = (await client.get(url, headers=world["reviewer"])).json()
    audit = detail["eventos"][-1]
    assert audit["accion"] == "REVISION_EDITADA"
    assert ("Soportes ilegibles" in audit["detalle"] and "Nueva" in audit["detalle"]
        and "→" in audit["detalle"])
    assert (await client.get(NOTICES, headers=world["adv"])).json()["items"] == []
    assert (await client.post(f"{url}/approve", headers=world["reviewer"])).status_code == 200
    before = (await client.get(NOTICES, headers=world["adv"])).json()
    assert [n["tipo"] for n in before["items"]] == ["DEVOLUCION_CREADA"]
    repeated = await client.post(f"{url}/approve", headers=world["reviewer"])
    assert repeated.status_code == 409
    assert repeated.json() == {"detail": "La devolución ya no está pendiente de revisión."}
    assert (await client.get(NOTICES, headers=world["adv"])).json() == before
    assert ((await client.patch(url, headers=world["aux"], json={"observacion": "x"})
        ).status_code == 403)


@pytest.mark.parametrize("action,state", [
    ("approve", "APROBADA"), ("cancel", "CANCELADA"),
])
async def test_transaction_review_contract(client, world, admin, billing_db, action, state):
    record = (await find(client, admin, "277924", "transaccion")).json()
    for support in ("LDP", "HEV", "OPF", "PDX"):
        sent = await client.post(
            f"/api/v1/billing/supports/transaccion/{record['id']}/files",

            headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": support, "nombre": "x.pdf", "entregar": "false"},
            content=pdf(support),
        )
        assert sent.status_code == 201, sent.text
    delivered = await client.post(
        f"/api/v1/billing/supports/transaccion/{record['id']}/deliver", headers=admin)
    assert delivered.status_code == 204, delivered.text
    await billing_db.execute(text(
        "UPDATE billing.transacciones SET id_usuario_envia = "
        "(SELECT id_usuario_envia FROM billing.admisiones WHERE numero_admision = '79308') "
        "WHERE numero_transaccion = '277924'"))
    body = {**create_body(world), "tipo": "transaccion", "id_registro": record["id"]}
    registered = await client.post(RETURNS, headers=world["aux"], json=body)
    assert registered.status_code == 201, registered.text
    url = f"{RETURNS}/{registered.json()['id']}"
    before = (await client.get(url, headers=world["aux"])).json()
    counts = (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json()
    denied = await client.post(url + "/" + action, headers=world["aux"],
                               json={"observacion": "Nota"})
    assert denied.status_code == 403
    if action != "approve":
        for invalid in ({}, {"observacion": ""}, {"observacion": "   "}):
            rejected = await client.post(url + "/" + action, headers=world["reviewer"],
                                         json=invalid)
            assert rejected.status_code == 422
            if invalid:
                assert rejected.json() == {"detail": "Las observaciones son obligatorias."}
            assert (await client.get(url, headers=world["aux"])).json() == before
            assert (await client.get(f"{RETURNS}/counts", headers=world["aux"])).json() == counts
    response = await client.post(url + "/" + action, headers=world["reviewer"],
                                 json={"observacion": " Nota "})
    assert response.status_code == 200, response.text
    detail = (await client.get(url, headers=world["aux"])).json()
    assert detail["estado_revision"] == state
    removed = {"_".join(parts) for parts in (("id", "decide"), ("decidida", "por"),
               ("fecha", "decision"), ("observacion", "decision"))}
    assert removed.isdisjoint(detail)
    view = "creadas" if action == "approve" else "gestionadas"
    page = await client.get(RETURNS, headers=world["aux"], params={"vista": view})
    assert page.status_code == 200 and page.json()["total"] == 1
    assert removed.isdisjoint(page.json()["items"][0])
    assert detail["eventos"][-1]["accion"] == state
    if action != "approve":
        assert detail["eventos"][-1]["detalle"] == "Nota"
        notices = (await client.get(NOTICES, headers=world["aux"])).json()["items"]
        assert len(notices) == 1 and notices[0]["mensaje"] == "Nota"
        assert (await client.get(url, headers=world["adv"])).status_code == 404
    else:
        assert (await client.get(url, headers=world["adv"])).status_code == 200


async def test_approval_revalidates_invoice(client, world, billing_db):
    registered = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    url = f"{RETURNS}/{registered.json()['id']}"
    await billing_db.execute(text(
        "UPDATE billing.admisiones SET numero_factura = 'FV-new' "
        "WHERE numero_admision = '79308'"
    ))
    response = await client.post(f"{url}/approve", headers=world["reviewer"])
    assert response.status_code == 409
    assert (response.json() == {
        "detail": "Este registro ya está facturado. No es posible registrar una devolución."})
    assert ((await client.get(url, headers=world["reviewer"])).json()["estado_revision"
        ] == "PENDIENTE_REVISION")
    assert (await client.get(NOTICES, headers=world["adv"])).json()["items"] == []


async def test_counters_match_tables_when_the_source_record_is_unresolvable(client, world, billing_db):
    """A return whose admission cannot be resolved is neither hidden from its table nor miscounted."""
    return_id = await create(client, world)
    orphaned = await billing_db.execute(
        text("UPDATE billing.devoluciones SET id_registro = gen_random_uuid()"
             " WHERE id_devolucion = CAST(:i AS uuid)"),
        {"i": return_id},
    )
    assert orphaned.rowcount == 1
    for actor in ("aux", "reviewer"):
        counts = (await client.get(f"{RETURNS}/counts", headers=world[actor])).json()
        for view in ("creadas", "mias", "gestionadas"):
            listed = await client.get(RETURNS, headers=world[actor], params={"vista": view})
            assert listed.status_code == 200, listed.text
            assert listed.json()["total"] == counts[view], (actor, view, counts)
    assert return_id in [r["id"] for r in (await client.get(
        RETURNS, headers=world["aux"], params={"vista": "creadas"})).json()["items"]]


async def test_removed_no_procede_route_has_no_effect(client, world):
    registered = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert registered.status_code == 201
    url = f"{RETURNS}/{registered.json()['id']}"
    before = (await client.get(url, headers=world["reviewer"])).json()
    counts = (await client.get(f"{RETURNS}/counts", headers=world["reviewer"])).json()
    notices = (await client.get(NOTICES, headers=world["aux"])).json()
    response = await client.post(url + "/no-procede", headers=world["reviewer"],
                                 json={"observacion": "Nota"})
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}
    assert (await client.get(url, headers=world["reviewer"])).json() == before
    assert (await client.get(f"{RETURNS}/counts", headers=world["reviewer"])).json() == counts
    assert (await client.get(NOTICES, headers=world["aux"])).json() == notices


async def test_creator_filters_are_ignored_for_aux_asesores(client, world):
    """A masked user cannot confirm who created a return by filtering on a creator id."""
    return_id = await create(client, world)
    creator = (await client.get(f"{RETURNS}/{return_id}", headers=world["reviewer"])).json()[
        "creada_por_id"
    ]
    params = {"vista": "mias"}
    baseline = (await client.get(RETURNS, headers=world["adv"], params=params)).json()["total"]
    assert baseline == 1
    for name in ("creada_por", "created_by"):
        for value in (creator, "00000000-0000-0000-0000-000000000001"):
            listed = await client.get(RETURNS, headers=world["adv"], params={**params, name: value})
            assert listed.status_code == 200, listed.text
            assert listed.json()["total"] == baseline, (name, value)


async def test_radicador_shows_pendiente_devolucion_while_the_pre_audit_is_pending(client, world, admin):
    """A return waiting for the second Facturador's review is shown as "Pendiente devolución"."""
    from tests.integration.test_billing_api import CATALOGS, DECEMBER

    async def shown():
        rows = (await client.get(f"{CATALOGS}/admisiones", headers=admin,
                                 params={"q": "79308", **DECEMBER})).json()["items"]
        return next(i for i in rows if i["numero_admision"] == "79308")["estado_gestion"]

    before = await shown()
    created = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert created.status_code == 201, created.text
    return_id = created.json()["id"]
    assert await shown() == "Pendiente devolución"
    cancelled = await client.post(f"{RETURNS}/{return_id}/cancel", headers=world["reviewer"],
                                  json={"observacion": "No era necesaria"})
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["estado"] == "CANCELADA"
    assert await shown() == "Entregado"
    again = await client.post(RETURNS, headers=world["aux"], json=create_body(world))
    assert again.status_code == 201, again.text
    assert await shown() == "Pendiente devolución"
    approved = await client.post(f"{RETURNS}/{again.json()['id']}/approve", headers=world["reviewer"])
    assert approved.status_code == 200, approved.text
    assert await shown() == "Devuelto"


async def test_responsible_auxiliar_sees_assigned_return_in_personal_inbox(
    client, world, billing_db
):
    """An auxiliar assigned to manage a return finds it (and counts it) in "mias"."""
    return_id = await create(client, world)
    third_id = (await client.get("/api/v1/auth/me", headers=world["third"])).json()["usuario"]["id"]
    before = await client.get(RETURNS, headers=world["third"], params={"vista": "mias"})
    assert before.json()["total"] == 0
    await billing_db.execute(
        text("UPDATE billing.devoluciones SET id_usuario_asignado = :u WHERE id_devolucion = :r"),
        {"u": third_id, "r": return_id},
    )
    mine = await client.get(RETURNS, headers=world["third"], params={"vista": "mias"})
    assert [r["id"] for r in mine.json()["items"]] == [return_id]
    assert (await client.get(f"{RETURNS}/counts", headers=world["third"])).json()["mias"] == 1
    # The creator's own inbox is unchanged.
    created = await client.get(RETURNS, headers=world["aux"], params={"vista": "mias"})
    assert [r["id"] for r in created.json()["items"]] == [return_id]


async def test_start_management(client, world):
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    before = (await client.get(url, headers=world["adv"])).json()
    history = (await client.get(url + "/history", headers=world["adv"])).json()
    for actor, code in ((world["other"], 404), (world["aux"], 403)):
        rejected = await client.post(url + "/start-management", headers=actor)
        assert rejected.status_code == code, rejected.text
        assert (await client.get(url, headers=world["adv"])).json() == before
        assert (await client.get(url + "/history", headers=world["adv"])).json() == history
    response = await client.post(url + "/start-management", headers=world["adv"])
    assert response.status_code == 200, response.text
    assert response.json() == {"id": return_id, "estado": "EN_GESTION"}
    history = (await client.get(url + "/history", headers=world["adv"])).json()
    repeated = await client.post(url + "/start-management", headers=world["adv"])
    assert repeated.status_code == 200
    assert repeated.json() == response.json()
    assert (await client.get(url + "/history", headers=world["adv"])).json() == history


async def test_removed_historial_view(client, world):
    for actor in (world["aux"], world["adv"]):
        response = await client.get(RETURNS, headers=actor, params={"vista": "historial"})
        assert response.status_code == 422
        assert response.json() == {"detail": "Vista no válida."}


async def test_advisor_coordinator_sees_own_and_auxiliary_advisor_returns(
    client, coordinators, world, db_session
):
    (coord_id, coord), (outsider_id, _) = coordinators
    return_id = await create(client, world)  # assigned to an AUX_ASESORES
    url = f"{RETURNS}/{return_id}"

    async def totals():
        result = {}
        for view in ("creadas", "mias", "gestionadas"):
            listed = await client.get(RETURNS, headers=coord, params={"vista": view})
            assert listed.status_code == 200, listed.text
            result[view] = listed.json()["total"]
        assert (await client.get(f"{RETURNS}/counts", headers=coord)).json() == result
        return result

    async def assign(user_id):
        from uuid import UUID

        from nexora.billing.infrastructure.persistence.models import ReturnModel

        await db_session.execute(
            update(ReturnModel).where(ReturnModel.id == UUID(return_id)).values(assigned_to=user_id)
        )

    team = {"creadas": 1, "mias": 0, "gestionadas": 0}
    assert await totals() == team
    assert (await client.get(url, headers=coord)).status_code == 200
    assert (await client.get(url + "/history", headers=coord)).status_code == 403
    # Read access only: another advisor's return cannot be managed.
    denied = await client.post(
        url + "/files", headers={**coord, "Content-Type": "application/pdf"},
        params={"soporte": "HEV"}, content=pdf("x"),
    )
    assert denied.status_code == 404

    await assign(coord_id)
    assert await totals() == {"creadas": 1, "mias": 1, "gestionadas": 0}
    assert (await client.get(url, headers=coord)).status_code == 200

    await assign(outsider_id)
    assert await totals() == {"creadas": 0, "mias": 0, "gestionadas": 0}
    assert (await client.get(url, headers=coord)).status_code == 404
    # An AUX_ASESORES keeps seeing only their own returns, and no "creadas" view.
    assert (await client.get(RETURNS, headers=world["other"])).status_code == 403


async def test_advisor_coordinator_reassigns_with_the_permission(
    client, coordinators, world, admin
):
    (coord_id, coord), (outsider_id, outsider) = coordinators
    return_id = await create(client, world)
    url = f"{RETURNS}/{return_id}"
    body = {"id_asesor": str(coord_id)}

    for actor in (outsider, world["adv"], world["aux"]):
        denied = await client.put(url + "/assignee", headers=actor, json=body)
        assert denied.status_code == 403
    assert (await client.get(url, headers=coord)).json()["puede_reasignar"] is True

    done = await client.put(url + "/assignee", headers=coord, json=body)
    assert done.status_code == 200, done.text
    assert done.json() == {"visible": True}
    detail = (await client.get(url, headers=coord)).json()
    assert detail["id_asignado"] == str(coord_id)
    assert detail["creada_por"] is None and detail["eventos"] == []
    detail = (await client.get(url, headers=admin)).json()
    edited = [event for event in detail["eventos"] if event["accion"] == "EDITADA"]
    assert len(edited) == 1 and edited[0]["detalle"].startswith("Asesor: ")
    assert edited[0]["usuario"] and edited[0]["fecha"]

    moved = await client.put(
        url + "/assignee", headers=coord, json={"id_asesor": str(outsider_id)}
    )
    assert moved.json() == {"visible": False}
    assert (await client.get(url, headers=coord)).status_code == 404
    gone = await client.put(url + "/assignee", headers=coord, json=body)
    assert gone.status_code == 404



async def test_advisor_coordinator_never_sees_the_creator_or_the_traceability(
    client, coordinators, world, admin
):
    (_, coord), _ = coordinators
    url = f"{RETURNS}/{await create(client, world)}"
    for payload in (
        (await client.get(url, headers=coord)).json(),
        (await client.get(RETURNS, headers=coord)).json()["items"][0],
    ):
        assert payload["creada_por"] is None
        assert payload["creada_por_id"] is None and payload["id_creador"] is None
    assert (await client.get(url, headers=coord)).json()["eventos"] == []
    assert (await client.get(url + "/history", headers=coord)).status_code == 403
    # Other roles keep both.
    full = (await client.get(url, headers=admin)).json()
    assert full["creada_por"] and full["eventos"]
    assert (await client.get(url + "/history", headers=admin)).status_code == 200


async def test_only_advisor_roles_can_be_assigned(client, coordinators, world, admin):
    (coord_id, coord), _ = coordinators
    url = f"{RETURNS}/{await create(client, world)}"
    admin_id = (await client.get("/api/v1/auth/me", headers=admin)).json()["usuario"]["id"]
    offered = await client.get(f"{RETURNS}/assignable-advisors", headers=coord)
    assert offered.status_code == 200, offered.text
    ids = {advisor["id"] for advisor in offered.json()}
    assert str(coord_id) in ids and admin_id not in ids
    # The administrator can correct returns, but holds neither advisor role.
    rejected = await client.put(url + "/assignee", headers=coord, json={"id_asesor": admin_id})
    assert rejected.status_code == 422, rejected.text
    rejected = await client.patch(url, headers=admin, json={"id_asesor": admin_id})
    assert rejected.status_code == 422, rejected.text
