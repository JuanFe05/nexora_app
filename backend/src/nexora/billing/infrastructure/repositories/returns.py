"""Persistence of documentary returns (PostgreSQL only; never touches the NAS or the sync)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import and_, delete, func, or_, select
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
    ReturnReasonLinkModel,
    ReturnReasonModel,
    ReturnVersionModel,
    TransactionModel,
)
from nexora.billing.infrastructure.repositories.supports import Kind, user_display_name

ACTIVE = ("PENDIENTE", "EN_GESTION", "REENVIADA")
FINISHED = ("ACEPTADA", "REEMPLAZADA", "CANCELADA")
#: Views of the list: who looks at it and which statuses it shows.
VIEWS = {
    "creadas": ACTIVE,
    "mias": ("PENDIENTE", "EN_GESTION"),
    "gestionadas": ("REENVIADA", *FINISHED),
}


@dataclass(frozen=True)
class ReturnFilters:
    view: str
    created_by: UUID | None = None
    record_type: str | None = None
    number: str | None = None
    status: str | None = None
    assigned_to: UUID | None = None
    only_assigned_to: UUID | frozenset[UUID] | None = None
    company: str | None = None
    date_from: date | None = None
    date_to: date | None = None


class ReturnRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ reads
    async def assignable_advisors(
        self, user_id: UUID | None = None, *, advisor_roles: bool = False
    ) -> list[dict[str, Any]]:
        """Use IAM's effective-access resolver, including direct grants and revocations."""
        from nexora.identity_access.infrastructure.persistence.models import UserModel
        from nexora.identity_access.infrastructure.persistence.repositories import (
            SqlAlchemyAccessRepository,
        )

        user = aliased(UserModel)
        name = user_display_name(user.id)
        query = select(user.id, name.label("nombre")).where(user.status == "activo")
        if user_id is not None:
            query = query.where(user.id == user_id)
        if advisor_roles:  # reassignment targets; the approval of the sender does not filter
            from nexora.identity_access.infrastructure.persistence.models import (
                RoleAssignmentModel,
                RoleModel,
            )

            query = query.where(user.id.in_(
                select(RoleAssignmentModel.user_id)
                .join(RoleModel, RoleModel.id == RoleAssignmentModel.role_id)
                .where(RoleModel.code.in_(("AUX_ASESORES", "COOR_ASESORES")))
            ))
        rows = (await self._session.execute(query.order_by(name, user.id))).all()
        access = SqlAlchemyAccessRepository(self._session)
        result = []
        for row in rows:
            _, permissions = await access.effective_access(row.id)
            if "facturacion.devoluciones.corregir" in permissions:
                result.append({"id": row.id, "nombre": row.nombre})
                if len(result) == 200:
                    break
        return result

    async def advisor_team(self, coordinator_id: UUID) -> frozenset[UUID]:
        """The coordinator plus every user holding the AUX_ASESORES role."""
        from nexora.identity_access.infrastructure.persistence.models import (
            RoleAssignmentModel,
            RoleModel,
        )

        members = await self._session.execute(
            select(RoleAssignmentModel.user_id)
            .join(RoleModel, RoleModel.id == RoleAssignmentModel.role_id)
            .where(RoleModel.code == "AUX_ASESORES")
        )
        return frozenset({coordinator_id, *members.scalars()})

    @staticmethod
    def _assigned_within(scope: UUID | frozenset[UUID]):
        return ReturnModel.assigned_to.in_(scope if isinstance(scope, frozenset) else [scope])

    async def preauditors(self) -> list[UUID]:
        from nexora.identity_access.infrastructure.persistence.models import UserModel
        from nexora.identity_access.infrastructure.persistence.repositories import (
            SqlAlchemyAccessRepository,
        )

        access = SqlAlchemyAccessRepository(self._session)
        users = ((await self._session.execute(select(UserModel.id).where(
            UserModel.status == "activo"))).scalars())
        result = []
        for user_id in users:
            _, permissions = await access.effective_access(user_id)
            if "facturacion.devoluciones.preauditar" in permissions:
                result.append(user_id)
        return result

    @staticmethod
    def _view(view):
        pending = ReturnModel.review_status == "PENDIENTE_REVISION"
        approved = ReturnModel.review_status == "APROBADA"
        if view == "creadas":
            return or_(pending, and_(approved, ReturnModel.status.in_(ACTIVE)))
        return and_(approved, ReturnModel.status.in_(VIEWS[view]))

    @classmethod
    def view_predicate(cls, filters: ReturnFilters):
        # Only the creator-scoped personal view spans all lifecycle/review states.
        # An assigned advisor's creator filter must not replace the view predicate.
        # An auxiliar's personal inbox is what they created plus what was assigned to them to
        # manage (approved and still open), so a responsible auxiliar never has to look in the
        # shared "creadas" view.
        predicate = (or_(ReturnModel.created_by == filters.created_by,
                         and_(ReturnModel.assigned_to == filters.created_by,
                              cls._view("mias")))
                     if (filters.view == "mias" and filters.created_by is not None
                         and filters.only_assigned_to is None)
                     else cls._view(filters.view))
        if filters.view == "gestionadas" and filters.only_assigned_to is None:
            predicate = or_(predicate, ReturnModel.review_status == "CANCELADA")
        if filters.only_assigned_to is not None:
            predicate = and_(predicate, cls._assigned_within(filters.only_assigned_to))
        return predicate

    async def user_name(self, user_id: UUID) -> str:
        return (await self._session.execute(select(user_display_name(user_id)))).scalar_one()

    async def replace_reasons(self, return_id: UUID, reason_ids) -> None:
        await self._session.execute(
            delete(ReturnReasonLinkModel).where(ReturnReasonLinkModel.return_id == return_id)
        )
        for reason_id in reason_ids:
            self.add_reason_link(return_id, reason_id)
        await self.flush()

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

    def add_reason_link(self, return_id: UUID, reason_id: UUID) -> ReturnReasonLinkModel:
        row = ReturnReasonLinkModel(return_id=return_id, reason_id=reason_id)
        self._session.add(row)
        return row

    async def reasons_of(self, return_id: UUID) -> list[tuple[UUID, str, str | None]]:
        rows = await self._session.execute(
            select(ReturnReasonModel.id, ReturnReasonModel.name, ReturnReasonLinkModel.description)
            .join(ReturnReasonLinkModel, ReturnReasonLinkModel.reason_id == ReturnReasonModel.id)
            .where(ReturnReasonLinkModel.return_id == return_id)
            .order_by(ReturnReasonModel.name)
        )
        return [(r[0], r[1], r[2]) for r in rows]

    async def document_by_type(
        self, return_id: UUID, support_type: str, sequence: int = 1
    ) -> ReturnDocumentModel | None:
        return (
            await self._session.execute(
                select(ReturnDocumentModel)
                .where(
                    ReturnDocumentModel.return_id == return_id,
                    ReturnDocumentModel.support_type == support_type,
                    ReturnDocumentModel.sequence == sequence,
                )
                .order_by(ReturnDocumentModel.created_at, ReturnDocumentModel.id)
                .limit(1)
                .with_for_update()
            )
        ).scalar_one_or_none()

    async def versions_at(self, relative_path: str) -> list[ReturnVersionModel]:
        """Every stored version that points at this file path (used when a file is moved)."""
        return list(
            (
                await self._session.execute(
                    select(ReturnVersionModel).where(
                        ReturnVersionModel.relative_path == relative_path
                    )
                )
            )
            .scalars()
            .all()
        )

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
                ReturnModel.review_status.label("estado_revision"),
                ReturnModel.created_by.label("id_creador"),
                ReturnModel.created_by.label("creada_por_id"),
                (select(func.count()).select_from(ReturnReasonLinkModel)
                 .where(ReturnReasonLinkModel.return_id == ReturnModel.id)
                 .correlate(ReturnModel).scalar_subquery()).label("cantidad_motivos"),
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
            # Outer joins: a return whose source record or party cannot be resolved must still be
            # listed, otherwise its tab counter and its table disagree.
            .outerjoin(CompanyModel, CompanyModel.id == company_id)
            .outerjoin(PatientModel, PatientModel.id == patient_id)
        )
        return query, number

    async def list(
        self, filters: ReturnFilters, *, limit: int, offset: int
    ) -> tuple[list[dict[str, Any]], int]:
        query, number = self._joined()
        query = query.where(self.view_predicate(filters))
        if filters.status:
            query = query.where(ReturnModel.status == filters.status)
        personal = filters.view == "mias" and filters.only_assigned_to is None
        if filters.created_by and not personal:  # the personal view applies it in its predicate
            query = query.where(ReturnModel.created_by == filters.created_by)
        if filters.record_type:
            query = query.where(ReturnModel.record_type == filters.record_type)
        if filters.number:
            query = query.where(number.ilike(f"%{filters.number}%"))
        if filters.assigned_to:
            query = query.where(ReturnModel.assigned_to == filters.assigned_to)
        if filters.only_assigned_to:
            query = query.where(self._assigned_within(filters.only_assigned_to))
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
            # Recount empty pages to preserve totals for out-of-range offsets.
            probe = await self._session.execute(query.offset(0).limit(1))
            first = probe.mappings().first()
            total = first["_total"] if first else 0
        else:
            total = 0
        for row in rows:
            row.pop("_total")
        return rows, total

    async def counts(self, filters: list[ReturnFilters]) -> dict[str, int]:
        result = {}
        for scope in filters:
            # Same base set as list(): counter and table can never use different row sources.
            base, _ = self._joined()
            rows = base.where(self.view_predicate(scope)).subquery()
            query = select(func.count()).select_from(rows)
            result[scope.view] = (await self._session.execute(query)).scalar_one()
        return result

    async def advisors(self, scope: frozenset[UUID] | None = None) -> list[dict[str, Any]]:
        """Distinct responsible users of existing returns, for the supervisor filter."""
        name = user_display_name(ReturnModel.assigned_to)
        query = (
            select(ReturnModel.assigned_to.label("id"), name.label("nombre"))
            .where(ReturnModel.assigned_to.is_not(None))
            .distinct()
            .order_by(name)
        )
        if scope is not None:
            query = query.where(self._assigned_within(scope))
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
                    ReturnModel.review_status == "APROBADA",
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

    async def realtime(self, row, tipo, users, *, auxiliary=True, notification_id=None):
        from nexora.billing.infrastructure.realtime.outbox import append, payload

        head = await self.detail(row.id)
        data = payload(tipo, id_devolucion=str(row.id), ciclo=row.cycle,
                       tipo_registro=row.record_type, numero=str(head["numero"]),
                       estado=row.status,
                       id_notificacion=str(notification_id) if notification_id else None)
        if tipo.startswith("return."):
            data["id_registro"] = str(row.record_id)
        for user in set(users):
            await append(self._session, tipo, data, user_id=user)
        if auxiliary:
            await append(self._session, tipo, data, scope="AUXILIAR")
        # Resource invalidation is independent of return recipients. Approval's
        # created + assigned pair and a new cycle's created + closed pair dedupe.
        cause = None
        if tipo == "return.created":
            cause = (
                "return.approved" if row.review_status == "APROBADA"
                else "return.new_cycle" if row.cycle > 1 else "return.created"
            )
        elif tipo in {"return.resent", "return.accepted", "return.replaced"}:
            cause = tipo
        elif tipo == "return.updated" and row.review_status == "CANCELADA":
            cause = "return.cancelled"
        if cause:
            from nexora.billing.infrastructure.realtime.publisher import radicador_changed

            await radicador_changed(self._session, row.record_type, row.record_id, cause)

    async def invalidate_returns(self, user_id: UUID) -> None:
        """Tell one user that returns changed, carrying no return data (id, number or state).

        Used for a former assignee who must refresh their lists but may no longer see the return.
        """
        from nexora.billing.infrastructure.realtime.outbox import append, payload

        await append(self._session, "return.updated", payload("return.updated"), user_id=user_id)

    async def notify(self, user_id: UUID, kind: str, title: str, message: str, route: str) -> None:
        return_id = UUID(route.rsplit("=", 1)[-1])
        ret = await self.get(return_id)
        head = await self.detail(return_id)
        data = {key: head[key] for key in (
            "tipo_registro", "numero", "paciente", "empresa", "creada_por", "ciclo"
        )}
        data["id_devolucion"] = str(return_id)
        notice = NotificationModel(user_id=user_id, kind=kind, title=title,
                                   message=message, route=route, data=data)
        self._session.add(notice)
        await self.flush()
        await self.realtime(ret, "notification.created", [user_id],
                            auxiliary=False, notification_id=notice.id)

    async def flush(self) -> None:
        await self._session.flush()
