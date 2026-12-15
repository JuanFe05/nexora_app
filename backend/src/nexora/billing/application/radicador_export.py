"""Export definition of Radicador Admisiones / Radicador Transacciones (same rows as the table)."""

from collections.abc import AsyncIterator, Mapping, Sequence
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from nexora.billing.application.ports import Catalog

BOGOTA = ZoneInfo("America/Bogota")
NEUTRAL = "—"

#: (key, Spanish header, type). `datetime` is exported as text already formatted in Bogotá.
_COMMON_TAIL = (
    ("numero_factura", "Número de factura", "text"),
    ("fecha_entrega_soportes", "Fecha entrega soportes", "datetime"),
    ("usuario_envio_soportes", "Usuario envía soportes", "text"),
    ("empresa", "Empresa", "text"),
    ("tipo_documento", "Tipo de documento", "text"),
    ("numero_documento", "Número de documento", "text"),
    ("paciente", "Paciente", "text"),
    ("valor_total", "Valor total", "number"),
)
COLUMNS: dict[Catalog, tuple[tuple[str, str, str], ...]] = {
    Catalog.ADMISSIONS: (
        ("id_origen", "ID de origen", "number"),
        ("numero_admision", "Número de admisión", "text"),
        ("estado_origen", "Estado de origen", "text"),
        ("estado_gestion", "Estado de gestión", "text"),
        ("fecha_admision", "Fecha de admisión", "datetime"),
        *_COMMON_TAIL,
    ),
    Catalog.TRANSACTIONS: (
        ("id_origen", "ID de origen", "number"),
        ("numero_transaccion", "Número de transacción", "text"),
        ("estado_origen", "Estado de origen", "text"),
        ("estado_gestion", "Estado de gestión", "text"),
        ("fecha_transaccion", "Fecha de transacción", "datetime"),
        *_COMMON_TAIL,
        ("valor_liquidado_paciente", "Valor liquidado paciente", "number"),
        ("valor_cargo_entidad", "Valor cargo entidad", "number"),
    ),
}
_SUPPORT_FIELDS = {"fecha_entrega_soportes", "usuario_envio_soportes"}


def format_datetime(value: datetime) -> str:
    """`DD/MM/YYYY hh:mm:ss a. m.|p. m.` in Bogotá, identical to the table."""
    local = value.astimezone(BOGOTA)
    period = "p. m." if local.hour >= 12 else "a. m."
    return f"{local:%d/%m/%Y} {local.hour % 12 or 12:02d}:{local:%M:%S} {period}"


def export_value(key: str, kind: str, value: Any) -> Any:
    if value is None or value == "":
        return NEUTRAL if key in _SUPPORT_FIELDS else None
    if kind == "datetime" and isinstance(value, datetime):
        return format_datetime(value)
    return value


async def labeled_chunks(
    selected: Sequence[tuple[str, str, str]],
    chunks: AsyncIterator[list[dict[str, object]]],
) -> AsyncIterator[list[Mapping[str, Any]]]:
    async for chunk in chunks:
        yield [
            {label: export_value(key, kind, row.get(key)) for key, label, kind in selected}
            for row in chunk
        ]
