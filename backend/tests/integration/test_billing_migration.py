"""Esquema `billing`: ida/vuelta, semilla y restricciones, con PostgreSQL de pruebas."""

from argparse import Namespace
from collections.abc import Iterator
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from nexora.bootstrap.settings import Settings

SCHEMA = "billing"
TABLES = {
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
    "devoluciones_admisiones",
    "devoluciones_transacciones",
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
    command.upgrade(config, "head")
    assert set(inspect(engine).get_table_names(schema=SCHEMA)) >= TABLES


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
        "devoluciones_admisiones",
        "devoluciones_transacciones",
    ):
        fks = inspect(conn).get_foreign_keys(table, schema=SCHEMA)
        assert all(fk["referred_schema"] == SCHEMA for fk in fks), table  # sin FK a iam


def test_sync_run_status_and_returns_reference_status_catalog(conn: Connection) -> None:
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
    ids = _fixture(conn)
    _admission(conn, ids, origin=1, number="1")
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(
            text(
                "INSERT INTO billing.devoluciones_admisiones (id_devolucion, id_admision, motivo, "
                "id_estado_devolucion, fecha_devolucion) "
                "SELECT gen_random_uuid(), id_admision, 'm', "
                "gen_random_uuid(), now() FROM billing.admisiones"
            )
        )
