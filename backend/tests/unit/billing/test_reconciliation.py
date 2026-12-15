from datetime import UTC, date, datetime, timedelta

from nexora.billing.domain.reconciliation import Checkpoint, month_chunks, plan

NOW = datetime(2026, 3, 10, tzinfo=UTC)
HISTORY = date(2000, 1, 1)


def test_initial_reads_full_history():
    p = plan(None, HISTORY, NOW.date(), NOW, 24)
    assert (p.mode, p.start, p.end) == ("INICIAL", HISTORY, NOW.date())


def test_reconciliation_due_and_resume_without_lookback():
    checkpoint = Checkpoint(covered_until=date(2026, 3, 9), reconciled_at=NOW)
    assert plan(checkpoint, HISTORY, NOW.date(), NOW, 24).mode == "INCREMENTAL"
    assert plan(checkpoint, HISTORY, NOW.date(), NOW, 24).start == date(2026, 3, 9)
    due = Checkpoint(reconciled_at=NOW - timedelta(hours=24))
    assert plan(due, HISTORY, NOW.date(), NOW, 24).mode == "RECONCILIACION"
    resume = Checkpoint(cursor=date(2001, 2, 1), cycle_started_at=NOW)
    p = plan(resume, HISTORY, NOW.date(), NOW, 24)
    assert (p.mode, p.start, p.cycle_started_at) == ("RECONCILIACION", resume.cursor, NOW)


def test_calendar_month_chunks_keep_exact_boundaries():
    assert list(month_chunks(date(2024, 1, 15), date(2024, 3, 2))) == [
        (date(2024, 1, 15), date(2024, 1, 31)),
        (date(2024, 2, 1), date(2024, 2, 29)),
        (date(2024, 3, 1), date(2024, 3, 2)),
    ]
