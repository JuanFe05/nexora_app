"""Documentary returns: create, assign, correct only returned supports, resend, review, trace."""

import pytest
from sqlalchemy import text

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
    return aux_id, aux, adv_id, adv, other


@pytest.fixture
async def world(client, db_session, admin, people, billing_db, nas):
    """An admission with five sent supports, an auxiliar, the sending advisor and another one."""
    aux_id, aux, adv_id, adv, other = people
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
    return {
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
        "motivo_general": "Soportes ilegibles",
        "documentos": [
            {"id_soporte": world["by_type"][t], "observacion": f"{t} ilegible"} for t in types
        ],
    }


async def create(client, world, types=("HEV", "CRC")):
    response = await client.post(RETURNS, headers=world["aux"], json=create_body(world, types))
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def upload(client, world, return_id, document, content, name="fix.pdf"):
    return await client.post(
        f"{RETURNS}/{return_id}/documents/{document['id']}/file",
        headers={**world["adv"], "Content-Type": "application/pdf"},
        params={"nombre": name},
        content=content,
    )


async def test_auxiliar_creates_return_for_selected_supports_and_assigns_sender(client, world):
    lookup = world["record"]
    assert lookup["paciente"] and lookup["empresa"] == "EPS Norte"
    assert {s["tipo_soporte"] for s in lookup["soportes"]} == {"HEV", "PDX", "CRC", "TAP", "LDP"}
    return_id = await create(client, world)
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert detail["estado"] == "PENDIENTE" and detail["ciclo"] == 1
    assert [d["tipo_soporte"] for d in detail["documentos"]] == ["CRC", "HEV"]
    assert all(d["versiones"][0]["origen"] == "ORIGINAL" for d in detail["documentos"])
    assert detail["asignado_a"] == "Juan Perez"
    notices = (await client.get(NOTICES, headers=world["adv"])).json()
    assert notices["no_leidas"] == 1
    assert notices["items"][0]["ruta"].endswith(return_id)
    assert (await client.get(NOTICES, headers=world["other"])).json()["no_leidas"] == 0


async def test_create_validations(client, world):
    aux = world["aux"]
    body = create_body(world)
    for bad in (
        {**body, "documentos": []},
        {**body, "motivo_general": "  "},
        {**body, "documentos": [{"id_soporte": world["by_type"]["HEV"], "observacion": " "}]},
        {**body, "documentos": [{"tipo_soporte": "HEV", "observacion": "x"}]},  # already sent
    ):
        assert (await client.post(RETURNS, headers=aux, json=bad)).status_code == 422
    missing = {**body, "documentos": [{"tipo_soporte": "HAM", "observacion": "Nunca adjuntado"}]}
    assert (await client.post(RETURNS, headers=aux, json=missing)).status_code == 201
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
    assert (await client.get(f"{RETURNS}/{return_id}", headers=other)).status_code == 404
    assert (await client.get(RETURNS, headers=adv, params={"vista": "creadas"})).status_code == 403
    assert (await client.get(RETURNS, headers=aux, params={"vista": "mias"})).status_code == 403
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
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    docs = {d["tipo_soporte"]: d for d in detail["documentos"]}
    resend = f"{RETURNS}/{return_id}/resend"
    assert (await client.post(resend, headers=world["adv"])).status_code == 409
    assert (await upload(client, world, return_id, docs["HEV"], b"nope")).status_code == 422
    first = await upload(client, world, return_id, docs["HEV"], pdf("hev2"))
    assert first.status_code == 201 and first.json()["version"] == 2
    again = await upload(client, world, return_id, docs["HEV"], pdf("hev2"))  # retry: no duplicate
    assert again.json() == first.json()
    mid = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    assert mid["estado"] == "EN_GESTION"
    assert (await client.post(resend, headers=world["adv"])).status_code == 409
    assert (await upload(client, world, return_id, docs["CRC"], pdf("crc2"))).status_code == 201
    sent = await client.post(resend, headers=world["adv"])
    assert sent.status_code == 200 and sent.json()["estado"] == "REENVIADA"
    assert (await client.post(resend, headers=world["adv"])).status_code == 409
    assert (await upload(client, world, return_id, docs["HEV"], pdf("hev3"))).status_code == 409

    folder = world["nas"] / "EPS Norte" / "Admisiones" / "79308"
    assert (folder / "HEV_79308.pdf").read_bytes() == pdf("HEV")  # original kept
    assert (folder / "HEV_79308_v2.pdf").read_bytes() == pdf("hev2")
    assert (folder / "PDX_79308.pdf").read_bytes() == pdf("PDX")  # not returned: untouched
    view = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert [v["version"] for d in view["documentos"] for v in d["versiones"]] == [1, 2, 1, 2]
    actions = [e["accion"] for e in view["eventos"]]
    assert actions[0] == "CREADA" and actions[-1] == "REENVIADA"
    notices = (await client.get(NOTICES, headers=world["aux"])).json()
    assert notices["items"][0]["tipo"] == "DEVOLUCION_REENVIADA"
    version = next(v for d in view["documentos"] for v in d["versiones"] if v["version"] == 2)
    got = await client.get(f"{RETURNS}/{return_id}/files/{version['id']}", headers=world["aux"])
    assert got.status_code == 200 and got.content in (pdf("hev2"), pdf("crc2"))


async def _flow_to_resent(client, world, types=("HEV", "CRC")):
    return_id = await create(client, world, types)
    detail = (await client.get(f"{RETURNS}/{return_id}", headers=world["adv"])).json()
    for i, doc in enumerate(detail["documentos"]):
        assert (
            await upload(client, world, return_id, doc, pdf(f"fix{i}{doc['id']}"))
        ).status_code == 201
    assert (
        await client.post(f"{RETURNS}/{return_id}/resend", headers=world["adv"])
    ).status_code == 200
    return return_id


async def test_accept_then_close(client, world):
    return_id = await _flow_to_resent(client, world)
    assert (
        await client.post(f"{RETURNS}/{return_id}/close", headers=world["aux"])
    ).status_code == 409
    accepted = await client.post(f"{RETURNS}/{return_id}/accept", headers=world["aux"])
    assert accepted.json()["estado"] == "ACEPTADA"
    assert (
        await client.post(f"{RETURNS}/{return_id}/accept", headers=world["aux"])
    ).status_code == 409
    closed = await client.post(f"{RETURNS}/{return_id}/close", headers=world["aux"])
    assert closed.json()["estado"] == "CERRADA"
    history = (
        await client.get(RETURNS, headers=world["aux"], params={"vista": "historial"})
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
    hev = next(d for d in detail["documentos"] if d["tipo_soporte"] == "HEV")
    body = {
        "motivo_general": "HEV sigue incorrecto",
        "documentos": [{"id_documento": hev["id"], "observacion": "Aún ilegible"}],
    }
    assert (
        await client.post(f"{RETURNS}/{return_id}/new-return", headers=world["adv"], json=body)
    ).status_code == 403
    assert (
        await client.post(
            f"{RETURNS}/{return_id}/new-return",
            headers=world["aux"],
            json={**body, "documentos": []},
        )
    ).status_code == 422
    created = await client.post(
        f"{RETURNS}/{return_id}/new-return", headers=world["aux"], json=body
    )
    assert created.status_code == 200 and created.json()["estado"] == "PENDIENTE"
    new_id = created.json()["id"]
    old = (await client.get(f"{RETURNS}/{return_id}", headers=world["aux"])).json()
    assert old["estado"] == "CERRADA" and old["resultado_revision"] == "NUEVA_DEVOLUCION"
    assert {d["tipo_soporte"]: d["estado"] for d in old["documentos"]} == {
        "HEV": "RECHAZADO",
        "CRC": "ACEPTADO",
    }
    chain = (await client.get(f"{RETURNS}/{new_id}/history", headers=world["adv"])).json()
    assert [c["ciclo"] for c in chain] == [1, 2]
    assert chain[1]["documentos"][0]["versiones"][0]["version"] == 1
    assert chain[0]["documentos"][0]["versiones"]  # earlier versions survive


async def test_admin_supervises_all_advisors_and_counts_follow_visibility(client, world, admin):
    return_id = await create(client, world)
    adv, other, aux = world["adv"], world["other"], world["aux"]
    # Administrator sees every advisor's returns; other advisors still see only their own.
    everyone = (await client.get(RETURNS, headers=admin, params={"vista": "mias"})).json()
    assert everyone["total"] == 1 and everyone["items"][0]["id"] == return_id
    advisor_id = everyone["items"][0]["id_asignado"]
    filtered = await client.get(RETURNS, headers=admin, params={"vista": "mias", "asesor": advisor_id})
    assert filtered.json()["total"] == 1
    nobody = await client.get(
        RETURNS, headers=admin, params={"vista": "mias", "asesor": "00000000-0000-0000-0000-000000000001"}
    )
    assert nobody.json()["total"] == 0
    assert (await client.get(RETURNS, headers=other, params={"vista": "mias"})).json()["total"] == 0
    assert (await client.get(RETURNS, headers=adv, params={"vista": "mias", "asesor": advisor_id})).json()["total"] == 1
    # Counters: real, per visible view only.
    assert (await client.get(f"{RETURNS}/counts", headers=admin)).json() == {
        "creadas": 1, "historial": 0, "mias": 1, "gestionadas": 0,
    }
    me = (await client.get("/api/v1/auth/me", headers=aux)).json()
    assert (await client.get(f"{RETURNS}/counts", headers=aux)).json() == {"creadas": 1, "historial": 0}
    assert (await client.get(f"{RETURNS}/counts", headers=adv)).json() == {"mias": 1, "gestionadas": 0}
    assert (await client.get(f"{RETURNS}/counts", headers=other)).json() == {"mias": 0, "gestionadas": 0}
    assert (await client.get(f"{RETURNS}/counts")).status_code == 401
    # Advisor options: supervisors and auxiliares only.
    options = (await client.get(f"{RETURNS}/advisors", headers=admin)).json()
    assert [o["id"] for o in options] == [advisor_id]
    assert (await client.get(f"{RETURNS}/advisors", headers=aux)).status_code == 200
    assert (await client.get(f"{RETURNS}/advisors", headers=adv)).status_code == 403
    # An out-of-range offset still reports the real total.
    page = (await client.get(RETURNS, headers=admin, params={"vista": "creadas", "offset": 50})).json()
    assert page["items"] == [] and page["total"] == 1


async def test_advisor_views_never_leak_to_auxiliar_after_other_requests(client, world, admin):
    await client.get(RETURNS, headers=admin, params={"vista": "mias"})
    await client.get(RETURNS, headers=world["adv"], params={"vista": "mias"})
    assert (await client.get(RETURNS, headers=world["aux"], params={"vista": "mias"})).status_code == 403
