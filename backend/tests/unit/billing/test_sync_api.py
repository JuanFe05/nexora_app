"""Synchronization HTTP contract using the billing router's fake session."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.dialects.postgresql import dialect
from sqlalchemy.exc import IntegrityError
from tests.unit.billing import test_billing_router as billing

from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal, UserView
from nexora.shared_kernel.clock import SystemClock

http = billing.http
RUNS = billing.RUNS
SYNC_PERMISSION = billing.SYNC_PERMISSION
TOKEN = billing.TOKEN
EXECUTE = "facturacion.sincronizacion.ejecutar"
SCHEDULE = "/test-api/billing/sync/schedule"
DETAIL = f"{RUNS}/{UUID(int=1)}"
BODY = {"alcance": "ADMISIONES", "fecha_inicial": "2026-04-11", "fecha_final": "2026-04-11"}


@pytest.mark.parametrize(("method", "path"), [("POST", RUNS), ("GET", DETAIL), ("GET", SCHEDULE)])
def test_sync_routes_require_permissions(http, method, path):
    client, auth, session = http
    kwargs = {"json": BODY} if method == "POST" else {}
    response = client.request(method, path, **kwargs)
    assert response.status_code == 401
    assert response.json() == {"detail": "Falta el encabezado Authorization: Bearer"}
    for permissions in [
        {"facturacion.sync.manual"},
        {SYNC_PERMISSION} if method == "POST" else {EXECUTE},
    ]:
        auth.permissions = frozenset(permissions)
        response = client.request(method, path, headers=TOKEN, **kwargs)
        assert response.status_code == 403
        assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert session.calls == []


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("fecha_inicial", ..., "Este campo es obligatorio"),
        ("fecha_final", ..., "Este campo es obligatorio"),
        ("fecha_inicial", "2026-04-31", "Debe ser una fecha válida en formato AAAA-MM-DD"),
        ("fecha_inicial", "2026-04-11T00:00:00", "Debe ser una fecha válida en formato AAAA-MM-DD"),
        ("fecha_final", 20260411, "Debe ser una fecha válida en formato AAAA-MM-DD"),
        ("fecha_final", "2026-04-10", "La fecha final no puede ser anterior a la fecha inicial"),
        ("alcance", "OTRO", "El alcance debe ser COMPLETA, ADMISIONES o TRANSACCIONES"),
        ("estado", "SUCCESS", "No se permiten campos adicionales"),
    ],
)
def test_invalid_manual_requests_do_not_query_billing(http, field, value, message):
    client, auth, session = http
    auth.permissions = frozenset({EXECUTE})
    body = BODY.copy()
    if value is ...:
        body.pop(field)
    else:
        body[field] = value
    response = client.post(RUNS, headers=TOKEN, json=body)
    assert response.status_code == 422
    assert [(item["loc"], item["msg"]) for item in response.json()["detail"]] == [
        (["body", field], message)
    ]
    assert session.calls == []


def test_manual_request_commits_pending_run_for_authenticated_user(http, monkeypatch):
    client, auth, session = http
    user_id = UUID(int=23)
    now = datetime(2026, 4, 12, 11, tzinfo=UTC)
    expected = {
        "id": UUID(int=1),
        "consulta": "ADMISIONES",
        "tipo_ejecucion": "MANUAL",
        "estado": "PENDING",
        "fecha_inicio_ventana": "2026-04-11",
        "fecha_fin_ventana": "2026-04-11",
        "solicitada_en": now,
        "iniciada_en": None,
        "finalizada_en": None,
        "leidos": 0,
        "insertados": 0,
        "actualizados": 0,
        "sin_cambios": 0,
        "eliminados": 0,
        "modo": None,
        "estrategia_deteccion": None,
        "con_error": 0,
        "mensaje_error": None,
    }

    async def authenticate(_):
        return AuthenticatedPrincipal(
            user=UserView(user_id, "writer", "writer@example.test", "Billing Writer"),
            session_id=UUID(int=24),
            roles=(),
            permissions=frozenset({EXECUTE}),
        )

    async def execute(statement):
        assert statement.is_insert
        params = statement.compile(dialect=dialect()).params
        assert params["id_usuario_solicita"] == user_id
        assert params["consulta"] == "ADMISIONES"
        assert params["tipo_ejecucion"] == "MANUAL"
        assert params["estado"] == "PENDING"
        assert params["fecha_inicio_ventana"].isoformat() == BODY["fecha_inicial"]
        assert params["fecha_fin_ventana"].isoformat() == BODY["fecha_final"]
        session.calls.append("insert")
        return SimpleNamespace(mappings=lambda: SimpleNamespace(one=lambda: expected))

    async def commit():
        session.calls.append("commit")

    monkeypatch.setattr(auth, "execute", authenticate)
    monkeypatch.setattr(session, "execute", execute)
    monkeypatch.setattr(session, "commit", commit, raising=False)
    response = client.post(RUNS, headers=TOKEN, json=BODY)
    assert response.status_code == 202
    assert response.json() == expected | {
        "id": str(UUID(int=1)),
        "solicitada_en": "2026-04-12T11:00:00Z",
    }
    assert session.calls == ["insert", "commit"]


@pytest.mark.parametrize(
    ("constraint", "status"),
    [("uq_ejecuciones_sincronizacion_activa", 409), ("unrelated_unique_constraint", 500)],
)
def test_only_active_sync_index_violation_becomes_conflict(http, monkeypatch, constraint, status):
    client, auth, session = http
    auth.permissions = frozenset({EXECUTE})

    class PostgresDuplicate(UniqueViolation):
        @property
        def diag(self):
            return SimpleNamespace(constraint_name=constraint)

    async def execute(statement):
        assert statement.is_insert
        session.calls.append("insert")
        raise IntegrityError("INSERT ...", {}, PostgresDuplicate())

    async def rollback():
        session.calls.append("rollback")

    monkeypatch.setattr(session, "execute", execute)
    monkeypatch.setattr(session, "rollback", rollback, raising=False)
    monkeypatch.setattr(client._transport, "raise_server_exceptions", False)
    response = client.post(RUNS, headers=TOKEN, json=BODY)
    assert response.status_code == status
    if status == 409:
        assert response.json() == {"detail": "Ya hay una sincronización en curso o pendiente"}
    else:
        assert response.text == "Internal Server Error"
    assert session.calls == ["insert", "rollback"]


def test_detail_validates_uuid_and_returns_not_found(http, monkeypatch):
    client, _, session = http

    async def execute(statement):
        session.calls.append(statement)
        return SimpleNamespace(mappings=lambda: SimpleNamespace(one_or_none=lambda: None))

    monkeypatch.setattr(session, "execute", execute)
    response = client.get(f"{RUNS}/invalid", headers=TOKEN)
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", "run_id"]
    assert session.calls == []
    response = client.get(DETAIL, headers=TOKEN)
    assert response.status_code == 404
    assert response.json() == {"detail": "Ejecución de sincronización no encontrada"}
    assert len(session.calls) == 1


@pytest.mark.parametrize(
    ("minute", "age", "auto", "worker_auto", "poll", "state", "day"),
    [
        (59, 30, True, True, 5, "ACTIVA", 12),
        (0, 31, True, True, 5, "INACTIVA", 13),
        (1, 60, True, True, 20, "ACTIVA", 13),
        (59, None, True, True, 5, "INACTIVA", 12),
        (59, 0, False, True, 5, "INACTIVA", 12),
        (59, 0, True, False, 5, "INACTIVA", 12),
    ],
)
def test_schedule_uses_local_time_and_worker_health(
    http, monkeypatch, minute, age, auto, worker_auto, poll, state, day
):
    client, _, session = http
    now = datetime(2026, 4, 12, 10 if minute == 59 else 11, minute, tzinfo=UTC)
    heartbeat = None if age is None else now - timedelta(seconds=age)
    monkeypatch.setattr(SystemClock, "now", lambda _: now)
    settings = client.app.state.container.settings
    monkeypatch.setattr(settings, "sync_auto_enabled", auto)
    monkeypatch.setattr(settings, "sync_poll_interval_seconds", poll)

    async def execute(statement):
        assert statement.is_select
        row = (
            None
            if heartbeat is None
            else {"last_heartbeat_at": heartbeat, "automatic_enabled": worker_auto}
        )
        return SimpleNamespace(mappings=lambda: SimpleNamespace(one_or_none=lambda: row))

    from nexora.billing.infrastructure.repositories.read import SqlAlchemyBillingReadRepository

    async def reconciliation_state(self):
        return {}, None

    monkeypatch.setattr(
        SqlAlchemyBillingReadRepository, "get_reconciliation_state", reconciliation_state
    )
    monkeypatch.setattr(session, "execute", execute)
    response = client.get(SCHEDULE, headers=TOKEN)
    assert response.status_code == 200
    assert response.json() == {
        "estado": state,
        "frecuencia": "DIARIA",
        "hora_programada": "06:00",
        "zona_horaria": "America/Bogota",
        "proxima_ejecucion": f"2026-04-{day}T06:00:00-05:00",
        "ultimo_latido": None
        if heartbeat is None
        else heartbeat.isoformat().replace("+00:00", "Z"),
        "tipo_sincronizacion": "INICIAL",
        "estrategia_deteccion": "RECONCILIACION_HASH",
        "cambio_tracking_disponible": None,
        "intervalo_reconciliacion_horas": 24,
        "ultima_ejecucion_exitosa": None,
        "ultima_reconciliacion_completa": None,
        "ultimo_resultado": None,
    }


@pytest.mark.parametrize("mode", ["INICIAL", "INCREMENTAL", "RECONCILIACION"])
def test_schedule_reports_next_mode_and_last_success_counters(http, monkeypatch, mode):
    from datetime import date

    from nexora.billing.domain.reconciliation import Checkpoint
    from nexora.billing.infrastructure.repositories.read import SqlAlchemyBillingReadRepository

    client, _, _ = http
    now = datetime(2026, 4, 12, 10, tzinfo=UTC)
    monkeypatch.setattr(SystemClock, "now", lambda _: now)
    latest = {
        "iniciada_en": now - timedelta(hours=1),
        "insertados": 2,
        "actualizados": 3,
        "sin_cambios": 4,
        "eliminados": 5,
        "con_error": 0,
        "cambio_tracking_disponible": False,
    }
    cp = Checkpoint(
        covered_until=date(2026, 4, 11),
        reconciled_at=now if mode == "INCREMENTAL" else now - timedelta(days=2),
    )
    saved = {} if mode == "INICIAL" else {"admisiones": cp, "transacciones": cp}

    async def heartbeat(self):
        return None

    async def reconciliation(self):
        return saved, latest

    monkeypatch.setattr(SqlAlchemyBillingReadRepository, "get_worker_heartbeat", heartbeat)
    monkeypatch.setattr(SqlAlchemyBillingReadRepository, "get_reconciliation_state", reconciliation)
    response = client.get(SCHEDULE, headers=TOKEN)
    assert response.status_code == 200
    body = response.json()
    assert body["tipo_sincronizacion"] == mode
    assert body["estrategia_deteccion"] == "RECONCILIACION_HASH"
    assert body["cambio_tracking_disponible"] is False
    assert body["ultima_ejecucion_exitosa"] == latest["iniciada_en"].isoformat().replace(
        "+00:00", "Z"
    )
    assert body["ultimo_resultado"] == {
        "nuevos": 2,
        "modificados": 3,
        "sin_cambios": 4,
        "eliminados": 5,
        "errores": 0,
    }
    assert "dias_solapamiento" not in body
