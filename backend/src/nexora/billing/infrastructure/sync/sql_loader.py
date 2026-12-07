"""Load the owned read-only templates without modifying the source files."""

import re
from pathlib import Path

from nexora.billing.domain.sync import SyncEntity
from nexora.integration_management.application.ports import ReadOnlyQuery

_FILES = {
    SyncEntity.ADMISIONES: "Admisiones_Nexora.sql",
    SyncEntity.TRANSACCIONES: "Transacciones_Nexora.sql",
}
# SQLAlchemy's TextClause bind grammar; also matches inside SQL strings and comments.
_BIND = re.compile(r"(?<![:\w\\]):(\w+)(?!:)")


class SqlTemplateError(ValueError):
    pass


def load_query(sql_dir: Path, entity: SyncEntity) -> ReadOnlyQuery:
    filename = _FILES[entity]
    sql = (sql_dir / filename).read_text(encoding="utf-8-sig")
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
