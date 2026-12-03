"""Shutdown closes lazily retained administrative reports."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI

from nexora.bootstrap.app import _lifespan


@pytest.mark.parametrize("retained", [False, True])
async def test_shutdown_closes_retained_reports(monkeypatch: pytest.MonkeyPatch,
                                               retained: bool) -> None:
    monkeypatch.setattr("nexora.bootstrap.app.initialize_access", AsyncMock())
    app = FastAPI()
    container = SimpleNamespace(
        sqlserver=SimpleNamespace(dispose=Mock()),
        database=SimpleNamespace(dispose=AsyncMock()),
    )
    app.state.container = container
    reports = [SimpleNamespace(aclose=AsyncMock()) for _ in range(5)]
    app.state.general_billing_source = reports[0]
    app.state.general_consumption_report = reports[1]
    app.state.lab_consumption_report = reports[2]
    if retained:
        app.state.quality_surveys_report = reports[3]
        app.state.management_secretariat_invoices_report = reports[4]
    async with _lifespan(app):
        for report in reports:
            report.aclose.assert_not_awaited()
    for report in reports[:5 if retained else 3]:
        report.aclose.assert_awaited_once_with()
    container.sqlserver.dispose.assert_called_once_with()
    container.database.dispose.assert_awaited_once_with()
