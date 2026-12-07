"""Synchronization schema contracts against migrated PostgreSQL."""

from argparse import Namespace
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from nexora.bootstrap.settings import Settings

RUNS = "ejecuciones_sincronizacion"
DETAILS = "ejecuciones_sincronizacion_detalle"
WORKER = "sincronizacion_worker_estado"
OLD = "0009_billing_schema"
NEW = "0010_billing_sync_runs"


@pytest.fixture
def conn(settings: Settings) -> Iterator[Connection]:
    engine = create_engine(settings.database_url)
    try:
        with engine.connect() as connection, connection.begin() as transaction:
            yield connection
            transaction.rollback()
    finally:
        engine.dispose()


def _run(
    conn: Connection,
    *,
    scope: str = "COMPLETA",
    status: str = "SUCCESS",
    run_type: str = "MANUAL",
    scheduled: date | None = None,
) -> UUID:
    return conn.execute(
        text(
            "INSERT INTO billing.ejecuciones_sincronizacion "
            "(id_ejecucion, consulta, estado, tipo_ejecucion, fecha_programada) "
            "VALUES (:id, :scope, :status, :run_type, :scheduled) RETURNING id_ejecucion"
        ),
        {
            "id": uuid4(),
            "scope": scope,
            "status": status,
            "run_type": run_type,
            "scheduled": scheduled,
        },
    ).scalar_one()


@contextmanager
def _rejected(conn: Connection, name: str, sqlstate: str) -> Iterator[None]:
    with pytest.raises(IntegrityError) as error, conn.begin_nested():
        yield
    assert error.value.orig.sqlstate == sqlstate
    assert error.value.orig.diag.constraint_name == name


def test_upgrade_maps_existing_rows_and_round_trips(settings: Settings):
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    engine = create_engine(settings.database_url)
    cases = [
        ("catalogos", "EN_CURSO", "COMPLETA", "RUNNING", "catalogos"),
        ("empresas_pacientes", "OK", "COMPLETA", "SUCCESS", "catalogos"),
        ("admisiones", "PARCIAL", "ADMISIONES", "PARTIAL", "admisiones"),
        ("transacciones", "ERROR", "TRANSACCIONES", "FAILED", "transacciones"),
    ]
    ids = [uuid4() for _ in cases]
    moment = datetime(2025, 12, 1, tzinfo=UTC)
    try:
        command.downgrade(config, OLD)
        with engine.begin() as connection:
            for run_id, (scope, status, *_rest) in zip(ids, cases, strict=True):
                connection.execute(
                    text(
                        "INSERT INTO billing.ejecuciones_sincronizacion "
                        "(id_ejecucion, consulta, estado, iniciada_en, leidos, mensaje_error) "
                        "VALUES (:id, :scope, :status, :moment, 7, 'preservado')"
                    ),
                    {"id": run_id, "scope": scope, "status": status, "moment": moment},
                )

        for round_trip in range(2):
            command.upgrade(config, NEW)
            with engine.connect() as connection:
                rows = connection.execute(
                    text(
                        "SELECT id_ejecucion, consulta, estado, tipo_ejecucion, solicitada_en, "
                        "iniciada_en, leidos, mensaje_error "
                        "FROM billing.ejecuciones_sincronizacion"
                    )
                )
                assert {row[0]: tuple(row[1:]) for row in rows} == {
                    run_id: (new_scope, new_status, "MANUAL", moment, moment, 7, "preservado")
                    for run_id, (_, _, new_scope, new_status, _) in zip(ids, cases, strict=True)
                }
                inspector = inspect(connection)
                assert {DETAILS, WORKER} <= set(inspector.get_table_names(schema="billing"))
                indexes = {i["name"]: i for i in inspector.get_indexes(RUNS, schema="billing")}
                history = indexes["ix_ejecuciones_sincronizacion_solicitada_en"]
                assert history["column_sorting"] == {"solicitada_en": ("desc",)}
                assert "ix_ejecuciones_sincronizacion_consulta_iniciada" not in indexes

            if round_trip == 1:
                break
            command.downgrade(config, OLD)
            with engine.begin() as connection:
                inspector = inspect(connection)
                assert {DETAILS, WORKER}.isdisjoint(inspector.get_table_names(schema="billing"))
                columns = {
                    col["name"]: col for col in inspector.get_columns(RUNS, schema="billing")
                }
                added = {
                    "tipo_ejecucion",
                    "solicitada_en",
                    "fecha_programada",
                    "id_usuario_solicita",
                }
                assert added.isdisjoint(columns)
                assert not columns["iniciada_en"]["nullable"]
                assert columns["iniciada_en"]["default"] == "now()"
                assert {i["name"] for i in inspector.get_indexes(RUNS, schema="billing")} == {
                    "ix_ejecuciones_sincronizacion_consulta_iniciada"
                }
                rows = connection.execute(
                    text(
                        "SELECT id_ejecucion, consulta, estado "
                        "FROM billing.ejecuciones_sincronizacion"
                    )
                )
                assert {row[0]: tuple(row[1:]) for row in rows} == {
                    run_id: (fallback, old_status)
                    for run_id, (_, old_status, _, _, fallback) in zip(ids, cases, strict=True)
                }
                with _rejected(connection, f"ck_{RUNS}_estado_valido", "23514"):
                    connection.execute(
                        text("UPDATE billing.ejecuciones_sincronizacion SET estado = 'PENDING'")
                    )
                with _rejected(connection, f"ck_{RUNS}_consulta_valida", "23514"):
                    connection.execute(
                        text("UPDATE billing.ejecuciones_sincronizacion SET consulta = 'COMPLETA'")
                    )
    finally:
        try:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "DELETE FROM billing.ejecuciones_sincronizacion "
                        "WHERE id_ejecucion = ANY(:ids)"
                    ),
                    {"ids": ids},
                )
        finally:
            try:
                command.upgrade(config, "head")
            finally:
                engine.dispose()


@pytest.mark.parametrize(
    ("values", "check"),
    [
        ({"scope": "admisiones"}, "consulta_valida"),
        ({"status": "EN_CURSO"}, "estado_valido"),
        ({"run_type": "OTRA"}, "tipo_valido"),
        ({"run_type": "AUTOMATICA"}, "automatica_fecha"),
    ],
)
def test_run_rejects_invalid_values(conn: Connection, values, check):
    with _rejected(conn, f"ck_{RUNS}_{check}", "23514"):
        _run(conn, **values)
    assert (
        conn.execute(text("SELECT count(*) FROM billing.ejecuciones_sincronizacion")).scalar() == 0
    )


def test_single_active_run_across_scopes(conn: Connection):
    active = conn.execute(
        text(
            "INSERT INTO billing.ejecuciones_sincronizacion (id_ejecucion, consulta, estado) "
            "VALUES (:id, 'COMPLETA', 'PENDING') "
            "RETURNING id_ejecucion, tipo_ejecucion, solicitada_en, iniciada_en"
        ),
        {"id": uuid4()},
    ).one()
    assert tuple(active[1:]) == ("MANUAL", conn.execute(text("SELECT now()")).scalar_one(), None)
    with _rejected(conn, f"uq_{RUNS}_activa", "23505"):
        _run(conn, scope="ADMISIONES", status="RUNNING")
    conn.execute(
        text(
            "UPDATE billing.ejecuciones_sincronizacion SET estado='RUNNING' WHERE id_ejecucion=:id"
        ),
        {"id": active[0]},
    )
    with _rejected(conn, f"uq_{RUNS}_activa", "23505"):
        _run(conn, scope="TRANSACCIONES", status="PENDING")
    conn.execute(
        text(
            "UPDATE billing.ejecuciones_sincronizacion SET estado='SUCCESS' WHERE id_ejecucion=:id"
        ),
        {"id": active[0]},
    )
    new_id = _run(conn, scope="TRANSACCIONES", status="PENDING")
    rows = conn.execute(text("SELECT id_ejecucion, estado FROM billing.ejecuciones_sincronizacion"))
    assert dict(rows.all()) == {active[0]: "SUCCESS", new_id: "PENDING"}


def test_auto_date_is_unique_only_for_automatic_runs(conn: Connection):
    day = date(2026, 1, 1)
    auto_id = _run(conn, run_type="AUTOMATICA", scheduled=day)
    with _rejected(conn, f"uq_{RUNS}_automatica_fecha", "23505"):
        _run(conn, run_type="AUTOMATICA", scheduled=day, scope="ADMISIONES")
    other_auto_id = _run(conn, run_type="AUTOMATICA", scheduled=date(2026, 1, 2))
    manual_ids = [_run(conn, scheduled=day) for _ in range(2)]
    rows = conn.execute(text("SELECT id_ejecucion FROM billing.ejecuciones_sincronizacion"))
    assert set(rows.scalars()) == {auto_id, other_auto_id, *manual_ids}


def test_details_have_defaults_constraints_and_cascade_delete(conn: Connection):
    run_id = _run(conn)
    insert = text(
        "INSERT INTO billing.ejecuciones_sincronizacion_detalle "
        "(id_detalle, id_ejecucion, entidad, orden) VALUES (:id, :run_id, :entity, :position) "
        "RETURNING estado, leidos, insertados, actualizados, sin_cambios, con_error, "
        "iniciada_en, finalizada_en, mensaje_error, fecha_creacion, fecha_actualizacion"
    )
    detail = {"id": uuid4(), "run_id": run_id, "entity": "transacciones", "position": 8}
    now = conn.execute(text("SELECT now()")).scalar_one()
    assert tuple(conn.execute(insert, detail).one()) == (
        "PENDING",
        0,
        0,
        0,
        0,
        0,
        None,
        None,
        None,
        now,
        now,
    )
    for changes, name, state in (
        ({"entity": "estados_gestion"}, f"ck_{DETAILS}_entidad_valida", "23514"),
        ({"position": 0}, f"ck_{DETAILS}_orden_valido", "23514"),
        ({"position": 9}, f"ck_{DETAILS}_orden_valido", "23514"),
        ({}, f"uq_{DETAILS}_ejecucion_entidad", "23505"),
        ({"run_id": uuid4()}, f"fk_{DETAILS}_id_ejecucion", "23503"),
    ):
        with _rejected(conn, name, state):
            conn.execute(insert, {**detail, "id": uuid4(), **changes})
    with _rejected(conn, f"ck_{DETAILS}_estado_valido", "23514"):
        conn.execute(text("UPDATE billing.ejecuciones_sincronizacion_detalle SET estado='ERROR'"))
    assert (
        conn.execute(
            text("SELECT id_detalle FROM billing.ejecuciones_sincronizacion_detalle")
        ).scalar_one()
        == detail["id"]
    )
    conn.execute(
        text("DELETE FROM billing.ejecuciones_sincronizacion WHERE id_ejecucion=:id"),
        {"id": run_id},
    )
    assert (
        conn.execute(
            text("SELECT count(*) FROM billing.ejecuciones_sincronizacion_detalle")
        ).scalar_one()
        == 0
    )


def test_worker_state_accepts_only_singleton_id(conn: Connection):
    insert = text(
        "INSERT INTO billing.sincronizacion_worker_estado "
        "(id, ultimo_latido, iniciado_en, automatica_habilitada) VALUES (:id, now(), now(), true)"
    )
    with _rejected(conn, f"ck_{WORKER}_id_unico", "23514"):
        conn.execute(insert, {"id": 2})
    conn.execute(insert, {"id": 1})
    with _rejected(conn, f"pk_{WORKER}", "23505"):
        conn.execute(insert, {"id": 1})
    assert conn.execute(
        text("SELECT id, automatica_habilitada FROM billing.sincronizacion_worker_estado")
    ).all() == [(1, True)]
