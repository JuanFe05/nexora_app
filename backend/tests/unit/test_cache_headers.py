"""Cache policy through the application factory, without database startup."""

from collections.abc import AsyncIterator

import pytest
from fastapi.responses import JSONResponse, StreamingResponse
from httpx import ASGITransport, AsyncClient

from nexora.bootstrap.app import create_app
from nexora.bootstrap.settings import Settings
from nexora.identity_access.presentation.http.v1.dependencies.auth import get_db_session


@pytest.fixture
async def app():
    app = create_app(Settings(_env_file=None, environment="testing"))
    try:
        yield app
    finally:
        app.state.container.sqlserver.dispose()
        await app.state.container.database.dispose()


async def test_private_and_auth_responses_are_not_stored(app):

    async def no_database_session() -> AsyncIterator[None]:
        yield None

    app.dependency_overrides[get_db_session] = no_database_session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        private = await client.get("/api/v1/users")
        auth = await client.get("/api/v1/auth/me")
    for response in (private, auth):
        assert response.status_code == 401
        assert response.json() == {"detail": "Falta el encabezado Authorization: Bearer"}
        assert response.headers.get("Cache-Control") == "no-store"


async def test_explicit_report_and_stream_cache_policies_are_preserved(app):
    @app.get("/api/v1/cache-report")
    async def report():
        return JSONResponse({"total": 1}, headers={"Cache-Control": "no-store"})

    @app.get("/api/v1/cache-stream")
    async def stream():
        return StreamingResponse(
            iter(["event: ready\ndata: {}\n\n"]),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache"},
        )

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        report_response = await client.get("/api/v1/cache-report")
        stream_response = await client.get("/api/v1/cache-stream")
    assert report_response.status_code == 200
    assert report_response.json() == {"total": 1}
    assert report_response.headers["Cache-Control"] == "no-store"
    assert stream_response.status_code == 200
    assert stream_response.text == "event: ready\ndata: {}\n\n"
    assert stream_response.headers["Cache-Control"] == "no-cache"


async def test_prefix_boundary_errors_and_preflight(app):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        health = await client.get("/health")
        outside = await client.get("/api/v10/missing")
        for path in ("/api/v1", "/api/v1/missing"):
            missing = await client.get(path)
            assert missing.status_code == 404
            assert missing.json() == {"detail": "Not Found"}
            assert missing.headers["Cache-Control"] == "no-store"
        preflight = await client.options(
            "/api/v1/users",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert "Cache-Control" not in health.headers
    assert outside.status_code == 404
    assert "Cache-Control" not in outside.headers
    assert preflight.status_code == 200
    assert preflight.text == "OK"
    assert preflight.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert preflight.headers["Cache-Control"] == "no-store"
