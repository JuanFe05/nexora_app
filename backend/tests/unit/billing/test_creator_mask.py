"""Response-boundary creator masking."""
from types import SimpleNamespace

import pytest

from nexora.billing.presentation.http.v1 import returns_router


@pytest.mark.parametrize("roles", [(), ("ADMINISTRADOR",), ("AUX_FACTURACION",),
                                  ("AUX_ASESORES",), ("AUX_ASESORES", "AUX_FACTURACION")])
def test_creator_mask(roles):
    payload = {"creada_por": "Creator", "creada_por_id": "id", "id_creador": "id",
               "fecha_creacion": "2026-01-01", "eventos": [{"usuario": "Creator"}],
               "es_propia": True, "bloqueada_para_creador": True, "puede_revisar": False,
               "puede_editar": False, "puede_reasignar": False}
    expected = dict(payload)
    if "AUX_ASESORES" in roles:
        expected.update(dict.fromkeys(("creada_por", "creada_por_id", "id_creador")))
    assert returns_router._mask_creator(payload, SimpleNamespace(roles=roles)) == expected
