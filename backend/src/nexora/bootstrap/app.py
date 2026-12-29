"""Fabrica de la aplicacion FastAPI y traduccion de errores de dominio a HTTP."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from starlette.middleware.base import RequestResponseEndpoint

from nexora.billing.infrastructure.realtime.broker import Broker
from nexora.billing.infrastructure.realtime.listener import listen
from nexora.billing.presentation.http.v1.events_router import events_router
from nexora.billing.presentation.http.v1.notifications_router import notifications_router
from nexora.billing.presentation.http.v1.returns_router import returns_router
from nexora.billing.presentation.http.v1.router import MANUAL_SYNC_ROUTE, billing_router
from nexora.billing.presentation.http.v1.storage_router import storage_router
from nexora.billing.presentation.http.v1.supports_router import supports_router
from nexora.bootstrap.access_initialization import initialize_access
from nexora.bootstrap.container import Container, build_container
from nexora.bootstrap.settings import Settings, get_settings
from nexora.identity_access.domain.exceptions.identity import (
    AuthenticationThrottled,
    ConflictError,
    IncorrectCurrentPassword,
    InvalidCredentials,
    InvalidToken,
    PermissionDenied,
    RefreshTokenReused,
    ResourceNotFound,
    SessionNotActive,
)
from nexora.identity_access.presentation.http.v1.router import identity_access_router
from nexora.integration_management.application.ports import (
    ExternalQueryFailed,
    ExternalSourceUnavailable,
)
from nexora.pym_services.presentation.http.v1.router import (
    atencion_gestantes_router,
    bai_nutricion_cyd_router,
)
from nexora.statistics.application.general_consumption import GeneralConsumptionReport
from nexora.statistics.application.lab_consumption import LabConsumptionReport
from nexora.statistics.application.moderator_fees import FeeYearNotFound
from nexora.statistics.application.report import Report
from nexora.statistics.domain.filters import InvalidReportFilter
from nexora.statistics.domain.general_consumption import UnconfiguredFeeYear
from nexora.statistics.infrastructure.admissions_source import SqlServerAdmissionsSource
from nexora.statistics.infrastructure.detailed_invoices_source import (
    SqlServerConsumptionInvoicesSource,
    SqlServerDetailedInvoicesSource,
)
from nexora.statistics.infrastructure.general_billing_source import GeneralBillingSource
from nexora.statistics.infrastructure.lab_consumption_source import (
    LabConsumptionAdmissionsSource,
    LabConsumptionInvoicesSource,
)
from nexora.statistics.infrastructure.persistence.repositories import DatabaseModeratorFeeSnapshot
from nexora.statistics.presentation.http.v1.incapacities_router import incapacities_router
from nexora.statistics.presentation.http.v1.router import (
    admissions_router,
    general_billing_router,
    general_consumption_router,
    lab_consumption_router,
    management_secretariat_router,
    moderator_fees_router,
    quality_surveys_router,
    sivigila_router,
    statistics_router,
    triage_router,
    vital_signs_router,
)
from nexora.statistics.presentation.http.v1.sivigila_json_router import (
    router as sivigila_json_router,
)

#: Mensaje unico para cualquier fallo de credenciales: no revela si el usuario existe.
GENERIC_CREDENTIALS_MESSAGE = "Credenciales invalidas"


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    container: Container = app.state.container
    try:
        await initialize_access(container)
        listener = asyncio.create_task(
            listen(app.state.realtime_broker, container.database.engine.url)
        )
        try:
            yield
        finally:
            listener.cancel()
            with suppress(asyncio.CancelledError):
                await listener
    finally:
        try:
            source: GeneralBillingSource | None = getattr(app.state, "general_billing_source", None)
            if source is not None:
                await source.aclose()
        finally:
            await app.state.general_consumption_report.aclose()
            await app.state.lab_consumption_report.aclose()
            for name in (
                "quality_surveys_report",
                "management_secretariat_invoices_report",
            ):
                report = getattr(app.state, name, None)
                if report is not None:
                    await report.aclose()
            container.sqlserver.dispose()
            await container.database.dispose()


def _register_error_handlers(app: FastAPI) -> None:
    async def validation_handler(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, RequestValidationError)  # noqa: S101
        detail = [
            {key: value for key, value in error.items() if key not in {"input", "ctx"}}
            for error in exc.errors()
        ]
        if getattr(request.scope.get("route"), "name", None) == MANUAL_SYNC_ROUTE:
            messages = {
                "missing": "Este campo es obligatorio",
                "enum": "El alcance debe ser COMPLETA, ADMISIONES o TRANSACCIONES",
                "extra_forbidden": "No se permiten campos adicionales",
            }
            for error in detail:
                error["msg"] = messages.get(error["type"], error["msg"])
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, content={"detail": detail}
        )

    async def credentials_handler(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": GENERIC_CREDENTIALS_MESSAGE},
        )

    async def throttled_handler(_: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, AuthenticationThrottled)  # noqa: S101
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={"detail": str(exc)},
            headers={"Retry-After": str(exc.retry_after_seconds)},
        )

    async def unauthenticated_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": str(exc)})

    async def forbidden_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status.HTTP_403_FORBIDDEN, content={"detail": str(exc)})

    async def not_found_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status.HTTP_404_NOT_FOUND, content={"detail": str(exc)})

    async def conflict_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status.HTTP_409_CONFLICT, content={"detail": str(exc)})

    async def current_password_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": str(exc)})

    async def external_unavailable_handler(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Fuente de datos externa no disponible"},
        )

    async def external_query_handler(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            content={"detail": "No se pudo consultar la fuente de datos externa"},
        )

    async def report_filter_handler(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc)},
        )

    app.add_exception_handler(ExternalSourceUnavailable, external_unavailable_handler)
    app.add_exception_handler(ExternalQueryFailed, external_query_handler)
    app.add_exception_handler(InvalidReportFilter, report_filter_handler)
    app.add_exception_handler(UnconfiguredFeeYear, report_filter_handler)
    app.add_exception_handler(IncorrectCurrentPassword, current_password_handler)
    app.add_exception_handler(RequestValidationError, validation_handler)
    app.add_exception_handler(ResourceNotFound, not_found_handler)
    app.add_exception_handler(FeeYearNotFound, not_found_handler)
    app.add_exception_handler(ConflictError, conflict_handler)
    app.add_exception_handler(InvalidCredentials, credentials_handler)
    app.add_exception_handler(AuthenticationThrottled, throttled_handler)
    app.add_exception_handler(InvalidToken, unauthenticated_handler)
    app.add_exception_handler(SessionNotActive, unauthenticated_handler)
    app.add_exception_handler(RefreshTokenReused, unauthenticated_handler)
    app.add_exception_handler(PermissionDenied, forbidden_handler)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        docs_url=None if settings.is_production else "/docs",
        openapi_url=None if settings.is_production else "/openapi.json",
        lifespan=_lifespan,
    )
    app.state.container = build_container(settings)
    app.state.realtime_broker = Broker(app.state.container.database)
    app.state.general_billing_source = GeneralBillingSource(app.state.container.sqlserver)
    app.state.sivigila_json_report = Report(
        SqlServerDetailedInvoicesSource(app.state.container.sqlserver),
    )
    app.state.general_consumption_report = GeneralConsumptionReport(
        SqlServerConsumptionInvoicesSource(app.state.container.sqlserver),
        SqlServerAdmissionsSource(app.state.container.sqlserver),
        fees=DatabaseModeratorFeeSnapshot(app.state.container.database.session),
    )
    app.state.lab_consumption_report = LabConsumptionReport(
        LabConsumptionInvoicesSource(app.state.container.sqlserver),
        LabConsumptionAdmissionsSource(app.state.container.sqlserver),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Total-Count"],
    )

    @app.middleware("http")
    async def private_cache_control(
        request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        response = await call_next(request)
        prefix = settings.api_prefix.rstrip("/")
        if request.url.path == prefix or request.url.path.startswith(f"{prefix}/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    _register_error_handlers(app)
    app.include_router(identity_access_router, prefix=settings.api_prefix)
    app.include_router(billing_router, prefix=settings.api_prefix)
    app.include_router(storage_router, prefix=settings.api_prefix)
    app.include_router(supports_router, prefix=settings.api_prefix)
    app.include_router(returns_router, prefix=settings.api_prefix)
    app.include_router(notifications_router, prefix=settings.api_prefix)
    app.include_router(events_router, prefix=settings.api_prefix)
    app.include_router(statistics_router, prefix=settings.api_prefix)
    app.include_router(vital_signs_router, prefix=settings.api_prefix)
    app.include_router(admissions_router, prefix=settings.api_prefix)
    app.include_router(triage_router, prefix=settings.api_prefix)
    app.include_router(sivigila_router, prefix=settings.api_prefix)
    app.include_router(sivigila_json_router, prefix=settings.api_prefix)
    app.include_router(bai_nutricion_cyd_router, prefix=settings.api_prefix)
    app.include_router(atencion_gestantes_router, prefix=settings.api_prefix)
    app.include_router(general_billing_router, prefix=settings.api_prefix)
    app.include_router(incapacities_router, prefix=settings.api_prefix)
    app.include_router(general_consumption_router, prefix=settings.api_prefix)
    app.include_router(quality_surveys_router, prefix=settings.api_prefix)
    app.include_router(lab_consumption_router, prefix=settings.api_prefix)
    app.include_router(management_secretariat_router, prefix=settings.api_prefix)
    app.include_router(moderator_fees_router, prefix=settings.api_prefix)

    @app.get("/health", tags=["operacion"], summary="Estado del servicio")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app
