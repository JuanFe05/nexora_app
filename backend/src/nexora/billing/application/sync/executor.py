"""Execute an already claimed billing synchronization, without scheduling or HTTP."""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexora.billing.application.sync.rows import DEPENDENCIES, FACTS, BatchResult, RawRow, derive
from nexora.billing.domain.sync import ENTITIES_BY_SCOPE, EntityStatus, SyncEntity, SyncStatus
from nexora.billing.infrastructure.sync.entity_repository import upsert_entity
from nexora.billing.infrastructure.sync.postgres_lock import advisory_lock
from nexora.billing.infrastructure.sync.run_repository import RunRepository, RunWindow
from nexora.billing.infrastructure.sync.sql_loader import SqlTemplateError, load_query
from nexora.integration_management.application.ports import SqlServerReader

logger = logging.getLogger(__name__)
_BOGOTA = ZoneInfo("America/Bogota")


class SyncRunExecutor:
    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        reader: SqlServerReader,
        sql_dir: Path,
        timezone: ZoneInfo = _BOGOTA,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._factory = session_factory
        self._runs = RunRepository(session_factory)
        self._reader = reader
        self._sql_dir = sql_dir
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
        sources, failures = await self._read(window, entities)
        states: dict[SyncEntity, EntityStatus] = {}
        summary = []
        for entity in entities:
            status, message = await self._process(run_id, entity, sources, failures, states)
            states[entity] = status
            if status != EntityStatus.SUCCESS:
                summary.append(
                    f"{entity} ({status}): {message.splitlines()[0][:150] if message else ''}"
                )
        if all(status == EntityStatus.SUCCESS for status in states.values()):
            final = SyncStatus.SUCCESS
        elif any(
            status in (EntityStatus.SUCCESS, EntityStatus.PARTIAL) for status in states.values()
        ):
            final = SyncStatus.PARTIAL
        else:
            final = SyncStatus.FAILED
        await self._runs.finish(run_id, final, self._clock(), "; ".join(summary) or None)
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
                query = load_query(self._sql_dir, origin)
            except SqlTemplateError as exc:
                failures[origin] = f"{origin}: {type(exc).__name__}: {exc}"
                logger.error("Fallo de plantilla %s: %s", origin, type(exc).__name__)
                continue
            except (OSError, UnicodeError) as exc:
                failures[origin] = f"{origin}: {type(exc).__name__}: plantilla no disponible"
                logger.error("Fallo de plantilla %s: %s", origin, type(exc).__name__)
                continue
            try:
                sources[origin] = await self._reader.fetch_all(query, params)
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
                    if degraded or result.errors:
                        status = EntityStatus.PARTIAL
                        message = "\n".join(filter(None, [degraded, *(result.messages or [])]))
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
