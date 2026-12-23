"""SQLAlchemy read adapter for the local billing schema."""

from collections.abc import Mapping
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from psycopg.errors import UniqueViolation
from sqlalchemy import Select, func, insert, or_, select, true
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.application.ports import ActiveSyncRunError, Catalog, ReadPage, WorkerHeartbeat
from nexora.billing.domain.reconciliation import Checkpoint
from nexora.billing.domain.sync import SyncRunType, SyncScope, SyncStatus
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    CompanyModel,
    CompanyTypeModel,
    DocumentTypeModel,
    ManagementStatusModel,
    PatientModel,
    SexModel,
    SourceStatusModel,
    SyncRunDetailModel,
    SyncRunModel,
    SyncWorkerStateModel,
    TransactionModel,
)
from nexora.billing.infrastructure.repositories.management_display import display_code, latest_return
from nexora.billing.infrastructure.repositories.own_catalog import own_catalog_model
from nexora.billing.infrastructure.repositories.supports import user_display_name
from nexora.billing.infrastructure.sync.checkpoint_repository import checkpoints

BOGOTA = ZoneInfo("America/Bogota")


def _result_columns(model: type[SyncRunModel] | type[SyncRunDetailModel]) -> tuple[Any, ...]:
    return (
        model.status.label("estado"),
        model.started_at.label("iniciada_en"),
        model.finished_at.label("finalizada_en"),
        model.read_count.label("leidos"),
        model.inserted_count.label("insertados"),
        model.updated_count.label("actualizados"),
        model.unchanged_count.label("sin_cambios"),
        model.deleted_count.label("eliminados"),
        model.error_count.label("con_error"),
        model.error_message.label("mensaje_error"),
    )


def _run_columns() -> tuple[Any, ...]:
    run = SyncRunModel
    return (
        run.id.label("id"),
        run.mode.label("modo"),
        run.strategy.label("estrategia_deteccion"),
        run.query.label("consulta"),
        run.run_type.label("tipo_ejecucion"),
        run.window_start.label("fecha_inicio_ventana"),
        run.window_end.label("fecha_fin_ventana"),
        run.requested_at.label("solicitada_en"),
        *_result_columns(run),
    )


def _companies(q: str | None) -> Select[Any]:
    company = CompanyModel
    query = (
        select(
            company.id.label("id"),
            company.source_id.label("id_origen"),
            company.tax_id.label("nit_empresa"),
            company.name.label("nombre_empresa"),
            CompanyTypeModel.description.label("tipo_empresa"),
            company.synced_at.label("fecha_sincronizacion"),
        )
        .select_from(company)
        .outerjoin(CompanyTypeModel, company.company_type_id == CompanyTypeModel.id)
        .order_by(company.name, company.id)
    )
    if q:
        query = query.where(
            or_(
                company.name.icontains(q, autoescape=True),
                company.tax_id.icontains(q, autoescape=True),
            )
        )
    return query


def _patients(q: str | None) -> Select[Any]:
    patient = PatientModel
    query = (
        select(
            patient.id.label("id"),
            patient.source_id.label("id_origen"),
            DocumentTypeModel.code.label("tipo_documento"),
            patient.document_number.label("numero_documento"),
            patient.first_name.label("primer_nombre"),
            patient.middle_name.label("segundo_nombre"),
            patient.first_surname.label("primer_apellido"),
            patient.second_surname.label("segundo_apellido"),
            patient.birth_date.label("fecha_nacimiento"),
            SexModel.code.label("sexo"),
            patient.phone.label("telefono"),
            patient.synced_at.label("fecha_sincronizacion"),
        )
        .select_from(patient)
        .join(DocumentTypeModel, patient.document_type_id == DocumentTypeModel.id)
        .outerjoin(SexModel, patient.sex_id == SexModel.id)
        .order_by(patient.first_surname, patient.first_name, patient.document_number, patient.id)
    )
    if q:
        query = query.where(
            or_(
                *(
                    field.icontains(q, autoescape=True)
                    for field in (
                        patient.document_number,
                        patient.first_name,
                        patient.middle_name,
                        patient.first_surname,
                        patient.second_surname,
                    )
                )
            )
        )
    return query


def _operational(model: type[AdmissionModel] | type[TransactionModel], q: str | None, *columns):
    """Shared joins/search for admissions and transactions (newest first, PK tie-break)."""
    patient_name = func.concat_ws(
        " ",
        PatientModel.first_name,
        PatientModel.middle_name,
        PatientModel.first_surname,
        PatientModel.second_surname,
    )
    returns = latest_return(model)
    displayed = display_code(ManagementStatusModel.code, model.invoice_number,
                             SourceStatusModel.name, returns.c.status,
                             model is TransactionModel)
    query = (
        select(
            model.id.label("id"),
            model.source_id.label("id_origen"),
            *columns,
            CompanyModel.name.label("empresa"),
            DocumentTypeModel.code.label("tipo_documento"),
            PatientModel.document_number.label("numero_documento"),
            patient_name.label("paciente"),
            SourceStatusModel.name.label("estado_origen"),
            ManagementStatusModel.name.label("estado_gestion"),
            displayed.label("estado_gestion_codigo"),
            model.total_value.label("valor_total"),
            model.supports_delivered_at.label("fecha_entrega_soportes"),
            user_display_name(model.sent_by_user_id).label("usuario_envio_soportes"),
            model.synced_at.label("fecha_sincronizacion"),
        )
        .select_from(model)
        .outerjoin(returns, true())
        .join(CompanyModel, model.company_id == CompanyModel.id)
        .join(PatientModel, model.patient_id == PatientModel.id)
        .join(DocumentTypeModel, PatientModel.document_type_id == DocumentTypeModel.id)
        .join(ManagementStatusModel, model.management_status_id == ManagementStatusModel.id)
        .outerjoin(SourceStatusModel, model.source_status_id == SourceStatusModel.id)
    )
    if q:
        query = query.where(
            or_(
                *(
                    field.icontains(q, autoescape=True)
                    for field in (
                        model.invoice_number,
                        CompanyModel.name,
                        PatientModel.document_number,
                        PatientModel.first_name,
                        PatientModel.middle_name,
                        PatientModel.first_surname,
                        PatientModel.second_surname,
                    )
                ),
                _number_filter(model, q),
            )
        )
    return query


def _number_filter(model, q: str):
    column = model.admission_number if model is AdmissionModel else model.transaction_number
    return column.icontains(q, autoescape=True)


def _within(query: Select[Any], column: Any, date_from: date | None, date_to: date | None):
    """Inclusive range of Bogotá calendar days over a timestamptz column (index friendly)."""
    if date_from is not None:
        query = query.where(column >= datetime.combine(date_from, time.min, BOGOTA))
    if date_to is not None:
        query = query.where(
            column < datetime.combine(date_to + timedelta(days=1), time.min, BOGOTA)
        )
    return query


def _states(query: Select[Any], model, source_status_ids: Any, management_status_ids: Any):
    """Source ids and DISPLAYED management codes resolved from catalog ids (OR within each list)."""
    if source_status_ids:
        query = query.where(model.source_status_id.in_(list(source_status_ids)))
    if management_status_ids:
        selected_codes = (select(ManagementStatusModel.code)
                          .where(ManagementStatusModel.id.in_(list(management_status_ids)))
                          .correlate(None).scalar_subquery())
        query = query.where(query.selected_columns.estado_gestion_codigo.in_(selected_codes))
    return query


def _admissions(
    q: str | None,
    date_from: date | None,
    date_to: date | None,
    source_status_ids: Any = None,
    management_status_ids: Any = None,
    numero: str | None = None,
) -> Select[Any]:
    model = AdmissionModel
    query = _operational(
        model,
        q,
        model.admission_number.label("numero_admision"),
        model.admission_date.label("fecha_admision"),
        model.invoice_number.label("numero_factura"),
    )
    query = _states(query, model, source_status_ids, management_status_ids)
    if numero:
        query = query.where(model.admission_number.icontains(numero, autoescape=True))
    return _within(query, model.admission_date, date_from, date_to).order_by(
        model.admission_date.desc(), model.id
    )


def _transactions(
    q: str | None,
    date_from: date | None,
    date_to: date | None,
    source_status_ids: Any = None,
    management_status_ids: Any = None,
    numero: str | None = None,
) -> Select[Any]:
    model = TransactionModel
    query = _operational(
        model,
        q,
        model.transaction_number.label("numero_transaccion"),
        model.transaction_date.label("fecha_transaccion"),
        model.invoice_number.label("numero_factura"),
        model.patient_paid_value.label("valor_liquidado_paciente"),
        model.entity_charge_value.label("valor_cargo_entidad"),
    )
    query = _states(query, model, source_status_ids, management_status_ids)
    if numero:
        query = query.where(model.transaction_number.icontains(numero, autoescape=True))
    return _within(query, model.transaction_date, date_from, date_to).order_by(
        model.transaction_date.desc(), model.id
    )


def _own_catalog(catalog: Catalog) -> Select[Any]:
    model = own_catalog_model(catalog)
    return select(
        model.id.label("id"),
        model.code.label("codigo"),
        model.name.label("nombre"),
        model.description.label("descripcion"),
        model.active.label("activo"),
        model.updated_at.label("fecha_actualizacion"),
    ).order_by(model.name, model.id)


def _reference_catalog(catalog: Catalog) -> Select[Any]:
    match catalog:
        case Catalog.COMPANY_TYPES:
            model = CompanyTypeModel
            label = model.description
            columns = [label.label("descripcion")]
        case Catalog.DOCUMENT_TYPES | Catalog.SEXES:
            model = DocumentTypeModel if catalog == Catalog.DOCUMENT_TYPES else SexModel
            label = model.description
            columns = [model.code.label("codigo"), label.label("descripcion")]
        case Catalog.SOURCE_STATUSES:
            model = SourceStatusModel
            label = model.name
            columns = [model.code.label("codigo"), label.label("nombre")]
        case _:
            raise ValueError(f"Not a reference catalog: {catalog}")
    return select(
        model.id.label("id"),
        model.source_id.label("id_origen"),
        model.synced_at.label("fecha_sincronizacion"),
        *columns,
    ).order_by(label, model.id)


class SqlAlchemyBillingReadRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _page(self, query: Select[Any], *, limit: int, offset: int) -> ReadPage:
        count_query = select(func.count()).select_from(query.order_by(None).subquery())
        total = (await self._session.execute(count_query)).scalar_one()
        result = await self._session.execute(query.limit(limit).offset(offset))
        return ReadPage([dict(row) for row in result.mappings()], total, limit, offset)

    async def list_catalog(
        self,
        catalog: Catalog,
        *,
        limit: int,
        offset: int,
        q: str | None,
        date_from: date | None = None,
        date_to: date | None = None,
        source_status_ids: Any = None,
        management_status_ids: Any = None,
        numero: str | None = None,
    ) -> ReadPage:
        match catalog:
            case Catalog.ADMISSIONS:
                query = _admissions(
                    q, date_from, date_to, source_status_ids, management_status_ids, numero
                )
            case Catalog.TRANSACTIONS:
                query = _transactions(
                    q, date_from, date_to, source_status_ids, management_status_ids, numero
                )
            case Catalog.COMPANIES:
                query = _companies(q)
            case Catalog.PATIENTS:
                query = _patients(q)
            case Catalog.MANAGEMENT_STATUSES | Catalog.RETURN_STATUSES | Catalog.RETURN_REASONS:
                query = _own_catalog(catalog)
            case _:
                query = _reference_catalog(catalog)
        return await self._page(query, limit=limit, offset=offset)

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage:
        run = SyncRunModel
        query = select(*_run_columns()).order_by(run.requested_at.desc(), run.id)
        return await self._page(query, limit=limit, offset=offset)

    async def get_sync_run(self, run_id: UUID) -> Mapping[str, object] | None:
        result = await self._session.execute(
            select(*_run_columns()).where(SyncRunModel.id == run_id)
        )
        row = result.mappings().one_or_none()
        if row is None:
            return None
        detail = SyncRunDetailModel
        result = await self._session.execute(
            select(
                detail.entity.label("entidad"),
                detail.order.label("orden"),
                *_result_columns(detail),
            )
            .where(detail.run_id == run_id)
            .order_by(detail.order)
        )
        return {**row, "detalle": [dict(item) for item in result.mappings()]}

    async def get_reconciliation_state(
        self,
    ) -> tuple[dict[str, Checkpoint], Mapping[str, object] | None]:
        saved = await checkpoints(self._session)
        run = SyncRunModel
        result = await self._session.execute(
            select(
                *_run_columns(), run.change_tracking_available.label("cambio_tracking_disponible")
            )
            .where(run.status == SyncStatus.SUCCESS)
            .order_by(run.started_at.desc(), run.id.desc())
            .limit(1)
        )
        latest = result.mappings().first()
        return saved, dict(latest) if latest is not None else None

    async def get_worker_heartbeat(self) -> WorkerHeartbeat | None:
        worker = SyncWorkerStateModel
        result = await self._session.execute(
            select(worker.last_heartbeat_at, worker.automatic_enabled).where(worker.id == 1)
        )
        row = result.mappings().one_or_none()
        if row is None:
            return None
        return WorkerHeartbeat(row["last_heartbeat_at"], row["automatic_enabled"])


class SqlAlchemySyncRequestRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def enqueue_manual_run(
        self, scope: SyncScope, window_start: date, window_end: date, requested_by: UUID
    ) -> Mapping[str, object]:
        try:
            result = await self._session.execute(
                insert(SyncRunModel)
                .values(
                    query=scope,
                    status=SyncStatus.PENDING,
                    run_type=SyncRunType.MANUAL,
                    window_start=window_start,
                    window_end=window_end,
                    requested_by_user_id=requested_by,
                )
                .returning(*_run_columns())
            )
            row = dict(result.mappings().one())
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            if (
                isinstance(exc.orig, UniqueViolation)
                and exc.orig.diag.constraint_name == "uq_ejecuciones_sincronizacion_activa"
            ):
                raise ActiveSyncRunError from None
            raise
        return row
