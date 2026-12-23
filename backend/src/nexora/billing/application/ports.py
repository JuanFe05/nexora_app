"""Repository contracts for billing catalogs and synchronization."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum
from typing import Protocol
from uuid import UUID

from nexora.billing.domain.reconciliation import Checkpoint
from nexora.billing.domain.sync import SyncScope


class Catalog(StrEnum):
    ADMISSIONS = "admisiones"
    TRANSACTIONS = "transacciones"
    COMPANIES = "empresas"
    PATIENTS = "pacientes"
    COMPANY_TYPES = "tipos-empresas"
    DOCUMENT_TYPES = "tipos-documentos"
    SEXES = "sexos"
    SOURCE_STATUSES = "estados-origen"
    MANAGEMENT_STATUSES = "estados-gestion"
    RETURN_STATUSES = "estados-devoluciones"
    RETURN_REASONS = "motivos-devoluciones"


#: Catalogos propios de NEXORA: se administran desde la aplicacion (nunca se sincronizan).
OWN_CATALOGS = frozenset(
    {Catalog.MANAGEMENT_STATUSES, Catalog.RETURN_STATUSES, Catalog.RETURN_REASONS}
)
#: Longitud maxima de `nombre` segun la columna de cada catalogo propio.
OWN_CATALOG_NAME_LIMITS = {
    Catalog.MANAGEMENT_STATUSES: 50,
    Catalog.RETURN_STATUSES: 100,
    Catalog.RETURN_REASONS: 200,
}
#: Longitud maxima de `codigo` segun la columna de cada catalogo propio.
OWN_CATALOG_CODE_LIMITS = {
    Catalog.MANAGEMENT_STATUSES: 20,
    Catalog.RETURN_STATUSES: 30,
    Catalog.RETURN_REASONS: 30,
}


class DuplicateCatalogItemError(Exception):
    """The code or name already exists in the catalog."""


class CatalogItemInUseError(Exception):
    """The item is referenced by other records and cannot be deleted."""


class CatalogItemNotFoundError(Exception):
    pass


@dataclass(frozen=True)
class OwnCatalogData:
    code: str
    name: str
    description: str | None
    active: bool


class OwnCatalogRepository(Protocol):
    async def create(self, catalog: Catalog, data: OwnCatalogData) -> Mapping[str, object]: ...

    async def update(
        self, catalog: Catalog, item_id: UUID, data: OwnCatalogData
    ) -> Mapping[str, object]: ...

    async def delete(self, catalog: Catalog, item_id: UUID) -> None: ...


@dataclass(frozen=True)
class ReadPage:
    items: list[Mapping[str, object]]
    total: int
    limit: int
    offset: int


class BillingReadRepository(Protocol):
    async def list_catalog(
        self,
        catalog: Catalog,
        *,
        limit: int,
        offset: int,
        q: str | None,
        date_from: date | None = None,
        date_to: date | None = None,
        source_status_ids: Sequence[UUID] | None = None,
        management_status_ids: Sequence[UUID] | None = None,
        numero: str | None = None,
    ) -> ReadPage: ...

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage: ...

    async def get_sync_run(self, run_id: UUID) -> Mapping[str, object] | None: ...


@dataclass(frozen=True)
class WorkerHeartbeat:
    last_seen_at: datetime
    automatic_enabled: bool


class SyncScheduleRepository(Protocol):
    async def get_reconciliation_state(
        self,
    ) -> tuple[dict[str, Checkpoint], Mapping[str, object] | None]: ...

    async def get_worker_heartbeat(self) -> WorkerHeartbeat | None: ...


class ActiveSyncRunError(Exception):
    """A pending or running synchronization already occupies the queue."""


class SyncRequestRepository(Protocol):
    async def enqueue_manual_run(
        self, scope: SyncScope, window_start: date, window_end: date, requested_by: UUID
    ) -> Mapping[str, object]: ...
