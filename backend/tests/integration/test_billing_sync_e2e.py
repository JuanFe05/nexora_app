"""End to end: HTTP request -> queue claim -> executor -> history API (fake SQL Server only)."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker

from nexora.billing.application.sync.executor import SyncRunExecutor
from nexora.billing.worker.queue import WorkerQueue
from tests.integration.test_billing_api import RUNS, role_headers

SQL_DIR = Path(__file__).resolve().parents[3] / "data_ips"
BODY = {"alcance": "ADMISIONES", "fecha_inicial": "2026-12-01", "fecha_final": "2026-12-03"}
ORDER = [
    "tipos_empresas",
    "tipos_documentos",
    "sexos",
    "estados_origen",
    "empresas",
    "pacientes",
    "admisiones",
]


class FakeSqlServer:
    def __init__(self) -> None:
        key = uuid4().int % 10**12
        self.row = {
            "unco": key,
            "cnsctvo_admsn": key,
            "fcha_admsn": "2026-12-01 03:04:05",
            "nmro_fctra": "",
            "unco_emprsa": key,
            "unco_tpo_emprsa": key,
            "dscrpcn_tpo_emprsa": "EPS",
            "nro_idntfccn_emprsa": str(key),
            "dscrpcn_crta_emprsa": "EPS ABC",
            "unco_afldo": key,
            "unco_tpo_dcmnto": key,
            "cdgo_tpo_dcmnto": f"T{key % 10**8}",
            "dscrpcn_tpo_dcmnto": "Cedula",
            "nmro_idntfccn": str(key),
            "prmr_nmbre": "Ana",
            "sgndo_nmbre": "",
            "prmr_aplldo": "Perez",
            "sgndo_aplldo": "",
            "fcha_ncmnto": "1990-02-03",
            "unco_sxo": key,
            "cdgo_sexo": f"S{key % 10**8}",
            "dscrpcn_sexo": "Femenino",
            "tlfno": "555",
            "vlr_ttl": 150,
            "unco_estdo_rgstro": key,
            "cod_estdo_admsn": f"E{key % 10**8}",
            "estdo_admsn": "ABIERTO",
        }
        self.window: dict | None = None

    async def fetch_all(self, query, params):
        self.window = dict(params)
        return [dict(self.row)]


async def _run_worker_once(engine, reader: FakeSqlServer) -> UUID | None:
    run_id = await WorkerQueue(engine).claim_next_pending()
    if run_id is not None:
        factory = async_sessionmaker(engine, expire_on_commit=False)
        await SyncRunExecutor(session_factory=factory, reader=reader, sql_dir=SQL_DIR).execute(
            run_id
        )
    return run_id


@pytest.fixture
async def admin(client, seeder, db_session):
    return await role_headers(client, seeder, db_session, "ADMINISTRADOR")


async def test_manual_request_is_executed_by_the_worker_and_visible_in_history(
    client, admin, db_session
):
    reader = FakeSqlServer()
    engine = db_session.bind

    assert (await client.get(f"{RUNS}/{uuid4()}", headers=admin)).status_code == 404
    response = await client.post(RUNS, headers=admin, json=BODY)
    assert response.status_code == 202
    run_id = response.json()["id"]
    assert (await client.post(RUNS, headers=admin, json=BODY)).status_code == 409

    assert str(await _run_worker_once(engine, reader)) == run_id
    assert reader.window is not None and str(reader.window["fecha_inicial"]) == "2026-12-01"
    detail = (await client.get(f"{RUNS}/{run_id}", headers=admin)).json()
    assert (detail["estado"], detail["tipo_ejecucion"], detail["consulta"]) == (
        "SUCCESS",
        "MANUAL",
        "ADMISIONES",
    )
    assert detail["iniciada_en"] and detail["finalizada_en"]
    assert [d["entidad"] for d in detail["detalle"]] == ORDER
    assert all(d["estado"] == "SUCCESS" and d["insertados"] == 1 for d in detail["detalle"])
    assert (detail["leidos"], detail["insertados"], detail["con_error"]) == (7, 7, 0)

    # management state is NEXORA's: it starts PENDIENTE and a later sync never overwrites it
    status = await db_session.scalar(
        text(
            "SELECT g.codigo FROM billing.admisiones a JOIN billing.estados_gestion g "
            "ON g.id_estado_gestion = a.id_estado_gestion WHERE a.id_origen = :origin"
        ),
        {"origin": reader.row["unco"]},
    )
    assert status == "PENDIENTE"
    await db_session.execute(
        text(
            "UPDATE billing.admisiones SET id_estado_gestion = "
            "(SELECT id_estado_gestion FROM billing.estados_gestion WHERE codigo = 'ENTREGADO') "
            "WHERE id_origen = :origin"
        ),
        {"origin": reader.row["unco"]},
    )
    await db_session.commit()

    second_request = await client.post(RUNS, headers=admin, json=BODY)
    assert second_request.status_code == 202
    second_id = second_request.json()["id"]
    reader.row["vlr_ttl"] = 999
    await _run_worker_once(engine, reader)
    history = (await client.get(f"{RUNS}?limit=200", headers=admin)).json()
    mine = {i["id"]: i for i in history["items"] if i["id"] in {run_id, second_id}}
    assert set(mine) == {run_id, second_id}
    assert {item["tipo_ejecucion"] for item in mine.values()} == {"MANUAL"}
    second = mine[second_id]
    assert (second["estado"], second["actualizados"], second["sin_cambios"]) == ("SUCCESS", 1, 6)
    kept = await db_session.scalar(
        text(
            "SELECT g.codigo FROM billing.admisiones a JOIN billing.estados_gestion g "
            "ON g.id_estado_gestion = a.id_estado_gestion WHERE a.id_origen = :origin"
        ),
        {"origin": reader.row["unco"]},
    )
    assert kept == "ENTREGADO"
    assert (
        await db_session.scalar(
            text("SELECT valor_total FROM billing.admisiones WHERE id_origen = :origin"),
            {"origin": reader.row["unco"]},
        )
        == 999
    )
