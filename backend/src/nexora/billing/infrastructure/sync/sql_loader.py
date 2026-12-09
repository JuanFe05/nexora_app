"""Bind the read-only templates packaged in `queries` to the run window parameters."""

import re

from nexora.billing.domain.sync import SyncEntity
from nexora.billing.infrastructure.sync.queries import ADMISIONES_SQL, TRANSACCIONES_SQL
from nexora.integration_management.application.ports import ReadOnlyQuery

_TEMPLATES = {
    SyncEntity.ADMISIONES: ("Admisiones_Nexora.sql", ADMISIONES_SQL),
    SyncEntity.TRANSACCIONES: ("Transacciones_Nexora.sql", TRANSACCIONES_SQL),
}
# SQLAlchemy's TextClause bind grammar; also matches inside SQL strings and comments.
_BIND = re.compile(r"(?<![:\w\\]):(\w+)(?!:)")


class SqlTemplateError(ValueError):
    pass


def load_query(entity: SyncEntity) -> ReadOnlyQuery:
    filename, template = _TEMPLATES[entity]
    return bind_template(entity, filename, template)


def bind_template(entity: SyncEntity, filename: str, sql: str) -> ReadOnlyQuery:
    sql = _BIND.sub(lambda match: "\\" + match.group(0), sql)
    for variable, parameter in (("fcha_inicio", "fecha_inicial"), ("fcha_fin", "fecha_final")):
        initializer = re.compile(
            rf"^DECLARE @{variable}[ \t]+DATE[ \t]*=[ \t]*'\d{{8}}';(?=[ \t]*$)",
            re.MULTILINE | re.ASCII,
        )
        sql, count = initializer.subn(
            f"DECLARE @{variable} DATE = CAST(:{parameter} AS DATE);", sql
        )
        if count != 1:
            raise SqlTemplateError(f"{filename}: se esperaba una declaración de @{variable}")
    return ReadOnlyQuery(name=entity.value, sql=sql)
