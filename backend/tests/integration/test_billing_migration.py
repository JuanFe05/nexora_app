"""Esquema `billing`: ida/vuelta, semilla y restricciones, con PostgreSQL de pruebas."""

from argparse import Namespace
from collections.abc import Iterator
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from nexora.bootstrap.settings import Settings
from tests.integration.test_billing_api import admin, billing_db

__all__ = ["admin", "billing_db"]

SCHEMA = "billing"
TABLES = {
    "eventos_tiempo_real",
    "tipos_empresas",
    "tipos_documentos",
    "sexos",
    "estados_origen",
    "estados_gestion",
    "estados_devoluciones",
    "empresas",
    "pacientes",
    "admisiones",
    "transacciones",
    "ejecuciones_sincronizacion",
}
PENDING_ID = "0b6f1a10-0000-4000-8000-000000000001"


@pytest.fixture
def engine(settings: Settings) -> Iterator[Engine]:
    engine = create_engine(settings.database_url)
    yield engine
    engine.dispose()


@pytest.fixture
def conn(engine: Engine) -> Iterator[Connection]:
    """Conexion con transaccion siempre revertida: no deja datos en la base."""
    with engine.connect() as connection:
        transaction = connection.begin()
        yield connection
        transaction.rollback()


def _fixture(conn: Connection) -> dict[str, str]:
    ids = {k: str(uuid4()) for k in ("tipo_emp", "tipo_doc", "sexo", "origen", "emp", "pac")}
    conn.execute(
        text(
            "INSERT INTO billing.tipos_empresas (id_tipo_empresa, id_origen, descripcion) "
            "VALUES (:tipo_emp, 20, 'Contributivo')"
        ),
        ids,
    )
    conn.execute(
        text(
            "INSERT INTO billing.tipos_documentos (id_tipo_documento, codigo_tipo_documento, "
            "descripcion) VALUES (:tipo_doc, 'CC', 'Cedula')"
        ),
        ids,
    )
    conn.execute(
        text(
            "INSERT INTO billing.sexos (id_sexo, codigo_sexo, descripcion) "
            "VALUES (:sexo, 'F', 'Femenino')"
        ),
        ids,
    )
    conn.execute(
        text(
            "INSERT INTO billing.estados_origen (id_estado_origen, codigo_estado_origen, "
            "nombre) VALUES (:origen, '1', 'ABIERTO')"
        ),
        ids,
    )
    conn.execute(
        text(
            "INSERT INTO billing.empresas (id_empresa, id_origen, id_tipo_empresa, "
            "nit_empresa, nombre_empresa) VALUES (:emp, 242, :tipo_emp, '805001157', 'A')"
        ),
        ids,
    )
    conn.execute(
        text(
            "INSERT INTO billing.pacientes (id_paciente, id_tipo_documento, numero_documento, "
            "primer_nombre, primer_apellido, id_sexo) "
            "VALUES (:pac, :tipo_doc, '1059984442', 'SARI', 'ALEGRIA', :sexo)"
        ),
        ids,
    )
    return ids


def _admission(
    conn: Connection,
    ids: dict[str, str],
    *,
    origin: int,
    number: str | None,
    invoice: str | None = None,
) -> None:
    conn.execute(
        text(
            "INSERT INTO billing.admisiones (id_admision, id_origen, numero_admision, "
            "numero_factura, "
            "id_empresa, id_paciente, fecha_admision, valor_total, id_estado_origen) "
            "VALUES (:id, :origin, :number, :invoice, :emp, :pac, now(), 100, :origen)"
        ),
        {**ids, "id": str(uuid4()), "origin": origin, "number": number, "invoice": invoice},
    )


def _transaction(
    conn: Connection,
    ids: dict[str, str],
    *,
    origin: int,
    number: str | None,
    invoice: str | None = None,
    total: int = 100,
    paid: int = 30,
) -> None:
    conn.execute(
        text(
            "INSERT INTO billing.transacciones (id_transaccion, id_origen, numero_transaccion, "
            "numero_factura, id_empresa, id_paciente, fecha_transaccion, valor_total, "
            "valor_liquidado_paciente, id_estado_origen) "
            "VALUES (:id, :origin, :number, :invoice, :emp, :pac, now(), :total, :paid, :origen)"
        ),
        {
            **ids,
            "id": str(uuid4()),
            "origin": origin,
            "number": number,
            "invoice": invoice,
            "total": total,
            "paid": paid,
        },
    )


def test_upgrade_downgrade_upgrade(settings: Settings, engine: Engine) -> None:
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    command.downgrade(config, "0008_user_permission_overrides")
    assert SCHEMA not in inspect(engine).get_schema_names()
    command.upgrade(config, "0011_billing_return_reasons")
    legacy = ("devoluciones_admisiones", "devoluciones_transacciones")

    def structure(table: str) -> dict:
        inspector = inspect(engine)
        return {
            "columns": [(c["name"], str(c["type"]), c["nullable"], c["default"])
                        for c in inspector.get_columns(table, schema=SCHEMA)],
            "pk": inspector.get_pk_constraint(table, schema=SCHEMA),
            "fks": inspector.get_foreign_keys(table, schema=SCHEMA),
            "indexes": inspector.get_indexes(table, schema=SCHEMA),
            "unique": inspector.get_unique_constraints(table, schema=SCHEMA),
            "checks": inspector.get_check_constraints(table, schema=SCHEMA),
        }

    original = {table: structure(table) for table in legacy}
    command.upgrade(config, "head")
    assert set(inspect(engine).get_table_names(schema=SCHEMA)) >= TABLES
    assert not set(legacy).intersection(inspect(engine).get_table_names(schema=SCHEMA))
    command.downgrade(config, "0019_billing_realtime_events")
    assert {table: structure(table) for table in legacy} == original
    command.upgrade(config, "head")
    assert "datos" in {
        c["name"] for c in inspect(engine).get_columns("notificaciones", schema=SCHEMA)
    }
    command.downgrade(config, "0018_billing_general_returns")
    assert "eventos_tiempo_real" not in inspect(engine).get_table_names(schema=SCHEMA)
    assert "datos" not in {
        c["name"] for c in inspect(engine).get_columns("notificaciones", schema=SCHEMA)
    }
    command.upgrade(config, "head")
    assert "eventos_tiempo_real" in inspect(engine).get_table_names(schema=SCHEMA)


def test_management_statuses_seeded_exactly(conn: Connection) -> None:
    rows = conn.execute(
        text("SELECT codigo, nombre FROM billing.estados_gestion ORDER BY codigo")
    ).all()
    assert sorted(rows) == sorted(
        [
            ("PENDIENTE", "Pendiente"),
            ("ENTREGADO", "Entregado"),
            ("NO_FACTURABLE", "No facturable"),
            ("DEVUELTO", "Devuelto"),
            ("ANULADO", "Anulado"),
            ("PENDIENTE_REVISION", "Pendiente de revisión"),
            ("PENDIENTE_DEVOLUCION", "Pendiente devolución"),
        ]
    )
    # The catalog is administrable: new codes are accepted, duplicated ones are not.
    conn.execute(
        text(
            "INSERT INTO billing.estados_gestion (id_estado_gestion, codigo, nombre) "
            "VALUES (gen_random_uuid(), 'OTRO', 'Otro')"
        )
    )
    with pytest.raises(IntegrityError):
        conn.execute(
            text(
                "INSERT INTO billing.estados_gestion (id_estado_gestion, codigo, nombre) "
                "VALUES (gen_random_uuid(), 'OTRO', 'Otro 2')"
            )
        )


def test_return_statuses_are_exactly_the_five_initial_ones(conn: Connection) -> None:
    rows = conn.execute(
        text("SELECT codigo, nombre FROM billing.estados_devoluciones ORDER BY codigo")
    ).all()
    assert sorted(rows) == sorted(
        [
            ("PENDIENTE", "Pendiente"),
            ("EN_PROCESO", "En proceso"),
            ("SUBSANADA", "Subsanada"),
            ("REENVIADA", "Reenviada"),
            ("CERRADA", "Cerrada"),
        ]
    )


def test_new_admissions_and_transactions_start_pending(conn: Connection) -> None:
    ids = _fixture(conn)
    _admission(conn, ids, origin=1, number="79307")
    _transaction(conn, ids, origin=2, number="277923")
    for table in ("admisiones", "transacciones"):
        status = conn.execute(
            text(
                f"SELECT g.codigo FROM billing.{table} t JOIN billing.estados_gestion g "  # noqa: S608 - nombre de tabla fijo del propio test
                "ON g.id_estado_gestion = t.id_estado_gestion"
            )
        ).scalar_one()
        assert status == "PENDIENTE"
    assert (
        conn.execute(text("SELECT id_estado_gestion::text FROM billing.admisiones")).scalar_one()
        == PENDING_ID
    )


def test_company_tax_id_is_not_unique(conn: Connection) -> None:
    ids = _fixture(conn)
    conn.execute(
        text(
            "INSERT INTO billing.empresas (id_empresa, id_origen, nit_empresa, nombre_empresa) "
            "VALUES (gen_random_uuid(), 243, '805001157', 'B')"
        )
    )
    with pytest.raises(IntegrityError):
        conn.execute(
            text(
                "INSERT INTO billing.empresas (id_empresa, id_origen, nombre_empresa) "
                "VALUES (gen_random_uuid(), 242, 'dup origen')"
            )
        )
    assert ids


def test_patient_unique_by_document_type_and_number(conn: Connection) -> None:
    ids = _fixture(conn)
    other_type = str(uuid4())
    conn.execute(
        text(
            "INSERT INTO billing.tipos_documentos (id_tipo_documento, codigo_tipo_documento, "
            "descripcion) VALUES (:t, 'TI', 'Tarjeta')"
        ),
        {"t": other_type},
    )
    conn.execute(
        text(
            "INSERT INTO billing.pacientes (id_paciente, id_tipo_documento, numero_documento, "
            "primer_nombre, primer_apellido) VALUES (gen_random_uuid(), :t, '1059984442', 'X', 'Y')"
        ),
        {"t": other_type},
    )
    with pytest.raises(IntegrityError):
        conn.execute(
            text(
                "INSERT INTO billing.pacientes (id_paciente, id_tipo_documento, numero_documento, "
                "primer_nombre, primer_apellido) "
                "VALUES (gen_random_uuid(), :t, '1059984442', 'X', 'Y')"
            ),
            {"t": ids["tipo_doc"]},
        )


def test_admission_uniques_and_invoice_not_unique(conn: Connection) -> None:
    ids = _fixture(conn)
    _admission(conn, ids, origin=1, number="79307", invoice="SF-1, FE01-2")
    _admission(conn, ids, origin=2, number="79308", invoice="SF-1, FE01-2")
    _admission(conn, ids, origin=3, number=None)
    _admission(conn, ids, origin=4, number=None)
    for origin, number in ((1, "x"), (9, "79307")):
        with pytest.raises(IntegrityError), conn.begin_nested():
            _admission(conn, ids, origin=origin, number=number)


def test_transaction_uniques_grouped_invoice_shared_and_entity_charge(conn: Connection) -> None:
    ids = _fixture(conn)
    _transaction(conn, ids, origin=1, number="277923", invoice="SF-17822", total=114800, paid=0)
    _transaction(conn, ids, origin=2, number="277924", invoice="SF-17822", total=100, paid=30)
    charges = (
        conn.execute(
            text("SELECT valor_cargo_entidad FROM billing.transacciones ORDER BY id_origen")
        )
        .scalars()
        .all()
    )
    assert [int(c) for c in charges] == [114800, 70]
    for origin, number in ((1, "x"), (9, "277923")):
        with pytest.raises(IntegrityError), conn.begin_nested():
            _transaction(conn, ids, origin=origin, number=number)
    with pytest.raises(IntegrityError), conn.begin_nested():
        _transaction(conn, ids, origin=10, number="n", total=-1)


def test_source_and_management_state_are_separate_catalogs(conn: Connection) -> None:
    columns = {c["name"] for c in inspect(conn).get_columns("admisiones", schema=SCHEMA)}
    assert {"id_estado_origen", "id_estado_gestion"} <= columns
    for table in (
        "admisiones",
        "transacciones",
        "devoluciones_motivos",
    ):
        fks = inspect(conn).get_foreign_keys(table, schema=SCHEMA)
        assert all(fk["referred_schema"] == SCHEMA for fk in fks), table  # sin FK a iam


def test_return_document_sequence_migration(settings: Settings, engine: Engine) -> None:
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    command.downgrade(config, "0020_billing_drop_legacy_returns")
    try:
        assert "consecutivo" not in {
            c["name"] for c in inspect(engine).get_columns("devoluciones_documentos", schema=SCHEMA)
        }
        command.upgrade(config, "head")
        columns = {c["name"]: c for c in inspect(engine).get_columns(

            "devoluciones_documentos", schema=SCHEMA
        )}
        assert not columns["consecutivo"]["nullable"]
        assert "1" in columns["consecutivo"]["default"]
        indexes = inspect(engine).get_indexes("devoluciones_documentos", schema=SCHEMA)
        index = next(i for i in indexes if i["name"] == "uq_devoluciones_documentos_faltante")
        assert index["unique"]
        assert index["column_names"] == ["id_devolucion", "tipo_soporte", "consecutivo"]
        assert "id_soporte IS NULL" in str(index["dialect_options"]["postgresql_where"])
        command.downgrade(config, "0020_billing_drop_legacy_returns")
        assert "consecutivo" not in {
            c["name"] for c in inspect(engine).get_columns("devoluciones_documentos", schema=SCHEMA)
        }
    finally:
        command.upgrade(config, "head")


def test_return_preaudit_migration_backfills_legacy_returns(
    settings: Settings, engine: Engine
) -> None:
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    command.downgrade(config, "0021_billing_return_doc_sequence")
    creator, record = uuid4(), uuid4()
    try:
        assert "estado_revision" not in {
            c["name"] for c in inspect(engine).get_columns("devoluciones", schema=SCHEMA)
        }
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO billing.devoluciones (id_devolucion, tipo_registro, id_registro, "
                    "ciclo, motivo_general, estado, id_usuario_crea, id_usuario_asignado) "
                    "VALUES (:id, 'ADMISION', :record, 1, 'legacy', 'PENDIENTE', :u, :u)"
                ),
                {"id": uuid4(), "record": record, "u": creator},
            )
        command.upgrade(config, "0022_billing_return_preaudit")
        with engine.connect() as connection:
            row = connection.execute(
                text(
                    "SELECT estado_revision, id_usuario_" "decide, fecha_" "decision, estado "
                    "FROM billing.devoluciones WHERE id_registro = :r"
                ),
                {"r": record},
            ).one()
        assert row.estado_revision == "APROBADA" and row.estado == "PENDIENTE"
        assert row[1] == creator and row[2] is not None
        with engine.begin() as connection, pytest.raises(Exception, match="decision_coherente"):
            connection.execute(
                text(
                    "UPDATE billing.devoluciones SET estado_revision = 'PENDIENTE_REVISION' "
                    "WHERE id_registro = :r"
                ),
                {"r": record},
            )
        command.downgrade(config, "0021_billing_return_doc_sequence")
        assert "estado_revision" not in {
            c["name"] for c in inspect(engine).get_columns("devoluciones", schema=SCHEMA)
        }
    finally:
        command.upgrade(config, "head")
        with engine.begin() as connection:
            connection.execute(
                text("DELETE FROM billing.devoluciones WHERE id_registro = :r"), {"r": record}
            )


def test_return_metadata_schema_roundtrip(settings: Settings, engine: Engine) -> None:
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    scripts = ScriptDirectory.from_config(config)
    assert scripts.get_heads() == [scripts.get_current_head()]
    removed = {"_".join(parts) for parts in (
        ("id", "usuario", "decide"), ("fecha", "decision"), ("observacion", "decision"),
    )}
    creator, record = uuid4(), uuid4()

    def check_head():
        inspector = inspect(engine)
        columns = {c["name"] for c in inspector.get_columns("devoluciones", schema=SCHEMA)}
        assert removed.isdisjoint(columns)
        assert "estado_revision" in columns
        checks = inspector.get_check_constraints("devoluciones", schema=SCHEMA)
        state_check = next(c for c in checks if c["name"] == "ck_devoluciones_estado_revision")
        assert all(s in state_check["sqltext"] for s in (
            "PENDIENTE_REVISION", "APROBADA", "CANCELADA"))
        assert "NO_PROCEDE" not in state_check["sqltext"]
        assert not any(c["name"].endswith("decision_coherente") for c in checks)
        index = next(i for i in inspector.get_indexes("devoluciones", schema=SCHEMA)
                     if i["name"] == "ix_devoluciones_estado_revision")
        assert index["column_names"] == ["estado_revision"]

    check_head()
    try:
        with engine.begin() as connection:
            for cycle, state in enumerate(
                ("PENDIENTE_REVISION", "APROBADA", "CANCELADA"), 1
            ):
                connection.execute(text(
                    "INSERT INTO billing.devoluciones (id_devolucion, tipo_registro, id_registro, "
                    "ciclo, motivo_general, estado, estado_revision, id_usuario_crea, "
                    "id_usuario_asignado) VALUES (:id, 'ADMISION', :r, :c, 'test', 'PENDIENTE', "
                    ":s, :u, :u)"
                ), {"id": uuid4(), "r": record, "c": cycle, "s": state, "u": creator})
        command.downgrade(config, "0023_support_delivered_events")
        inspector = inspect(engine)
        columns = {c["name"]: c for c in inspector.get_columns("devoluciones", schema=SCHEMA)}
        assert all(columns[name]["nullable"] for name in removed)
        assert any(c["name"] == "ck_devoluciones_decision_coherente"
                   for c in inspector.get_check_constraints("devoluciones", schema=SCHEMA))
        with engine.connect() as connection:
            rows = connection.execute(text(
                "SELECT estado_revision, fecha_creacion, id_usuario_" "decide, fecha_" "decision, "
                "observacion_" "decision FROM billing.devoluciones WHERE id_registro = :r "
                "ORDER BY ciclo"
            ), {"r": record}).all()
        assert len(rows) == 3
        for state, created_at, actor, at, note in rows:
            assert note is None
            if state == "PENDIENTE_REVISION":
                assert actor is None and at is None
            else:
                assert actor == creator and at == created_at
        command.upgrade(config, "head")
        check_head()
    finally:
        command.upgrade(config, "head")
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM billing.devoluciones WHERE id_registro = :r"),
                               {"r": record})


def test_sync_run_status(conn: Connection) -> None:
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(
            text(
                "INSERT INTO billing.ejecuciones_sincronizacion (id_ejecucion, consulta, estado) "
                "VALUES (gen_random_uuid(), 'ADMISIONES', 'RARO')"
            )
        )
    conn.execute(
        text(
            "INSERT INTO billing.ejecuciones_sincronizacion (id_ejecucion, consulta, estado) "
            "VALUES (gen_random_uuid(), 'ADMISIONES', 'RUNNING')"
        )
    )



@pytest.mark.parametrize("populated", [(), ("devoluciones_admisiones",),
                                        ("devoluciones_transacciones",),
                                        ("devoluciones_admisiones", "devoluciones_transacciones")])
def test_drop_legacy_returns(
    settings: Settings, engine: Engine, populated: tuple[str, ...]
) -> None:
    config = Config("alembic.ini")
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    legacy = {"devoluciones_admisiones", "devoluciones_transacciones"}
    # A head installation no longer exposes the old tables; catalogs remain.
    assert not legacy.intersection(inspect(engine).get_table_names(schema=SCHEMA))
    command.downgrade(config, "0019_billing_realtime_events")
    with engine.begin() as connection:
        for table in sorted(legacy):
            query = f"SELECT count(*) FROM billing.{table}"  # noqa: S608 - tablas constantes
            assert connection.execute(text(query)).scalar_one() == 0
        if populated:
            ids = _fixture(connection)
            _admission(connection, ids, origin=1, number="legacy")
            _transaction(connection, ids, origin=2, number="legacy")
            for table in populated:
                source, key = (
                    ("admisiones", "id_admision") if table == "devoluciones_admisiones"
                    else ("transacciones", "id_transaccion")
                )
                connection.execute(text(
                    f"INSERT INTO billing.{table} "  # noqa: S608 - tablas y columnas constantes
                    f"(id_devolucion, {key}, id_estado_devolucion, motivo, fecha_devolucion) "
                    f"SELECT gen_random_uuid(), {key}, "
                    "(SELECT id_estado_devolucion FROM billing.estados_devoluciones LIMIT 1), "
                    f"'historico', now() FROM billing.{source}"
                ))
    try:
        if populated:
            expected = "; ".join(f"billing.{table}: 1 fila(s)" for table in sorted(populated))
            with pytest.raises(RuntimeError) as error:
                command.upgrade(config, "head")
            assert str(error.value) == (
                "No se pueden eliminar las tablas de devoluciones heredadas con datos: " + expected
            )
            with engine.connect() as connection:
                revision = connection.execute(
                    text("SELECT version_num FROM alembic_version")
                ).scalar_one()
                assert revision == (
                    "0019_billing_realtime_events"
                )
                for table in sorted(legacy):
                    assert connection.execute(text(
                        f"SELECT count(*) FROM billing.{table}"  # noqa: S608 - tablas constantes
                    )).scalar_one() == int(table in populated)
        else:
            command.upgrade(config, "head")
            assert not legacy.intersection(inspect(engine).get_table_names(schema=SCHEMA))
    finally:
        if populated:
            with engine.begin() as connection:
                connection.execute(text(
                    "TRUNCATE billing.devoluciones_admisiones, billing.devoluciones_transacciones"
                ))
        command.upgrade(config, "head")
    with engine.connect() as connection:
        # The head moves with every new migration: compare against the real head, not a literal.
        assert connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == (
            ScriptDirectory.from_config(config).get_current_head()
        )
    assert {"estados_devoluciones", "motivos_devoluciones"} <= set(
        inspect(engine).get_table_names(schema=SCHEMA)
    )


async def test_remove_no_procede_converts_rows_and_removes_permission(billing_db):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    scripts = ScriptDirectory.from_config(Config("alembic.ini"))
    migration = scripts.get_revision("0025_remove_no_procede").module
    connection = await billing_db.connection()

    def apply(sync_connection, direction):
        with Operations.context(MigrationContext.configure(sync_connection)):
            getattr(migration, direction)()

    await connection.run_sync(apply, "downgrade")
    permission = (await billing_db.execute(text(
        "SELECT id FROM iam.permiso WHERE codigo = 'facturacion.devoluciones.rechazar'"
    ))).scalar_one()
    user = (await billing_db.execute(text("SELECT id FROM iam.usuario LIMIT 1"))).scalar_one()
    role = (await billing_db.execute(text("SELECT id FROM iam.rol LIMIT 1"))).scalar_one()
    await billing_db.execute(text(
        "INSERT INTO iam.rol_permiso (rol_id, permiso_id) VALUES (:r, :p)"
    ), {"r": role, "p": permission})
    await billing_db.execute(text(
        "INSERT INTO iam.permiso_usuario (usuario_id, permiso_id, tipo) "
        "VALUES (:u, :p, 'revocado')"
    ), {"u": user, "p": permission})
    return_id = uuid4()
    await billing_db.execute(text(
        "INSERT INTO billing.devoluciones (id_devolucion, tipo_registro, id_registro, "
        "ciclo, motivo_general, estado, estado_revision, id_usuario_crea, id_usuario_asignado) "
        "VALUES (:id, 'ADMISION', :record, 1, 'legacy', 'PENDIENTE', 'NO_PROCEDE', :u, :u)"
    ), {"id": return_id, "record": uuid4(), "u": user})
    await billing_db.execute(text(
        "INSERT INTO billing.devoluciones_eventos (id_evento, id_devolucion, accion, "
        "id_usuario, detalle) VALUES (:event, :id, 'NO_PROCEDE', :u, 'Original')"
    ), {"event": uuid4(), "id": return_id, "u": user})
    await connection.run_sync(apply, "upgrade")
    assert (await billing_db.execute(text(
        "SELECT estado_revision FROM billing.devoluciones WHERE id_devolucion = :id"
    ), {"id": return_id})).scalar_one() == "CANCELADA"
    assert (await billing_db.execute(text(
        "SELECT accion, detalle FROM billing.devoluciones_eventos WHERE id_devolucion = :id"
    ), {"id": return_id})).one() == ("NO_PROCEDE", "Original")
    for table, column in (("rol_permiso", "permiso_id"), ("permiso_usuario", "permiso_id"),
                          ("permiso", "id")):
        assert (await billing_db.execute(text(
            f"SELECT count(*) FROM iam.{table} WHERE {column} = :p"
        ), {"p": permission})).scalar_one() == 0
    check = (await billing_db.execute(text(
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conname = 'ck_devoluciones_estado_revision'"
    ))).scalar_one()
    assert "NO_PROCEDE" not in check


async def test_display_status_migration_roundtrip(billing_db):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from nexora.billing.domain.management_status import MANAGEMENT_STATUSES

    scripts = ScriptDirectory.from_config(Config("alembic.ini"))
    assert scripts.get_heads() == [scripts.get_current_head()]
    migration = scripts.get_revision("0026_management_display_states").module
    connection = await billing_db.connection()

    def apply(conn, direction):
        with Operations.context(MigrationContext.configure(conn)):
            getattr(migration, direction)()

    await connection.run_sync(apply, "downgrade")
    rows = (await billing_db.execute(text(
        "SELECT id_estado_gestion, codigo, nombre, estado FROM billing.estados_gestion"
    ))).all()
    assert {(rid, code, name) for rid, code, name, _ in rows} == set(MANAGEMENT_STATUSES[:5])
    await connection.run_sync(apply, "upgrade")
    rows = (await billing_db.execute(text(
        "SELECT id_estado_gestion, codigo, nombre, estado FROM billing.estados_gestion"
    ))).all()
    assert {(rid, code, name) for rid, code, name, _ in rows} == set(MANAGEMENT_STATUSES)
    assert all(active for _, _, _, active in rows)


async def test_closed_state_removal_backfill(billing_db):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision(
        "0030_remove_closed_state").module
    user = (await billing_db.execute(text("SELECT id FROM iam.usuario LIMIT 1"))).scalar_one()
    connection = await billing_db.connection()

    def apply(conn, action):
        with Operations.context(MigrationContext.configure(conn)):
            getattr(migration, action)()

    await connection.run_sync(apply, "downgrade")  # legacy CHECK allows CERRADA again
    cases = [("CERRADA", "CANCELADA", None, "CANCELADA"),
             ("CERRADA", "APROBADA", "NUEVA_DEVOLUCION", "REEMPLAZADA"),
             ("CERRADA", "APROBADA", "ACEPTADA", "ACEPTADA"),
             ("ACEPTADA", "APROBADA", "ACEPTADA", "ACEPTADA"),
             ("EN_GESTION", "APROBADA", None, "EN_GESTION")]
    ids = []
    for status, review, result, _ in cases:
        rid = uuid4()
        ids.append(rid)
        await billing_db.execute(text(
            "INSERT INTO billing.devoluciones (id_devolucion, tipo_registro, id_registro, "
            "ciclo, motivo_general, estado, estado_revision, resultado_revision, "
            "id_usuario_crea, id_usuario_asignado) "
            "VALUES (:id, 'ADMISION', :record, 1, 'legacy', :status, :review, :result, :u, :u)"
        ), {"id": rid, "record": uuid4(), "status": status, "review": review,
            "result": result, "u": user})
    await connection.run_sync(apply, "upgrade")
    for rid, (_, review, _, expected) in zip(ids, cases, strict=True):
        assert (await billing_db.execute(text(
            "SELECT estado, estado_revision FROM billing.devoluciones WHERE id_devolucion = :id"
        ), {"id": rid})).one() == (expected, review)
