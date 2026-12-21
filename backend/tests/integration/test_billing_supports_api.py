"""Support delivery: search, eligibility, upload/replace, NAS layout, audit and permissions."""

import pytest
from sqlalchemy import text

from tests.integration.test_billing_api import (
    _operational_rows as _catalog_rows,
)
from tests.integration.test_billing_api import (
    admin,
    billing_db,
    role_headers,
)

__all__ = ["admin", "billing_db"]  # fixtures reused by pytest

BASE = "/api/v1/billing/supports"
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n"


def pdf(tag: str) -> bytes:
    return PDF.replace(b"obj<<>>", f"obj<<{tag}>>".encode())


@pytest.fixture
async def nas(app, client, admin, tmp_path, monkeypatch):
    """A local folder configured as the destination through the real configuration endpoint."""
    monkeypatch.setattr(app.state.container.settings, "storage_local_roots", (str(tmp_path),))
    saved = await client.put(
        "/api/v1/billing/storage", headers=admin, json={"ruta_raiz": str(tmp_path)}
    )
    assert saved.status_code == 200, saved.text
    return tmp_path


async def find(client, admin, number="79307", tipo="admision"):
    return await client.get(
        f"{BASE}/search", headers=admin, params={"tipo": tipo, "numero": number}
    )


async def send(
    client, admin, record, kind, support, content,
    name="x.pdf", mime="application/pdf", deliver=False,
):
    return await client.post(
        f"{BASE}/{kind}/{record['id']}/files",
        headers={**admin, "Content-Type": mime},
        params={"soporte": support, "nombre": name, **({} if deliver else {"entregar": "false"})},
        content=content,
    )


async def test_requires_permissions(client, seeder, db_session):
    assert (
        await client.get(f"{BASE}/search", params={"tipo": "admision", "numero": "1"})
    ).status_code == 401
    headers = await role_headers(client, seeder, db_session, "COOR_FACTURACION")
    response = await client.get(
        f"{BASE}/search", headers=headers, params={"tipo": "admision", "numero": "1"}
    )
    assert response.status_code == 403


async def test_search_found_missing_and_invalid_kind(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    found = await find(client, admin)
    body = found.json()
    assert found.status_code == 200
    assert (body["numero"], body["empresa"], body["estado_gestion"]) == (
        "79307",
        "EPS Norte",
        "Pendiente",
    )
    assert body["elegible"] is True and body["soportes"] == []
    assert (await find(client, admin, "nope")).status_code == 404
    assert (await find(client, admin, tipo="otro")).status_code == 404
    assert (await find(client, admin, "277923", "transaccion")).json()["tipo"] == "transaccion"


async def test_upload_stores_pdf_in_record_folder_and_marks_delivered(
    client, admin, billing_db, nas
):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    rejected = await send(client, admin, record, "admision", "HEV", pdf("a"), deliver=True)
    assert rejected.status_code == 409
    assert rejected.json() == {"detail": "Faltan soportes obligatorios: LDP, CRC."}
    assert list(nas.iterdir()) == []
    after = (await find(client, admin)).json()
    assert after["soportes"] == [] and after["estado_gestion"] == "Pendiente"
    assert not after["fecha_entrega_soportes"]
    for query in (
        "SELECT count(*) FROM billing.historial_envios_soportes",
        "SELECT count(*) FROM billing.eventos_tiempo_real",
    ):
        assert (await billing_db.execute(text(query))).scalar() == 0
    assert (await send(client, admin, record, "admision", "LDP", pdf("ldp"))).status_code == 201
    first = await send(client, admin, record, "admision", "CRC", pdf("crc"), deliver=True)
    assert first.status_code == 201
    after = (await find(client, admin)).json()
    assert after["estado_gestion"] == "Entregado"
    assert after["usuario_envia"] and after["fecha_entrega_soportes"]
    assert sorted(s["tipo_soporte"] for s in after["soportes"]) == ["CRC", "LDP"]
    assert first.json()["id"] == next(
        s["id"] for s in after["soportes"] if s["tipo_soporte"] == "CRC"
    )
    assert len(list(nas.rglob("*.pdf"))) == 2
    assert (await billing_db.execute(text(
        "SELECT count(*) FROM billing.historial_envios_soportes"
    ))).scalar() == 2
    assert (await billing_db.execute(text(
        "SELECT count(*) FROM billing.eventos_tiempo_real WHERE tipo='support.delivered'"
    ))).scalar() == 1



async def _return_admission(billing_db):
    await billing_db.execute(
        text(
            "UPDATE billing.admisiones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='DEVUELTO')"
        )
    )


async def test_otros_accepts_up_to_three_files_and_duplicates_are_rejected(
    client, admin, billing_db, nas
):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    folder = nas / "EPS Norte" / "Admisiones" / "79307"
    for index in (1, 2, 3):
        # Delivered blocks further uploads, so the record is returned between files.
        await _return_admission(billing_db)
        sent = await send(client, admin, record, "admision", "OTROS", pdf(str(index)))
        assert sent.status_code == 201
        assert (folder / f"OTROS_79307_{index}.pdf").exists()
    await _return_admission(billing_db)
    assert (await send(client, admin, record, "admision", "OTROS", pdf("2"))).status_code == 201
    fourth = await send(client, admin, record, "admision", "OTROS", pdf("4"))
    assert fourth.status_code == 409
    assert not (folder / "OTROS_79307_4.pdf").exists()


async def test_transactions_only_accept_ldp_hev_opf_and_pdx(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin, "277923", "transaccion")).json()
    for support in ("CRC", "HUA", "HAM", "TAP", "FAT", "OTROS"):
        rejected = await send(client, admin, record, "transaccion", support, pdf(support))
        assert rejected.status_code == 422
    assert (await send(client, admin, record, "transaccion", "LDP", pdf("l"))).status_code == 201


async def test_deliver_requires_mandatory_supports(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    url = f"{BASE}/admision/{record['id']}"

    async def batch(support):
        return await client.post(
            f"{url}/files",
            headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": support, "nombre": "x.pdf", "entregar": "false"},
            content=pdf(support),
        )

    assert (await batch("LDP")).status_code == 201
    missing = await client.post(f"{url}/deliver", headers=admin)
    assert missing.status_code == 409 and "CRC" in missing.json()["detail"]
    assert (await batch("CRC")).status_code == 201
    assert (await client.post(f"{url}/deliver", headers=admin)).status_code == 204


async def test_replacement_overwrites_file_without_versioning(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    await send(client, admin, record, "admision", "PDX", pdf("old"))
    await billing_db.execute(
        text(
            "UPDATE billing.admisiones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='DEVUELTO')"
        )
    )
    assert (await send(client, admin, record, "admision", "PDX", pdf("new"))).status_code == 201
    folder = nas / "EPS Norte" / "Admisiones" / "79307"
    assert [p.name for p in folder.iterdir()] == ["PDX_79307.pdf"]
    assert (folder / "PDX_79307.pdf").read_bytes() == pdf("new")
    actions = (
        (
            await billing_db.execute(
                text("SELECT accion FROM billing.historial_envios_soportes ORDER BY fecha")
            )
        )
        .scalars()
        .all()
    )
    assert actions == ["ENVIO", "REEMPLAZO"]


async def test_invalid_files_never_touch_storage_or_status(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    cases = [
        (b"", "application/pdf", 422),
        (b"MZ not a pdf %%EOF", "application/pdf", 422),
        (b"%PDF-1.4 truncated", "application/pdf", 422),
        (PDF, "text/plain", 415),
    ]
    for content, mime, status in cases:
        assert (
            await send(client, admin, record, "admision", "HEV", content, mime=mime)
        ).status_code == status
    assert (await send(client, admin, record, "admision", "RAN", PDF)).status_code == 422
    assert list(nas.iterdir()) == []
    assert (await find(client, admin)).json()["estado_gestion"] == "Pendiente"


async def test_ineligible_record_and_unavailable_storage_reject(
    client, admin, billing_db, nas, app
):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    await billing_db.execute(
        text(
            "UPDATE billing.admisiones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='ANULADO')"
        )
    )
    rejected = await send(client, admin, record, "admision", "HEV", PDF)
    assert rejected.status_code == 409
    assert list(nas.iterdir()) == []
    await billing_db.execute(
        text("UPDATE billing.configuracion_almacenamiento SET ruta_raiz = :p"),
        {"p": str(nas / "missing")},
    )
    await billing_db.execute(
        text(
            "UPDATE billing.admisiones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='PENDIENTE')"
        )
    )
    unavailable = await send(client, admin, record, "admision", "HEV", PDF)
    assert unavailable.status_code == 503
    assert "Verifica la disponibilidad del almacenamiento" in unavailable.text
    assert str(nas) not in unavailable.text


async def test_download_and_delete_rules(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    await send(client, admin, record, "admision", "HEV", pdf("a"))
    support = (await find(client, admin)).json()["soportes"][0]
    url = f"{BASE}/admision/{record['id']}/files/{support['id']}"
    downloaded = await client.get(url, headers=admin)
    assert downloaded.status_code == 200 and downloaded.content == pdf("a")
    assert downloaded.headers["content-type"] == "application/pdf"
    await send(client, admin, record, "admision", "LDP", pdf("ldp"))
    await send(client, admin, record, "admision", "CRC", pdf("crc"), deliver=True)
    # Delivered records are not eligible: deletion is refused and nothing changes.
    assert (await client.delete(url, headers=admin)).status_code == 409
    assert (nas / "EPS Norte" / "Admisiones" / "79307" / "HEV_79307.pdf").exists()


async def test_delete_removes_file_and_metadata_for_unbilled_returned_record(
    client, admin, billing_db, nas
):
    await _operational_rows(billing_db)
    record = (await find(client, admin, "277924", "transaccion")).json()
    await send(client, admin, record, "transaccion", "PDX", pdf("h"))
    await billing_db.execute(
        text(
            "UPDATE billing.transacciones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='DEVUELTO')"
        )
    )
    support = (await find(client, admin, "277924", "transaccion")).json()["soportes"][0]
    url = f"{BASE}/transaccion/{record['id']}/files/{support['id']}"
    assert (await client.delete(url, headers=admin)).status_code == 204
    assert not list(nas.rglob("*.pdf"))
    assert (await find(client, admin, "277924", "transaccion")).json()["soportes"] == []
    assert (await client.get(url, headers=admin)).status_code == 404


async def test_configured_patterns_drive_both_flows(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    saved = await client.put(
        "/api/v1/billing/storage",
        headers=admin,
        json={
            "ruta_raiz": str(nas),
            "carpeta_admisiones": "Ingresos",
            "patron_admisiones": "{EMPRESA}/Ingresos/{NUMERO_ADMISION}/",
            "patron_transacciones": "Tx/{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}",
        },
    )
    assert saved.status_code == 200
    adm = (await find(client, admin)).json()
    assert (await send(client, admin, adm, "admision", "HEV", pdf("a"))).status_code == 201
    assert (nas / "EPS Norte" / "Ingresos" / "79307" / "HEV_79307.pdf").read_bytes() == pdf("a")
    tra = (await find(client, admin, "277923", "transaccion")).json()
    assert (await send(client, admin, tra, "transaccion", "PDX", pdf("t"))).status_code == 201
    stored = nas / "Tx" / "EPS Norte" / "Transacciones" / "277923" / "PDX_277923.pdf"
    assert stored.read_bytes() == pdf("t")
    assert not (nas / "Facturacion").exists()


async def test_unknown_file_with_the_same_name_is_never_overwritten(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    folder = nas / "EPS Norte" / "Admisiones" / "79307"
    folder.mkdir(parents=True)
    (folder / "HEV_79307.pdf").write_bytes(b"foreign document")
    response = await send(client, admin, record, "admision", "HEV", pdf("a"))
    assert response.status_code == 409
    assert (folder / "HEV_79307.pdf").read_bytes() == b"foreign document"
    assert (await find(client, admin)).json()["estado_gestion"] == "Pendiente"


async def test_batch_stores_every_file_then_delivers_once_and_retry_is_idempotent(
    client, admin, billing_db, nas
):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    url = f"{BASE}/admision/{record['id']}"

    async def batch(support, content):
        return await client.post(
            f"{url}/files",
            headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": support, "nombre": "x.pdf", "entregar": "false"},
            content=content,
        )

    assert (await batch("LDP", pdf("a"))).status_code == 201
    # A failing CRC (invalid content) does not block the next files, and the record stays open.
    assert (await batch("CRC", b"not a pdf")).status_code == 422
    assert (await batch("HAM", pdf("b"))).status_code == 201
    state = (await find(client, admin)).json()
    assert state["estado_gestion"] == "Pendiente" and len(state["soportes"]) == 2
    # Retrying the already stored file creates no duplicate; the failed one now succeeds.
    assert (await batch("LDP", pdf("a"))).status_code == 201
    assert (await batch("CRC", pdf("c"))).status_code == 201
    assert (await client.post(f"{url}/deliver", headers=admin)).status_code == 204
    done = (await find(client, admin)).json()
    assert done["estado_gestion"] == "Entregado"
    assert sorted(s["tipo_soporte"] for s in done["soportes"]) == ["CRC", "HAM", "LDP"]
    assert (await client.post(f"{url}/deliver", headers=admin)).status_code == 409


async def test_deliver_requires_stored_supports(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    response = await client.post(f"{BASE}/admision/{record['id']}/deliver", headers=admin)
    assert response.status_code == 409


async def test_closed_source_status_only_blocks_admissions(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    await billing_db.execute(text("UPDATE billing.estados_origen SET nombre = 'CERRADO'"))
    admission = (await find(client, admin)).json()
    transaction = (await find(client, admin, "277923", "transaccion")).json()
    assert admission["elegible"] is False
    assert "cerrado" in admission["motivo_no_elegible"]
    assert (await send(client, admin, admission, "admision", "LDP", pdf("a"))).status_code == 409
    assert transaction["elegible"] is True
    assert (
        await send(client, admin, transaction, "transaccion", "LDP", pdf("t"))
    ).status_code == 201


async def _operational_rows(billing_db):
    """Adapt catalog seeds for supports: both record kinds must be unbilled."""
    await _catalog_rows(billing_db)
    await billing_db.execute(text("UPDATE billing.admisiones SET numero_factura = NULL"))
    await billing_db.execute(text("UPDATE billing.transacciones SET numero_factura = NULL"))


def sized_pdf(size: int) -> bytes:
    head, tail = b"%PDF-1.4\n", b"\n%%EOF\n"
    return head + b"0" * (size - len(head) - len(tail)) + tail


@pytest.mark.parametrize(
    "size", [100 * 1024, 900 * 1024, 1024 * 1024, 3 * 1024 * 1024, 5 * 1024 * 1024],
)
async def test_accepts_pdfs_up_to_exactly_5_mib(client, admin, billing_db, nas, size):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    assert record["limite_bytes"] == 5 * 1024 * 1024
    response = await send(client, admin, record, "admision", "HEV", sized_pdf(size))
    assert response.status_code == 201, response.text
    stored = [p for p in nas.rglob("*") if p.is_file()]
    assert [p.stat().st_size for p in stored] == [size]


async def test_rejects_over_5_mib_and_empty_with_clear_messages(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin)).json()
    big = await send(client, admin, record, "admision", "HEV", sized_pdf(5 * 1024 * 1024 + 1))
    assert big.status_code == 413
    assert big.json()["detail"] == "El archivo supera el tamaño máximo permitido de 5 MB."
    empty = await send(client, admin, record, "admision", "HEV", b"")
    assert (empty.status_code, empty.json()["detail"]) == (
        422,
        "El archivo está vacío y no puede procesarse.",
    )
    fake = await send(client, admin, record, "admision", "HEV", b"MZ %%EOF")
    assert fake.json()["detail"] == "Solo se permiten archivos PDF."
    assert [p for p in nas.rglob("*") if p.is_file()] == []


async def test_transaction_hev_optional_storage_and_delivery_events(
    client, admin, catalog_users, billing_db, nas,
):
    from uuid import UUID

    from nexora.billing.infrastructure.realtime.broker import Broker

    await _operational_rows(billing_db)
    record = (await find(client, admin, "277923", "transaccion")).json()
    await billing_db.execute(text(
        "UPDATE billing.transacciones SET numero_factura = NULL, id_estado_gestion = "
        "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo='PENDIENTE')"
    ))
    url = f"{BASE}/transaccion/{record['id']}"

    async def events():
        return (await billing_db.execute(text(
            "SELECT * FROM billing.eventos_tiempo_real "
            "WHERE tipo = 'support.delivered' ORDER BY id"
        ))).mappings().all()

    async def batch(kind, content):
        return await client.post(
            f"{url}/files", headers={**admin, "Content-Type": "application/pdf"},
            params={"soporte": kind, "nombre": "x.pdf", "entregar": "false"},
            content=content,
        )

    rejected = await client.post(f"{url}/deliver", headers=admin)
    assert rejected.status_code == 409
    assert await events() == []
    for forbidden in ("CRC", "HUA", "HAM", "TAP", "FAT", "OTROS"):
        response = await batch(forbidden, pdf(forbidden))
        assert response.status_code == 422
        assert response.json() == {
            "detail": "Este tipo de soporte no corresponde al tipo de registro.",
        }
    for content in (b"", b"MZ %%EOF", b"%PDF-1.4 truncated"):
        assert (await batch("HEV", content)).status_code == 422
    assert (await find(client, admin, "277923", "transaccion")).json()["soportes"] == []
    assert list(nas.iterdir()) == [] and await events() == []
    assert (await batch("HEV", pdf("old"))).status_code == 201
    missing = await client.post(f"{url}/deliver", headers=admin)
    assert missing.status_code == 409
    assert await events() == []
    assert (await batch("HEV", pdf("new"))).status_code == 201
    folder = nas / "EPS Norte" / "Transacciones" / "277923"
    assert [p.name for p in folder.iterdir()] == ["HEV_277923.pdf"]
    assert (folder / "HEV_277923.pdf").read_bytes() == pdf("new")
    state = (await find(client, admin, "277923", "transaccion")).json()
    assert [s["tipo_soporte"] for s in state["soportes"]] == ["HEV"]
    assert state["estado_gestion"] == "Pendiente"
    assert (await batch("LDP", pdf("ldp"))).status_code == 201
    assert (await client.post(f"{url}/deliver", headers=admin)).status_code == 204
    rows = await events()
    assert len(rows) == 1
    assert rows[0]["datos"] == {"tipo_registro": "TRANSACCION", "id_registro": record["id"]}
    assert (await client.post(f"{url}/deliver", headers=admin)).status_code == 409
    assert len(await events()) == 1

    # The legacy upload-and-deliver path also emits, with HEV absent.
    other = (await find(client, admin, "277924", "transaccion")).json()
    assert (await send(
        client, admin, other, "transaccion", "LDP", pdf("other"), deliver=True
    )).status_code == 201
    rows = await events()
    assert len(rows) == 2
    assert rows[1]["datos"] == {"tipo_registro": "TRANSACCION", "id_registro": other["id"]}

    class Database:
        async def session(self):
            yield billing_db

    broker = Broker(Database())
    user = (await client.get("/api/v1/auth/me", headers=admin)).json()["usuario"]["id"]
    allowed = broker.subscribe(UUID(user), False)
    viewer = broker.subscribe(catalog_users[0], False)
    denied = broker.subscribe(catalog_users[1], True)
    # Uploads also publish radicador.changed; this test pins only the delivery events.
    assert [r["id"] for r in await broker.replay(billing_db, allowed, 0)
            if r["tipo"] == "support.delivered"] == [r["id"] for r in rows]
    assert await broker.replay(billing_db, denied, 0) == []
    await broker.poll_once()
    def drained(sub):
        out = []
        while not sub.queue.empty():
            out.append(sub.queue.get_nowait())
        return [r["id"] for r in out if r["tipo"] == "support.delivered"]

    assert drained(allowed) == [r["id"] for r in rows]
    assert denied.queue.empty()
    assert drained(viewer) == [r["id"] for r in rows]
    assert [r for r in await broker.replay(billing_db, viewer, 0)
            if r["tipo"] == "support.delivered"] == [dict(r) for r in rows]
    from nexora.identity_access.infrastructure.persistence.administration_repository import (
        SqlAlchemyAdministrationRepository,
    )

    repository = SqlAlchemyAdministrationRepository(billing_db)
    permission = await repository.get_permission_by_code("facturacion.catalogos.ver")
    await repository.set_user_permission(catalog_users[0], permission.id, "revocado", UUID(user))
    assert await broker.replay(billing_db, viewer, 0) == []
    assert not await broker.authorized(viewer, dict(rows[0]), billing_db)

    lookup = await client.get(
        "/api/v1/billing/returns/lookup", headers=admin,
        params={"tipo": "transaccion", "numero": "277924"},
    )
    assert lookup.status_code == 200, lookup.text
    assert lookup.json()["tipos_faltantes"] == ["HEV", "OPF", "PDX"]


@pytest.fixture
async def catalog_users(seeder):
    viewer = await seeder.create_user(username="catalogview", email="catalogview@nexora.co")
    await seeder.grant_role(
        viewer, role_code="CATALOG_VIEWER", permissions=("facturacion.catalogos.ver",),
    )
    denied = await seeder.create_user(username="catalogdeny", email="catalogdeny@nexora.co")
    return viewer, denied


@pytest.mark.parametrize("kind,number,support,missing", [
    ("admision", "79307", "LDP", "CRC"),
    ("transaccion", "277923", "HEV", "LDP"),
])
async def test_inline_delivery_missing_is_atomic(client, admin, billing_db, nas,
                                                kind, number, support, missing):
    await _operational_rows(billing_db)
    record = (await find(client, admin, number, kind)).json()
    response = await send(client, admin, record, kind, support, pdf(support), deliver=True)
    assert response.status_code == 409
    assert response.json() == {"detail": f"Faltan soportes obligatorios: {missing}."}
    after = (await find(client, admin, number, kind)).json()
    assert after["soportes"] == []
    assert after["estado_gestion"] == record["estado_gestion"]
    assert after["fecha_entrega_soportes"] == record["fecha_entrega_soportes"]
    assert list(nas.iterdir()) == []
    for query in (
        "SELECT count(*) FROM billing.historial_envios_soportes",
        "SELECT count(*) FROM billing.eventos_tiempo_real",
    ):
        assert (await billing_db.execute(text(query))).scalar() == 0


async def test_persisted_identity_scope_and_retries(client, admin, billing_db, nas):
    await _operational_rows(billing_db)
    record = (await find(client, admin, "277923", "transaccion")).json()
    other = (await find(client, admin, "277924", "transaccion")).json()
    first = await send(client, admin, record, "transaccion", "LDP", pdf("ldp"))
    assert first.status_code == 201
    state = (await find(client, admin, "277923", "transaccion")).json()
    assert state["soportes"][0]["id"] == first.json()["id"]
    retry = await send(client, admin, record, "transaccion", "LDP", pdf("ldp"))
    assert retry.status_code == 201 and retry.json() == first.json()
    for kind, target in (("transaccion", other), ("admision", record)):
        url = f"{BASE}/{kind}/{target['id']}/files/{first.json()['id']}"
        assert (await client.get(url, headers=admin)).status_code == 404
        assert (await client.delete(url, headers=admin)).status_code == 404
        response = await client.post(f"{BASE}/{kind}/{target['id']}/deliver", headers=admin)
        assert response.status_code == (409 if kind == "transaccion" else 404)
    complete = await send(client, admin, record, "transaccion", "LDP", pdf("ldp"), deliver=True)
    assert complete.status_code == 201 and complete.json() == first.json()
    retry = await send(client, admin, record, "transaccion", "LDP", pdf("ldp"), deliver=True)
    assert retry.status_code == 409  # delivered eligibility is unchanged
    state = (await find(client, admin, "277923", "transaccion")).json()
    assert state["estado_gestion"] == "Entregado"
    assert [s["id"] for s in state["soportes"]] == [first.json()["id"]]
    assert [p.read_bytes() for p in nas.rglob("*.pdf")] == [pdf("ldp")]
    assert (await billing_db.execute(text(
        "SELECT count(*) FROM billing.historial_envios_soportes"
    ))).scalar() == 1
    assert (await billing_db.execute(text(
        "SELECT count(*) FROM billing.eventos_tiempo_real WHERE tipo='support.delivered'"
    ))).scalar() == 1
