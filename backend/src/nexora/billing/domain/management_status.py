"""Estados de gestion de NEXORA. Catalogo propio: nunca se sincroniza desde SQL Server."""

from __future__ import annotations

from enum import StrEnum
from uuid import UUID


class ManagementStatus(StrEnum):
    PENDING = "PENDIENTE"
    DELIVERED = "ENTREGADO"
    NOT_BILLABLE = "NO_FACTURABLE"
    RETURNED = "DEVUELTO"
    CANCELLED = "ANULADO"


#: (id fijo, codigo, nombre). Los UUID son constantes para que el DEFAULT de las tablas
#: operativas apunte a PENDIENTE sin subconsultas y para que migracion y codigo coincidan.
MANAGEMENT_STATUSES: tuple[tuple[UUID, ManagementStatus, str], ...] = (
    (UUID("0b6f1a10-0000-4000-8000-000000000001"), ManagementStatus.PENDING, "Pendiente"),
    (UUID("0b6f1a10-0000-4000-8000-000000000002"), ManagementStatus.DELIVERED, "Entregado"),
    (UUID("0b6f1a10-0000-4000-8000-000000000003"), ManagementStatus.NOT_BILLABLE, "No facturable"),
    (UUID("0b6f1a10-0000-4000-8000-000000000004"), ManagementStatus.RETURNED, "Devuelto"),
    (UUID("0b6f1a10-0000-4000-8000-000000000005"), ManagementStatus.CANCELLED, "Anulado"),
)

PENDING_STATUS_ID: UUID = MANAGEMENT_STATUSES[0][0]
