"""Internal NEXORA notices of the signed-in user (no external delivery services)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update

from nexora.billing.infrastructure.persistence.models import NotificationModel
from nexora.billing.infrastructure.realtime.outbox import append, payload
from nexora.billing.presentation.http.v1.returns_router import _hides_creator
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    PrincipalDep,
    SessionDep,
)

notifications_router = APIRouter(prefix="/notifications", tags=["notificaciones"])


@notifications_router.get("", summary="Avisos del usuario autenticado")
async def list_notifications(
    principal: PrincipalDep,
    session: SessionDep,
    solo_no_leidas: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict[str, object]:
    mine = NotificationModel.user_id == principal.user.id
    query = select(NotificationModel).where(mine)
    if solo_no_leidas:
        query = query.where(NotificationModel.read.is_(False))
    rows = (
        await session.execute(query.order_by(NotificationModel.at.desc()).limit(limit))
    ).scalars()
    unread = (
        await session.execute(
            select(func.count())
            .select_from(NotificationModel)
            .where(mine, NotificationModel.read.is_(False))
        )
    ).scalar_one()
    return {
        "no_leidas": unread,
        "items": [
            {
                "id": str(n.id),
                "tipo": n.kind,
                "titulo": n.title,
                "mensaje": n.message,
                "ruta": n.route,
                # Filter a copy at read time, including previously stored notices.
                "datos": ({k: v for k, v in n.data.items() if k != "creada_por"}
                          if _hides_creator(principal) and n.data is not None
                          else n.data),
                "leida": n.read,
                "fecha": n.at.isoformat(),
            }
            for n in rows
        ],
    }


@notifications_router.post("/read-all", status_code=204, summary="Marcar todas como leídas")
async def read_all(principal: PrincipalDep, session: SessionDep) -> None:
    ids = (await session.execute(
        update(NotificationModel)
        .where(NotificationModel.user_id == principal.user.id, NotificationModel.read.is_(False))
        .values(read=True).returning(NotificationModel.id)
    )).scalars().all()
    await append(session, "notification.read",
                 payload("notification.read", ids=[str(i) for i in ids], todas=True),
                 user_id=principal.user.id)
    await session.commit()


@notifications_router.post("/{notification_id}/read", status_code=204, summary="Marcar como leída")
async def read_one(notification_id: UUID, principal: PrincipalDep, session: SessionDep) -> None:
    ids = (await session.execute(
        update(NotificationModel)
        .where(
            NotificationModel.id == notification_id,
            NotificationModel.user_id == principal.user.id,
        )
        .values(read=True).returning(NotificationModel.id)
    )).scalars().all()
    if ids:
        await append(session, "notification.read",
                     payload("notification.read", id_notificacion=str(notification_id),
                             ids=[str(i) for i in ids], todas=False),
                     user_id=principal.user.id)
    await session.commit()
