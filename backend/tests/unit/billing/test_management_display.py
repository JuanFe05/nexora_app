import pytest

from nexora.billing.domain.management_status import displayed_management_status


@pytest.mark.parametrize("invoice", ["FE-1", "SF-1, FE01-2", " 7 "])
def test_invoice_displays_delivered_for_pending(invoice):
    assert displayed_management_status("PENDIENTE", invoice) == ("ENTREGADO", "Entregado")


@pytest.mark.parametrize("invoice", [None, "", "   ", "\t"])
def test_blank_invoice_keeps_the_stored_status(invoice):
    assert displayed_management_status("PENDIENTE", invoice) == ("PENDIENTE", "Pendiente")


@pytest.mark.parametrize("code", ["DEVUELTO", "ANULADO", "NO_FACTURABLE"])
def test_invoice_never_overwrites_other_scenarios(code):
    assert displayed_management_status(code, "FE-1")[0] == code
