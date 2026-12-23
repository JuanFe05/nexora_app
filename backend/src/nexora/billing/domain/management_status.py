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
    PENDING_REVIEW = "PENDIENTE_REVISION"
    PENDING_RETURN = "PENDIENTE_DEVOLUCION"


#: (id fijo, codigo, nombre). Los UUID son constantes para que el DEFAULT de las tablas
#: operativas apunte a PENDIENTE sin subconsultas y para que migracion y codigo coincidan.
MANAGEMENT_STATUSES: tuple[tuple[UUID, ManagementStatus, str], ...] = (
    (UUID("0b6f1a10-0000-4000-8000-000000000001"), ManagementStatus.PENDING, "Pendiente"),
    (UUID("0b6f1a10-0000-4000-8000-000000000002"), ManagementStatus.DELIVERED, "Entregado"),
    (UUID("0b6f1a10-0000-4000-8000-000000000003"), ManagementStatus.NOT_BILLABLE, "No facturable"),
    (UUID("0b6f1a10-0000-4000-8000-000000000004"), ManagementStatus.RETURNED, "Devuelto"),
    (UUID("0b6f1a10-0000-4000-8000-000000000005"), ManagementStatus.CANCELLED, "Anulado"),
    (UUID("0b6f1a10-0000-4000-8000-000000000006"), ManagementStatus.PENDING_REVIEW, "Pendiente de revisión"),
    (UUID("0b6f1a10-0000-4000-8000-000000000007"), ManagementStatus.PENDING_RETURN, "Pendiente devolución"),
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


#: Management status shown while a return cycle exists. The latest cycle (PostgreSQL
#: billing.devoluciones) has priority over the invoice and the source status; it is a display
#: rule only: neither the stored management status nor the source status is modified.
_RETURN_CYCLE_DISPLAY = {
    # The return was sent and waits for the pre-audit of another Facturador.
    "PENDIENTE_REVISION": "Pendiente devolución",
    "PENDIENTE": "Devuelto",
    "EN_GESTION": "Devuelto",
    "REENVIADA": "Pendiente de revisión",
    "ACEPTADA": "Entregado",
    "REEMPLAZADA": "Entregado",
    "CANCELADA": "Entregado",
}


def management_status_from_return(
    cycle_status: str | None, review_status: str = "APROBADA"
) -> str | None:
    """Management status name implied by the latest return cycle, or None without a cycle."""
    if review_status == "CANCELADA":
        return "Entregado"
    if review_status != "APROBADA":
        return None
    return _RETURN_CYCLE_DISPLAY.get(cycle_status or "")
