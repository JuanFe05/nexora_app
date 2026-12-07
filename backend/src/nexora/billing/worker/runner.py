"""Common lifecycle for an already claimed automatic or manual run."""

import asyncio
import logging
from uuid import UUID

from nexora.billing.worker.ports import SyncExecutor
from nexora.billing.worker.queue import WorkerQueue

logger = logging.getLogger(__name__)


async def execute_claimed(
    queue: WorkerQueue, executor: SyncExecutor, run_id: UUID, stop: asyncio.Event
) -> None:
    if stop.is_set():
        reason = "Interrumpida por apagado del worker"
    else:
        try:
            # Drain an execution already in flight so the engine can commit its
            # own history. Stop only prevents starting a new execution.
            await executor.execute(run_id)
            return
        except Exception as exc:
            logger.error("Billing execution failed: %s", type(exc).__name__)
            reason = "Error inesperado del worker"

    try:
        await queue.fail_run(run_id, reason)
    except Exception as exc:
        logger.error("Billing run could not be finalized: %s", type(exc).__name__)
