from datetime import date

import pytest
from pydantic import ValidationError

from nexora.bootstrap.settings import Settings


def test_sync_defaults_and_legacy_environment_ignored(monkeypatch):
    monkeypatch.delenv("NEXORA_SYNC_HISTORY_START_DATE", raising=False)
    monkeypatch.delenv("NEXORA_SYNC_RECONCILIATION_INTERVAL_HOURS", raising=False)
    monkeypatch.setenv("NEXORA_SYNC_AUTO_LOOKBACK_DAYS", "0")
    settings = Settings(_env_file=None)
    assert settings.sync_history_start_date == date(2000, 1, 1)
    assert settings.sync_reconciliation_interval_hours == 24
    assert "sync_auto_lookback_days" not in Settings.model_fields
    monkeypatch.setenv("NEXORA_SYNC_HISTORY_START_DATE", "1999-02-03")
    monkeypatch.setenv("NEXORA_SYNC_RECONCILIATION_INTERVAL_HOURS", "72")
    configured = Settings(_env_file=None)
    assert configured.sync_history_start_date == date(1999, 2, 3)
    assert configured.sync_reconciliation_interval_hours == 72


@pytest.mark.parametrize("hours", [1, 720])
def test_reconciliation_interval_boundaries(hours):
    assert (
        Settings(
            _env_file=None, sync_reconciliation_interval_hours=hours
        ).sync_reconciliation_interval_hours
        == hours
    )


@pytest.mark.parametrize("hours", [0, 721])
def test_reconciliation_interval_rejects_out_of_bounds(hours):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, sync_reconciliation_interval_hours=hours)
