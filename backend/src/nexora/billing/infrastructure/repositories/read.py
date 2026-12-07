"""SQLAlchemy read adapter for the local billing schema."""

from typing import Any

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.application.ports import Catalog, ReadPage
from nexora.billing.infrastructure.persistence.models import (
    CompanyModel,
    CompanyTypeModel,
    DocumentTypeModel,
    PatientModel,
    SexModel,
    SourceStatusModel,
    SyncRunModel,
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
        self, catalog: Catalog, *, limit: int, offset: int, q: str | None
    ) -> ReadPage:
        match catalog:
            case Catalog.COMPANIES:
                query = _companies(q)
            case Catalog.PATIENTS:
                query = _patients(q)
            case _:
                query = _reference_catalog(catalog)
        return await self._page(query, limit=limit, offset=offset)

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage:
        run = SyncRunModel
        query = select(
            run.id.label("id"),
            run.query.label("consulta"),
            run.status.label("estado"),
            run.window_start.label("fecha_inicio_ventana"),
            run.window_end.label("fecha_fin_ventana"),
            run.started_at.label("iniciada_en"),
            run.finished_at.label("finalizada_en"),
            run.read_count.label("leidos"),
            run.inserted_count.label("insertados"),
            run.updated_count.label("actualizados"),
            run.unchanged_count.label("sin_cambios"),
            run.error_count.label("con_error"),
            run.error_message.label("mensaje_error"),
        ).order_by(run.started_at.desc(), run.id)
        return await self._page(query, limit=limit, offset=offset)
