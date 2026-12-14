"""Support storage root: permissions, path policy, persistence and audit."""

import pytest
from sqlalchemy import text

from tests.integration.test_billing_api import role_headers

STORAGE = "/api/v1/billing/storage"


@pytest.fixture
async def admin(client, seeder, db_session):
    return await role_headers(client, seeder, db_session, "ADMINISTRADOR")


@pytest.fixture
def allowed(app, tmp_path, monkeypatch):
    monkeypatch.setattr(app.state.container.settings, "storage_local_roots", (str(tmp_path),))
    return tmp_path


async def test_requires_authentication_and_dedicated_permissions(client, seeder, db_session):
    assert (await client.get(STORAGE)).status_code == 401
    headers = await role_headers(client, seeder, db_session, "COOR_FACTURACION")
    assert (await client.get(STORAGE, headers=headers)).status_code == 403
    body = {"ruta_raiz": "/x"}
    assert (await client.post(f"{STORAGE}/validate", headers=headers, json=body)).status_code == 403
    assert (await client.put(STORAGE, headers=headers, json=body)).status_code == 403


async def test_unconfigured_storage_is_reported_without_path(client, admin, allowed):
    response = await client.get(STORAGE, headers=admin)
    assert response.status_code == 200
    assert response.json()["ruta_raiz"] is None
    assert response.json()["disponible"] is False


async def test_validate_rejects_empty_relative_traversal_and_outside_paths(client, admin, allowed):
    outside = str(allowed.parent)
    cases = ["", "relativa/carpeta", f"{allowed}/../otra", outside, str(allowed / "no-existe")]
    for path in cases:
        result = await client.post(f"{STORAGE}/validate", headers=admin, json={"ruta_raiz": path})
        assert result.status_code == 200, path
        assert result.json()["valida"] is False, path


async def test_save_persists_audits_and_does_not_touch_files(client, admin, allowed, db_session):
    folder = allowed / "nexora"
    folder.mkdir()
    marker = folder / "existing.pdf"
    marker.write_bytes(b"%PDF-1.4")
    valid = await client.post(f"{STORAGE}/validate", headers=admin, json={"ruta_raiz": str(folder)})
    assert valid.json()["valida"] is True
    saved = await client.put(STORAGE, headers=admin, json={"ruta_raiz": str(folder)})
    assert saved.status_code == 200
    assert saved.json()["ruta_raiz"] == str(folder)
    assert saved.json()["disponible"] is True
    assert saved.json()["usuario_actualiza"]
    assert (await client.get(STORAGE, headers=admin)).json()["ruta_raiz"] == str(folder)
    assert marker.read_bytes() == b"%PDF-1.4"
    rows = (
        await db_session.execute(
            text(
                "SELECT ruta_anterior, ruta_nueva "
                "FROM billing.configuracion_almacenamiento_auditoria"
            )
        )
    ).all()
    assert rows == [(None, str(folder))]


async def test_save_rejects_invalid_path_and_keeps_previous(client, admin, allowed, db_session):
    folder = allowed / "nexora"
    folder.mkdir()
    await client.put(STORAGE, headers=admin, json={"ruta_raiz": str(folder)})
    rejected = await client.put(STORAGE, headers=admin, json={"ruta_raiz": str(allowed.parent)})
    assert rejected.status_code == 422
    assert (await client.get(STORAGE, headers=admin)).json()["ruta_raiz"] == str(folder)


async def test_without_local_roots_only_unc_paths_are_accepted(client, admin, app, monkeypatch):
    monkeypatch.setattr(app.state.container.settings, "storage_local_roots", ())
    status = (await client.get(STORAGE, headers=admin)).json()
    assert status["estado"] == "sin_configurar" and status["ruta_raiz"] is None
    result = await client.post(f"{STORAGE}/validate", headers=admin, json={"ruta_raiz": "/tmp"})  # noqa: S108
    assert result.json()["valida"] is False
    assert "UNC" in result.json()["mensaje"]
    assert (await client.get(f"{STORAGE}/folders", headers=admin)).json() == {"carpetas": []}


async def test_legacy_saved_path_is_not_shown_as_the_destination(
    client, admin, allowed, db_session
):
    folder = allowed / "nexora"
    folder.mkdir()
    await client.put(STORAGE, headers=admin, json={"ruta_raiz": str(folder)})
    await db_session.execute(
        text("UPDATE billing.configuracion_almacenamiento SET ruta_raiz = '/mnt/nexora-storage'")
    )
    await db_session.commit()
    body = (await client.get(STORAGE, headers=admin)).json()
    assert body["ruta_raiz"] is None and body["disponible"] is False
    assert "/mnt/nexora-storage" not in str(body["mensaje"])


async def test_folder_browser_lists_shares_then_only_directories(client, admin, allowed):
    (allowed / "Facturacion" / "2026").mkdir(parents=True)
    (allowed / "Documentos IPS").mkdir()
    (allowed / "$RECYCLE.BIN").mkdir()
    (allowed / "archivo.pdf").write_bytes(b"x")
    roots = (await client.get(f"{STORAGE}/folders", headers=admin)).json()["carpetas"]
    assert [item["ruta"] for item in roots] == [str(allowed)]
    inside = await client.get(f"{STORAGE}/folders", headers=admin, params={"ruta": str(allowed)})
    assert [item["nombre"] for item in inside.json()["carpetas"]] == [
        "Documentos IPS",
        "Facturacion",
    ]
    deeper = await client.get(
        f"{STORAGE}/folders", headers=admin, params={"ruta": str(allowed / "Facturacion")}
    )
    assert [item["nombre"] for item in deeper.json()["carpetas"]] == ["2026"]


async def test_folder_browser_rejects_paths_outside_the_shares(client, admin, allowed):
    for path in (str(allowed.parent), f"{allowed}/../x", "relativa"):
        response = await client.get(f"{STORAGE}/folders", headers=admin, params={"ruta": path})
        assert response.status_code == 422, path


async def test_folder_browser_requires_the_manage_permission(client, seeder, db_session, allowed):
    headers = await role_headers(client, seeder, db_session, "COOR_FACTURACION")
    assert (await client.get(f"{STORAGE}/folders", headers=headers)).status_code == 403


async def test_status_reports_destination_and_availability_state(client, admin, allowed):
    folder = allowed / "Soportes 2026"
    folder.mkdir()
    saved = await client.put(STORAGE, headers=admin, json={"ruta_raiz": str(folder)})
    body = saved.json()
    assert (body["estado"], body["disponible"], body["ruta_raiz"]) == (
        "disponible",
        True,
        str(folder),
    )
    folder.rmdir()
    assert (await client.get(STORAGE, headers=admin)).json()["estado"] == "carpeta_no_existe"


async def test_validation_reports_missing_folder_with_its_state(client, admin, allowed):
    result = await client.post(
        f"{STORAGE}/validate", headers=admin, json={"ruta_raiz": str(allowed / "nope")}
    )
    assert result.json()["estado"] == "carpeta_no_existe"
    assert "no existe" in result.json()["mensaje"]


async def test_patterns_default_persist_and_are_validated(client, admin, allowed):
    folder = allowed / "nexora"
    folder.mkdir()
    initial = await client.get(STORAGE, headers=admin)
    assert initial.json()["patron_admisiones"] == "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/"
    assert initial.json()["carpeta_transacciones"] == "Transacciones"
    bad = await client.put(
        STORAGE,
        headers=admin,
        json={"ruta_raiz": str(folder), "patron_admisiones": "Admisiones/{NUMERO_ADMISION}"},
    )
    assert bad.status_code == 422
    checked = await client.post(
        f"{STORAGE}/validate",
        headers=admin,
        json={"ruta_raiz": str(folder), "patron_transacciones": "{EMPRESA}/../x"},
    )
    assert checked.json()["valida"] is False
    saved = await client.put(
        STORAGE,
        headers=admin,
        json={
            "ruta_raiz": str(folder),
            "carpeta_admisiones": "Ingresos",
            "patron_admisiones": "{EMPRESA}/Ingresos/{NUMERO_ADMISION}/",
        },
    )
    assert saved.status_code == 200
    assert saved.json()["carpeta_admisiones"] == "Ingresos"
    assert saved.json()["patron_transacciones"] == "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/"
    again = await client.get(STORAGE, headers=admin)
    assert again.json()["patron_admisiones"] == "{EMPRESA}/Ingresos/{NUMERO_ADMISION}/"
