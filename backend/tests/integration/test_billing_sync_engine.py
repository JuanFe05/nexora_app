import asyncio
from datetime import UTC, date, datetime
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker

from nexora.billing.application.sync.executor import SyncRunExecutor
from nexora.billing.domain.sync import EntityStatus, SyncEntity, SyncScope, SyncStatus
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    CompanyTypeModel,
    DocumentTypeModel,
    ManagementStatusModel,
    PatientModel,
    SexModel,
    SourceStatusModel,
    SyncRunDetailModel,
    SyncRunModel,
    TransactionModel,
)
from nexora.billing.infrastructure.sync import entity_repository
from nexora.billing.infrastructure.sync.postgres_lock import SYNC_ADVISORY_LOCK_KEY
from nexora.integration_management.application.ports import ExternalQueryFailed

SQL_DIR = Path(__file__).resolve().parents[3] / "data_ips"
START, END = date(2026, 12, 1), date(2026, 12, 3)
NOW = datetime(2026, 12, 4, tzinfo=UTC)
COUNTS = ("read_count", "inserted_count", "updated_count", "unchanged_count", "error_count")


class Reader:
    def __init__(self):
        key = uuid4().int % 10**16
        code = str(key)[-8:]
        common = {
            "unco_emprsa": key,
            "unco_tpo_emprsa": key,
            "dscrpcn_tpo_emprsa": " EPS ",
            "nro_idntfccn_emprsa": str(key),
            "dscrpcn_crta_emprsa": " EPS ABC ",
            "unco_afldo": key,
            "unco_tpo_dcmnto": key,
            "cdgo_tpo_dcmnto": code,
            "dscrpcn_tpo_dcmnto": "Cédula",
            "nmro_idntfccn": str(key),
            "prmr_nmbre": " Ana ",
            "sgndo_nmbre": "",
            "prmr_aplldo": " Pérez ",
            "sgndo_aplldo": " ",
            "fcha_ncmnto": "1990-02-03",
            "unco_sxo": key,
            "cdgo_sexo": code,
            "dscrpcn_sexo": "Femenino",
            "tlfno": " 555 ",
            "vlr_ttl": 150,
        }
        self.adm = dict(
            common,
            unco=key,
            cnsctvo_admsn=key,
            fcha_admsn="2026-12-01 03:04:05",
            nmro_fctra="",
            unco_estdo_rgstro=key,
            cod_estdo_admsn=code,
            estdo_admsn="Abierto",
        )
        self.tx = dict(
            common,
            unco=key,
            fcha_dcto="2026-12-02 04:05:06",
            nmro_trnsccn=key,
            cnsctvo_fctra_agrpda="",
            vlr_lqdd_pcnte=50,
            vlr_crgo_entdd=100,
            unco_estdo_rgstro=key,
            cod_estdo_trnsccn=code,
            estdo_trnsccn="Abierto",
            prmr_nmbre="Transacción",
        )
        self.data = {"admisiones": [self.adm], "transacciones": [self.tx]}
        self.calls = []

    async def fetch_all(self, query, params):
        assert params == {"fecha_inicial": START, "fecha_final": END}
        self.calls.append(query.name)
        rows = self.data[query.name]
        if isinstance(rows, Exception):
            raise rows
        return rows


@pytest.fixture
def factory(db_session):
    return async_sessionmaker(db_session.bind, expire_on_commit=False)


async def claim(factory, scope):
    async with factory.begin() as session:
        run = SyncRunModel(
            query=scope,
            status=SyncStatus.RUNNING,
            window_start=START,
            window_end=END,
            started_at=NOW,
        )
        session.add(run)
        await session.flush()
    return run.id


def executor(factory, reader):
    return SyncRunExecutor(
        session_factory=factory, reader=reader, sql_dir=SQL_DIR, clock=lambda: NOW
    )


async def result(factory, run_id, status):
    async with factory() as session:
        run = await session.get(SyncRunModel, run_id)
        details = list(
            await session.scalars(
                select(SyncRunDetailModel)
                .where(SyncRunDetailModel.run_id == run_id)
                .order_by(SyncRunDetailModel.order)
            )
        )
        assert run.status == status
        assert run.finished_at == NOW
        for key in COUNTS:
            assert getattr(run, key) == sum(getattr(detail, key) for detail in details)
        return run, details


async def run_sync(factory, reader, scope, status):
    run_id = await claim(factory, scope)
    assert await executor(factory, reader).execute(run_id) == status
    return await result(factory, run_id, status)


def counts(detail):
    return tuple(getattr(detail, key) for key in COUNTS)


async def test_complete_replay_and_management_preservation(factory):
    reader = Reader()
    run, details = await run_sync(factory, reader, SyncScope.COMPLETA, SyncStatus.SUCCESS)
    assert reader.calls == ["admisiones", "transacciones"]
    assert [d.entity for d in details] == list(SyncEntity)
    assert [d.order for d in details] == list(range(1, 9))
    assert all(d.status == EntityStatus.SUCCESS and d.finished_at == NOW for d in details)
    assert all(counts(d) == (1, 1, 0, 0, 0) for d in details)
    assert run.error_message is None
    async with factory.begin() as session:
        adm = await session.scalar(select(AdmissionModel).filter_by(source_id=reader.adm["unco"]))
        patient = await session.get(PatientModel, adm.patient_id)
        tx = await session.scalar(select(TransactionModel).filter_by(source_id=reader.tx["unco"]))
        pending = await session.scalar(select(ManagementStatusModel).filter_by(code="PENDIENTE"))
        delivered = await session.scalar(select(ManagementStatusModel).filter_by(code="ENTREGADO"))
        assert adm.management_status_id == tx.management_status_id == pending.id
        assert tx.entity_charge_value == 100
        assert patient.first_name == "Ana"
        adm.management_status_id = delivered.id
        adm.supports_delivered_at = NOW
        adm.sent_by_user_id = uuid4()
        adm_id, old_sync, delivered_id, sender = (
            adm.id,
            adm.synced_at,
            delivered.id,
            adm.sent_by_user_id,
        )
    _, replay = await run_sync(factory, reader, SyncScope.COMPLETA, SyncStatus.SUCCESS)
    assert all(counts(d) == (1, 0, 0, 1, 0) for d in replay)
    async with factory() as session:
        assert (await session.get(AdmissionModel, adm_id)).synced_at == old_sync
    reader.adm["vlr_ttl"] = 250
    _, changed = await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.SUCCESS)
    assert counts(changed[-1]) == (1, 0, 1, 0, 0)
    reader.data["admisiones"] = []
    await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.SUCCESS)
    await run_sync(factory, reader, SyncScope.TRANSACCIONES, SyncStatus.SUCCESS)
    async with factory() as session:
        adm = await session.get(AdmissionModel, adm_id)
        assert adm.total_value == 250
        assert adm.management_status_id == delivered_id
        assert adm.supports_delivered_at == NOW and adm.sent_by_user_id == sender
        assert adm.source_updated_at is None
        assert (await session.get(PatientModel, adm.patient_id)).first_name == "Ana"


@pytest.mark.parametrize(
    ("scope", "entity"),
    [(SyncScope.ADMISIONES, "admisiones"), (SyncScope.TRANSACCIONES, "transacciones")],
)
async def test_individual_scope(factory, scope, entity):
    reader = Reader()
    _, details = await run_sync(factory, reader, scope, SyncStatus.SUCCESS)
    assert reader.calls == [entity]
    assert [d.entity for d in details] == [*list(SyncEntity)[:6], entity]
    assert all(counts(d) == (1, 1, 0, 0, 0) for d in details)
    assert details[-1].order == SyncEntity(entity).order


async def test_bad_rows_continue_and_keep_first(factory):
    reader = Reader()
    row = reader.adm
    reader.data["admisiones"] += [
        dict(row, vlr_ttl=500),
        dict(row, unco=row["unco"] + 1),  # duplicate operational number
        dict(row, unco=row["unco"] + 2, unco_afldo=None, cnsctvo_admsn=0),
        dict(
            row,
            unco=row["unco"] + 3,
            unco_emprsa=row["unco_emprsa"] + 1,
            dscrpcn_crta_emprsa="",
            cnsctvo_admsn=0,
        ),
        dict(row, unco=row["unco"] + 4, cnsctvo_admsn=0),
    ]
    run, details = await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.PARTIAL)
    assert counts(details[-1]) == (6, 2, 0, 0, 4)
    assert "admisiones" in run.error_message
    assert "duplicada" in details[-1].error_message
    assert "numero_admision" in details[-1].error_message
    assert "unco_afldo" in details[-1].error_message
    assert "Referencia de origen desconocida: id_empresa" in details[-1].error_message
    async with factory() as session:
        first = await session.scalar(select(AdmissionModel).filter_by(source_id=row["unco"]))
        assert first.total_value == 150


@pytest.mark.parametrize("complete", [True, False])
async def test_external_query_failure(factory, complete):
    reader = Reader()
    reader.data["admisiones"] = ExternalQueryFailed("secret-detail")
    scope = SyncScope.COMPLETA if complete else SyncScope.ADMISIONES
    status = SyncStatus.PARTIAL if complete else SyncStatus.FAILED
    run, details = await run_sync(factory, reader, scope, status)
    assert all(
        d.status == (EntityStatus.PARTIAL if complete else EntityStatus.FAILED) for d in details[:6]
    )
    assert details[6].status == EntityStatus.FAILED and counts(details[6]) == (0, 0, 0, 0, 0)
    assert "ExternalQueryFailed" in details[6].error_message
    assert "secret-detail" not in run.error_message
    if complete:
        assert details[-1].status == EntityStatus.SUCCESS
    async with factory() as session:
        assert (
            await session.scalar(select(AdmissionModel).filter_by(source_id=reader.adm["unco"]))
            is None
        )


async def test_postgres_error_rolls_back_entity_and_skips_dependents(factory, monkeypatch):
    monkeypatch.setattr(entity_repository, "BATCH_SIZE", 1)
    reader = Reader()
    type_id = reader.adm["unco_tpo_emprsa"]
    reader.data["admisiones"].append(
        dict(reader.adm, unco_tpo_emprsa=type_id + 1, dscrpcn_tpo_emprsa="secret-detail" * 30)
    )
    run, details = await run_sync(factory, reader, SyncScope.COMPLETA, SyncStatus.PARTIAL)
    assert details[0].status == EntityStatus.FAILED
    assert details[0].inserted_count == 0
    assert details[4].status == details[6].status == details[7].status == EntityStatus.SKIPPED
    assert "tipos_empresas" in details[4].error_message
    assert "secret-detail" not in run.error_message
    assert "secret-detail" not in details[0].error_message
    async with factory() as session:
        assert await session.scalar(select(CompanyTypeModel).filter_by(source_id=type_id)) is None


async def test_lock_contention(factory):
    reader = Reader()
    run_id = await claim(factory, SyncScope.COMPLETA)
    async with factory() as holder:
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": SYNC_ADVISORY_LOCK_KEY}
        )
        assert await executor(factory, reader).execute(run_id) == SyncStatus.FAILED
    run, details = await result(factory, run_id, SyncStatus.FAILED)
    assert run.error_message == "Otra sincronización está en ejecución"
    assert not details and not reader.calls


async def test_cancelled_run_is_failed_and_lock_is_released(factory):
    reached_reader = asyncio.Event()

    class BlockingReader(Reader):
        async def fetch_all(self, query, params):
            reached_reader.set()
            await asyncio.Future()

    run_id = await claim(factory, SyncScope.ADMISIONES)
    task = asyncio.create_task(executor(factory, BlockingReader()).execute(run_id))
    await asyncio.wait_for(reached_reader.wait(), timeout=5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    run, _ = await result(factory, run_id, SyncStatus.FAILED)
    assert run.error_message == "Cancelada"
    await run_sync(factory, Reader(), SyncScope.ADMISIONES, SyncStatus.SUCCESS)


async def _ids(factory, model, **filters):
    async with factory() as session:
        return list(await session.scalars(select(model).filter_by(**filters)))


async def test_relations_are_resolved_through_source_ids_into_internal_uuids(factory):
    reader = Reader()
    row = reader.adm
    await run_sync(factory, reader, SyncScope.COMPLETA, SyncStatus.SUCCESS)
    (patient,) = await _ids(factory, PatientModel, source_id=row["unco_afldo"])
    (doc,) = await _ids(factory, DocumentTypeModel, source_id=row["unco_tpo_dcmnto"])
    (sex,) = await _ids(factory, SexModel, source_id=row["unco_sxo"])
    (state,) = await _ids(factory, SourceStatusModel, source_id=row["unco_estdo_rgstro"])
    assert (doc.code, sex.code, state.code) == (
        row["cdgo_tpo_dcmnto"],
        row["cdgo_sexo"],
        row["cod_estdo_admsn"],
    )
    # Foreign keys hold the internal UUIDs, never the SQL Server ids.
    assert (patient.document_type_id, patient.sex_id) == (doc.id, sex.id)
    for model in (AdmissionModel, TransactionModel):
        (record,) = await _ids(factory, model, source_id=row["unco"])
        assert (record.patient_id, record.source_status_id) == (patient.id, state.id)
        assert isinstance(record.patient_id, UUID) and record.patient_id != row["unco_afldo"]


async def test_legacy_rows_without_source_ids_are_adopted_not_duplicated(factory):
    reader = Reader()
    row = reader.adm
    async with factory.begin() as session:
        doc = DocumentTypeModel(code=row["cdgo_tpo_dcmnto"], description="Legado")
        sex = SexModel(code=row["cdgo_sexo"], description="Legado")
        state = SourceStatusModel(code=row["cod_estdo_admsn"], name="Legado")
        session.add_all([doc, sex, state])
        await session.flush()
        patient = PatientModel(
            document_type_id=doc.id,
            document_number=row["nmro_idntfccn"],
            first_name="Vieja",
            first_surname="Fila",
        )
        session.add(patient)
        await session.flush()
        before = (doc.id, sex.id, state.id, patient.id)
    await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.SUCCESS)
    (doc,) = await _ids(factory, DocumentTypeModel, code=row["cdgo_tpo_dcmnto"])
    (sex,) = await _ids(factory, SexModel, code=row["cdgo_sexo"])
    (state,) = await _ids(factory, SourceStatusModel, code=row["cod_estdo_admsn"])
    (patient,) = await _ids(factory, PatientModel, document_number=row["nmro_idntfccn"])
    assert (doc.id, sex.id, state.id, patient.id) == before
    assert (doc.source_id, sex.source_id, state.source_id) == (
        row["unco_tpo_dcmnto"],
        row["unco_sxo"],
        row["unco_estdo_rgstro"],
    )
    assert patient.source_id == row["unco_afldo"] and patient.first_name == "Ana"
    (admission,) = await _ids(factory, AdmissionModel, source_id=row["unco"])
    assert admission.patient_id == patient.id


async def test_unresolvable_catalog_is_an_error_and_never_a_wrong_relation(factory):
    reader = Reader()
    row = reader.adm
    other = dict(
        row,
        unco=row["unco"] + 1,
        cnsctvo_admsn=row["cnsctvo_admsn"] + 1,
        unco_afldo=row["unco_afldo"] + 1,
        nmro_idntfccn=row["nmro_idntfccn"] + "1",
        unco_sxo=row["unco_sxo"] + 1,
        cdgo_sexo="",  # source id without a code: the catalog row cannot be created
    )
    reader.data["admisiones"].append(other)
    run, details = await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.PARTIAL)
    assert not await _ids(factory, SexModel, source_id=other["unco_sxo"])
    assert not await _ids(factory, PatientModel, source_id=other["unco_afldo"])
    assert not await _ids(factory, AdmissionModel, source_id=other["unco"])
    assert await _ids(factory, AdmissionModel, source_id=row["unco"])
    by_entity = {SyncEntity(d.entity).value: d for d in details}
    assert "cdgo_sexo" in by_entity["sexos"].error_message
    assert "id_sexo" in by_entity["pacientes"].error_message
    assert "id_paciente" in by_entity["admisiones"].error_message


async def test_document_already_owned_by_another_affiliate_is_a_row_error(factory):
    reader = Reader()
    row = reader.adm
    await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.SUCCESS)
    clash = dict(row, unco=row["unco"] + 1, cnsctvo_admsn=row["cnsctvo_admsn"] + 1)
    clash["unco_afldo"] = row["unco_afldo"] + 1  # different affiliate, same document
    reader.data["admisiones"] = [clash]
    run, details = await run_sync(factory, reader, SyncScope.ADMISIONES, SyncStatus.PARTIAL)
    by_entity = {SyncEntity(d.entity).value: d for d in details}
    assert by_entity["pacientes"].status == EntityStatus.PARTIAL
    assert "numero_documento" in by_entity["pacientes"].error_message
    assert len(await _ids(factory, PatientModel, document_number=row["nmro_idntfccn"])) == 1
    assert not await _ids(factory, AdmissionModel, source_id=clash["unco"])
