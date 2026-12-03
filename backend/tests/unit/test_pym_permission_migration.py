"""SQL behaviour of 0007 on a SQLite stand-in (PostgreSQL integration is covered separately)."""

from importlib import import_module

import pytest
import sqlalchemy as sa

migration = import_module("nexora.migrations.versions.0007_pym_services_permissions")


@pytest.mark.parametrize("new_exists", [False, True])
def test_upgrade_preserves_grants_and_is_repeatable(monkeypatch, new_exists):
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys = ON")
        connection.exec_driver_sql("ATTACH DATABASE ':memory:' AS iam")
        connection.connection.driver_connection.create_function("now", 0, lambda: "2026-01-01")
        connection.exec_driver_sql(
            "CREATE TABLE iam.permiso (id TEXT PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, "
            "modulo TEXT NOT NULL, fecha_actualizacion TEXT NOT NULL)"
        )
        connection.exec_driver_sql("CREATE TABLE iam.rol (id TEXT PRIMARY KEY)")
        connection.exec_driver_sql(
            "CREATE TABLE iam.rol_permiso (rol_id TEXT NOT NULL REFERENCES rol(id) "
            "ON DELETE CASCADE, permiso_id TEXT NOT NULL REFERENCES permiso(id) "
            "ON DELETE CASCADE, PRIMARY KEY (rol_id, permiso_id))"
        )
        monkeypatch.setattr(migration.op, "get_bind", lambda: connection)
        connection.exec_driver_sql(
            "INSERT INTO iam.rol VALUES ('shared'), ('old-only'), ('new-only')"
        )
        connection.execute(
            sa.text("INSERT INTO iam.permiso VALUES ('old', :code, 'statistics', 'x')"),
            {"code": migration.OLD},
        )
        connection.exec_driver_sql(
            "INSERT INTO iam.rol_permiso VALUES ('shared', 'old'), ('old-only', 'old')"
        )
        roles = {"shared", "old-only"}
        if new_exists:
            connection.execute(
                sa.text("INSERT INTO iam.permiso VALUES ('new', :code, 'pym_services', 'x')"),
                {"code": migration.NEW},
            )
            connection.exec_driver_sql(
                "INSERT INTO iam.rol_permiso VALUES ('shared', 'new'), ('new-only', 'new')"
            )
            roles.add("new-only")
        kept = "new" if new_exists else "old"

        def snapshot():
            return (
                connection.exec_driver_sql("SELECT id, codigo, modulo FROM iam.permiso").all(),
                connection.exec_driver_sql(
                    "SELECT rol_id, permiso_id FROM iam.rol_permiso ORDER BY rol_id"
                ).all(),
            )

        expected = ([(kept, migration.NEW, "pym_services")], sorted((r, kept) for r in roles))
        migration.upgrade()
        assert snapshot() == expected
        migration.upgrade()
        assert snapshot() == expected
        migration.downgrade()
        assert snapshot() == ([(kept, migration.OLD, "statistics")], expected[1])
    engine.dispose()
