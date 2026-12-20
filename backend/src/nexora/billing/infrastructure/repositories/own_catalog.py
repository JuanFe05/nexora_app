"""Write adapter for the NEXORA-owned billing catalogs (return statuses and reasons)."""

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from psycopg.errors import ForeignKeyViolation, UniqueViolation
from sqlalchemy import delete, insert, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.application.ports import (
    Catalog,
    CatalogItemInUseError,
    CatalogItemNotFoundError,
    DuplicateCatalogItemError,
    OwnCatalogData,
)
from nexora.billing.domain.management_status import PENDING_STATUS_ID
from nexora.billing.infrastructure.persistence.models import (
    ManagementStatusModel,
    ReturnReasonModel,
    ReturnStatusModel,
)
from nexora.billing.infrastructure.realtime.publisher import catalog_changed


def own_catalog_model(
    catalog: Catalog,
) -> type[ManagementStatusModel] | type[ReturnStatusModel] | type[ReturnReasonModel]:
    match catalog:
        case Catalog.MANAGEMENT_STATUSES:
            return ManagementStatusModel
        case Catalog.RETURN_STATUSES:
            return ReturnStatusModel
        case _:
            return ReturnReasonModel


_model = own_catalog_model


def _columns(model: Any):
    return (
        model.id.label("id"),
        model.code.label("codigo"),
        model.name.label("nombre"),
        model.description.label("descripcion"),
        model.active.label("activo"),
        model.updated_at.label("fecha_actualizacion"),
    )


def _values(data: OwnCatalogData) -> dict[str, Any]:
    return {
        "code": data.code,
        "name": data.name,
        "description": data.description,
        "active": data.active,
    }


class SqlAlchemyOwnCatalogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, catalog: Catalog, data: OwnCatalogData) -> Mapping[str, object]:
        model = _model(catalog)
        try:
            result = await self._session.execute(
                insert(model).values(**_values(data)).returning(*_columns(model))
            )
            row = dict(result.mappings().one())
            await catalog_changed(self._session, catalog, "created")
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            if isinstance(exc.orig, UniqueViolation):
                raise DuplicateCatalogItemError from None
            raise
        return row

    async def update(
        self, catalog: Catalog, item_id: UUID, data: OwnCatalogData
    ) -> Mapping[str, object]:
        model = _model(catalog)
        try:
            result = await self._session.execute(
                update(model)
                .where(model.id == item_id)
                .values(**_values(data))
                .returning(*_columns(model))
            )
            row = result.mappings().one_or_none()
            if row is None:
                await self._session.rollback()
                raise CatalogItemNotFoundError
            row = dict(row)
            await catalog_changed(self._session, catalog, "updated")
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            if isinstance(exc.orig, UniqueViolation):
                raise DuplicateCatalogItemError from None
            raise
        return row

    async def delete(self, catalog: Catalog, item_id: UUID) -> None:
        model = _model(catalog)
        if catalog == Catalog.MANAGEMENT_STATUSES and item_id == PENDING_STATUS_ID:
            # PENDIENTE is the DEFAULT of the operational tables: it must always exist.
            raise CatalogItemInUseError
        try:
            result = await self._session.execute(
                delete(model).where(model.id == item_id).returning(model.id)
            )
            if result.first() is None:
                await self._session.rollback()
                raise CatalogItemNotFoundError
            await catalog_changed(self._session, catalog, "deleted")
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            if isinstance(exc.orig, ForeignKeyViolation):
                raise CatalogItemInUseError from None
            raise
