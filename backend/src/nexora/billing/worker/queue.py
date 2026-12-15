"""PostgreSQL queue, run interruption, and singleton worker heartbeat."""

import logging
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import case, exists, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from nexora.billing.domain.reconciliation import combined_mode, plan
from nexora.billing.domain.sync import EntityStatus, SyncRunType, SyncScope, SyncStatus
from nexora.billing.infrastructure.persistence.models import (
    SyncRunDetailModel,
    SyncRunModel,
    SyncWorkerStateModel,
)
from nexora.billing.infrastructure.sync.checkpoint_repository import checkpoints

logger = logging.getLogger(__name__)
_RUN_CONFLICTS = {
    "uq_ejecuciones_sincronizacion_activa",
    "uq_ejecuciones_sincronizacion_automatica_fecha",
}


class WorkerQueue:
    def __init__(self, engine: AsyncEngine) -> None:
        self._sessions = async_sessionmaker(engine)

    async def claim_next_pending(self) -> UUID | None:
        run = SyncRunModel
        candidate = (
            select(run.id)
            .where(run.status == SyncStatus.PENDING)
            .order_by(run.requested_at, run.id)
            .limit(1)
            .with_for_update(skip_locked=True)
            .scalar_subquery()
        )
        async with self._sessions.begin() as session:
            return await session.scalar(
                update(run)
                .where(run.id == candidate)
                .values(status=SyncStatus.RUNNING, started_at=func.now())
                .returning(run.id)
            )

    async def create_automatic_run(
        self,
        scheduled_date: date,
        window_start: date,
        window_end: date,
        *,
        reconciliation_interval_hours: int = 24,
        now: datetime | None = None,
    ) -> UUID | None:
        try:
            async with self._sessions.begin() as session:
                started = now or datetime.now(UTC)
                saved = await checkpoints(session)
                plans = [
                    plan(
                        saved.get(entity),
                        window_start,
                        window_end,
                        started,
                        reconciliation_interval_hours,
                    )
                    for entity in ("admisiones", "transacciones")
                ]
                return await session.scalar(
                    insert(SyncRunModel)
                    .values(
                        run_type=SyncRunType.AUTOMATICA,
                        query=SyncScope.COMPLETA,
                        status=SyncStatus.RUNNING,
                        started_at=started,
                        mode=combined_mode([p.mode for p in plans]),
                        strategy="RECONCILIACION_HASH",
                        scheduled_date=scheduled_date,
                        window_start=min(p.start for p in plans),
                        window_end=window_end,
                    )
                    .returning(SyncRunModel.id)
                )
        except IntegrityError as exc:
            original = exc.orig
            constraint = getattr(getattr(original, "diag", None), "constraint_name", None)
            if getattr(original, "sqlstate", None) != "23505" or constraint not in _RUN_CONFLICTS:
                raise
            logger.info("Automatic billing run not created: active run or date already recorded")
            return None

    async def has_automatic_run(self, scheduled_date: date) -> bool:
        run = SyncRunModel
        async with self._sessions() as session:
            return bool(
                await session.scalar(
                    select(
                        exists().where(
                            run.run_type == SyncRunType.AUTOMATICA,
                            run.scheduled_date == scheduled_date,
                        )
                    )
                )
            )

    async def recover_stale_runs(self) -> None:
        async with self._sessions.begin() as session:
            await self._interrupt(session, "Interrumpida por reinicio del worker")

    async def fail_run(self, run_id: UUID, message: str) -> None:
        async with self._sessions.begin() as session:
            await self._interrupt(session, message, run_id)

    @staticmethod
    async def _interrupt(session: AsyncSession, message: str, run_id: UUID | None = None) -> None:
        run, detail = SyncRunModel, SyncRunDetailModel
        statement = update(run).where(run.status == SyncStatus.RUNNING)
        if run_id is not None:
            statement = statement.where(run.id == run_id)
        ids = (
            await session.scalars(
                statement.values(
                    status=SyncStatus.FAILED, finished_at=func.now(), error_message=message
                ).returning(run.id)
            )
        ).all()
        if ids:
            await session.execute(
                update(detail)
                .where(
                    detail.run_id.in_(ids),
                    detail.status.in_((EntityStatus.RUNNING, EntityStatus.PENDING)),
                )
                .values(
                    status=case(
                        (detail.status == EntityStatus.RUNNING, EntityStatus.FAILED),
                        else_=EntityStatus.SKIPPED,
                    ),
                    finished_at=func.now(),
                    error_message=message,
                )
            )

    async def heartbeat(self, automatic_enabled: bool, *, startup: bool = False) -> None:
        state = SyncWorkerStateModel
        updates = {state.last_heartbeat_at: func.now(), state.automatic_enabled: automatic_enabled}
        if startup:
            updates[state.started_at] = func.now()
        async with self._sessions.begin() as session:
            await session.execute(
                pg_insert(state)
                .values(
                    id=1,
                    last_heartbeat_at=func.now(),
                    started_at=func.now(),
                    automatic_enabled=automatic_enabled,
                )
                .on_conflict_do_update(index_elements=[state.id], set_=updates)
            )

    async def last_heartbeat(self) -> datetime | None:
        async with self._sessions() as session:
            return await session.scalar(
                select(SyncWorkerStateModel.last_heartbeat_at).where(SyncWorkerStateModel.id == 1)
            )
