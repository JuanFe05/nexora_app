import pytest
from pydantic import ValidationError

from nexora.billing.application.ports import OWN_CATALOG_NAME_LIMITS, Catalog
from nexora.billing.presentation.http.v1.schemas import OwnCatalogWrite


def test_write_normalizes_code_and_blank_description():
    body = OwnCatalogWrite(codigo=" mot_13 ", nombre=" Nuevo motivo ", descripcion="  ")
    assert (body.codigo, body.nombre, body.descripcion, body.activo) == (
        "MOT_13",
        "Nuevo motivo",
        None,
        True,
    )


@pytest.mark.parametrize("field", ["codigo", "nombre"])
def test_write_rejects_blank_required_fields(field):
    data = {"codigo": "A", "nombre": "B", field: "   "}
    with pytest.raises(ValidationError):
        OwnCatalogWrite(**data)


def test_return_status_name_limit_matches_its_column():
    assert OWN_CATALOG_NAME_LIMITS == {
        Catalog.MANAGEMENT_STATUSES: 50,
        Catalog.RETURN_STATUSES: 100,
        Catalog.RETURN_REASONS: 200,
    }
