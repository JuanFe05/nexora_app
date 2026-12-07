"""Persist execution history and publish entity transaction results."""

from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.sql.dml import Update

from nexora.billing.application.sync.rows import BatchResult
from nexora.billing.domain.sync import (
    ENTITIES_BY_SCOPE,
    EntityStatus,
    SyncEntity,
    SyncScope,
    SyncStatus,
)
from nexora.billing.infrastructure.persistence.models import SyncRunDetailModel, SyncRunModel

_MAX_MESSAGE = 2000


@dataclass(frozen=True)
class RunWindow:
    scope: SyncScope
    start: date
    end: date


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
            window = RunWindow(SyncScope(run.query), run.window_start, run.window_end)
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
                self._detail(run_id, entity).values(status=EntityStatus.RUNNING, started_at=now)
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
            "read_count": result.read,
            "inserted_count": result.inserted,
            "updated_count": result.updated,
            "unchanged_count": result.unchanged,
            "error_count": result.errors,
        }
        await session.execute(
            self._detail(run_id, entity).values(
                status=status,
                finished_at=now,
                error_message=message and message[:_MAX_MESSAGE],
                **counts,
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
    ) -> None:
        async with self.factory.begin() as session:
            await session.execute(
                update(SyncRunModel)
                .where(SyncRunModel.id == run_id, SyncRunModel.status == SyncStatus.RUNNING)
                .values(
                    status=status, finished_at=now, error_message=message and message[:_MAX_MESSAGE]
                )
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
