"""Date-only source queries require bounded full-history hash reconciliation."""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta


@dataclass(frozen=True)
class Checkpoint:
    cursor: date | None = None
    covered_until: date | None = None
    reconciled_at: datetime | None = None
    successful_at: datetime | None = None
    cycle_started_at: datetime | None = None


@dataclass(frozen=True)
class Plan:
    mode: str
    start: date
    end: date
    cycle_started_at: datetime


def plan(
    checkpoint: Checkpoint | None, history: date, today: date, now: datetime, interval: int
) -> Plan:
    if checkpoint is None:
        return Plan("INICIAL", history, today, now)
    due = checkpoint.reconciled_at is None or now - checkpoint.reconciled_at >= timedelta(
        hours=interval
    )
    if checkpoint.cursor is not None or due:
        return Plan(
            "RECONCILIACION",
            min(checkpoint.cursor, today) if checkpoint.cursor is not None else history,
            today,
            checkpoint.cycle_started_at or now if checkpoint.cursor is not None else now,
        )
    return Plan("INCREMENTAL", checkpoint.covered_until or history, today, now)


def combined_mode(modes: list[str]) -> str:
    """Report the most comprehensive entity plan in the single run-level mode field."""
    return next(mode for mode in ("INICIAL", "RECONCILIACION", "INCREMENTAL") if mode in modes)


def month_chunks(start: date, end: date) -> Iterator[tuple[date, date]]:
    while start <= end:
        next_month = date(start.year + (start.month == 12), start.month % 12 + 1, 1)
        chunk_end = min(end, next_month - timedelta(days=1))
        yield start, chunk_end
        if chunk_end == end:
            break
        start = next_month
