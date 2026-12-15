"""Normalize and project source rows; no database or I/O dependencies."""

import hashlib
import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from nexora.billing.domain.sync import SyncEntity as E

Key = tuple[Any, ...]
RawRow = Mapping[str, Any]

FACTS = (E.ADMISIONES, E.TRANSACCIONES)
DEPENDENCIES = {
    E.EMPRESAS: (E.TIPOS_EMPRESAS,),
    E.PACIENTES: (E.TIPOS_DOCUMENTOS, E.SEXOS),
    E.ADMISIONES: (E.EMPRESAS, E.PACIENTES, E.ESTADOS_ORIGEN),
    E.TRANSACCIONES: (E.EMPRESAS, E.PACIENTES, E.ESTADOS_ORIGEN),
}

_TEXT = {
    "cnsctvo_admsn",
    "nmro_trnsccn",
    "nmro_fctra",
    "cnsctvo_fctra_agrpda",
    "cod_estdo_admsn",
    "cod_estdo_trnsccn",
    "nmro_idntfccn",
}
_MONEY = {"vlr_ttl", "vlr_lqdd_pcnte", "vlr_crgo_entdd"}
#: SQL Server primary keys (`unco`) that identify source rows and resolve every relation.
_SOURCE_IDS = {
    "unco",
    "unco_emprsa",
    "unco_tpo_emprsa",
    "unco_afldo",
    "unco_tpo_dcmnto",
    "unco_sxo",
    "unco_estdo_rgstro",
}


class InvalidRow(ValueError):
    """Messages contain field names only, not source values."""


def _normalize(column: str, value: Any, tz: ZoneInfo) -> Any:
    if isinstance(value, str):
        value = value.strip() or None
    if value is None or (column == "cnsctvo_admsn" and value in (0, "0")):
        return None
    try:
        if column in _TEXT:
            return str(value)
        if column in _SOURCE_IDS:
            return int(value)
        if column in _MONEY:
            money = Decimal(str(value))
            if not money.is_finite():
                raise ValueError
            return money
        if column in {"fcha_admsn", "fcha_dcto"}:
            return datetime.strptime(value, "%Y-%m-%d %H:%M:%S").replace(tzinfo=tz)
        if column == "fcha_ncmnto":
            return date.fromisoformat(value)
    except ValueError, TypeError, InvalidOperation:
        raise InvalidRow(f"Campo inválido: {column}") from None
    return value


def normalize_row(row: RawRow, timezone: ZoneInfo) -> dict[str, Any]:
    return {column: _normalize(column, value, timezone) for column, value in row.items()}


def _json_source(value: Any) -> str:
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    raise TypeError(f"Tipo no canónico: {type(value).__name__}")


def source_hash(values: dict[str, Any]) -> str:
    canonical = json.dumps(values, default=_json_source, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class Reference:
    entity: E
    key: Key
    optional: bool = False


@dataclass(frozen=True)
class Record:
    position: int
    values: dict[str, Any]
    insert_only: bool = False


@dataclass
class BatchResult:
    read: int = 0
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    errors: int = 0
    deleted: int = 0
    messages: list[str] | None = None

    def reject(self, position: int, reason: str) -> None:
        self.errors += 1
        if self.messages is None:
            self.messages = []
        if len(self.messages) < 20:
            self.messages.append(f"Fila {position}: {reason}")


_MASTERS = {
    E.TIPOS_EMPRESAS: {"id_origen": "unco_tpo_emprsa", "descripcion": "dscrpcn_tpo_emprsa"},
    E.TIPOS_DOCUMENTOS: {
        "id_origen": "unco_tpo_dcmnto",
        "codigo_tipo_documento": "cdgo_tpo_dcmnto",
        "descripcion": "dscrpcn_tpo_dcmnto",
    },
    E.SEXOS: {
        "id_origen": "unco_sxo",
        "codigo_sexo": "cdgo_sexo",
        "descripcion": "dscrpcn_sexo",
    },
    E.EMPRESAS: {
        "id_origen": "unco_emprsa",
        "nit_empresa": "nro_idntfccn_emprsa",
        "nombre_empresa": "dscrpcn_crta_emprsa",
    },
    E.PACIENTES: {
        "id_origen": "unco_afldo",
        "numero_documento": "nmro_idntfccn",
        "primer_nombre": "prmr_nmbre",
        "segundo_nombre": "sgndo_nmbre",
        "primer_apellido": "prmr_aplldo",
        "segundo_apellido": "sgndo_aplldo",
        "fecha_nacimiento": "fcha_ncmnto",
        "telefono": "tlfno",
    },
}
_OPERATIONAL = {
    E.ADMISIONES: {
        "numero_admision": "cnsctvo_admsn",
        "numero_factura": "nmro_fctra",
        "fecha_admision": "fcha_admsn",
    },
    E.TRANSACCIONES: {
        "numero_transaccion": "nmro_trnsccn",
        "numero_factura": "cnsctvo_fctra_agrpda",
        "fecha_transaccion": "fcha_dcto",
        "valor_liquidado_paciente": "vlr_lqdd_pcnte",
    },
}
_OPTIONAL = {E.TIPOS_EMPRESAS, E.SEXOS, E.ESTADOS_ORIGEN}


def derive(
    entity: E, sources: Iterable[tuple[E, list[RawRow]]], tz: ZoneInfo, result: BatchResult
) -> Iterable[Record]:
    """Admissions come first; repeated master references represent one candidate, not errors."""
    seen: set[Key] = set()
    position = 0
    for origin, rows in sources:
        suffix = "admsn" if origin == E.ADMISIONES else "trnsccn"
        status_code, status_name = f"cod_estdo_{suffix}", f"estdo_{suffix}"
        for row in rows:
            position += 1

            def get(column: str, *, required: bool = False, source: RawRow = row) -> Any:
                value = _normalize(column, source.get(column), tz)
                if required and value is None:
                    raise InvalidRow(
                        f"Campo requerido: {column} (documento)"
                        if column in {"cdgo_tpo_dcmnto", "nmro_idntfccn"}
                        else f"Campo requerido: {column}"
                    )
                return value

            try:
                key_columns = {
                    E.TIPOS_EMPRESAS: ("unco_tpo_emprsa",),
                    E.TIPOS_DOCUMENTOS: ("unco_tpo_dcmnto",),
                    E.SEXOS: ("unco_sxo",),
                    E.ESTADOS_ORIGEN: ("unco_estdo_rgstro",),
                    E.EMPRESAS: ("unco_emprsa",),
                    E.PACIENTES: ("unco_afldo",),
                }.get(entity, ("unco",))
                key = tuple(get(col, required=entity not in _OPTIONAL) for col in key_columns)
                if None in key:
                    continue
                if key in seen:
                    if entity in FACTS:
                        raise InvalidRow("Clave de origen duplicada")
                    continue
                seen.add(key)
                values = _project(entity, get, status_code, status_name)
            except InvalidRow as exc:
                result.read += 1
                result.reject(position, str(exc))
                continue
            result.read += 1
            yield Record(position, values, entity == E.PACIENTES and origin == E.TRANSACCIONES)


def _project(entity: E, get: Any, status_code: str, status_name: str) -> dict[str, Any]:
    if entity == E.ESTADOS_ORIGEN:
        return {
            "id_origen": get("unco_estdo_rgstro"),
            "codigo_estado_origen": get(status_code, required=True),
            "nombre": get(status_name, required=True),
        }
    columns = (
        _MASTERS[entity]
        if entity not in FACTS
        else {
            **_OPERATIONAL[entity],
            "id_origen": "unco",
            "valor_total": "vlr_ttl",
        }
    )
    required = {
        "codigo_tipo_documento",
        "codigo_sexo",
        "numero_documento",
        "descripcion",
        "nombre_empresa",
        "primer_nombre",
        "primer_apellido",
        "fecha_admision",
        "fecha_transaccion",
        "valor_total",
        "valor_liquidado_paciente",
    }
    values = {
        column: get(source, required=column in required) for column, source in columns.items()
    }
    if entity == E.EMPRESAS:
        values["id_tipo_empresa"] = Reference(E.TIPOS_EMPRESAS, (get("unco_tpo_emprsa"),), True)
    elif entity == E.PACIENTES:
        values["id_tipo_documento"] = Reference(
            E.TIPOS_DOCUMENTOS, (get("unco_tpo_dcmnto", required=True),)
        )
        values["id_sexo"] = Reference(E.SEXOS, (get("unco_sxo"),), True)
    elif entity in FACTS:
        values.update(
            id_empresa=Reference(E.EMPRESAS, (get("unco_emprsa", required=True),)),
            id_paciente=Reference(E.PACIENTES, (get("unco_afldo", required=True),)),
            id_estado_origen=Reference(E.ESTADOS_ORIGEN, (get("unco_estdo_rgstro"),), True),
        )
    return values
