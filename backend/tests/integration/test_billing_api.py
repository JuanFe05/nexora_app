"""Billing API with the real IAM and PostgreSQL repositories."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    CompanyModel,
    CompanyTypeModel,
    DocumentTypeModel,
    ManagementStatusModel,
    PatientModel,
    SexModel,
    SourceStatusModel,
    SyncRunDetailModel,
    SyncRunModel,
    SyncWorkerStateModel,
    TransactionModel,
)
from nexora.identity_access.presentation.http.v1.dependencies.auth import get_db_session
from tests.integration.conftest import Seeder
from tests.integration.test_iam_administration import assign_seeded_role, login

CATALOGS = "/api/v1/billing/catalogs"
RUNS = "/api/v1/billing/sync/runs"
SCHEDULE = "/api/v1/billing/sync/schedule"
MANUAL_BODY = {"alcance": "ADMISIONES", "fecha_inicial": "2026-04-11", "fecha_final": "2026-04-12"}
MOMENT = datetime(2026, 4, 12, 10, tzinfo=UTC)
DECEMBER = {"fecha_inicial": "2026-12-01", "fecha_final": "2026-12-31"}


async def role_headers(client: AsyncClient, seeder: Seeder, db: AsyncSession, role: str):
    user = await seeder.create_user()
    await assign_seeded_role(db, user, role)
    return await login(client, "jperez")


@pytest.fixture
async def admin(client: AsyncClient, seeder: Seeder, db_session: AsyncSession):
    return await role_headers(client, seeder, db_session, "ADMINISTRADOR")


@pytest.fixture
async def billing_db(admin, app: FastAPI, db_session: AsyncSession) -> AsyncIterator[AsyncSession]:
    # Keep fixture rows in a transaction shared with HTTP reads, without committing the rows.
    connection = await db_session.connection()

    async def session_for_request() -> AsyncIterator[AsyncSession]:
        async with AsyncSession(
            bind=connection, join_transaction_mode="create_savepoint"
        ) as session:
            yield session

    app.dependency_overrides[get_db_session] = session_for_request
    try:
        yield db_session
    finally:
        app.dependency_overrides.pop(get_db_session)
        await db_session.rollback()


@pytest.fixture
async def committed_billing_requests(app: FastAPI, billing_db: AsyncSession):
    """Commit setup, then rendezvous real request sessions on distinct connections.

    Use only around the concurrent requests: each participant must reach the database
    dependency. The normal clean_tables fixture removes committed billing rows at teardown.
    """
    previous = app.dependency_overrides[get_db_session]

    @asynccontextmanager
    async def independent_requests(parties: int = 2):
        barrier = asyncio.Barrier(parties)
        backend_pids = []
        await billing_db.commit()

        async def session_for_request():
            async for session in get_db_session(app.state.container):
                backend_pids.append(
                    (await session.execute(text("SELECT pg_backend_pid()"))).scalar_one()
                )
                await asyncio.wait_for(barrier.wait(), timeout=15)
                yield session

        app.dependency_overrides[get_db_session] = session_for_request
        try:
            yield backend_pids
        finally:
            # Committing setup closed the old shared connection; later HTTP checks
            # must also use normal request sessions, without the rendezvous barrier.
            app.dependency_overrides[get_db_session] = get_db_session

    try:
        yield independent_requests
    finally:
        app.dependency_overrides[get_db_session] = previous


async def test_without_token_or_read_permission(client, seeder, db_session):
    paths = (f"{CATALOGS}/empresas", RUNS, f"{RUNS}/{UUID(int=1)}", SCHEDULE)
    assert (await client.post(RUNS, json=MANUAL_BODY)).status_code == 401
    for path in paths:
        response = await client.get(path)
        assert response.status_code == 401
        assert response.json() == {"detail": "Falta el encabezado Authorization: Bearer"}
    headers = await role_headers(client, seeder, db_session, "COOR_FACTURACION")
    assert (await client.post(RUNS, headers=headers, json=MANUAL_BODY)).status_code == 403
    for path in paths:
        response = await client.get(path, headers=headers)
        assert response.status_code == 403
        assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}


async def test_history_permission_does_not_allow_manual_execution(client, seeder):
    user_id = await seeder.create_user()
    await seeder.grant_role(
        user_id, role_code="BILLING_READER", permissions=("facturacion.sincronizacion.ver",)
    )
    headers = await login(client, "jperez")
    result = await client.get(RUNS, headers=headers)
    assert result.status_code == 200
    empty_page = {"items": [], "total": 0, "limit": 50, "offset": 0}
    assert result.json() == empty_page
    denied = await client.post(RUNS, headers=headers, json=MANUAL_BODY)
    assert denied.status_code == 403
    assert denied.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert (await client.get(RUNS, headers=headers)).json() == empty_page


async def test_empty_pages_and_invalid_queries(client, admin):
    for path in (f"{CATALOGS}/empresas", RUNS):
        response = await client.get(path, headers=admin)
        assert response.status_code == 200
        assert response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}
        for param, value in (("limit", 0), ("limit", 201), ("offset", -1)):
            response = await client.get(path, headers=admin, params={param: value})
            assert response.status_code == 422
            assert [error["loc"] for error in response.json()["detail"]] == [["query", param]]
    response = await client.get(f"{CATALOGS}/not-a-catalog", headers=admin)
    assert response.status_code == 404
    assert response.json() == {"detail": "Catálogo de facturación no encontrado"}


async def test_companies_filter_count_sort_and_page(client, admin, billing_db):
    kind = CompanyTypeModel(source_id=51, description="Aseguradora")
    billing_db.add(kind)
    await billing_db.flush()
    billing_db.add_all(
        [
            CompanyModel(source_id=3, name="Zeta", tax_id="xxAcME", synced_at=MOMENT),
            CompanyModel(source_id=1, name="Acme", company_type_id=kind.id, id=UUID(int=1)),
            CompanyModel(source_id=2, name="Acme", id=UUID(int=2)),
            CompanyModel(source_id=4, name="Excluded"),
        ]
    )
    await billing_db.flush()
    url = f"{CATALOGS}/empresas"
    response = await client.get(url, headers=admin, params={"q": "aCmE", "limit": 1})
    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "id": str(UUID(int=1)),
                "id_origen": 1,
                "nit_empresa": None,
                "nombre_empresa": "Acme",
                "tipo_empresa": "Aseguradora",
                "fecha_sincronizacion": None,
            }
        ],
        "total": 3,
        "limit": 1,
        "offset": 0,
    }
    response = await client.get(url, headers=admin, params={"q": "ACME", "limit": 2, "offset": 1})
    assert response.status_code == 200
    page = response.json()
    assert (page["total"], page["limit"], page["offset"]) == (3, 2, 1)
    assert [item["id_origen"] for item in page["items"]] == [2, 3]
    assert page["items"][1]["tipo_empresa"] is None
    assert datetime.fromisoformat(page["items"][1]["fecha_sincronizacion"]) == MOMENT
    response = await client.get(url, headers=admin, params={"q": "ACME", "offset": 10})
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 3, "limit": 50, "offset": 10}
    response = await client.get(url, headers=admin, params={"q": "%"})
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}


async def test_patients_filter_by_names_surnames_and_document(client, admin, billing_db):
    doc = DocumentTypeModel(code="TEST", description="Test document")
    sex = SexModel(code="TEST", description="Test sex")
    billing_db.add_all([doc, sex])
    await billing_db.flush()
    patients = [
        PatientModel(
            document_type_id=doc.id,
            document_number="A02",
            first_name="Ana",
            first_surname="Lopez",
            second_surname="Rios",
        ),
        PatientModel(
            document_type_id=doc.id,
            document_number="A01",
            first_name="Ana",
            middle_name="Luz",
            first_surname="Lopez",
            sex_id=sex.id,
            birth_date=date(1990, 1, 2),
            phone="555",
        ),
        PatientModel(
            document_type_id=doc.id, document_number="A04", first_name="Zoe", first_surname="Abad"
        ),
        PatientModel(
            document_type_id=doc.id, document_number="A03", first_name="Zoe", first_surname="Lopez"
        ),
    ]
    billing_db.add_all(patients)
    await billing_db.flush()
    url = f"{CATALOGS}/pacientes"
    for query, documents in [
        ("a0", ["A04", "A01", "A02", "A03"]),
        ("aNA", ["A01", "A02"]),
        ("lOpEz", ["A01", "A02", "A03"]),
        ("rIoS", ["A02"]),
        ("LuZ", ["A01"]),
    ]:
        response = await client.get(url, headers=admin, params={"q": query})
        assert response.status_code == 200
        page = response.json()
        assert page["total"] == len(documents)
        assert [item["numero_documento"] for item in page["items"]] == documents
    assert page["items"] == [
        {
            "id": str(patients[1].id),
            "id_origen": None,
            "tipo_documento": "TEST",
            "numero_documento": "A01",
            "primer_nombre": "Ana",
            "segundo_nombre": "Luz",
            "primer_apellido": "Lopez",
            "segundo_apellido": None,
            "fecha_nacimiento": "1990-01-02",
            "sexo": "TEST",
            "telefono": "555",
            "fecha_sincronizacion": None,
        }
    ]


async def test_reference_catalog_fields_order_and_ignored_search(client, admin, billing_db):
    for catalog, model, label, has_code in (
        ("tipos-empresas", CompanyTypeModel, "description", False),
        ("tipos-documentos", DocumentTypeModel, "description", True),
        ("sexos", SexModel, "description", True),
        ("estados-origen", SourceStatusModel, "name", True),
    ):
        for pk, name in ((1, "Zulu"), (3, "Alpha"), (2, "Alpha")):
            attrs = {label: name, "source_id": pk, "id": UUID(int=pk)}
            if has_code:
                attrs["code"] = f"T{pk}"
            billing_db.add(model(**attrs))
        await billing_db.flush()
        response = await client.get(f"{CATALOGS}/{catalog}", headers=admin, params={"q": "absent"})
        assert response.status_code == 200
        field = "descripcion" if label == "description" else "nombre"
        assert response.json() == {
            "items": [
                {
                    "id": str(UUID(int=pk)),
                    "id_origen": pk,
                    field: name,
                    "fecha_sincronizacion": None,
                    **({"codigo": f"T{pk}"} if has_code else {}),
                }
                for pk, name in ((2, "Alpha"), (3, "Alpha"), (1, "Zulu"))
            ],
            "total": 3,
            "limit": 50,
            "offset": 0,
        }


async def test_sync_history_orders_descending_with_pk_tie_break(client, admin, billing_db):
    older = MOMENT.replace(day=11)
    billing_db.add_all(
        [
            SyncRunModel(
                id=UUID(int=1),
                query="COMPLETA",
                status="SUCCESS",
                requested_at=older,
                started_at=MOMENT,
            ),
            SyncRunModel(
                id=UUID(int=3),
                query="ADMISIONES",
                status="FAILED",
                requested_at=MOMENT,
                run_type="AUTOMATICA",
                scheduled_date=MOMENT.date(),
            ),
            SyncRunModel(
                id=UUID(int=2),
                query="TRANSACCIONES",
                status="PARTIAL",
                requested_at=MOMENT,
                started_at=older,
                window_start=date(2026, 4, 1),
                window_end=date(2026, 4, 11),
                finished_at=MOMENT,
                read_count=8,
                inserted_count=1,
                updated_count=2,
                unchanged_count=3,
                error_count=2,
                error_message="Falló una parte",
            ),
        ]
    )
    await billing_db.flush()
    response = await client.get(RUNS, headers=admin, params={"limit": 2})
    assert response.status_code == 200
    page = response.json()
    assert (page["total"], page["limit"], page["offset"]) == (3, 2, 0)
    assert [item["id"] for item in page["items"]] == [str(UUID(int=2)), str(UUID(int=3))]
    assert page["items"][0] == {
        "id": str(UUID(int=2)),
        "consulta": "TRANSACCIONES",
        "estado": "PARTIAL",
        "fecha_inicio_ventana": "2026-04-01",
        "fecha_fin_ventana": "2026-04-11",
        "tipo_ejecucion": "MANUAL",
        "solicitada_en": "2026-04-12T10:00:00Z",
        "iniciada_en": "2026-04-11T10:00:00Z",
        "finalizada_en": "2026-04-12T10:00:00Z",
        "leidos": 8,
        "insertados": 1,
        "actualizados": 2,
        "sin_cambios": 3,
        "con_error": 2,
        "mensaje_error": "Falló una parte",
        "eliminados": 0,
        "modo": None,
        "estrategia_deteccion": None,
    }
    assert page["items"][1]["tipo_ejecucion"] == "AUTOMATICA"
    assert page["items"][1]["iniciada_en"] is None
    response = await client.get(RUNS, headers=admin, params={"offset": 2})
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [str(UUID(int=1))]
    billing_db.add_all(
        [
            SyncRunDetailModel(
                run_id=UUID(int=2),
                entity="transacciones",
                order=8,
                status="FAILED",
                error_message="Error de origen",
                error_count=2,
            ),
            SyncRunDetailModel(run_id=UUID(int=2), entity="pacientes", order=6, status="SUCCESS"),
        ]
    )
    await billing_db.flush()
    response = await client.get(f"{RUNS}/{UUID(int=2)}", headers=admin)
    assert response.status_code == 200
    run = response.json()
    details = run.pop("detalle")
    assert run == page["items"][0]
    assert details == [
        {
            "entidad": "pacientes",
            "orden": 6,
            "estado": "SUCCESS",
            "leidos": 0,
            "insertados": 0,
            "actualizados": 0,
            "sin_cambios": 0,
            "con_error": 0,
            "mensaje_error": None,
            "eliminados": 0,
            "iniciada_en": None,
            "finalizada_en": None,
        },
        {
            "entidad": "transacciones",
            "orden": 8,
            "estado": "FAILED",
            "leidos": 0,
            "insertados": 0,
            "actualizados": 0,
            "sin_cambios": 0,
            "con_error": 2,
            "mensaje_error": "Error de origen",
            "eliminados": 0,
            "iniciada_en": None,
            "finalizada_en": None,
        },
    ]


async def test_manual_sync_queue_and_conflicts(client, admin, billing_db):
    me = await client.get("/api/v1/auth/me", headers=admin)
    assert me.status_code == 200
    user_id = UUID(me.json()["usuario"]["id"])
    invalid_requests = [
        {"alcance": "ADMISIONES", "fecha_inicial": "2026-04-11"},
        MANUAL_BODY | {"fecha_inicial": "04/11/2026"},
        MANUAL_BODY | {"fecha_final": "2026-04-10"},
        MANUAL_BODY | {"alcance": "OTRO"},
    ]
    for body in invalid_requests:
        response = await client.post(RUNS, headers=admin, json=body)
        assert response.status_code == 422
        assert (await client.get(RUNS, headers=admin)).json()["total"] == 0

    response = await client.post(RUNS, headers=admin, json=MANUAL_BODY)
    assert response.status_code == 202
    run = response.json()
    assert run == {
        "id": run["id"],
        "consulta": "ADMISIONES",
        "tipo_ejecucion": "MANUAL",
        "estado": "PENDING",
        "fecha_inicio_ventana": "2026-04-11",
        "fecha_fin_ventana": "2026-04-12",
        "solicitada_en": run["solicitada_en"],
        "iniciada_en": None,
        "finalizada_en": None,
        "leidos": 0,
        "insertados": 0,
        "actualizados": 0,
        "sin_cambios": 0,
        "con_error": 0,
        "mensaje_error": None,
        "eliminados": 0,
        "modo": None,
        "estrategia_deteccion": None,
    }
    assert datetime.fromisoformat(run["solicitada_en"]).tzinfo is not None
    stored = await billing_db.get(SyncRunModel, UUID(run["id"]))
    assert stored.requested_by_user_id == user_id
    for state in ("PENDING", "RUNNING"):
        stored.status = state
        await billing_db.flush()
        conflict = await client.post(RUNS, headers=admin, json=MANUAL_BODY)
        assert conflict.status_code == 409
        assert conflict.json() == {"detail": "Ya hay una sincronización en curso o pendiente"}
        history = (await client.get(RUNS, headers=admin)).json()
        assert history["total"] == 1
        assert history["items"] == [run | {"estado": state}]

    stored.status = "SUCCESS"
    await billing_db.flush()
    same_day = MANUAL_BODY | {"alcance": "TRANSACCIONES", "fecha_final": "2026-04-11"}
    response = await client.post(RUNS, headers=admin, json=same_day)
    assert response.status_code == 202
    assert response.json()["fecha_fin_ventana"] == response.json()["fecha_inicio_ventana"]
    assert (await client.get(RUNS, headers=admin)).json()["total"] == 2


async def test_schedule_reads_worker_heartbeat(client, admin, billing_db):
    response = await client.get(SCHEDULE, headers=admin)
    assert response.status_code == 200
    assert response.json()["estado"] == "INACTIVA"
    assert response.json()["ultimo_latido"] is None
    now = datetime.now(UTC)
    billing_db.add(
        SyncWorkerStateModel(id=1, last_heartbeat_at=now, started_at=now, automatic_enabled=True)
    )
    await billing_db.flush()
    response = await client.get(SCHEDULE, headers=admin)
    assert response.status_code == 200
    assert response.json()["estado"] == "ACTIVA"
    assert datetime.fromisoformat(response.json()["ultimo_latido"]) == now


async def _operational_rows(db: AsyncSession) -> None:
    doc = DocumentTypeModel(code="CC", description="Cedula")
    company = CompanyModel(source_id=7, name="EPS Norte")
    state = SourceStatusModel(code="1", name="ABIERTO")
    db.add_all([doc, company, state])
    await db.flush()
    patient = PatientModel(
        document_type_id=doc.id,
        document_number="1059984442",
        first_name="Sari",
        first_surname="Alegria",
        second_surname="Ortiz",
    )
    db.add(patient)
    await db.flush()
    common = {"company_id": company.id, "patient_id": patient.id, "source_status_id": state.id}
    db.add_all(
        [
            AdmissionModel(
                source_id=10,
                admission_number="79307",
                invoice_number="SF-1, FE01-2",
                admission_date=datetime(2026, 12, 1, 8, tzinfo=UTC),
                total_value=Decimal("1500.000"),
                synced_at=MOMENT,
                **common,
            ),
            AdmissionModel(
                source_id=11,
                admission_number="79308",
                admission_date=datetime(2026, 12, 2, 8, tzinfo=UTC),
                total_value=Decimal("99.500"),
                **common,
            ),
            TransactionModel(
                source_id=20,
                transaction_number="277923",
                invoice_number="SF-17822",
                transaction_date=datetime(2026, 12, 1, 9, tzinfo=UTC),
                total_value=Decimal("114800.000"),
                patient_paid_value=Decimal("0.000"),
                **common,
            ),
            TransactionModel(
                source_id=21,
                transaction_number="277924",
                transaction_date=datetime(2026, 12, 3, 9, tzinfo=UTC),
                total_value=Decimal("100.000"),
                patient_paid_value=Decimal("30.000"),
                **common,
            ),
        ]
    )
    await db.flush()


async def test_admissions_and_transactions_catalogs(client, admin, billing_db):
    await _operational_rows(billing_db)
    admissions = (await client.get(f"{CATALOGS}/admisiones", headers=admin, params=DECEMBER)).json()
    assert admissions["total"] == 2
    newest, oldest = admissions["items"]
    assert newest["numero_admision"] == "79308" and oldest["numero_admision"] == "79307"
    assert set(oldest) == {
        "id",
        "id_origen",
        "numero_admision",
        "fecha_admision",
        "numero_factura",
        "empresa",
        "tipo_documento",
        "numero_documento",
        "paciente",
        "estado_origen",
        "estado_gestion",
        "valor_total",
        "fecha_entrega_soportes",
        "usuario_envio_soportes",
        "fecha_sincronizacion",
    }
    assert oldest["paciente"] == "Sari Alegria Ortiz"
    assert (oldest["empresa"], oldest["tipo_documento"]) == ("EPS Norte", "CC")
    # An invoice number turns the stored «Pendiente» into «Entregado»; no invoice keeps it.
    assert (oldest["estado_origen"], oldest["estado_gestion"]) == ("ABIERTO", "Entregado")
    assert newest["estado_gestion"] == "Pendiente"
    assert (oldest["fecha_entrega_soportes"], oldest["usuario_envio_soportes"]) == (None, None)
    assert oldest["valor_total"] == 1500 and isinstance(oldest["valor_total"], int)
    assert newest["valor_total"] == 99.5 and isinstance(newest["valor_total"], float)
    assert oldest["numero_factura"] == "SF-1, FE01-2" and newest["numero_factura"] is None

    transactions = (
        await client.get(f"{CATALOGS}/transacciones", headers=admin, params=DECEMBER)
    ).json()
    assert [i["numero_transaccion"] for i in transactions["items"]] == ["277924", "277923"]
    first = transactions["items"][1]
    assert set(first) >= {"valor_liquidado_paciente", "valor_cargo_entidad", "numero_factura"}
    assert (first["valor_total"], first["valor_liquidado_paciente"]) == (114800, 0)
    assert first["valor_cargo_entidad"] == 114800 and first["numero_factura"] == "SF-17822"
    assert transactions["items"][0]["valor_cargo_entidad"] == 70


async def test_admissions_and_transactions_search_and_paging(client, admin, billing_db):
    await _operational_rows(billing_db)
    for term, expected in (
        ("79307", 1),
        ("sf-1", 1),
        ("norte", 2),
        ("1059984", 2),
        ("sari", 2),
        ("alegria", 2),
        ("nada", 0),
    ):
        response = await client.get(
            f"{CATALOGS}/admisiones", headers=admin, params=DECEMBER | {"q": term}
        )
        assert response.json()["total"] == expected, term
    for term, expected in (("277924", 1), ("17822", 1), ("EPS", 2), ("ortiz", 2), ("zzz", 0)):
        response = await client.get(
            f"{CATALOGS}/transacciones", headers=admin, params=DECEMBER | {"q": term}
        )
        assert response.json()["total"] == expected, term
    page = (
        await client.get(
            f"{CATALOGS}/admisiones", headers=admin, params=DECEMBER | {"limit": 1, "offset": 1}
        )
    ).json()
    assert (page["total"], len(page["items"]), page["offset"]) == (2, 1, 1)
    assert page["items"][0]["numero_admision"] == "79307"


async def test_admissions_and_transactions_apply_optional_filters(client, admin, billing_db):
    await _operational_rows(billing_db)
    states = {
        row.code: str(row.id)
        for row in (await billing_db.execute(select(SourceStatusModel))).scalars()
    }
    other = SourceStatusModel(code="9", name="OTRO")
    billing_db.add(other)
    await billing_db.flush()

    async def numbers(catalog, key, params):
        response = await client.get(f"{CATALOGS}/{catalog}", headers=admin, params=params)
        assert response.status_code == 200, (catalog, params)
        return sorted(item[key] for item in response.json()["items"])

    for catalog, key, number in (
        ("admisiones", "numero_admision", "79307"),
        ("transacciones", "numero_transaccion", "277924"),
    ):
        everything = await numbers(catalog, key, {})
        assert len(everything) == 2 and number in everything
        assert await numbers(catalog, key, {"numero": number}) == [number]
        assert await numbers(catalog, key, {"numero": "zzz"}) == []
        assert await numbers(catalog, key, {"numero": "  "}) == everything
        both = {"estado_origen": [states["1"], str(other.id)]}
        assert await numbers(catalog, key, both) == everything
        assert await numbers(catalog, key, {"estado_origen": [str(other.id)]}) == []
        assert await numbers(catalog, key, both | {"numero": number}) == [number]
    only_start = {"fecha_inicial": "2026-12-02"}
    only_end = {"fecha_final": "2026-12-01"}
    assert await numbers("admisiones", "numero_admision", only_start) == ["79308"]
    assert await numbers("admisiones", "numero_admision", only_end) == ["79307"]


async def test_admissions_and_transactions_validate_the_date_range(client, admin, billing_db):
    await _operational_rows(billing_db)
    for catalog in ("admisiones", "transacciones"):
        url = f"{CATALOGS}/{catalog}"
        for params in (
            {"fecha_inicial": "2026-12-02", "fecha_final": "2026-12-01"},
            {"fecha_inicial": "01/12/2026", "fecha_final": "2026-12-01"},
        ):
            response = await client.get(url, headers=admin, params=params)
            assert response.status_code == 422, (catalog, params)

    def numbers(body, key):
        return [item[key] for item in body["items"]]

    # Admissions: 2026-12-01 08:00Z and 2026-12-02 08:00Z (Bogotá days Dec 1 and Dec 2).
    for start, end, expected in (
        ("2026-12-01", "2026-12-01", ["79307"]),
        ("2026-12-02", "2026-12-02", ["79308"]),
        ("2026-12-01", "2026-12-02", ["79308", "79307"]),
        ("2026-11-01", "2026-11-30", []),
        ("2026-12-03", "2026-12-31", []),
    ):
        response = await client.get(
            f"{CATALOGS}/admisiones",
            headers=admin,
            params={"fecha_inicial": start, "fecha_final": end},
        )
        body = response.json()
        assert numbers(body, "numero_admision") == expected, (start, end)
        assert body["total"] == len(expected)
    # Transactions: 2026-12-01 09:00Z and 2026-12-03 09:00Z.
    response = await client.get(
        f"{CATALOGS}/transacciones",
        headers=admin,
        params={"fecha_inicial": "2026-12-02", "fecha_final": "2026-12-03"},
    )
    assert numbers(response.json(), "numero_transaccion") == ["277924"]


async def test_bogota_day_boundaries_use_local_midnight(client, admin, billing_db):
    await _operational_rows(billing_db)
    company = (await billing_db.execute(select(CompanyModel))).scalars().first()
    patient = (await billing_db.execute(select(PatientModel))).scalars().first()
    billing_db.add(
        AdmissionModel(
            source_id=99,
            admission_number="LOCAL",
            admission_date=datetime(2026, 12, 6, 4, 59, 59, tzinfo=UTC),  # 23:59:59 on Dec 5
            total_value=Decimal("1"),
            company_id=company.id,
            patient_id=patient.id,
        )
    )
    await billing_db.flush()
    on_fifth = await client.get(
        f"{CATALOGS}/admisiones",
        headers=admin,
        params={"fecha_inicial": "2026-12-05", "fecha_final": "2026-12-05"},
    )
    assert [i["numero_admision"] for i in on_fifth.json()["items"]] == ["LOCAL"]
    on_sixth = await client.get(
        f"{CATALOGS}/admisiones",
        headers=admin,
        params={"fecha_inicial": "2026-12-06", "fecha_final": "2026-12-06"},
    )
    assert on_sixth.json()["items"] == []


async def test_management_statuses_crud_respects_integrity(client, admin, billing_db):
    listed = await client.get(f"{CATALOGS}/estados-gestion", headers=admin)
    assert listed.status_code == 200
    items = {item["codigo"]: item for item in listed.json()["items"]}
    assert set(items) == {"PENDIENTE", "ENTREGADO", "NO_FACTURABLE", "DEVUELTO", "ANULADO",
                          "PENDIENTE_REVISION", "PENDIENTE_DEVOLUCION"}

    body = {"codigo": "en_revision", "nombre": "En revisión", "descripcion": None, "activo": True}
    created = await client.post(f"{CATALOGS}/estados-gestion", headers=admin, json=body)
    assert created.status_code == 201
    assert created.json()["codigo"] == "EN_REVISION"
    assert (
        await client.post(f"{CATALOGS}/estados-gestion", headers=admin, json=body)
    ).status_code == 409

    item_url = f"{CATALOGS}/estados-gestion/{created.json()['id']}"
    edited = await client.put(
        item_url, headers=admin, json={**body, "nombre": "Revisión", "activo": False}
    )
    assert (edited.status_code, edited.json()["nombre"], edited.json()["activo"]) == (
        200,
        "Revisión",
        False,
    )
    assert (await client.delete(item_url, headers=admin)).status_code == 204
    assert (await client.delete(item_url, headers=admin)).status_code == 404

    pending = f"{CATALOGS}/estados-gestion/{items['PENDIENTE']['id']}"
    assert (await client.delete(pending, headers=admin)).status_code == 409


async def test_return_statuses_catalog_lists_exactly_the_initial_ones(client, admin, billing_db):
    response = await client.get(f"{CATALOGS}/estados-devoluciones", headers=admin)
    assert response.status_code == 200
    assert {(i["codigo"], i["nombre"]) for i in response.json()["items"]} == {
        ("PENDIENTE", "Pendiente"),
        ("EN_PROCESO", "En proceso"),
        ("SUBSANADA", "Subsanada"),
        ("REENVIADA", "Reenviada"),
        ("CERRADA", "Cerrada"),
    }


async def test_support_delivery_columns_and_export(client, admin, billing_db):
    await _operational_rows(billing_db)
    user = (
        await billing_db.execute(
            text("select id, primer_nombre || ' ' || primer_apellido from iam.usuario limit 1")
        )
    ).one()
    delivered = datetime(2026, 12, 5, 15, 30, 45, tzinfo=UTC)
    await billing_db.execute(
        update(AdmissionModel)
        .where(AdmissionModel.admission_number == "79308")
        .values(supports_delivered_at=delivered, sent_by_user_id=user[0])
    )
    await billing_db.execute(
        update(AdmissionModel)
        .where(AdmissionModel.admission_number == "79307")
        .values(
            management_status_id=select(ManagementStatusModel.id)
            .where(ManagementStatusModel.code == "DEVUELTO")
            .scalar_subquery()
        )
    )
    await billing_db.flush()
    items = (await client.get(f"{CATALOGS}/admisiones", headers=admin, params=DECEMBER)).json()[
        "items"
    ]
    newest, oldest = items
    assert newest["usuario_envio_soportes"] == user[1]
    assert newest["fecha_entrega_soportes"].startswith("2026-12-05")
    assert oldest["usuario_envio_soportes"] is None
    assert oldest["estado_gestion"] == "Devuelto"  # an invoice never overwrites a return

    columns = [
        "numero_admision:text",
        "estado_gestion:text",
        "fecha_entrega_soportes:text",
        "usuario_envio_soportes:text",
    ]
    response = await client.get(
        f"{CATALOGS}/admisiones/export",
        headers=admin,
        params={**DECEMBER, "formato": "csv", "columnas": columns},
    )
    assert response.status_code == 200
    assert (
        "radicador-admisiones_2026-12-01_2026-12-31.csv" in response.headers["content-disposition"]
    )
    lines = response.content.decode("utf-8-sig").splitlines()
    assert lines[0] == (
        "Número de admisión;Estado de gestión;Fecha entrega soportes;"
        "Usuario envía soportes"
    )
    assert lines[1] == f"79308;Pendiente;05/12/2026 10:30:45 a. m.;{user[1]}"
    assert lines[2] == "79307;Devuelto;—;—"
    assert "Fecha de sincronización" not in lines[0]

    bad = await client.get(
        f"{CATALOGS}/admisiones/export",
        headers=admin,
        params={**DECEMBER, "formato": "csv", "columnas": ["fecha_sincronizacion:date"]},
    )
    assert bad.status_code == 422
    other = await client.get(
        f"{CATALOGS}/empresas/export",
        headers=admin,
        params={**DECEMBER, "formato": "csv", "columnas": ["id:text"]},
    )
    assert other.status_code == 404
