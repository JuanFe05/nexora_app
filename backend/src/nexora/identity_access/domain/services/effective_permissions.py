"""Regla de calculo de permisos efectivos de un usuario (dominio puro, sin I/O)."""

from __future__ import annotations

from collections.abc import Iterable


def compute_effective_permissions(
    role_permissions: Iterable[str],
    granted: Iterable[str] = (),
    revoked: Iterable[str] = (),
) -> frozenset[str]:
    """permisos efectivos = permisos de sus roles + otorgados directos - revocados directos.

    La revocacion directa gana siempre: es una excepcion por usuario y se aplica al final.
    """
    return (frozenset(role_permissions) | frozenset(granted)) - frozenset(revoked)
