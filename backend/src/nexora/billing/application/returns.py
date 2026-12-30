"""Use cases of documentary returns: create, correct, resend, review and trace.

Statuses belong to the return (PENDIENTE, EN_GESTION, REENVIADA, ACEPTADA, REEMPLAZADA, CANCELADA) and never
touch the management status of the record or the synchronized source data. Every stored file
version is kept: a correction is written under a new, versioned name and never overwrites.
"""

from __future__ import annotations

import asyncio
import hashlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from nexora.billing.application.storage import (
    PathPatterns,
    correction_folder,
    record_folder,
    safe_segment,
    support_file_name,
    validate_pdf,
)
from nexora.billing.application.supports import REQUIRED_SUPPORTS, SUPPORTS_BY_KIND
from nexora.billing.infrastructure.repositories.returns import ACTIVE, ReturnRepository
from nexora.billing.infrastructure.repositories.supports import KINDS, Kind
from nexora.document_storage.domain.location import (
    InvalidLocationError,
    StorageLocation,
    check_segment,
    relative_segments,
)
from nexora.document_storage.domain.ports import DocumentExistsError, StorageUnavailableError

if TYPE_CHECKING:
    from nexora.billing.infrastructure.repositories.supports import SupportRepository
    from nexora.document_storage.application.service import DocumentStorageService

KIND_BY_RECORD_TYPE = {kind.record_type: kind for kind in KINDS.values()}
DETAIL_ROUTE = "/operaciones/devoluciones?detalle={id}"
INVOICED_REASON = "Este registro ya está facturado. No es posible registrar una devolución."
NO_DELIVERY_REASON = "El registro no tiene soportes enviados que puedan ser revisados."


class ReturnError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass(frozen=True)
class NewDocument:
    reason_id: UUID | None
    observation: str
    support_id: UUID | None = None
    support_type: str | None = None  # only for a required support that was never sent


@dataclass(frozen=True)
class Review:
    document_id: UUID
    reason_id: UUID | None
    observation: str


def _text(value: str | None, label: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        raise ReturnError(422, f"{label} es obligatoria.")
    return cleaned


class ReturnService:
    def __init__(
        self,
        repository: ReturnRepository,
        supports: SupportRepository,
        *,
        storage: DocumentStorageService,
        root: str | None,
        patterns: PathPatterns | None = None,
        max_bytes: int,
        now: Callable[[], datetime],
    ) -> None:
        self._repo = repository
        self._supports = supports
        self._storage = storage
        self._root = root
        self._patterns = patterns or PathPatterns()
        self.max_bytes = max_bytes
        self._now = now
        self.read_user: UUID | None = None
        self.read_pending = False
        self.read_assigned = False
        #: Assignees whose returns an advisor coordinator may read (never manage).
        self.read_team: frozenset[UUID] = frozenset()

    # ---------------------------------------------------------------- helpers
    def _location(self) -> StorageLocation:
        try:
            return self._storage.parse(self._root or "")
        except InvalidLocationError as exc:
            raise ReturnError(
                503, f"El almacenamiento de soportes no está configurado correctamente. {exc}"
            ) from None

    def _visible(self, row) -> bool:
        if self.read_user is None:
            return True
        return (
            row.created_by == self.read_user
            or (self.read_pending and row.review_status == "PENDIENTE_REVISION")
            or (self.read_assigned and row.assigned_to == self.read_user
                and row.review_status == "APROBADA")
        )

    def _advisor_may_access(self, row, user_id: UUID, *, lock: bool = False) -> bool:
        if row.assigned_to == user_id and row.review_status == "APROBADA":
            return True
        # Team scope is read-only: a locked (write) load always requires the own assignment.
        return (not lock and row.assigned_to in self.read_team
                and row.review_status in ("PENDIENTE_REVISION", "APROBADA"))

    async def _load(self, return_id: UUID, user_id: UUID, *, advisor: bool, lock: bool = False):
        row = await self._repo.get(return_id, lock=lock)
        if (row is None or (not lock and not self._visible(row))
            or (advisor and not self._advisor_may_access(row, user_id, lock=lock))):
            raise ReturnError(404, "Devolución no encontrada.")
        return row

    async def _reason(self, reason_id: UUID | None) -> None:
        if reason_id is not None and not await self._repo.active_reason(reason_id):
            raise ReturnError(422, "El motivo de devolución seleccionado no es válido.")

    # ----------------------------------------------------------------- lookup
    async def lookup(self, kind: Kind, number: str) -> dict[str, Any]:
        """Record + stored supports + whether a new return can be registered."""
        record = await self._supports.find_record(kind, number=number)
        if record is None:
            raise ReturnError(404, "No se encontró el registro indicado.")
        supports = await self._supports.list_supports(kind, record["id"])  # type: ignore[arg-type]
        latest = await self._repo.latest_cycle(kind.record_type, record["id"])  # type: ignore[arg-type]
        reason = None
        if record["numero_factura"]:
            reason = INVOICED_REASON
        elif not supports:
            reason = NO_DELIVERY_REASON
        elif latest is not None and self._open_cycle(latest):
            reason = "El registro ya tiene una devolución en curso."
        stored = {s["tipo_soporte"] for s in supports}
        return {
            "record": record,
            "supports": supports,
            "missing_types": [t for t in SUPPORTS_BY_KIND[kind.slug] if t not in stored],
            "blocked_reason": reason,
            "sender_id": await self._repo.sender_of(kind, record["id"]),  # type: ignore[arg-type]
        }

    # ----------------------------------------------------------------- create
    async def create(
        self,
        kind: Kind,
        record_id: UUID,
        general_reason: str,
        reason_ids: Sequence[UUID],
        user_id: UUID,
    ) -> ReturnModelLike:
        """Create only for uninvoiced records with a successful, stored support delivery."""
        general = _text(general_reason, "La observación general")
        await self._validate_reasons(reason_ids)
        record = await self._supports.find_record(kind, record_id=record_id, lock=True)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        if record["numero_factura"]:
            raise ReturnError(409, INVOICED_REASON)
        assignee = await self._repo.sender_of(kind, record_id)
        if assignee is None:
            raise ReturnError(409, "El registro no tiene un asesor que haya enviado los soportes.")
        stored = await self._supports.list_supports(kind, record_id)
        if record["fecha_entrega_soportes"] is None or not stored:
            raise ReturnError(409, NO_DELIVERY_REASON)
        latest = await self._repo.latest_cycle(kind.record_type, record_id)
        if latest is not None and self._open_cycle(latest):
            raise ReturnError(409, "El registro ya tiene una devolución en curso.")
        row = self._repo.add_return(
            record_type=kind.record_type,
            record_id=record_id,
            cycle=(latest.cycle + 1) if latest else 1,
            previous_id=latest.id if latest else None,
            reason_id=None,
            general_reason=general,
            status="PENDIENTE",
            review_status="PENDIENTE_REVISION",
            created_by=user_id,
            assigned_to=assignee,
        )
        await self._repo.flush()
        for reason in reason_ids:
            self._repo.add_reason_link(row.id, reason)
        await self._repo.flush()
        self._repo.event(
            row.id,
            "CREADA",
            user_id,
            f"Ciclo {row.cycle}: {general}" if general else f"Ciclo {row.cycle}",
        )
        for reviewer in await self._repo.preauditors():
            if reviewer != user_id:
                await self._repo.notify(
                    reviewer, "DEVOLUCION_POR_REVISAR", "Nueva devolución por revisar",
                    "Se ha registrado una devolución para preauditoría.",
                    DETAIL_ROUTE.format(id=row.id),
                )
        await self._repo.realtime(row, "return.created", [])
        return row

    async def _validate_reasons(self, ids: Sequence[UUID]) -> None:
        if not ids:
            raise ReturnError(422, "Seleccione al menos un motivo de devolución.")
        if len(set(ids)) != len(ids):
            raise ReturnError(422, "Los motivos de devolución no pueden estar duplicados.")
        for reason in ids:
            await self._reason(reason)

    @staticmethod
    def _open_cycle(row) -> bool:
        return row.review_status == "PENDIENTE_REVISION" or (
            row.review_status == "APROBADA" and row.status in ACTIVE
        )

    async def _pending_review(self, return_id: UUID, user_id: UUID):
        row = await self._load(return_id, user_id, advisor=False, lock=True)
        if row.created_by == user_id:
            raise ReturnError(403, "No puede revisar una devolución que usted registró.")
        if row.review_status != "PENDIENTE_REVISION":
            raise ReturnError(409, "La devolución ya no está pendiente de revisión.")
        return row

    async def preaudit_edit(self, return_id: UUID, user_id: UUID, changes: dict[str, Any]):
        await self._pending_review(return_id, user_id)
        return await self._edit(return_id, user_id, changes, preaudit=True)

    async def approve(self, return_id: UUID, user_id: UUID):
        row = await self._pending_review(return_id, user_id)
        kind = KIND_BY_RECORD_TYPE[row.record_type]
        record = await self._supports.find_record(kind, record_id=row.record_id, lock=True)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        if record["numero_factura"]:
            raise ReturnError(409, INVOICED_REASON)
        if (record["fecha_entrega_soportes"] is None or not await self._supports.list_supports(kind,
            row.record_id)):
            raise ReturnError(409, NO_DELIVERY_REASON)
        if not await self._repo.assignable_advisors(row.assigned_to):
            raise ReturnError(409,
                "El asesor responsable ya no es válido; reasígnelo antes de aprobar.")
        row.review_status = "APROBADA"
        row.status = "PENDIENTE"
        self._repo.event(row.id, "APROBADA", user_id)
        await self._repo.flush()
        await self._notify_new(row, str(record["numero"]), row.assigned_to)
        await self._repo.realtime(row, "return.created", [row.assigned_to])
        await self._repo.realtime(row, "return.assigned", [row.assigned_to], auxiliary=False)
        return row

    async def cancel(self, return_id: UUID, user_id: UUID, note: str):
        return await self._decide(return_id, user_id, note, "CANCELADA")

    async def _decide(self, return_id: UUID, user_id: UUID, note: str, state: str):
        row = await self._pending_review(return_id, user_id)
        note = note.strip()
        if not note:
            raise ReturnError(422, "Las observaciones son obligatorias.")
        row.review_status = state
        row.status = "CANCELADA"
        self._repo.event(row.id, state, user_id, note)
        await self._repo.flush()
        title = "Devolución cancelada"
        await self._repo.notify(row.created_by, f"DEVOLUCION_{state}", title, note,
            DETAIL_ROUTE.format(id=row.id))
        await self._repo.realtime(row, "return.updated", [row.created_by])
        return row

    async def edit(self, return_id: UUID, user_id: UUID, changes: dict[str, Any]):
        return await self._edit(return_id, user_id, changes)

    async def reassign(self, return_id: UUID, user_id: UUID, assignee: UUID) -> bool:
        """Change only the assignee of a return inside the coordinator's scope."""
        row = await self._repo.get(return_id, lock=True)
        if row is None or not self._advisor_may_access(row, user_id):
            raise ReturnError(404, "Devolución no encontrada.")
        row = await self._edit(return_id, user_id, {"id_asesor": assignee})
        return self._advisor_may_access(row, user_id)

    async def _edit(self, return_id: UUID, user_id: UUID, changes: dict[str, Any], *, preaudit=False
        ):
        row = await self._load(return_id, user_id, advisor=False, lock=True)
        if not preaudit:
            if row.review_status != "APROBADA":
                raise ReturnError(409,
                    "La devolución ya no admite modificaciones; use preaudit_edit.")
            if row.created_by == user_id and {"motivos", "observacion"} & changes.keys():
                raise ReturnError(403,
                    "El auxiliar que registró la devolución no puede modificarla.")
        if row.status not in ("PENDIENTE", "EN_GESTION"):
            raise ReturnError(409, "La devolución ya no admite modificaciones.")
        old_reasons = await self._repo.reasons_of(return_id)
        parts = []
        reason_ids = changes.get("motivos")
        if reason_ids is not None:
            await self._validate_reasons(reason_ids)
            if set(reason_ids) != {r[0] for r in old_reasons}:
                names = await self._repo.reason_names(set(reason_ids))
                parts.append(
                    f"Motivos: {', '.join(r[1] for r in old_reasons)} → "
                    f"{', '.join(sorted(names.values()))}."
                )
            else:
                reason_ids = None
        general = None
        if "observacion" in changes:
            general = _text(changes["observacion"], "La observación general")
            if general != row.general_reason:
                parts.append(f"Observación: «{row.general_reason or ''}» → «{general}».")
            else:
                general = None
        if preaudit and "id_asesor" in changes:
            raise ReturnError(422, "No se puede reasignar durante la preauditoría.")
        previous = row.assigned_to
        assignee = changes.get("id_asesor", previous)
        if "id_asesor" in changes and not await self._repo.assignable_advisors(
            assignee, advisor_roles=True
        ):
            raise ReturnError(422, "El asesor seleccionado no es válido.")
        reassigned = assignee != previous
        if reassigned:
            parts.append(
                f"Asesor: {await self._repo.user_name(previous)} → "
                f"{await self._repo.user_name(assignee)}."
            )
        if not parts:
            raise ReturnError(422, "No hay cambios para guardar.")
        if reason_ids is not None:
            await self._repo.replace_reasons(return_id, reason_ids)
        if general is not None:
            row.general_reason = general
        row.assigned_to = assignee
        self._repo.event(return_id, "REVISION_EDITADA" if preaudit else "EDITADA", user_id,
            " ".join(parts))
        await self._repo.flush()
        if preaudit:
            await self._repo.realtime(row, "return.updated", [])
            return row
        route = DETAIL_ROUTE.format(id=return_id)
        if reassigned:
            await self._repo.notify(
                assignee,
                "DEVOLUCION_REASIGNADA",
                "Devolución reasignada",
                "Se le ha asignado una devolución.",
                route,
            )
            # No former-advisor notice: notify embeds return details and a detail
            # link. Historical authorship remains in the audit event above.
            await self._repo.realtime(row, "return.assigned", [assignee], auxiliary=False)
            # Detail-free signal so the former advisor's open lists re-query and drop the row.
            if previous is not None:
                await self._repo.invalidate_returns(previous)
        else:
            await self._repo.notify(
                assignee,
                "DEVOLUCION_EDITADA",
                "Devolución actualizada",
                "Se han actualizado los motivos o la observación de la devolución.",
                route,
            )
        await self._repo.realtime(row, "return.updated", [row.created_by, assignee])
        return row

    async def upload_by_type(
        self,
        return_id: UUID,
        support_type: str,
        original_name: str,
        content: bytes,
        user_id: UUID,
        sequence: int = 1,
    ) -> dict[str, Any]:
        ret = await self._load(return_id, user_id, advisor=True, lock=True)
        if ret.status not in ("PENDIENTE", "EN_GESTION"):
            raise ReturnError(409, "La devolución ya fue reenviada o finalizada.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        if support_type == "OTROS" and not 1 <= sequence <= 3:
            raise ReturnError(422, "Solo se permiten hasta tres documentos adicionales.")
        if support_type != "OTROS" and sequence != 1:
            raise ReturnError(422, "El consecutivo solo es válido para documentos adicionales.")
        if support_type not in SUPPORTS_BY_KIND[kind.slug]:
            raise ReturnError(422, "Tipo de soporte no válido para el registro.")
        if (error := validate_pdf(content, self.max_bytes)) is not None:
            raise ReturnError(422, error)
        doc = await self._repo.document_by_type(return_id, support_type, sequence)
        if doc is None:
            supports = await self._supports.existing(kind, ret.record_id, support_type)
            support = next((s for s in supports if s.sequence == sequence), None)
            if support_type == "OTROS" and support is None:
                documents = await self._repo.documents(return_id)
                pending = {
                    d.sequence
                    for d in documents
                    if d.support_type == "OTROS" and d.support_id is None
                }
                if len(supports) + len(pending | {sequence}) > 3:
                    raise ReturnError(422, "Solo se permiten hasta tres documentos adicionales.")
            doc = self._repo.add_document(
                id=uuid4(),
                return_id=return_id,
                support_type=support_type,
                sequence=sequence,
                support_id=support.id if support else None,
                missing=support is None,
                reason_id=None,
                observation=None,
                status="PENDIENTE",
            )
            if support is not None:
                self._repo.add_version(
                    document_id=doc.id,
                    version=1,
                    origin="ORIGINAL",
                    file_name=support.file_name,
                    original_name=support.original_name,
                    relative_path=support.relative_path,
                    size_bytes=support.size_bytes,
                    sha256=support.sha256,
                    user_id=support.sent_by_user_id,
                    at=support.sent_at,
                )
            await self._repo.flush()
        return await self.upload_correction(return_id, doc.id, original_name, content, user_id)

    async def _notify_new(self, row: Any, number: str, assignee: UUID) -> None:
        label = "admisión" if row.record_type == "ADMISION" else "transacción"
        await self._repo.notify(
            assignee,
            "DEVOLUCION_CREADA",
            "Nueva devolución asignada",
            f"Se ha registrado una devolución para la {label} {number}.",
            DETAIL_ROUTE.format(id=row.id),
        )

    # ----------------------------------------------------------------- detail
    async def _applicable_slots(self, kind: Kind, record_id: UUID) -> list[tuple[str, int]]:
        """Supports the advisor must upload again in a cycle: the mandatory ones plus every
        support (type and sequence) that formed part of the record's delivery."""
        stored = await self._supports.list_supports(kind, record_id)
        slots = {(code, 1) for code in REQUIRED_SUPPORTS[kind.slug]}
        slots |= {(str(s["tipo_soporte"]), int(s["consecutivo"] or 1)) for s in stored}  # type: ignore[call-overload]
        order = SUPPORTS_BY_KIND[kind.slug]
        return sorted(
            slots, key=lambda slot: (order.index(slot[0]) if slot[0] in order else 99, slot[1])
        )

    async def detail(self, return_id: UUID, user_id: UUID, *, advisor: bool) -> dict[str, Any]:
        row = await self._load(return_id, user_id, advisor=advisor)
        head = await self._repo.detail(return_id)
        if head is None:
            raise ReturnError(404, "Devolución no encontrada.")
        docs = await self._repo.documents(return_id)
        versions = await self._repo.versions([d.id for d in docs])
        reasons = await self._repo.reason_names(
            {d.reason_id for d in docs if d.reason_id}
            | ({row.reason_id} if row.reason_id else set())
        )
        by_doc: dict[UUID, list[Any]] = {}
        for v in versions:
            by_doc.setdefault(v.document_id, []).append(v)
        kind = KIND_BY_RECORD_TYPE[row.record_type]
        supports = await self._supports.list_supports(kind, row.record_id)
        stored = {s["tipo_soporte"] for s in supports}
        record = await self._supports.find_record(kind, record_id=row.record_id)
        return {
            **head,
            **await self.folder_documents(return_id, user_id, advisor=advisor),
            "estado_origen": record.get("estado_origen") if record else None,
            "limite_bytes": self.max_bytes,
            "motivos": [
                {"id": rid, "nombre": name, "descripcion": description}
                for rid, name, description in await self._repo.reasons_of(return_id)
            ],
            "observacion": row.general_reason,
            "soportes": [{**s, "estado": "Enviado"} for s in supports],
            "tipos_faltantes": [t for t in SUPPORTS_BY_KIND[kind.slug] if t not in stored],
            "soportes_a_cargar": [
                {"tipo_soporte": code, "consecutivo": number}
                for code, number in await self._applicable_slots(kind, row.record_id)
            ],
            "motivo": reasons.get(row.reason_id) if row.reason_id else None,
            "id_anterior": row.previous_id,
            "resultado_revision": row.review_result,
            "documentos": [
                {
                    "id": d.id,
                    "tipo_soporte": d.support_type,
                    "consecutivo": d.sequence,
                    "faltante": d.missing,
                    "motivo": reasons.get(d.reason_id) if d.reason_id else None,
                    "observacion": d.observation,
                    "estado": d.status,
                    "versiones": [
                        {
                            "id": v.id,
                            "version": v.version,
                            "origen": v.origin,
                            "nombre_archivo": v.file_name,
                            "tamano_bytes": v.size_bytes,
                            "fecha": v.at,
                        }
                        for v in by_doc.get(d.id, [])
                    ],
                }
                for d in docs
            ],
            "eventos": await self._repo.events(return_id),
        }

    async def folder_documents(
        self, return_id: UUID, user_id: UUID, *, advisor: bool
    ) -> dict[str, Any]:
        row = await self._load(return_id, user_id, advisor=advisor)
        kind = KIND_BY_RECORD_TYPE[row.record_type]
        record = await self._supports.find_record(kind, record_id=row.record_id)
        originals = []
        for summary in await self._supports.list_supports(kind, row.record_id):
            support = await self._supports.get_support(kind, row.record_id, summary["id"])
            if support is not None:
                originals.append((summary, support.relative_path))
        documents = await self._repo.documents(return_id)
        versions = await self._repo.versions([d.id for d in documents])
        snapshots = {v.document_id: v for v in versions if v.origin == "ORIGINAL"}
        for document in documents:
            version = snapshots.get(document.id)
            if version is None:
                continue
            originals = [(s, p) for s, p in originals if s["id"] != document.support_id]
            originals.append(({
                "id": document.support_id or version.id,
                "id_version": version.id,
                "tipo_soporte": document.support_type,
                "consecutivo": document.sequence,
                "nombre_archivo": version.file_name,
                "fecha_envio": version.at,
                "usuario_envia": None,
                "estado": "Enviado",
            }, version.relative_path))
        result = {
            "soportes_originales": [
                {**s, "disponible": False, "ubicacion_actual": None} for s, _ in originals
            ],
            "documentos_devoluciones": [],
            "almacenamiento_disponible": False,
        }
        try:
            location = self._location()
            if record is None:
                return result
            folder = (*record_folder(
                self._patterns, kind.slug, str(record["empresa"]), str(record["numero"])
            ), "Devoluciones")
            files = await asyncio.to_thread(self._storage.list_files, location, folder)
            names = {f.name for f in files}
            for entry, (_, relative) in zip(result["soportes_originales"], originals, strict=True):
                segments = relative_segments(relative)
                # Listing the parent checks for a regular PDF, not merely a directory/symlink.
                present = await asyncio.to_thread(self._storage.list_files, location, segments[:-1])
                if any(f.name == segments[-1] for f in present):
                    entry.update(disponible=True, ubicacion_actual=relative)
                elif segments[-1] in names:
                    entry.update(
                        disponible=True, ubicacion_actual="/".join((*folder, segments[-1]))
                    )
            result["documentos_devoluciones"] = [
                {"nombre": f.name, "tamano_bytes": f.size_bytes,
                 "ruta_relativa": "/".join((*folder, f.name))}
                for f in files
            ]
            result["almacenamiento_disponible"] = True
        except (ReturnError, InvalidLocationError, StorageUnavailableError):
            for entry in result["soportes_originales"]:
                entry.update(disponible=False, ubicacion_actual=None)
        return result

    async def read_original_document(
        self, return_id: UUID, support_id: UUID, user_id: UUID, *, advisor: bool
    ) -> tuple[bytes, str]:
        detail = await self.folder_documents(return_id, user_id, advisor=advisor)
        document = next(
            (s for s in detail["soportes_originales"] if s["id"] == support_id), None
        )
        if document is None or not document["disponible"]:
            raise ReturnError(404, "Archivo no encontrado.")
        try:
            content = await asyncio.to_thread(
                self._storage.read, self._location(), document["ubicacion_actual"]
            )
        except (InvalidLocationError, StorageUnavailableError):
            raise ReturnError(404, "Archivo no encontrado.") from None
        return content, document["nombre_archivo"]

    async def read_folder_document(
        self, return_id: UUID, name: str, user_id: UUID, *, advisor: bool
    ) -> bytes:
        try:
            check_segment(name)
            if ".." in name:
                raise InvalidLocationError("Nombre no válido.")
            detail = await self.folder_documents(return_id, user_id, advisor=advisor)
            document = next(
                (d for d in detail["documentos_devoluciones"] if d["nombre"] == name), None
            )
            if document is None:
                raise ReturnError(404, "Archivo no encontrado.")
            return await asyncio.to_thread(
                self._storage.read, self._location(), document["ruta_relativa"]
            )
        except (InvalidLocationError, StorageUnavailableError):
            raise ReturnError(404, "Archivo no encontrado.") from None

    async def history(
        self, return_id: UUID, user_id: UUID, *, advisor: bool
    ) -> list[dict[str, Any]]:
        """Every cycle of the same record, oldest first, with its documents and versions."""
        row = await self._load(return_id, user_id, advisor=advisor)
        chain = [await self.detail(row.id, user_id, advisor=advisor)]
        current = row
        while current.previous_id is not None:
            previous = await self._repo.get(current.previous_id)
            if previous is None:
                break
            current = previous
            # An advisor never sees cycles that were not approved (or are not theirs), but the
            # walk continues through them so the approved ones before them stay reachable.
            if not self._visible(current):
                continue
            if advisor and not self._advisor_may_access(current, user_id):
                continue
            chain.append(await self.detail(current.id, user_id, advisor=advisor))
        return list(reversed(chain))

    # ------------------------------------------------------------ correction
    async def upload_correction(
        self,
        return_id: UUID,
        document_id: UUID,
        original_name: str,
        content: bytes,
        user_id: UUID,
    ) -> dict[str, Any]:
        ret = await self._load(return_id, user_id, advisor=True, lock=True)
        if ret.status not in ("PENDIENTE", "EN_GESTION"):
            raise ReturnError(409, "La devolución ya fue reenviada o finalizada.")
        doc = await self._repo.document(return_id, document_id)
        if doc is None:
            raise ReturnError(404, "Documento de la devolución no encontrado.")
        if (error := validate_pdf(content, self.max_bytes)) is not None:
            raise ReturnError(422, error)
        digest = hashlib.sha256(content).hexdigest()
        versions = await self._repo.versions([doc.id])
        if versions and versions[-1].sha256 == digest:
            if versions[-1].origin == "CORRECCION":  # retry of a stored file: idempotent
                return {"id": versions[-1].id, "version": versions[-1].version}
            # Identical to the returned file: the whole set is uploaded again, so it is a valid
            # new version for this cycle (the previous file is never overwritten).
        elif any(v.sha256 == digest and v.origin != "ORIGINAL" for v in versions):
            raise ReturnError(422, "Este archivo ya fue cargado para el documento.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        record = await self._supports.find_record(kind, record_id=ret.record_id)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        sequence = doc.sequence
        if doc.support_id is not None:
            support = await self._supports.get_support(kind, ret.record_id, doc.support_id)
            sequence = support.sequence if support else 1
        number = str(record["numero"])
        version = (versions[-1].version if versions else 0) + 1
        # Resubmitted supports keep the support name, without a version suffix. They are stored
        # under {EMPRESA}/<correcciones>/<Admisiones|Transacciones>/<NUMERO>.
        name = support_file_name(doc.support_type, number, sequence)
        folder = correction_folder(self._patterns, kind.slug, str(record["empresa"]), number)
        location = self._location()
        target_path = "/".join((*folder, name))
        try:
            # A previous cycle's file with the same name moves to historial/: never overwritten.
            if await asyncio.to_thread(self._storage.exists, location, (*folder, name)):
                stamp = self._now().strftime("%Y%m%d%H%M%S")
                history = (*folder, "historial", f"{name.removesuffix('.pdf')}_{stamp}.pdf")
                await asyncio.to_thread(self._storage.move, location, (*folder, name), history)
                for previous in await self._repo.versions_at(target_path):
                    previous.relative_path = "/".join(history)
            await asyncio.to_thread(
                self._storage.write, location, (*folder, name), content, overwrite=False
            )
        except DocumentExistsError:
            raise ReturnError(
                409, "Ya existe un archivo con el mismo nombre en el destino. No se sobrescribió."
            ) from None
        except StorageUnavailableError:
            raise ReturnError(
                503,
                "No fue posible guardar el archivo. Verifica la disponibilidad del almacenamiento.",
            ) from None
        except InvalidLocationError:
            raise ReturnError(
                422, "El registro no tiene datos válidos para el almacenamiento."
            ) from None
        stored = self._repo.add_version(
            document_id=doc.id,
            version=version,
            origin="CORRECCION",
            file_name=name,
            original_name=safe_segment(original_name)[:255] or name,
            relative_path="/".join((*folder, name)),
            size_bytes=len(content),
            sha256=digest,
            user_id=user_id,
        )
        doc.status = "CORREGIDO"
        if ret.status == "PENDIENTE":
            ret.status = "EN_GESTION"
            self._repo.event(ret.id, "EN_GESTION", user_id)
            await self._repo.realtime(ret, "return.updated", [ret.created_by, ret.assigned_to])
        self._repo.event(ret.id, "CORRECCION_CARGADA", user_id, f"{doc.support_type} v{version}")
        await self._repo.flush()
        return {"id": stored.id, "version": version}

    async def start_management(self, return_id: UUID, user_id: UUID) -> Any:
        ret = await self._load(return_id, user_id, advisor=True, lock=True)
        if ret.status == "EN_GESTION":
            return ret
        if ret.status != "PENDIENTE":
            raise ReturnError(409, "La devolución ya fue reenviada o finalizada.")
        ret.status = "EN_GESTION"
        self._repo.event(ret.id, "EN_GESTION", user_id)
        await self._repo.flush()
        await self._repo.realtime(ret, "return.updated", [ret.created_by, ret.assigned_to])
        return ret

    async def resend(self, return_id: UUID, user_id: UUID) -> Any:
        ret = await self._load(return_id, user_id, advisor=True, lock=True)
        if ret.status not in ("PENDIENTE", "EN_GESTION"):
            raise ReturnError(409, "La devolución ya fue reenviada o finalizada.")
        docs = await self._repo.documents(return_id)
        docs = [d for d in docs if d.status == "CORREGIDO"]
        if not docs:
            raise ReturnError(409, "Cargue al menos un documento corregido.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        record = await self._supports.find_record(kind, record_id=ret.record_id, lock=True)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        uploaded = {(d.support_type, d.sequence) for d in docs}
        missing = [
            slot
            for slot in await self._applicable_slots(kind, ret.record_id)
            if slot not in uploaded
        ]
        if missing:  # Checked before touching any live support: nothing is half-resent.
            names = ", ".join(c if c != "OTROS" else f"OTROS {n}" for c, n in missing)
            raise ReturnError(409, f"Faltan soportes por cargar: {names}.")
        now = self._now()
        latest = {v.document_id: v for v in await self._repo.versions([d.id for d in docs])}
        for doc in docs:
            new = latest[doc.id]
            values = {
                "file_name": new.file_name,
                "original_name": new.original_name,
                "relative_path": new.relative_path,
                "size_bytes": new.size_bytes,
                "sha256": new.sha256,
                "sent_by_user_id": user_id,
                "sent_at": now,
            }
            support = (
                await self._supports.get_support(kind, ret.record_id, doc.support_id)
                if doc.support_id
                else None
            )
            if support is not None:
                for field, value in values.items():
                    setattr(support, field, value)
                action = "REEMPLAZO"
            else:
                support = self._supports.add_support(
                    kind,
                    support_type=doc.support_type,
                    sequence=doc.sequence,
                    **{kind.fk_column: ret.record_id},
                    **values,
                )
                await self._repo.flush()
                doc.support_id = support.id
                action = "ENVIO"
            self._supports.log(
                kind,
                ret.record_id,
                action,
                doc.support_type,
                new.file_name,
                new.size_bytes,
                user_id,
            )
        ret.status = "REENVIADA"
        ret.resent_at = now
        ret.resent_by = user_id
        self._repo.event(ret.id, "REENVIADA", user_id, ", ".join(d.support_type for d in docs))
        await self._repo.notify(
            ret.created_by,
            "DEVOLUCION_REENVIADA",
            "Documentos corregidos para revisión",
            f"El asesor reenvió los soportes de {record['numero']}.",
            DETAIL_ROUTE.format(id=ret.id),
        )
        await self._repo.realtime(
            ret,
            {
                "REENVIADA": "return.resent",
                "ACEPTADA": "return.accepted",
            }[ret.status],
            [ret.created_by, ret.assigned_to],
        )
        await self._repo.flush()
        return ret

    # ----------------------------------------------------------------- review
    async def accept(self, return_id: UUID, user_id: UUID) -> Any:
        ret = await self._load(return_id, user_id, advisor=False, lock=True)
        if ret.status != "REENVIADA":
            raise ReturnError(409, "Solo se pueden aceptar devoluciones reenviadas.")
        for doc in await self._repo.documents(return_id):
            doc.status = "ACEPTADO"
        ret.status = "ACEPTADA"
        ret.review_result = "ACEPTADA"
        ret.reviewed_at = self._now()
        ret.reviewed_by = user_id
        self._repo.event(ret.id, "ACEPTADA", user_id)
        await self._repo.notify(
            ret.assigned_to,
            "DEVOLUCION_ACEPTADA",
            "Corrección aceptada",
            "El auxiliar aceptó los documentos corregidos.",
            DETAIL_ROUTE.format(id=ret.id),
        )
        await self._repo.realtime(
            ret,
            {
                "REENVIADA": "return.resent",
                "ACEPTADA": "return.accepted",
            }[ret.status],
            [ret.created_by, ret.assigned_to],
        )
        await self._repo.flush()
        return ret

    async def new_return(
        self,
        return_id: UUID,
        general_reason: str,
        reason_ids: Sequence[UUID],
        user_id: UUID,
    ) -> Any:
        """Replace the reviewed cycle with a new one without changing its original reasons."""
        general = _text(general_reason, "La observación general")
        await self._validate_reasons(reason_ids)
        ret = await self._load(return_id, user_id, advisor=False, lock=True)
        if ret.status != "REENVIADA":
            raise ReturnError(409, "Solo se puede devolver de nuevo una devolución reenviada.")
        for doc in await self._repo.documents(return_id):
            if doc.status == "CORREGIDO":
                doc.status = "RECHAZADO"
        now = self._now()
        ret.status = "REEMPLAZADA"
        ret.review_result = "NUEVA_DEVOLUCION"
        ret.reviewed_at = ret.closed_at = now
        ret.reviewed_by = ret.closed_by = user_id
        self._repo.event(ret.id, "NUEVA_DEVOLUCION", user_id, general)
        await self._repo.flush()
        nxt = await self.create(
            KIND_BY_RECORD_TYPE[ret.record_type], ret.record_id, general, reason_ids, user_id
        )
        await self._repo.realtime(ret, "return.replaced", [ret.assigned_to])
        return nxt

    # ---------------------------------------------------------------- reading
    async def read_version(
        self, return_id: UUID, version_id: UUID, user_id: UUID, *, advisor: bool
    ) -> tuple[bytes, str]:
        await self._load(return_id, user_id, advisor=advisor)
        version = await self._repo.version(version_id)
        owner = {d.id for d in await self._repo.documents(return_id)}
        if version is None or version.document_id not in owner:
            raise ReturnError(404, "Archivo no encontrado.")
        try:
            content = await asyncio.to_thread(
                self._storage.read, self._location(), version.relative_path
            )
        except InvalidLocationError, StorageUnavailableError:
            raise ReturnError(
                404, "El archivo no está disponible en el almacenamiento actual."
            ) from None
        return content, version.file_name


ReturnModelLike = Any
