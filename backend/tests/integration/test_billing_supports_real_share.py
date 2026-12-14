"""Opt-in end-to-end check against a REAL network share (never runs in CI).

    NEXORA_E2E_UNC='\\\\192.0.0.5\\publica\\FELIPE\\Prueba Estanteria' pytest <this file>

The backend process must reach the share: on Windows with the service account, or with the
`NEXORA_STORAGE_SMB_*` credentials. Files are written under `NEXORA_E2E_<id>` folders that the
test removes at the end.
"""

import os
import shutil
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text

from tests.integration.test_billing_supports_api import (
    _operational_rows,
    admin,
    billing_db,
    find,
    pdf,
    send,
)

__all__ = ["admin", "billing_db"]

UNC = os.getenv("NEXORA_E2E_UNC")
pytestmark = pytest.mark.skipif(not UNC, reason="set NEXORA_E2E_UNC to run against a real share")
STORAGE = "/api/v1/billing/storage"


async def test_real_share_end_to_end(client, admin, billing_db):
    assert UNC
    run = f"NEXORA_E2E_{uuid.uuid4().hex[:8]}"
    first, second = f"{UNC}\\{run}_A", f"{UNC}\\{run}_B"
    for folder in (first, second):
        Path(folder).mkdir()
    try:
        await _operational_rows(billing_db)
        # 1-2. configure and test the connection through the real endpoints
        probe = await client.post(f"{STORAGE}/validate", headers=admin, json={"ruta_raiz": first})
        assert probe.json()["estado"] == "disponible", probe.text
        saved = await client.put(STORAGE, headers=admin, json={"ruta_raiz": first})
        assert saved.status_code == 200 and saved.json()["ruta_raiz"] == first
        # 3-5. upload a PDF and verify it physically exists in the configured folder
        record = (await find(client, admin)).json()
        sent = await send(client, admin, record, "admision", "HEV", pdf("real-a"))
        assert sent.status_code in (200, 201), sent.text
        stored = Path(first) / "EPS Norte" / "Admisiones" / "79307" / "HEV_79307.pdf"
        assert stored.read_bytes() == pdf("real-a")
        # 8. disconnected / missing share: clear error, nothing stored, record not marked
        tx = (await find(client, admin, number="277923", tipo="transaccion")).json()
        host = second.split("\\")[2]
        await billing_db.execute(
            text("UPDATE billing.configuracion_almacenamiento SET ruta_raiz = :p"),
            {"p": f"\\\\{host}\\recurso_que_no_existe_nexora\\x"},
        )
        status = (await client.get(STORAGE, headers=admin)).json()
        assert status["disponible"] is False and status["estado"] != "disponible"
        failed = await send(client, admin, tx, "transaccion", "PDX", pdf("real-b"))
        assert failed.status_code == 503, failed.text
        assert "almacenado" not in failed.text.lower()
        pending = (await find(client, admin, number="277923", tipo="transaccion")).json()
        assert pending["estado_gestion"] == "Pendiente"
        # 6-7. change the destination from NEXORA; the next upload lands in the new folder
        assert (
            await client.put(STORAGE, headers=admin, json={"ruta_raiz": second})
        ).status_code == 200
        other = await send(client, admin, tx, "transaccion", "PDX", pdf("real-b"))
        assert other.status_code in (200, 201), other.text
        moved = Path(second) / "EPS Norte" / "Transacciones" / "277923" / "PDX_277923.pdf"
        assert moved.read_bytes() == pdf("real-b")
        assert not list(Path(first).rglob("PDX_277923.pdf"))
    finally:
        for folder in (first, second):
            shutil.rmtree(folder, ignore_errors=True)
