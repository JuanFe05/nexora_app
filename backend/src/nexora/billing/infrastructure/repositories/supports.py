"""Records, support metadata and send history (PostgreSQL only; never touches the NAS)."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Column, MetaData, String, Table, func, select
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.domain.management_status import ManagementStatus
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    AdmissionSupportModel,
    CompanyModel,
    DocumentTypeModel,
    ManagementStatusModel,
    PatientModel,
    SourceStatusModel,
    SupportHistoryModel,
    TransactionModel,
    TransactionSupportModel,
)

#: Read-only view of the IAM user (another context): only the id and the display name parts.
_IAM_USER = Table(
    "usuario",
    MetaData(),
    Column("id", PG_UUID(as_uuid=True)),
    Column("primer_nombre", String),
    Column("primer_apellido", String),
    schema="iam",
)


def user_display_name(user_id: Any):
    return (
        select(func.concat_ws(" ", _IAM_USER.c.primer_nombre, _IAM_USER.c.primer_apellido))
        .where(_IAM_USER.c.id == user_id)
        .scalar_subquery()
    )


@dataclass(frozen=True)
class Kind:
    slug: str
    record_type: str
    folder: str
    model: Any
    support_model: Any
    number_column: str
    date_column: str
    fk_column: str


ADMISSION = Kind(
    "admision",
    "ADMISION",
    "Admisiones",
    AdmissionModel,
    AdmissionSupportModel,
    "admission_number",
    "admission_date",
    "admission_id",
)
TRANSACTION = Kind(
    "transaccion",
    "TRANSACCION",
    "Transacciones",
    TransactionModel,
    TransactionSupportModel,
    "transaction_number",
    "transaction_date",
    "transaction_id",
)
KINDS = {kind.slug: kind for kind in (ADMISSION, TRANSACTION)}


class SupportRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_record(
        self,
        kind: Kind,
        *,
        number: str | None = None,
        record_id: UUID | None = None,
        lock: bool = False,
    ) -> Mapping[str, object] | None:
        model = kind.model
        patient_name = func.concat_ws(
            " ",
            PatientModel.first_name,
            PatientModel.middle_name,
            PatientModel.first_surname,
            PatientModel.second_surname,
        )
        sender = user_display_name(model.sent_by_user_id)
        query = (
            select(
                model.id.label("id"),
                getattr(model, kind.number_column).label("numero"),
                getattr(model, kind.date_column).label("fecha"),
                model.invoice_number.label("numero_factura"),
                CompanyModel.name.label("empresa"),
                DocumentTypeModel.code.label("tipo_documento"),
                PatientModel.document_number.label("numero_documento"),
                patient_name.label("paciente"),
                SourceStatusModel.name.label("estado_origen"),
                ManagementStatusModel.name.label("estado_gestion"),
                ManagementStatusModel.code.label("estado_gestion_codigo"),
                model.supports_delivered_at.label("fecha_entrega_soportes"),
                sender.label("usuario_envia"),
            )
            .select_from(model)
            .join(CompanyModel, model.company_id == CompanyModel.id)
            .join(PatientModel, model.patient_id == PatientModel.id)
            .join(DocumentTypeModel, PatientModel.document_type_id == DocumentTypeModel.id)
            .join(ManagementStatusModel, model.management_status_id == ManagementStatusModel.id)
            .outerjoin(SourceStatusModel, model.source_status_id == SourceStatusModel.id)
        )
        if number is not None:
            query = query.where(getattr(model, kind.number_column) == number)
        if record_id is not None:
            query = query.where(model.id == record_id)
        if lock:
            query = query.with_for_update(of=model)
        row = (await self._session.execute(query)).mappings().first()
        return dict(row) if row else None

    async def list_supports(self, kind: Kind, record_id: UUID) -> list[Mapping[str, object]]:
        support = kind.support_model
        sender = user_display_name(support.sent_by_user_id)
        query = (
            select(
                support.id.label("id"),
                support.support_type.label("tipo_soporte"),
                support.sequence.label("consecutivo"),
                support.file_name.label("nombre_archivo"),
                support.size_bytes.label("tamano_bytes"),
                support.sent_at.label("fecha_envio"),
                sender.label("usuario_envia"),
            )
            .where(getattr(support, kind.fk_column) == record_id)
            .order_by(support.support_type, support.sequence)
        )
        return [dict(row) for row in (await self._session.execute(query)).mappings()]

    async def get_support(self, kind: Kind, record_id: UUID, support_id: UUID):
        support = kind.support_model
        return (
            await self._session.execute(
                select(support).where(
                    support.id == support_id, getattr(support, kind.fk_column) == record_id
                )
            )
        ).scalar_one_or_none()

    async def existing(self, kind: Kind, record_id: UUID, support_type: str) -> list[Any]:
        support = kind.support_model
        return list(
            (
                await self._session.execute(
                    select(support)
                    .where(
                        getattr(support, kind.fk_column) == record_id,
                        support.support_type == support_type,
                    )
                    .order_by(support.sequence)
                )
            ).scalars()
        )

    def add_support(self, kind: Kind, **values: Any) -> Any:
        row = kind.support_model(**values)
        self._session.add(row)
        return row

    async def flush(self) -> None:
        """Materialize database-generated support identifiers before returning them."""
        await self._session.flush()

    async def notify_changed(self, kind: Kind, record_id: UUID, cause: str) -> None:
        """Invalidate this record in every Radicador/support session once the commit lands."""
        from nexora.billing.infrastructure.realtime.publisher import radicador_changed

        await radicador_changed(self._session, kind.record_type, record_id, cause)

    async def delete_support(self, row: Any) -> None:
        await self._session.delete(row)

    def log(
        self,
        kind: Kind,
        record_id: UUID,
        action: str,
        support_type: str,
        file_name: str,
        size: int | None,
        user_id: UUID,
    ) -> None:
        self._session.add(
            SupportHistoryModel(
                record_type=kind.record_type,
                record_id=record_id,
                action=action,
                support_type=support_type,
                file_name=file_name,
                size_bytes=size,
                user_id=user_id,
            )
        )

    async def mark_delivered(self, kind: Kind, record_id: UUID, user_id: UUID, now: datetime):
        model = kind.model
        delivered = (
            await self._session.execute(
                select(ManagementStatusModel.id).where(
                    ManagementStatusModel.code == ManagementStatus.DELIVERED.value
                )
            )
        ).scalar_one()
        row = (await self._session.execute(select(model).where(model.id == record_id))).scalar_one()
        row.management_status_id = delivered
        row.supports_delivered_at = now
        row.sent_by_user_id = user_id
        from nexora.billing.infrastructure.realtime import outbox

        await outbox.append(
            self._session, "support.delivered",
            {"tipo_registro": kind.record_type, "id_registro": str(record_id)},
            scope="CATALOGOS",
        )
