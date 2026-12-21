"""Use cases of the support delivery: eligibility, upload (create/replace), delete, download."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
from collections.abc import Callable, Mapping
from datetime import datetime
from typing import TYPE_CHECKING, Any
from uuid import UUID

from nexora.billing.application.storage import (
    PathPatterns,
    record_folder,
    safe_segment,
    support_file_name,
    validate_pdf,
)
from nexora.billing.domain.management_status import ManagementStatus, has_invoice
from nexora.document_storage.domain.location import InvalidLocationError, StorageLocation
from nexora.document_storage.domain.ports import DocumentExistsError, StorageUnavailableError

if TYPE_CHECKING:
    from nexora.billing.infrastructure.repositories.supports import Kind, SupportRepository
    from nexora.document_storage.application.service import DocumentStorageService

SUPPORT_TYPES = ("LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS")
#: Support types each record kind accepts, in display order. Transactions never take the rest.
SUPPORTS_BY_KIND = {
    "admision": SUPPORT_TYPES,
    "transaccion": ("LDP", "HEV", "OPF", "PDX"),
}
#: Types that must be stored before a record can be delivered.
REQUIRED_SUPPORTS = {"admision": ("LDP", "CRC"), "transaccion": ("LDP",)}
MAX_OTHER_SUPPORTS = 3
ELIGIBLE = {ManagementStatus.PENDING.value, ManagementStatus.RETURNED.value}
_BLOCKED = {
    ManagementStatus.DELIVERED.value: "El registro ya fue entregado; solo se reabre si es devuelto.",  # noqa: E501
    ManagementStatus.CANCELLED.value: "El registro está anulado.",
    ManagementStatus.NOT_BILLABLE.value: "El registro está marcado como no facturable.",
}
#: Source statuses that block supports. A closed source record only blocks admissions.
_SOURCE_BLOCKED = ("ANULAD",)
_SOURCE_BLOCKED_ADMISSIONS_ONLY = ("CERRAD",)


class SupportError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def eligibility(record: Mapping[str, object], kind_slug: str = "admision") -> str | None:
    """Reason the record cannot receive supports, or None when it is eligible."""
    if has_invoice(record.get("numero_factura")):  # type: ignore[arg-type]
        return "El registro está facturado en el sistema de origen."
    code = str(record["estado_gestion_codigo"])
    if code not in ELIGIBLE:
        return _BLOCKED.get(code, "El estado de gestión del registro no permite cargar soportes.")
    source = str(record.get("estado_origen") or "").upper()
    blocked = _SOURCE_BLOCKED + (_SOURCE_BLOCKED_ADMISSIONS_ONLY if kind_slug == "admision" else ())
    if any(word in source for word in blocked):
        return f"El registro está {str(record['estado_origen']).lower()} en el sistema de origen."
    if not record.get("numero"):
        return "El registro no tiene número asignado."
    return None


class SupportService:
    def __init__(
        self,
        repository: SupportRepository,
        *,
        storage: DocumentStorageService,
        root: str | None,
        patterns: PathPatterns | None = None,
        max_bytes: int,
        now: Callable[[], datetime],
    ) -> None:
        self._repo = repository
        self._storage = storage
        self._root = root
        self._patterns = patterns or PathPatterns()
        self.max_bytes = max_bytes
        self._now = now

    def _location(self) -> StorageLocation:
        """The configured destination; there is never a silent alternative location."""
        try:
            return self._storage.parse(self._root or "")
        except InvalidLocationError as exc:
            raise SupportError(
                503, f"El almacenamiento de soportes no está configurado correctamente. {exc}"
            ) from None

    @staticmethod
    def _unavailable(error: StorageUnavailableError) -> SupportError:
        return SupportError(503, "No fue posible guardar el archivo. Verifica la disponibilidad del almacenamiento.")

    async def _record(self, kind: Kind, record_id: UUID, *, lock: bool = False):
        record = await self._repo.find_record(kind, record_id=record_id, lock=lock)
        if record is None:
            raise SupportError(404, "Registro no encontrado.")
        return record

    async def _validate_delivery(
        self, kind: Kind, record_id: UUID, incoming_type: str | None = None
    ) -> None:
        """Validate persisted supports, optionally including a not-yet-written upload."""
        stored = {row["tipo_soporte"] for row in await self._repo.list_supports(kind, record_id)}
        if incoming_type is not None:
            stored.add(incoming_type)
        if not stored:
            raise SupportError(409, "El registro no tiene soportes almacenados para entregar.")
        if missing := [t for t in REQUIRED_SUPPORTS[kind.slug] if t not in stored]:
            raise SupportError(409, f"Faltan soportes obligatorios: {', '.join(missing)}.")

    async def upload(
        self,
        kind: Kind,
        record_id: UUID,
        support_type: str,
        original_name: str,
        content: bytes,
        user_id: UUID,
        *,
        deliver: bool = True,
    ) -> Mapping[str, object]:
        """Store one support. With `deliver=False` the record stays open so a batch can finish."""
        if support_type not in SUPPORT_TYPES:
            raise SupportError(422, "Tipo de soporte no válido.")
        if support_type not in SUPPORTS_BY_KIND[kind.slug]:
            raise SupportError(422, "Este tipo de soporte no corresponde al tipo de registro.")
        record = await self._record(kind, record_id, lock=True)
        if (reason := eligibility(record, kind.slug)) is not None:
            raise SupportError(409, reason)
        if (error := validate_pdf(content, self.max_bytes)) is not None:
            raise SupportError(422, error)
        digest = hashlib.sha256(content).hexdigest()
        existing = await self._repo.existing(kind, record_id, support_type)
        all_supports = [
            row for t in SUPPORT_TYPES for row in await self._repo.existing(kind, record_id, t)
        ]
        if deliver:
            # The record lock protects this check and all subsequent writes.
            await self._validate_delivery(kind, record_id, support_type)
        for row in existing:
            if row.sha256 == digest:  # retry: no file, metadata or history write
                if deliver:
                    await self._repo.mark_delivered(kind, record_id, user_id, self._now())
                return {"id": row.id, "nombre_archivo": row.file_name}
        if any(row.sha256 == digest for row in all_supports):
            raise SupportError(409, "Este archivo ya fue enviado para el registro.")
        if support_type == "OTROS" and len(existing) >= MAX_OTHER_SUPPORTS:
            raise SupportError(
                409, f"Solo se permiten {MAX_OTHER_SUPPORTS} archivos en Otros documentos."
            )
        replacing = bool(existing) and support_type != "OTROS"
        sequence = (
            1 if support_type != "OTROS" else max((r.sequence for r in existing), default=0) + 1
        )
        number = str(record["numero"])
        name = support_file_name(support_type, number, sequence)
        folder = record_folder(self._patterns, kind.slug, str(record["empresa"]), number)
        location = self._location()
        try:
            # A file already on disk that NEXORA does not know about is never overwritten.
            await asyncio.to_thread(
                self._storage.write, location, (*folder, name), content, overwrite=replacing
            )
        except DocumentExistsError:
            raise SupportError(
                409,
                "Ya existe un archivo con el mismo nombre en la carpeta de destino que no fue "
                "enviado desde NEXORA. No se sobrescribió.",
            ) from None
        except StorageUnavailableError as unavailable:
            raise self._unavailable(unavailable) from None
        except InvalidLocationError:
            raise SupportError(
                422, "El registro no tiene datos válidos para el almacenamiento."
            ) from None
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
        if deliver:
            await self._repo.mark_delivered(kind, record_id, user_id, now)
        await self._repo.notify_changed(
            kind, record_id, "SOPORTE_REEMPLAZADO" if replacing else "SOPORTE_CARGADO")
        await self._repo.flush()
        return {"id": row.id, "nombre_archivo": name}

    async def deliver(self, kind: Kind, record_id: UUID, user_id: UUID) -> None:
        """Close a batch only when all mandatory supports are persisted."""
        record = await self._record(kind, record_id, lock=True)
        if (reason := eligibility(record, kind.slug)) is not None:
            raise SupportError(409, reason)
        await self._validate_delivery(kind, record_id)
        await self._repo.mark_delivered(kind, record_id, user_id, self._now())

    async def delete(self, kind: Kind, record_id: UUID, support_id: UUID, user_id: UUID) -> None:
        record = await self._record(kind, record_id, lock=True)
        if record.get("numero_factura"):
            raise SupportError(409, "El registro está facturado; no se pueden eliminar soportes.")
        if (reason := eligibility(record, kind.slug)) is not None:
            raise SupportError(409, reason)
        row = await self._repo.get_support(kind, record_id, support_id)
        if row is None:
            raise SupportError(404, "Soporte no encontrado.")
        self._repo.log(
            kind, record_id, "ELIMINACION", row.support_type, row.file_name, row.size_bytes, user_id
        )
        relative = row.relative_path
        await self._repo.delete_support(row)
        await self._repo.notify_changed(kind, record_id, "SOPORTE_ELIMINADO")
        # The file goes only after the metadata deletion is staged; a missing file is fine.
        with contextlib.suppress(InvalidLocationError, SupportError, StorageUnavailableError):
            await asyncio.to_thread(self._storage.delete, self._location(), relative)

    async def read(self, kind: Kind, record_id: UUID, support_id: UUID) -> tuple[bytes, str]:
        await self._record(kind, record_id)
        row = await self._repo.get_support(kind, record_id, support_id)
        if row is None:
            raise SupportError(404, "Soporte no encontrado.")
        try:
            content = await asyncio.to_thread(
                self._storage.read, self._location(), row.relative_path
            )
        except InvalidLocationError, StorageUnavailableError:
            raise SupportError(
                404, "El archivo no está disponible en el almacenamiento actual."
            ) from None
        return content, row.file_name
