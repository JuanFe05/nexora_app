"""Checkpoint writes share the caller's fact transaction; never commit independently."""

from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.domain.reconciliation import Checkpoint, Plan
from nexora.billing.domain.sync import SyncEntity
from nexora.billing.infrastructure.persistence.models import SyncCheckpointModel as C


async def checkpoints(session: AsyncSession) -> dict[str, Checkpoint]:
    rows = (await session.scalars(select(C))).all()
    return {
        row.entity: Checkpoint(
            row.cursor,
            row.covered_until,
            row.reconciled_at,
            row.successful_at,
            row.cycle_started_at,
        )
        for row in rows
    }


async def advance(
    session: AsyncSession, entity: SyncEntity, run_id: UUID, p: Plan, chunk_end: date
) -> None:
    values: dict[str, Any] = {
        "cursor_fecha": chunk_end + timedelta(days=1),
        "ciclo_iniciado_en": p.cycle_started_at,
        "ejecucion_id": run_id,
        "fecha_actualizacion": func.now(),
    }
    if chunk_end == p.end:
        values["cubierta_hasta"] = p.end
    stmt = insert(C).values(
        entity=entity.value,
        **{
            "cursor": values["cursor_fecha"],
            "cycle_started_at": values["ciclo_iniciado_en"],
            "run_id": values["ejecucion_id"],
            "updated_at": values["fecha_actualizacion"],
            **({"covered_until": p.end} if chunk_end == p.end else {}),
        },
    )
    await session.execute(stmt.on_conflict_do_update(index_elements=["entidad"], set_=values))


async def complete(session: AsyncSession, run_id: UUID, started_at: datetime) -> None:
    await session.execute(update(C).where(C.run_id == run_id).values(successful_at=started_at))


async def complete_cycle(session: AsyncSession, entity: SyncEntity, run_id: UUID, p: Plan) -> None:
    values: dict[str, datetime | None] = {"cursor": None, "cycle_started_at": None}
    if p.mode != "INCREMENTAL":
        values["reconciled_at"] = p.cycle_started_at
    await session.execute(update(C).where(C.entity == entity, C.run_id == run_id).values(**values))
