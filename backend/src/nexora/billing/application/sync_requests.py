"""Enqueue work and report the independent worker's schedule without running it."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from nexora.billing.application.ports import SyncRequestRepository, SyncScheduleRepository
from nexora.billing.domain.reconciliation import combined_mode, plan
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
    history_start_date: date
    reconciliation_interval_hours: int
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
        saved, latest = await self._repository.get_reconciliation_state()
        modes = [
            plan(
                saved.get(entity),
                schedule.history_start_date,
                upcoming.date(),
                upcoming,
                schedule.reconciliation_interval_hours,
            ).mode
            for entity in ("admisiones", "transacciones")
        ]
        completed = [c.reconciled_at for c in saved.values() if c.reconciled_at is not None]
        return {
            "estado": "ACTIVA" if active else "INACTIVA",
            "frecuencia": "DIARIA",
            "hora_programada": schedule.scheduled_time.strftime("%H:%M"),
            "zona_horaria": schedule.timezone,
            "proxima_ejecucion": upcoming,
            "ultimo_latido": heartbeat.last_seen_at if heartbeat else None,
            "tipo_sincronizacion": combined_mode(modes),
            "estrategia_deteccion": "RECONCILIACION_HASH",
            "cambio_tracking_disponible": latest.get("cambio_tracking_disponible")
            if latest
            else None,
            "intervalo_reconciliacion_horas": schedule.reconciliation_interval_hours,
            "ultima_ejecucion_exitosa": latest.get("iniciada_en") if latest else None,
            "ultima_reconciliacion_completa": min(completed) if len(completed) == 2 else None,
            "ultimo_resultado": {
                "nuevos": latest["insertados"],
                "modificados": latest["actualizados"],
                "sin_cambios": latest["sin_cambios"],
                "eliminados": latest["eliminados"],
                "errores": latest["con_error"],
            }
            if latest
            else None,
        }
