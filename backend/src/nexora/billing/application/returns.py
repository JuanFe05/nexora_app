"""Use cases of documentary returns: create, correct, resend, review and trace.

Statuses belong to the return (PENDIENTE, EN_GESTION, REENVIADA, ACEPTADA, CERRADA) and never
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
    record_folder,
    safe_segment,
    support_file_name,
    validate_pdf,
)
from nexora.billing.application.supports import SUPPORTS_BY_KIND
from nexora.billing.infrastructure.repositories.returns import ACTIVE, ReturnRepository
from nexora.billing.infrastructure.repositories.supports import KINDS, Kind
from nexora.document_storage.domain.location import InvalidLocationError, StorageLocation
from nexora.document_storage.domain.ports import DocumentExistsError, StorageUnavailableError

if TYPE_CHECKING:
    from nexora.billing.infrastructure.repositories.supports import SupportRepository
    from nexora.document_storage.application.service import DocumentStorageService

KIND_BY_RECORD_TYPE = {kind.record_type: kind for kind in KINDS.values()}
DETAIL_ROUTE = "/operaciones/devoluciones?detalle={id}"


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

    # ---------------------------------------------------------------- helpers
    def _location(self) -> StorageLocation:
        try:
            return self._storage.parse(self._root or "")
        except InvalidLocationError as exc:
            raise ReturnError(
                503, f"El almacenamiento de soportes no está configurado correctamente. {exc}"
            ) from None

    async def _load(self, return_id: UUID, user_id: UUID, *, advisor: bool, lock: bool = False):
        row = await self._repo.get(return_id, lock=lock)
        if row is None or (advisor and row.assigned_to != user_id):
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
        if not supports:
            reason = "El registro no tiene soportes enviados que puedan ser revisados."
        elif latest is not None and latest.status in ACTIVE:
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
        reason_id: UUID | None,
        documents: Sequence[NewDocument],
        user_id: UUID,
    ) -> ReturnModelLike:
        general = _text(general_reason, "El motivo general")
        if not documents:
            raise ReturnError(422, "Seleccione al menos un documento para devolver.")
        await self._reason(reason_id)
        record = await self._supports.find_record(kind, record_id=record_id, lock=True)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        assignee = await self._repo.sender_of(kind, record_id)
        if assignee is None:
            raise ReturnError(409, "El registro no tiene un asesor que haya enviado los soportes.")
        stored = await self._supports.list_supports(kind, record_id)
        if not stored:
            raise ReturnError(409, "El registro no tiene soportes enviados para revisar.")
        latest = await self._repo.latest_cycle(kind.record_type, record_id)
        if latest is not None and latest.status in ACTIVE:
            raise ReturnError(409, "El registro ya tiene una devolución en curso.")
        stored_types = {s["tipo_soporte"] for s in stored}
        seen: set[tuple[UUID | None, str | None]] = set()
        prepared: list[tuple[NewDocument, Any]] = []
        for doc in documents:
            observation = _text(doc.observation, "La observación de cada documento")
            await self._reason(doc.reason_id)
            key = (doc.support_id, None if doc.support_id else doc.support_type)
            if key in seen:
                raise ReturnError(422, "Un documento no puede devolverse dos veces.")
            seen.add(key)
            if doc.support_id is not None:
                row = await self._supports.get_support(kind, record_id, doc.support_id)
                if row is None:
                    raise ReturnError(422, "El documento seleccionado no fue enviado.")
                prepared.append((doc, row))
                continue
            support_type = (doc.support_type or "").upper()
            if support_type not in SUPPORTS_BY_KIND[kind.slug] or support_type == "OTROS":
                raise ReturnError(422, "Tipo de soporte faltante no válido para el registro.")
            if support_type in stored_types:
                raise ReturnError(422, f"El soporte {support_type} ya fue enviado; devuélvalo.")
            prepared.append((NewDocument(doc.reason_id, observation, None, support_type), None))
        row = self._repo.add_return(
            record_type=kind.record_type,
            record_id=record_id,
            cycle=(latest.cycle + 1) if latest else 1,
            previous_id=latest.id if latest else None,
            reason_id=reason_id,
            general_reason=general,
            status="PENDIENTE",
            created_by=user_id,
            assigned_to=assignee,
        )
        await self._repo.flush()
        self._add_documents(row.id, prepared)
        await self._repo.flush()
        self._repo.event(row.id, "CREADA", user_id, f"Ciclo {row.cycle}: {general}")
        self._notify_new(row, str(record["numero"]), assignee)
        return row

    def _add_documents(self, return_id: UUID, prepared: list[tuple[NewDocument, Any]]) -> None:
        for doc, support in prepared:
            created = self._repo.add_document(
                id=uuid4(),
                return_id=return_id,
                support_type=support.support_type if support else doc.support_type,
                support_id=support.id if support else None,
                missing=support is None,
                reason_id=doc.reason_id,
                observation=doc.observation.strip(),
                status="PENDIENTE",
            )
            if support is not None:
                self._repo.add_version(
                    document_id=created.id,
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

    def _notify_new(self, row: Any, number: str, assignee: UUID) -> None:
        self._repo.notify(
            assignee,
            "DEVOLUCION_CREADA",
            "Nueva devolución asignada",
            f"Se devolvieron soportes de {row.record_type.lower()} {number}. "
            "Corríjalos y reenvíelos.",
            DETAIL_ROUTE.format(id=row.id),
        )

    # ----------------------------------------------------------------- detail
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
        return {
            **head,
            "motivo": reasons.get(row.reason_id) if row.reason_id else None,
            "id_anterior": row.previous_id,
            "resultado_revision": row.review_result,
            "documentos": [
                {
                    "id": d.id,
                    "tipo_soporte": d.support_type,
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

    async def history(
        self, return_id: UUID, user_id: UUID, *, advisor: bool
    ) -> list[dict[str, Any]]:
        """Every cycle of the same record, oldest first, with its documents and versions."""
        row = await self._load(return_id, user_id, advisor=advisor)
        chain = [await self.detail(row.id, user_id, advisor=advisor)]
        current = row
        while current.previous_id is not None:
            current = await self._load(current.previous_id, user_id, advisor=advisor)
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
            raise ReturnError(
                422, "El archivo es idéntico al documento devuelto; cargue la corrección."
            )
        if any(v.sha256 == digest for v in versions):
            raise ReturnError(422, "Este archivo ya fue cargado para el documento.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        record = await self._supports.find_record(kind, record_id=ret.record_id)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        sequence = 1
        if doc.support_id is not None:
            support = await self._supports.get_support(kind, ret.record_id, doc.support_id)
            sequence = support.sequence if support else 1
        number = str(record["numero"])
        version = (versions[-1].version if versions else 0) + 1
        base = support_file_name(doc.support_type, number, sequence).removesuffix(".pdf")
        name = f"{base}_v{version}.pdf"
        folder = record_folder(self._patterns, kind.slug, str(record["empresa"]), number)
        try:
            await asyncio.to_thread(
                self._storage.write, self._location(), (*folder, name), content, overwrite=False
            )
        except DocumentExistsError:
            raise ReturnError(
                409, "Ya existe un archivo con el mismo nombre en el destino. No se sobrescribió."
            ) from None
        except StorageUnavailableError as unavailable:
            raise ReturnError(
                503, f"No se pudo acceder al almacenamiento. {unavailable.report.message}"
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
        self._repo.event(ret.id, "CORRECCION_CARGADA", user_id, f"{doc.support_type} v{version}")
        await self._repo.flush()
        return {"id": stored.id, "version": version}

    async def resend(self, return_id: UUID, user_id: UUID) -> Any:
        ret = await self._load(return_id, user_id, advisor=True, lock=True)
        if ret.status not in ("PENDIENTE", "EN_GESTION"):
            raise ReturnError(409, "La devolución ya fue reenviada o finalizada.")
        docs = await self._repo.documents(return_id)
        if pending := [d.support_type for d in docs if d.status != "CORREGIDO"]:
            raise ReturnError(409, f"Faltan documentos corregidos: {', '.join(pending)}.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        record = await self._supports.find_record(kind, record_id=ret.record_id, lock=True)
        if record is None:
            raise ReturnError(404, "Registro no encontrado.")
        now = self._now()
        latest = {
            v.document_id: v for v in reversed(await self._repo.versions([d.id for d in docs]))
        }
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
                    sequence=1,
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
        self._repo.notify(
            ret.created_by,
            "DEVOLUCION_REENVIADA",
            "Documentos corregidos para revisión",
            f"El asesor reenvió los soportes de {record['numero']}.",
            DETAIL_ROUTE.format(id=ret.id),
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
        self._repo.notify(
            ret.assigned_to,
            "DEVOLUCION_ACEPTADA",
            "Corrección aceptada",
            "El auxiliar aceptó los documentos corregidos.",
            DETAIL_ROUTE.format(id=ret.id),
        )
        await self._repo.flush()
        return ret

    async def close(self, return_id: UUID, user_id: UUID) -> Any:
        ret = await self._load(return_id, user_id, advisor=False, lock=True)
        if ret.status != "ACEPTADA":
            raise ReturnError(409, "Solo se pueden cerrar devoluciones aceptadas.")
        ret.status = "CERRADA"
        ret.closed_at = self._now()
        ret.closed_by = user_id
        self._repo.event(ret.id, "CERRADA", user_id)
        await self._repo.flush()
        return ret

    async def new_return(
        self,
        return_id: UUID,
        general_reason: str,
        reason_id: UUID | None,
        reviews: Sequence[Review],
        user_id: UUID,
    ) -> Any:
        """Reject some corrected documents: close this cycle and open the next one."""
        general = _text(general_reason, "El motivo general")
        if not reviews:
            raise ReturnError(422, "Seleccione al menos un documento para devolver de nuevo.")
        await self._reason(reason_id)
        ret = await self._load(return_id, user_id, advisor=False, lock=True)
        if ret.status != "REENVIADA":
            raise ReturnError(409, "Solo se puede devolver de nuevo una devolución reenviada.")
        docs = {d.id: d for d in await self._repo.documents(return_id)}
        if len({r.document_id for r in reviews}) != len(reviews) or any(
            r.document_id not in docs for r in reviews
        ):
            raise ReturnError(422, "Los documentos seleccionados no son válidos.")
        kind = KIND_BY_RECORD_TYPE[ret.record_type]
        prepared: list[tuple[NewDocument, Any]] = []
        latest = {v.document_id: v for v in await self._repo.versions(list(docs))}
        for review in reviews:
            observation = _text(review.observation, "La observación de cada documento")
            await self._reason(review.reason_id)
            old = docs[review.document_id]
            support = await self._supports.get_support(kind, ret.record_id, old.support_id)
            if support is None:
                raise ReturnError(409, "El soporte corregido ya no está disponible.")
            prepared.append((NewDocument(review.reason_id, observation, support.id), support))
        rejected = {r.document_id for r in reviews}
        for doc_id, doc in docs.items():
            doc.status = "RECHAZADO" if doc_id in rejected else "ACEPTADO"
        del latest
        now = self._now()
        ret.status = "CERRADA"
        ret.review_result = "NUEVA_DEVOLUCION"
        ret.reviewed_at = ret.closed_at = now
        ret.reviewed_by = ret.closed_by = user_id
        self._repo.event(ret.id, "NUEVA_DEVOLUCION", user_id, general)
        nxt = self._repo.add_return(
            record_type=ret.record_type,
            record_id=ret.record_id,
            cycle=ret.cycle + 1,
            previous_id=ret.id,
            reason_id=reason_id,
            general_reason=general,
            status="PENDIENTE",
            created_by=user_id,
            assigned_to=ret.assigned_to,
        )
        await self._repo.flush()
        self._add_documents(nxt.id, prepared)
        self._repo.event(nxt.id, "CREADA", user_id, f"Ciclo {nxt.cycle}: {general}")
        self._repo.notify(
            ret.assigned_to,
            "DEVOLUCION_NUEVA",
            "Nueva devolución tras la revisión",
            "Las correcciones no fueron satisfactorias; revise las nuevas observaciones.",
            DETAIL_ROUTE.format(id=nxt.id),
        )
        await self._repo.flush()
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
