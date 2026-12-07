"""Enqueue work and report the independent worker's schedule without running it."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from nexora.billing.application.ports import SyncRequestRepository, SyncScheduleRepository
from nexora.billing.domain.sync import SyncScope


class RequestManualSync:
    def __init__(self, repository: SyncRequestRepository) -> None:
        self._repository = repository

    async def execute(
        self, scope: SyncScope, window_start: date, window_end: date, requested_by: UUID
    ) -> Mapping[str, object]:
        return await self._repository.enqueue_manual_run(
            scope, window_start, window_end, requested_by
        )


@dataclass(frozen=True)
class SyncSchedule:
    automatic_enabled: bool
    scheduled_time: time
    timezone: str
    lookback_days: int
    poll_interval_seconds: int


class GetSyncSchedule:
    def __init__(
        self,
        repository: SyncScheduleRepository,
        schedule: SyncSchedule,
        now: Callable[[], datetime],
    ) -> None:
        self._repository = repository
        self._schedule = schedule
        self._now = now

    async def execute(self) -> dict[str, object]:
        heartbeat = await self._repository.get_worker_heartbeat()
        schedule = self._schedule
        now = self._now()
        zone = ZoneInfo(schedule.timezone)
        day = now.astimezone(zone).date()
        upcoming = datetime.combine(day, schedule.scheduled_time, tzinfo=zone)
        if upcoming <= now:
            upcoming = datetime.combine(
                day + timedelta(days=1), schedule.scheduled_time, tzinfo=zone
            )
        active = (
            schedule.automatic_enabled
            and heartbeat is not None
            and heartbeat.automatic_enabled
            and now - heartbeat.last_seen_at
            <= timedelta(seconds=max(30, 3 * schedule.poll_interval_seconds))
        )
        return {
            "estado": "ACTIVA" if active else "INACTIVA",
            "frecuencia": "DIARIA",
            "hora_programada": schedule.scheduled_time.strftime("%H:%M"),
            "zona_horaria": schedule.timezone,
            "proxima_ejecucion": upcoming,
            "ultimo_latido": heartbeat.last_seen_at if heartbeat else None,
            "dias_solapamiento": schedule.lookback_days,
        }
