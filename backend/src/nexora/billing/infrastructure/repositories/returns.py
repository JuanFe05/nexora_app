"""Persistence of documentary returns (PostgreSQL only; never touches the NAS or the sync)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    CompanyModel,
    NotificationModel,
    PatientModel,
    ReturnDocumentModel,
    ReturnEventModel,
    ReturnModel,
    ReturnReasonModel,
    ReturnVersionModel,
    TransactionModel,
)
from nexora.billing.infrastructure.repositories.supports import Kind, user_display_name

ACTIVE = ("PENDIENTE", "EN_GESTION", "REENVIADA")
FINISHED = ("ACEPTADA", "CERRADA")
#: Views of the list: who looks at it and which statuses it shows.
VIEWS = {
    "creadas": ACTIVE,
    "historial": FINISHED,
    "mias": ("PENDIENTE", "EN_GESTION"),
    "gestionadas": ("REENVIADA", *FINISHED),
}


@dataclass(frozen=True)
class ReturnFilters:
    view: str
    record_type: str | None = None
    number: str | None = None
    status: str | None = None
    assigned_to: UUID | None = None
    only_assigned_to: UUID | None = None
    company: str | None = None
    date_from: date | None = None
    date_to: date | None = None


class ReturnRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ reads
    async def sender_of(self, kind: Kind, record_id: UUID) -> UUID | None:
        model = kind.model
        return (
            await self._session.execute(select(model.sent_by_user_id).where(model.id == record_id))
        ).scalar_one_or_none()

    async def latest_cycle(self, record_type: str, record_id: UUID) -> ReturnModel | None:
        return (
            await self._session.execute(
                select(ReturnModel)
                .where(ReturnModel.record_type == record_type, ReturnModel.record_id == record_id)
                .order_by(ReturnModel.cycle.desc())
                .limit(1)
                .with_for_update()
            )
        ).scalar_one_or_none()

    async def get(self, return_id: UUID, *, lock: bool = False) -> ReturnModel | None:
        query = select(ReturnModel).where(ReturnModel.id == return_id)
        if lock:
            query = query.with_for_update()
        return (await self._session.execute(query)).scalar_one_or_none()

    async def documents(self, return_id: UUID) -> list[ReturnDocumentModel]:
        return list(
            (
                await self._session.execute(
                    select(ReturnDocumentModel)
                    .where(ReturnDocumentModel.return_id == return_id)
                    .order_by(ReturnDocumentModel.support_type, ReturnDocumentModel.created_at)
                )
            ).scalars()
        )

    async def document(self, return_id: UUID, document_id: UUID) -> ReturnDocumentModel | None:
        return (
            await self._session.execute(
                select(ReturnDocumentModel)
                .where(ReturnDocumentModel.id == document_id)
                .where(ReturnDocumentModel.return_id == return_id)
                .with_for_update()
            )
        ).scalar_one_or_none()

    async def versions(self, document_ids: list[UUID]) -> list[ReturnVersionModel]:
        if not document_ids:
            return []
        return list(
            (
                await self._session.execute(
                    select(ReturnVersionModel)
                    .where(ReturnVersionModel.document_id.in_(document_ids))
                    .order_by(ReturnVersionModel.document_id, ReturnVersionModel.version)
                )
            ).scalars()
        )

    async def version(self, version_id: UUID) -> ReturnVersionModel | None:
        return (
            await self._session.execute(
                select(ReturnVersionModel).where(ReturnVersionModel.id == version_id)
            )
        ).scalar_one_or_none()

    async def events(self, return_id: UUID) -> list[Mapping[str, Any]]:
        query = (
            select(
                ReturnEventModel.id.label("id"),
                ReturnEventModel.action.label("accion"),
                ReturnEventModel.detail.label("detalle"),
                ReturnEventModel.at.label("fecha"),
                user_display_name(ReturnEventModel.user_id).label("usuario"),
            )
            .where(ReturnEventModel.return_id == return_id)
            .order_by(ReturnEventModel.at, ReturnEventModel.id)
        )
        return [dict(r) for r in (await self._session.execute(query)).mappings()]

    async def reason_names(self, ids: set[UUID]) -> dict[UUID, str]:
        if not ids:
            return {}
        rows = await self._session.execute(
            select(ReturnReasonModel.id, ReturnReasonModel.name).where(
                ReturnReasonModel.id.in_(ids)
            )
        )
        return {row.id: row.name for row in rows}

    async def active_reason(self, reason_id: UUID) -> bool:
        return (
            await self._session.execute(
                select(ReturnReasonModel.id).where(
                    ReturnReasonModel.id == reason_id, ReturnReasonModel.active.is_(True)
                )
            )
        ).scalar_one_or_none() is not None

    def _joined(self):
        adm, trx = aliased(AdmissionModel), aliased(TransactionModel)
        number = func.coalesce(adm.admission_number, trx.transaction_number)
        invoice = func.coalesce(adm.invoice_number, trx.invoice_number)
        company_id = func.coalesce(adm.company_id, trx.company_id)
        patient_id = func.coalesce(adm.patient_id, trx.patient_id)
        patient_name = func.concat_ws(
            " ",
            PatientModel.first_name,
            PatientModel.middle_name,
            PatientModel.first_surname,
            PatientModel.second_surname,
        )
        query = (
            select(
                ReturnModel.id.label("id"),
                ReturnModel.record_type.label("tipo_registro"),
                ReturnModel.record_id.label("id_registro"),
                ReturnModel.cycle.label("ciclo"),
                ReturnModel.status.label("estado"),
                ReturnModel.general_reason.label("motivo_general"),
                ReturnModel.created_at.label("fecha_creacion"),
                ReturnModel.resent_at.label("fecha_reenvio"),
                ReturnModel.assigned_to.label("id_asignado"),
                number.label("numero"),
                invoice.label("numero_factura"),
                CompanyModel.name.label("empresa"),
                patient_name.label("paciente"),
                PatientModel.document_number.label("numero_documento"),
                user_display_name(ReturnModel.assigned_to).label("asignado_a"),
                user_display_name(ReturnModel.created_by).label("creada_por"),
                func.count().over().label("_total"),
            )
            .select_from(ReturnModel)
            .outerjoin(
                adm,
                and_(ReturnModel.record_type == "ADMISION", ReturnModel.record_id == adm.id),
            )
            .outerjoin(
                trx,
                and_(ReturnModel.record_type == "TRANSACCION", ReturnModel.record_id == trx.id),
            )
            .join(CompanyModel, CompanyModel.id == company_id)
            .join(PatientModel, PatientModel.id == patient_id)
        )
        return query, number

    async def list(
        self, filters: ReturnFilters, *, limit: int, offset: int
    ) -> tuple[list[dict[str, Any]], int]:
        query, number = self._joined()
        statuses = (filters.status,) if filters.status else VIEWS[filters.view]
        if filters.status and filters.status not in VIEWS[filters.view]:
            return [], 0
        query = query.where(ReturnModel.status.in_(statuses))
        if filters.record_type:
            query = query.where(ReturnModel.record_type == filters.record_type)
        if filters.number:
            query = query.where(number.ilike(f"%{filters.number}%"))
        if filters.assigned_to:
            query = query.where(ReturnModel.assigned_to == filters.assigned_to)
        if filters.only_assigned_to:
            query = query.where(ReturnModel.assigned_to == filters.only_assigned_to)
        if filters.company:
            query = query.where(CompanyModel.name.ilike(f"%{filters.company}%"))
        if filters.date_from:
            query = query.where(
                ReturnModel.created_at >= datetime.combine(filters.date_from, time.min).astimezone()
            )
        if filters.date_to:
            end = datetime.combine(filters.date_to + timedelta(days=1), time.min).astimezone()
            query = query.where(ReturnModel.created_at < end)
        query = query.order_by(ReturnModel.created_at.desc(), ReturnModel.id).limit(limit)
        rows = [dict(r) for r in (await self._session.execute(query.offset(offset))).mappings()]
        if rows:
            total = rows[0]["_total"]
        elif offset > 0:
            # The window count is lost on an empty page; recount so an out-of-range offset is honest.
            probe = await self._session.execute(query.offset(0).limit(1))
            first = probe.mappings().first()
            total = first["_total"] if first else 0
        else:
            total = 0
        for row in rows:
            row.pop("_total")
        return rows, total

    async def counts(self, *, only_assigned_to: UUID | None = None) -> dict[str, int]:
        """Unfiltered workload per view (a view is a fixed set of statuses)."""
        query = select(ReturnModel.status, func.count()).group_by(ReturnModel.status)
        if only_assigned_to:
            query = query.where(ReturnModel.assigned_to == only_assigned_to)
        by_status = {s: n for s, n in (await self._session.execute(query)).all()}
        return {view: sum(by_status.get(s, 0) for s in statuses) for view, statuses in VIEWS.items()}

    async def advisors(self) -> list[dict[str, Any]]:
        """Distinct responsible users of existing returns, for the supervisor filter."""
        name = user_display_name(ReturnModel.assigned_to)
        query = (
            select(ReturnModel.assigned_to.label("id"), name.label("nombre"))
            .where(ReturnModel.assigned_to.is_not(None))
            .distinct()
            .order_by(name)
        )
        return [dict(r) for r in (await self._session.execute(query)).mappings()]

    async def detail(self, return_id: UUID) -> dict[str, Any] | None:
        query, _ = self._joined()
        row = (
            (await self._session.execute(query.where(ReturnModel.id == return_id)))
            .mappings()
            .first()
        )
        if row is None:
            return None
        data = dict(row)
        data.pop("_total")
        return data

    async def pending_for(self, user_id: UUID) -> int:
        return (
            await self._session.execute(
                select(func.count())
                .select_from(ReturnModel)
                .where(
                    ReturnModel.assigned_to == user_id,
                    or_(ReturnModel.status == "PENDIENTE", ReturnModel.status == "EN_GESTION"),
                )
            )
        ).scalar_one()

    # ----------------------------------------------------------------- writes
    def add_return(self, **values: Any) -> ReturnModel:
        row = ReturnModel(**values)
        self._session.add(row)
        return row

    def add_document(self, **values: Any) -> ReturnDocumentModel:
        row = ReturnDocumentModel(**values)
        self._session.add(row)
        return row

    def add_version(self, **values: Any) -> ReturnVersionModel:
        row = ReturnVersionModel(**values)
        self._session.add(row)
        return row

    def event(self, return_id: UUID, action: str, user_id: UUID, detail: str | None = None) -> None:
        self._session.add(
            ReturnEventModel(return_id=return_id, action=action, user_id=user_id, detail=detail)
        )

    def notify(self, user_id: UUID, kind: str, title: str, message: str, route: str) -> None:
        self._session.add(
            NotificationModel(user_id=user_id, kind=kind, title=title, message=message, route=route)
        )

    async def flush(self) -> None:
        await self._session.flush()
