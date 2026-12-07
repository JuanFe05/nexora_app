"""Claim and execute manual requests without interrupting the worker heartbeat."""

import asyncio
import logging
from contextlib import suppress

from nexora.billing.worker.ports import SyncExecutor
from nexora.billing.worker.queue import WorkerQueue
from nexora.bootstrap.settings import Settings

from .runner import execute_claimed

logger = logging.getLogger(__name__)


async def poll(
    settings: Settings, queue: WorkerQueue, executor: SyncExecutor, stop: asyncio.Event
) -> None:
    active: asyncio.Task[None] | None = None
    try:
        while not stop.is_set():
            try:
                await queue.heartbeat(settings.sync_auto_enabled)
                if active is not None and active.done():
                    await active
                    active = None
                if active is None and not stop.is_set():
                    run_id = await queue.claim_next_pending()
                    if run_id is not None:
                        active = asyncio.create_task(execute_claimed(queue, executor, run_id, stop))
            except Exception as exc:
                logger.error("Billing poll failed: %s", type(exc).__name__)
            with suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), settings.sync_poll_interval_seconds)
    finally:
        if active is not None:
            await active
