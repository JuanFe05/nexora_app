"""Stateless daily APScheduler cron and same-day startup reconciliation."""

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from nexora.billing.worker.ports import SyncExecutor
from nexora.billing.worker.queue import WorkerQueue
from nexora.billing.worker.runner import execute_claimed
from nexora.bootstrap.settings import Settings

logger = logging.getLogger(__name__)


class AutomaticScheduler:
    def __init__(
        self,
        settings: Settings,
        queue: WorkerQueue,
        executor: SyncExecutor,
        now: Callable[[], datetime],
        stop: asyncio.Event | None = None,
    ) -> None:
        self.settings = settings
        self._queue = queue
        self._executor = executor
        self._now = now
        self._stop = stop if stop is not None else asyncio.Event()
        self._active: asyncio.Task[None] | None = None
        self._zone = ZoneInfo(settings.sync_timezone)
        self.trigger = CronTrigger(
            hour=settings.sync_schedule_hour,
            minute=settings.sync_schedule_minute,
            timezone=self._zone,
        )
        self.scheduler = AsyncIOScheduler(timezone=self._zone)
        if settings.sync_auto_enabled:
            self.scheduler.add_job(
                self.run_automatic,
                self.trigger,
                id="billing-sync",
                coalesce=True,
                max_instances=1,
                misfire_grace_time=3600,
            )

    def next_run_time(self) -> datetime | None:
        if not self.settings.sync_auto_enabled:
            return None
        return self.trigger.get_next_fire_time(None, self._now().astimezone(self._zone))

    async def catch_up(self) -> None:
        if not self.settings.sync_auto_enabled or self._stop.is_set():
            return
        now = self._now().astimezone(self._zone)
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        due = self.trigger.get_next_fire_time(None, midnight)
        try:
            if (
                due is not None
                and now >= due
                and not await self._queue.has_automatic_run(now.date())
            ):
                await self._run_once(now)
        except Exception as exc:
            logger.error("Automatic billing catch-up failed: %s", type(exc).__name__)

    async def run_automatic(self) -> None:
        try:
            await self._run_once(self._now().astimezone(self._zone))
        except Exception as exc:
            logger.error("Automatic billing job failed: %s", type(exc).__name__)

    async def _run_once(self, now: datetime) -> None:
        if not self.settings.sync_auto_enabled or self._stop.is_set() or self._active is not None:
            return
        self._active = asyncio.create_task(self._create_and_execute(now))
        try:
            await self._active
        finally:
            self._active = None

    async def _create_and_execute(self, now: datetime) -> None:
        scheduled_date = now.date()
        # Source queries filter by creation date, not modification date. Re-read
        # the overlap so the executor can detect late changes by comparing hashes.
        window_end = scheduled_date - timedelta(days=1)
        window_start = window_end - timedelta(days=self.settings.sync_auto_lookback_days)
        run_id = await self._queue.create_automatic_run(scheduled_date, window_start, window_end)
        if run_id is not None:
            await execute_claimed(self._queue, self._executor, run_id, self._stop)

    async def close(self) -> None:
        self._stop.set()
        self.scheduler.pause()
        if self._active is not None:
            await asyncio.gather(self._active, return_exceptions=True)
        self.scheduler.shutdown(wait=False)
        # AsyncIOScheduler schedules the shutdown callback on the running loop.
        await asyncio.sleep(0)
