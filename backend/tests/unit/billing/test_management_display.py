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


@pytest.mark.parametrize(
    ("cycle_status", "expected"),
    [
        ("PENDIENTE", "Devuelto"),
        ("EN_GESTION", "Devuelto"),
        ("REENVIADA", "Pendiente de revisión"),
        ("ACEPTADA", "Entregado"),
        ("REEMPLAZADA", "Entregado"),
        ("CANCELADA", "Entregado"),
    ],
)
@pytest.mark.parametrize("invoice", [None, "FE-1"])
@pytest.mark.parametrize("source", [None, "ABIERTO", "CERRADO", "ANULADO"])
@pytest.mark.parametrize("catalog", ["admisiones", "transacciones"])
def test_latest_return_cycle_wins_over_invoice_and_source_status(
    cycle_status, expected, invoice, source, catalog
):
    from nexora.billing.application.ports import Catalog
    from nexora.billing.application.queries import presented_record

    row = {
        # Repository now projects the display code, rather than the stored code.
        "estado_gestion_codigo": {"Devuelto": "DEVUELTO",
                                  "Pendiente de revisión": "PENDIENTE_REVISION",
                                  "Entregado": "ENTREGADO"}[expected],
        "numero_factura": invoice,
        "estado_origen": source,
        "estado_devolucion": cycle_status,
    }
    from nexora.billing.domain.management_status import management_status_from_return
    assert management_status_from_return(cycle_status) == expected
    data = presented_record(row, Catalog(catalog))
    assert data["estado_gestion"] == expected
    assert "estado_devolucion" not in data and data["estado_origen"] == source


def test_without_return_cycle_the_previous_rules_apply():
    from nexora.billing.application.ports import Catalog
    from nexora.billing.application.queries import presented_record

    row = {
        "estado_gestion_codigo": "ENTREGADO",
        "numero_factura": "FE-1",
        "estado_origen": None,
        "estado_devolucion": None,
    }
    assert presented_record(row, Catalog.ADMISSIONS)["estado_gestion"] == "Entregado"
