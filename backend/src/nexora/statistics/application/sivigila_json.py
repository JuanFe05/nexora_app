"""Importación de Notificación SIVIGILA JSON: validación y almacén efímero por usuario y régimen.

Los archivos se conservan en memoria de la instancia (como Ser Laboral) para la siguiente fase.
"""

import asyncio
import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from nexora.statistics.domain.filters import InvalidReportFilter

REGIMES = {"subsidiado": "Régimen Subsidiado", "contributivo": "Régimen Contributivo"}
MAX_UPLOAD_BYTES = 25 * 1024 * 1024


class DuplicateImport(ValueError):
    pass


def _reject_constant(value: str) -> None:
    raise ValueError(f"Constante no permitida: {value}")


def inspect_document(content: bytes) -> dict[str, Any]:
    """Valida JSON estricto y la estructura mínima; devuelve solo el resumen, sin datos clínicos."""
    if not content:
        raise InvalidReportFilter("El archivo está vacío.")
    try:
        data = json.loads(content.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (ValueError, RecursionError) as exc:
        raise InvalidReportFilter("El archivo no contiene un JSON válido en UTF-8.") from exc
    if not isinstance(data, dict):
        raise InvalidReportFilter("La estructura del archivo no es la esperada.")
    for key in ("numDocumentoIdObligado", "numFactura"):
        value = data.get(key)
        if not isinstance(value, str) or not value.strip():
            raise InvalidReportFilter(f"Falta el campo «{key}» o está vacío.")
    users = data.get("usuarios")
    if not isinstance(users, list) or not users or not all(isinstance(u, dict) for u in users):
        raise InvalidReportFilter("El campo «usuarios» debe ser una lista de usuarios no vacía.")
    return {
        "num_documento_id_obligado": data["numDocumentoIdObligado"].strip(),
        "num_factura": data["numFactura"].strip(),
        "total_usuarios": len(users),
    }


def flatten_document(data: dict[str, Any], regime: str) -> dict[str, Any]:
    """Aplana sin normalizar valores ni calcular campos derivados."""
    def row(added: dict[str, Any], source: dict[str, Any]) -> dict[str, Any]:
        # A source key must never replace the regime or the patient association.
        if reserved := next((key for key in added if key in source), None):
            raise InvalidReportFilter(f"El archivo usa un campo reservado: «{reserved}».")
        return {key: json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list))
                else value for key, value in (added | source).items()}

    rows: dict[str, list[dict[str, Any]]] = {
        "transaccion": [row({"regimen": regime},
                            {k: v for k, v in data.items() if k != "usuarios"})],
        "usuarios": [], "consultas": [], "procedimientos": [],
    }
    for user in data["usuarios"]:
        rows["usuarios"].append(row({"regimen": regime},
                                    {k: v for k, v in user.items() if k != "servicios"}))
        services = user.get("servicios")
        if services is None:
            continue
        if not isinstance(services, dict):
            raise InvalidReportFilter("El campo «servicios» debe ser un objeto.")
        for table in ("consultas", "procedimientos"):
            items = services.get(table)
            if items is None:
                continue
            if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
                raise InvalidReportFilter(f"El campo «{table}» debe ser una lista de objetos.")
            for item in items:
                rows[table].append(row({
                    "regimen": regime, "numFactura": data["numFactura"],
                    "usuario_consecutivo": user.get("consecutivo"),
                    "usuario_tipoDocumentoIdentificacion": user.get("tipoDocumentoIdentificacion"),
                    "usuario_numDocumentoIdentificacion": user.get("numDocumentoIdentificacion"),
                }, item))
    return {table: {"columns": [{"id": key, "label": key, "type": "text"}
                                for key in dict.fromkeys(k for item in items for k in item)],
                    "rows": items} for table, items in rows.items()}


@dataclass(frozen=True)
class _Entry:
    content: bytes
    digest: str
    status: dict[str, Any]
    timer: asyncio.TimerHandle
    tables: dict[str, Any]


class SivigilaJsonStore:
    """Un archivo vigente por (usuario, régimen), con TTL fijo y tope global de entradas."""

    def __init__(self, *, ttl: float = 1800, max_entries: int = 16) -> None:
        self._ttl = ttl
        self._max_entries = max_entries
        self._entries: dict[tuple[str, str], _Entry] = {}

    async def load(self, user: str, regime: str, name: str, content: bytes) -> dict[str, Any]:
        if not name.lower().endswith(".json"):
            raise InvalidReportFilter("Solo se admiten archivos .json.")
        def process() -> tuple[dict[str, Any], str, dict[str, Any]]:
            summary = inspect_document(content)
            tables = flatten_document(json.loads(content.decode("utf-8-sig")), regime)
            return summary, hashlib.sha256(content).hexdigest(), tables

        summary, digest, tables = await asyncio.to_thread(process)
        # Sin await desde aquí: la comprobación de duplicado y la publicación son atómicas.
        for (owner, other), entry in self._entries.items():
            if owner == user and entry.digest == digest:
                raise DuplicateImport(f"Este archivo ya fue importado en {REGIMES[other]}.")
        now = datetime.now(UTC)
        status = {
            "nombre": name,
            "tamano": len(content),
            **summary,
            "importado_en": now.isoformat(),
            "expira_en": (now + timedelta(seconds=self._ttl)).isoformat(),
        }
        key = (user, regime)
        self._remove(key)
        while len(self._entries) >= self._max_entries:
            self._remove(next(iter(self._entries)))
        timer = asyncio.get_running_loop().call_later(self._ttl, self._remove, key)
        self._entries[key] = _Entry(content, digest, status, timer, tables)
        return status

    def status(self, user: str) -> dict[str, dict[str, Any] | None]:
        return {
            regime: entry.status if (entry := self._entries.get((user, regime))) else None
            for regime in REGIMES
        }

    def data(self, user: str, regime: str) -> dict[str, Any] | None:
        entry = self._entries.get((user, regime))
        return entry.tables if entry else None

    def content(self, user: str, regime: str) -> bytes | None:
        """Archivo conservado para la siguiente fase."""
        entry = self._entries.get((user, regime))
        return entry.content if entry else None

    def _remove(self, key: tuple[str, str]) -> None:
        if entry := self._entries.pop(key, None):
            entry.timer.cancel()

    async def aclose(self) -> None:
        for key in list(self._entries):
            self._remove(key)
