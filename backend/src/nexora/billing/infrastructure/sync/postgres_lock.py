"""Hold a PostgreSQL session advisory lock on a dedicated pooled connection."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

logger = logging.getLogger(__name__)

# Stable across process restarts, global across scopes.
SYNC_ADVISORY_LOCK_KEY = 0x4E45584F52415359


@asynccontextmanager
async def advisory_lock(engine: AsyncEngine) -> AsyncIterator[bool]:
    async with engine.connect() as connection:
        acquired = None
        args = {"key": SYNC_ADVISORY_LOCK_KEY}
        try:
            acquired = await connection.scalar(
                text("SELECT pg_try_advisory_lock(CAST(:key AS bigint))"), args
            )
            # End the transaction without returning the pinned connection.
            await connection.commit()
            yield bool(acquired)
        finally:
            if acquired:
                try:
                    await connection.rollback()
                    released = await connection.scalar(
                        text("SELECT pg_advisory_unlock(CAST(:key AS bigint))"), args
                    )
                    if not released:
                        await connection.invalidate()
                except asyncio.CancelledError:
                    await connection.invalidate()
                    raise
                except Exception as exc:
                    await connection.invalidate()
                    logger.error("Fallo al liberar el bloqueo: %s", type(exc).__name__)
            elif acquired is None:
                # Cancellation/connection failure during acquisition leaves ownership uncertain.
                await connection.invalidate()
