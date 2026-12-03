"""Fabrica de routers de informes PYM: un permiso propio protege todo el informe."""

from fastapi import APIRouter, Depends

from nexora.identity_access.presentation.http.v1.dependencies.auth import require_permission


def create_pym_report_router(*, prefix: str, permission: str) -> APIRouter:
    # El guard a nivel de router cubre cualquier endpoint futuro del informe.
    return APIRouter(
        prefix=prefix,
        tags=["servicios-pym"],
        dependencies=[Depends(require_permission(permission))],
    )
