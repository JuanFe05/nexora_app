"""Use cases of the support delivery: eligibility, upload (create/replace), delete, download."""

from __future__ import annotations

import asyncio
import hashlib
from collections.abc import Callable, Mapping
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from uuid import UUID

from nexora.billing.application.storage import (
    InvalidStoragePathError,
    PathPatterns,
    check_directory,
    normalize_root,
    record_folder,
    resolve_inside,
    safe_segment,
    support_file_name,
    validate_pdf,
    write_atomic,
)
from nexora.billing.domain.management_status import ManagementStatus

if TYPE_CHECKING:
    from nexora.billing.infrastructure.repositories.supports import Kind, SupportRepository

SUPPORT_TYPES = ("HEV", "PDX", "CRC", "TAP", "OPF", "LDP", "HAM", "OTROS")
ELIGIBLE = {ManagementStatus.PENDING.value, ManagementStatus.RETURNED.value}
_BLOCKED = {
    ManagementStatus.DELIVERED.value: "El registro ya fue entregado; solo se reabre si es devuelto.",  # noqa: E501
    ManagementStatus.CANCELLED.value: "El registro está anulado.",
    ManagementStatus.NOT_BILLABLE.value: "El registro está marcado como no facturable.",
}
_SOURCE_BLOCKED = ("ANULAD", "CERRAD")


class SupportError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def eligibility(record: Mapping[str, object]) -> str | None:
    """Reason the record cannot receive supports, or None when it is eligible."""
    code = str(record["estado_gestion_codigo"])
    if code not in ELIGIBLE:
        return _BLOCKED.get(code, "El estado de gestión del registro no permite cargar soportes.")
    source = str(record.get("estado_origen") or "").upper()
    if any(word in source for word in _SOURCE_BLOCKED):
        return f"El registro está {str(record['estado_origen']).lower()} en el sistema de origen."
    if not record.get("numero"):
        return "El registro no tiene número asignado."
    return None


class SupportService:
    def __init__(
        self,
        repository: SupportRepository,
        *,
        root: str | None,
        allowed_roots: tuple[str, ...],
        patterns: PathPatterns | None = None,
        max_bytes: int,
        now: Callable[[], datetime],
    ) -> None:
        self._repo = repository
        self._root = root
        self._allowed = allowed_roots
        self._patterns = patterns or PathPatterns()
        self.max_bytes = max_bytes
        self._now = now

    def _usable_root(self) -> str:
        try:
            root = normalize_root(self._root or "", self._allowed)
        except InvalidStoragePathError:
            raise SupportError(503, "El almacenamiento de soportes no está disponible.") from None
        if not check_directory(root).valid:
            raise SupportError(503, "El almacenamiento de soportes no está disponible.")
        return root

    async def _record(self, kind: Kind, record_id: UUID, *, lock: bool = False):
        record = await self._repo.find_record(kind, record_id=record_id, lock=lock)
        if record is None:
            raise SupportError(404, "Registro no encontrado.")
        return record

    async def upload(
        self,
        kind: Kind,
        record_id: UUID,
        support_type: str,
        original_name: str,
        content: bytes,
        user_id: UUID,
    ) -> Mapping[str, object]:
        if support_type not in SUPPORT_TYPES:
            raise SupportError(422, "Tipo de soporte no válido.")
        record = await self._record(kind, record_id, lock=True)
        if (reason := eligibility(record)) is not None:
            raise SupportError(409, reason)
        if (error := validate_pdf(content, self.max_bytes)) is not None:
            raise SupportError(422, error)
        digest = hashlib.sha256(content).hexdigest()
        existing = await self._repo.existing(kind, record_id, support_type)
        all_supports = [
            row for t in SUPPORT_TYPES for row in await self._repo.existing(kind, record_id, t)
        ]
        if any(row.sha256 == digest for row in all_supports):
            raise SupportError(409, "Este archivo ya fue enviado para el registro.")
        replacing = bool(existing) and support_type != "OTROS"
        sequence = (
            1 if support_type != "OTROS" else max((r.sequence for r in existing), default=0) + 1
        )
        number = str(record["numero"])
        name = support_file_name(support_type, number, sequence)
        folder = record_folder(self._patterns, kind.slug, str(record["empresa"]), number)
        root = self._usable_root()
        try:
            target = resolve_inside(root, *folder, name)
        except InvalidStoragePathError:
            raise SupportError(
                422, "El registro no tiene datos válidos para el almacenamiento."
            ) from None
        try:
            await asyncio.to_thread(write_atomic, target, content)
        except OSError:
            raise SupportError(503, "No se pudo guardar el archivo en el almacenamiento.") from None
        relative = "/".join((*folder, name))
        now = self._now()
        values = {
            "file_name": name,
            "original_name": safe_segment(original_name)[:255] or name,
            "relative_path": relative,
            "size_bytes": len(content),
            "sha256": digest,
            "sent_by_user_id": user_id,
            "sent_at": now,
        }
        if replacing:
            row: Any = existing[0]
            for field, value in values.items():
                setattr(row, field, value)
        else:
            row = self._repo.add_support(
                kind,
                support_type=support_type,
                sequence=sequence,
                **{kind.fk_column: record_id},
                **values,
            )
        self._repo.log(
            kind,
            record_id,
            "REEMPLAZO" if replacing else "ENVIO",
            support_type,
            name,
            len(content),
            user_id,
        )
        await self._repo.mark_delivered(kind, record_id, user_id, now)
        return {"id": row.id, "nombre_archivo": name}

    async def delete(self, kind: Kind, record_id: UUID, support_id: UUID, user_id: UUID) -> None:
        record = await self._record(kind, record_id, lock=True)
        if record.get("numero_factura"):
            raise SupportError(409, "El registro está facturado; no se pueden eliminar soportes.")
        if (reason := eligibility(record)) is not None:
            raise SupportError(409, reason)
        row = await self._repo.get_support(kind, record_id, support_id)
        if row is None:
            raise SupportError(404, "Soporte no encontrado.")
        self._repo.log(
            kind, record_id, "ELIMINACION", row.support_type, row.file_name, row.size_bytes, user_id
        )
        relative = row.relative_path
        await self._repo.delete_support(row)
        # The file goes only after the metadata deletion is staged; a missing file is fine.
        try:
            path = resolve_inside(self._usable_root(), *relative.split("/"))
            await asyncio.to_thread(path.unlink, True)
        except InvalidStoragePathError, SupportError, OSError:
            pass

    async def locate(self, kind: Kind, record_id: UUID, support_id: UUID) -> tuple[Path, str]:
        await self._record(kind, record_id)
        row = await self._repo.get_support(kind, record_id, support_id)
        if row is None:
            raise SupportError(404, "Soporte no encontrado.")
        try:
            path = resolve_inside(self._usable_root(), *row.relative_path.split("/"))
        except InvalidStoragePathError:
            raise SupportError(404, "El archivo no está disponible.") from None
        if not await asyncio.to_thread(path.is_file):
            raise SupportError(404, "El archivo no está disponible en el almacenamiento actual.")
        return path, row.file_name
