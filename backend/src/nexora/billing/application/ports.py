"""Repository contracts for billing catalogs and synchronization."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum
from typing import Protocol
from uuid import UUID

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
    ) -> ReadPage: ...

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage: ...

    async def get_sync_run(self, run_id: UUID) -> Mapping[str, object] | None: ...


@dataclass(frozen=True)
class WorkerHeartbeat:
    last_seen_at: datetime
    automatic_enabled: bool


class SyncScheduleRepository(Protocol):
    async def get_worker_heartbeat(self) -> WorkerHeartbeat | None: ...


class ActiveSyncRunError(Exception):
    """A pending or running synchronization already occupies the queue."""


class SyncRequestRepository(Protocol):
    async def enqueue_manual_run(
        self, scope: SyncScope, window_start: date, window_end: date, requested_by: UUID
    ) -> Mapping[str, object]: ...
