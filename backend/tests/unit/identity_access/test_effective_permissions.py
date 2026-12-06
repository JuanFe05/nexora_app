from __future__ import annotations

from uuid import uuid4

from nexora.identity_access.application.ports.repositories import AccessSources
from nexora.identity_access.application.use_cases.effective_permissions import (
    GetEffectivePermissions,
)
from nexora.identity_access.domain.services.effective_permissions import (
    compute_effective_permissions,
)

SYNC = "facturacion.sync.manual"
GESTIONAR = "facturacion.devoluciones.gestionar"
SOPORTES = "facturacion.soportes.cargar"


class FakeAccess:
    def __init__(self, sources: AccessSources) -> None:
        self._sources = sources

    async def access_sources(self, user_id):  # noqa: ANN001, ARG002
        return self._sources


async def _effective(sources: AccessSources) -> frozenset[str]:
    return await GetEffectivePermissions(FakeAccess(sources)).obtener_permisos_efectivos(uuid4())


async def test_permission_only_from_role() -> None:
    result = await _effective(AccessSources(role_permissions=frozenset({SYNC})))
    assert result == {SYNC}


async def test_direct_grant_the_role_does_not_bring() -> None:
    result = await _effective(
        AccessSources(role_permissions=frozenset({SOPORTES}), granted=frozenset({GESTIONAR}))
    )
    assert result == {SOPORTES, GESTIONAR}


async def test_direct_revocation_of_a_role_permission() -> None:
    result = await _effective(
        AccessSources(role_permissions=frozenset({SYNC, SOPORTES}), revoked=frozenset({SYNC}))
    )
    assert result == {SOPORTES}


async def test_user_without_roles_or_exceptions_has_nothing() -> None:
    assert await _effective(AccessSources()) == frozenset()


def test_revocation_wins_over_grant_and_roles_are_unioned() -> None:
    result = compute_effective_permissions(
        role_permissions=[SYNC, SOPORTES, SOPORTES],
        granted=[GESTIONAR],
        revoked=[GESTIONAR, SYNC],
    )
    assert result == {SOPORTES}
