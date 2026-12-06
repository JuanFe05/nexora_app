"""Caso de uso: permisos efectivos de un usuario (roles + otorgados - revocados)."""

from __future__ import annotations

from uuid import UUID

from nexora.identity_access.application.ports.repositories import AccessRepository
from nexora.identity_access.domain.services.effective_permissions import (
    compute_effective_permissions,
)


class GetEffectivePermissions:
    def __init__(self, access: AccessRepository) -> None:
        self._access = access

    async def obtener_permisos_efectivos(self, usuario_id: UUID) -> frozenset[str]:
        sources = await self._access.access_sources(usuario_id)
        return compute_effective_permissions(
            sources.role_permissions, sources.granted, sources.revoked
        )
