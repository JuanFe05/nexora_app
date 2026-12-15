"""Execute an already claimed billing synchronization, without scheduling or HTTP."""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexora.billing.application.sync.rows import DEPENDENCIES, FACTS, BatchResult, RawRow, derive
from nexora.billing.domain.reconciliation import Plan, combined_mode, month_chunks, plan
from nexora.billing.domain.sync import ENTITIES_BY_SCOPE, EntityStatus, SyncEntity, SyncStatus
from nexora.billing.infrastructure.persistence.models import SyncRunModel
from nexora.billing.infrastructure.sync.checkpoint_repository import advance, checkpoints
from nexora.billing.infrastructure.sync.entity_repository import mark_deletions, upsert_entity
from nexora.billing.infrastructure.sync.postgres_lock import advisory_lock
from nexora.billing.infrastructure.sync.run_repository import RunRepository, RunWindow
from nexora.billing.infrastructure.sync.sql_loader import SqlTemplateError, load_query
from nexora.integration_management.application.ports import ReadOnlyQuery, SqlServerReader

logger = logging.getLogger(__name__)
_BOGOTA = ZoneInfo("America/Bogota")


class SyncRunExecutor:
    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        reader: SqlServerReader,
        timezone: ZoneInfo = _BOGOTA,
        clock: Callable[[], datetime] | None = None,
        history_start: date = date(2000, 1, 1),
        reconciliation_interval_hours: int = 24,
    ) -> None:
        self._history_start = history_start
        self._interval = reconciliation_interval_hours
        self._factory = session_factory
        self._runs = RunRepository(session_factory)
        self._reader = reader
        self._timezone = timezone
        self._clock = clock if clock is not None else lambda: datetime.now(UTC)

    async def execute(self, run_id: UUID) -> SyncStatus:
        try:
            async with advisory_lock(self._factory.kw["bind"]) as acquired:
                if not acquired:
                    await self._runs.finish(
                        run_id,
                        SyncStatus.FAILED,
                        self._clock(),
                        "Otra sincronización está en ejecución",
                    )
                    return SyncStatus.FAILED
                try:
                    return await self._execute_locked(run_id)
                except Exception as exc:
                    await self._fail(run_id, f"{type(exc).__name__}: fallo de ejecución")
                    return SyncStatus.FAILED
        except asyncio.CancelledError:
            await self._fail(run_id, "Cancelada")
            raise
        except Exception as exc:
            await self._fail(run_id, f"{type(exc).__name__}: fallo del bloqueo PostgreSQL")
            return SyncStatus.FAILED

    async def _fail(self, run_id: UUID, message: str) -> None:
        try:
            await self._runs.finish(
                run_id, SyncStatus.FAILED, self._clock(), message, interrupted=True
            )
        except Exception as exc:
            logger.error("No se pudo finalizar la sincronización: %s", type(exc).__name__)

    async def _execute_locked(self, run_id: UUID) -> SyncStatus:
        window = await self._runs.prepare(run_id)
        if window is None:
            return SyncStatus.FAILED
        entities = ENTITIES_BY_SCOPE[window.scope]
        started_at = window.started_at or self._clock()
        plans: dict[SyncEntity, Plan] = {}
        async with self._factory() as session:
            saved = await checkpoints(session) if window.automatic else {}
        for entity in FACTS:
            if entity in entities:
                plans[entity] = (
                    plan(
                        saved.get(entity.value),
                        self._history_start,
                        window.end,
                        started_at,
                        self._interval,
                    )
                    if window.automatic
                    else Plan("MANUAL", window.start, window.end, started_at)
                )
        available = False
        try:
            databases = await self._reader.fetch_all(
                ReadOnlyQuery(
                    "billing_ct_database",
                    "SELECT database_id FROM sys.change_tracking_databases "
                    "WHERE database_id = DB_ID()",
                ),
                {},
            )
            tables = await self._reader.fetch_all(
                ReadOnlyQuery(
                    "billing_ct_tables", "SELECT object_id FROM sys.change_tracking_tables"
                ),
                {},
            )
            available = bool(databases and tables)
        except Exception as exc:
            logger.info("Change Tracking no disponible: %s", type(exc).__name__)
        async with self._factory.begin() as session:
            await session.execute(
                update(SyncRunModel)
                .where(SyncRunModel.id == run_id)
                .values(
                    mode=combined_mode([p.mode for p in plans.values()])
                    if window.automatic
                    else "MANUAL",
                    strategy="RECONCILIACION_HASH",
                    change_tracking_available=available,
                    window_start=min(p.start for p in plans.values()),
                )
            )
        states: dict[SyncEntity, EntityStatus] = {}
        summary = []
        for chunk_start, chunk_end in month_chunks(
            min(p.start for p in plans.values()), window.end
        ):
            chunk_plans = {
                entity: Plan(p.mode, max(chunk_start, p.start), chunk_end, p.cycle_started_at)
                for entity, p in plans.items()
                if p.start <= chunk_end
            }
            sources: dict[SyncEntity, list[RawRow]] = {}
            failures: dict[SyncEntity, str] = {}
            for entity, p in chunk_plans.items():
                rows, errors = await self._read(RunWindow(window.scope, p.start, p.end), (entity,))
                sources.update(rows)
                failures.update(errors)
            current: dict[SyncEntity, EntityStatus] = {}
            for entity in entities:
                if entity in FACTS and entity not in chunk_plans:
                    continue
                status, message = await self._process(
                    run_id,
                    entity,
                    sources,
                    failures,
                    current,
                    chunk_plans.get(entity),
                    plans.get(entity) if window.automatic else None,
                )
                current[entity] = status
                if states.get(entity, EntityStatus.SUCCESS) == EntityStatus.SUCCESS:
                    states[entity] = status
                if status != EntityStatus.SUCCESS:
                    summary.append(f"{entity} ({status}): {message[:150] if message else ''}")
            if window.automatic and any(
                status != EntityStatus.SUCCESS for status in current.values()
            ):
                break
        if all(status == EntityStatus.SUCCESS for status in states.values()):
            final = SyncStatus.SUCCESS
        elif any(
            status in (EntityStatus.SUCCESS, EntityStatus.PARTIAL) for status in states.values()
        ):
            final = SyncStatus.PARTIAL
        else:
            final = SyncStatus.FAILED
        await self._runs.finish(
            run_id,
            final,
            self._clock(),
            "; ".join(summary) or None,
            plans=plans if window.automatic else None,
        )
        return final

    async def _read(
        self, window: RunWindow, entities: tuple[SyncEntity, ...]
    ) -> tuple[dict[SyncEntity, list[RawRow]], dict[SyncEntity, str]]:
        sources: dict[SyncEntity, list[RawRow]] = {}
        failures = {}
        params = {"fecha_inicial": window.start, "fecha_final": window.end}
        for origin in FACTS:
            if origin not in entities:
                continue
            try:
                query = load_query(origin)
            except SqlTemplateError as exc:
                failures[origin] = f"{origin}: {type(exc).__name__}: {exc}"
                logger.error("Fallo de plantilla %s: %s", origin, type(exc).__name__)
                continue
            try:
                sources[origin] = list(await self._reader.fetch_all(query, params))
            except Exception as exc:
                logger.error("Fallo de fuente %s: %s", origin, type(exc).__name__)
                failures[origin] = f"{origin}: {type(exc).__name__}: lectura no disponible"
        return sources, failures

    async def _process(
        self,
        run_id: UUID,
        entity: SyncEntity,
        sources: dict[SyncEntity, list[RawRow]],
        failures: dict[SyncEntity, str],
        states: dict[SyncEntity, EntityStatus],
        chunk: Plan | None = None,
        automatic_plan: Plan | None = None,
    ) -> tuple[EntityStatus, str | None]:
        result = BatchResult()
        related = {entity: sources[entity]} if entity in FACTS and entity in sources else sources
        degraded = "; ".join(failures.values()) if entity not in FACTS else ""
        dependency = next(
            (
                dep
                for dep in DEPENDENCIES.get(entity, ())
                if states[dep] in (EntityStatus.FAILED, EntityStatus.SKIPPED)
            ),
            None,
        )
        if entity in failures or (not sources and failures):
            status, message = EntityStatus.FAILED, failures.get(entity, degraded)
        elif dependency:
            status, message = EntityStatus.SKIPPED, f"Dependencia no disponible: {dependency}"
        else:
            status, message = EntityStatus.SUCCESS, None

        try:
            if status != EntityStatus.SKIPPED:
                await self._runs.start(run_id, entity, self._clock())
            async with self._factory.begin() as session:
                if status == EntityStatus.SUCCESS:
                    await upsert_entity(
                        session,
                        entity,
                        derive(entity, related.items(), self._timezone, result),
                        result,
                    )
                    if entity in FACTS and chunk is not None:
                        raw = sources.get(entity, [])
                        if raw:
                            try:
                                fetched = {int(row["unco"]) for row in raw}
                            except KeyError, ValueError, TypeError:
                                fetched = None
                            if fetched is not None:
                                await mark_deletions(
                                    session,
                                    entity,
                                    datetime.combine(chunk.start, time.min, self._timezone),
                                    datetime.combine(
                                        chunk.end + timedelta(days=1), time.min, self._timezone
                                    ),
                                    fetched,
                                    result,
                                )
                            else:
                                message = (
                                    "Identificadores de origen inválidos: "
                                    "no se marcan eliminaciones"
                                )
                        else:
                            message = "Advertencia: lote vacío; no se marcan eliminaciones"
                            logger.warning("%s: %s", entity, message)
                    if degraded or result.errors:
                        status = EntityStatus.PARTIAL
                        message = "\n".join(filter(None, [degraded, *(result.messages or [])]))
                if (
                    automatic_plan is not None
                    and status == EntityStatus.SUCCESS
                    and chunk is not None
                ):
                    await advance(session, entity, run_id, automatic_plan, chunk.end)
                await self._runs.record(
                    session, run_id, entity, status, self._clock(), result, message
                )
        except Exception as exc:
            status = EntityStatus.FAILED
            message = "\n".join(
                [
                    f"{type(exc).__name__}: fallo de la transacción PostgreSQL",
                    *(result.messages or []),
                ]
            )
            rolled_back = BatchResult(read=result.read, errors=result.errors)
            async with self._factory.begin() as session:
                await self._runs.record(
                    session, run_id, entity, status, self._clock(), rolled_back, message
                )
        return status, message
