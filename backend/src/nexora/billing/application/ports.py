"""Read port for billing catalogs and synchronization history."""

from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol


class Catalog(StrEnum):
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
        self, catalog: Catalog, *, limit: int, offset: int, q: str | None
    ) -> ReadPage: ...

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage: ...
