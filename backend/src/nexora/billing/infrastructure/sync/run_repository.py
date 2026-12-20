"""Persist execution history and publish entity transaction results."""

import logging
from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.sql.dml import Update

from nexora.billing.application.sync.rows import BatchResult
from nexora.billing.domain.reconciliation import Plan
from nexora.billing.domain.sync import (
    ENTITIES_BY_SCOPE,
    EntityStatus,
    SyncEntity,
    SyncRunType,
    SyncScope,
    SyncStatus,
)
from nexora.billing.infrastructure.persistence.models import SyncRunDetailModel, SyncRunModel
from nexora.billing.infrastructure.realtime.publisher import radicador_changed
from nexora.billing.infrastructure.sync.checkpoint_repository import complete, complete_cycle

logger = logging.getLogger(__name__)

_MAX_MESSAGE = 2000


@dataclass(frozen=True)
class RunWindow:
    scope: SyncScope
    start: date
    end: date
    automatic: bool = False
    started_at: datetime | None = None


class RunRepository:
    def __init__(self, factory: async_sessionmaker[AsyncSession]) -> None:
        self.factory = factory

    async def prepare(self, run_id: UUID) -> RunWindow | None:
        async with self.factory.begin() as session:
            run = await session.get(SyncRunModel, run_id)
            if run is None or run.status != SyncStatus.RUNNING:
                return None
            if (
                run.window_start is None
                or run.window_end is None
                or run.window_end < run.window_start
            ):
                raise ValueError("Ventana inválida")
            window = RunWindow(
                SyncScope(run.query),
                run.window_start,
                run.window_end,
                run.run_type == SyncRunType.AUTOMATICA,
                run.started_at,
            )
            session.add_all(
                SyncRunDetailModel(
                    run_id=run_id, entity=entity, order=entity.order, status=EntityStatus.PENDING
                )
                for entity in ENTITIES_BY_SCOPE[window.scope]
            )
            return window

    async def start(self, run_id: UUID, entity: SyncEntity, now: datetime) -> None:
        async with self.factory.begin() as session:
            await session.execute(
                self._detail(run_id, entity)
                .where(SyncRunDetailModel.status == EntityStatus.PENDING)
                .values(status=EntityStatus.RUNNING, started_at=now)
            )

    async def record(
        self,
        session: AsyncSession,
        run_id: UUID,
        entity: SyncEntity,
        status: EntityStatus,
        now: datetime,
        result: BatchResult,
        message: str | None,
    ) -> None:
        counts = {
            "deleted_count": result.deleted,
            "read_count": result.read,
            "inserted_count": result.inserted,
            "updated_count": result.updated,
            "unchanged_count": result.unchanged,
            "error_count": result.errors,
        }
        await session.execute(
            self._detail(run_id, entity).values(
                status=EntityStatus.FAILED
                if status == EntityStatus.FAILED
                else case(
                    (SyncRunDetailModel.status == EntityStatus.FAILED, EntityStatus.FAILED),
                    (SyncRunDetailModel.status == EntityStatus.PARTIAL, EntityStatus.PARTIAL),
                    else_=status,
                ),
                finished_at=now,
                error_message=func.nullif(
                    func.left(
                        func.concat_ws(
                            "\\n",
                            SyncRunDetailModel.error_message,
                            message and message[:_MAX_MESSAGE],
                        ),
                        _MAX_MESSAGE,
                    ),
                    "",
                ),
                **{
                    attr: getattr(SyncRunDetailModel, attr) + delta
                    for attr, delta in counts.items()
                },
            )
        )
        await session.execute(
            update(SyncRunModel)
            .where(SyncRunModel.id == run_id)
            .values({attr: getattr(SyncRunModel, attr) + delta for attr, delta in counts.items()})
        )

    async def finish(
        self,
        run_id: UUID,
        status: SyncStatus,
        now: datetime,
        message: str | None = None,
        *,
        interrupted: bool = False,
        plans: dict[SyncEntity, Plan] | None = None,
    ) -> None:
        async with self.factory.begin() as session:
            if status == SyncStatus.SUCCESS and plans is not None:
                run = await session.get(SyncRunModel, run_id)
                if run is not None and run.status == SyncStatus.RUNNING:
                    await complete(session, run_id, run.started_at or now)
                    for entity, p in plans.items():
                        await complete_cycle(session, entity, run_id, p)
            finished = await session.execute(
                update(SyncRunModel)
                .where(SyncRunModel.id == run_id, SyncRunModel.status == SyncStatus.RUNNING)
                .values(
                    status=status, finished_at=now, error_message=message and message[:_MAX_MESSAGE]
                ).returning(SyncRunModel.id)
            )
            # Entity results and the rows they count commit together before finish.
            # Only a genuine RUNNING -> final transition publishes, even on retries.
            if finished.scalar_one_or_none() is not None:
                changed = await session.scalar(select(SyncRunDetailModel.id).where(
                    SyncRunDetailModel.run_id == run_id,
                    SyncRunDetailModel.entity.in_(
                        [SyncEntity.ADMISIONES, SyncEntity.TRANSACCIONES]
                    ),
                    (SyncRunDetailModel.inserted_count + SyncRunDetailModel.updated_count
                     + SyncRunDetailModel.deleted_count) > 0,
                ).limit(1))
                if changed is not None:
                    # The event is a notification: isolate it so that a failure to publish it
                    # can never roll back or block the finish of the run.
                    try:
                        async with session.begin_nested():
                            await radicador_changed(session, None, None, "sync")
                    except Exception:
                        logger.warning(
                            "Could not publish the synchronization event for run %s",
                            run_id,
                            exc_info=True,
                        )
            if interrupted:
                for before, after in (
                    (EntityStatus.RUNNING, EntityStatus.FAILED),
                    (EntityStatus.PENDING, EntityStatus.SKIPPED),
                ):
                    await session.execute(
                        update(SyncRunDetailModel)
                        .where(
                            SyncRunDetailModel.run_id == run_id, SyncRunDetailModel.status == before
                        )
                        .values(status=after, finished_at=now, error_message=message)
                    )

    @staticmethod
    def _detail(run_id: UUID, entity: SyncEntity) -> Update:
        return update(SyncRunDetailModel).where(
            SyncRunDetailModel.run_id == run_id, SyncRunDetailModel.entity == entity
        )
