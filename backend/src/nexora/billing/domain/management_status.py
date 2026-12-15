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


_NAMES = {code: name for _, code, name in MANAGEMENT_STATUSES}
#: Only the default state is derived from the invoice. DEVUELTO reopens a delivery, and
#: ANULADO / NO_FACTURABLE are explicit NEXORA decisions: an invoice never overwrites them.
_DERIVABLE = {ManagementStatus.PENDING, ManagementStatus.DELIVERED}


def has_invoice(invoice_number: str | None) -> bool:
    """True when the invoice number holds something other than whitespace."""
    return bool(invoice_number and invoice_number.strip())


def displayed_management_status(stored_code: str, invoice_number: str | None) -> tuple[str, str]:
    """(code, name) shown to users. The stored status is never modified (display rule only)."""
    code = ManagementStatus(stored_code)
    if code in _DERIVABLE and has_invoice(invoice_number):
        code = ManagementStatus.DELIVERED
    return code.value, _NAMES[code]
