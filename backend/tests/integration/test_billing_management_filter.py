"""Displayed management status is the single list/filter/export criterion."""
import csv
import io
from itertools import product
from uuid import UUID, uuid4

import pytest
from sqlalchemy import insert, literal, select, update

from nexora.billing.domain.management_status import (
    MANAGEMENT_STATUSES, displayed_management_status, has_invoice, management_status_from_return,
)
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel, TransactionModel, ReturnModel,
)
from tests.integration.test_billing_api import (
    admin, billing_db, CATALOGS, DECEMBER, _operational_rows,
)

__all__ = ["admin", "billing_db"]


async def test_sql_python_parity(billing_db):
    from nexora.billing.infrastructure.repositories.management_display import display_code

    names = {name: str(code) for _, code, name in MANAGEMENT_STATUSES}
    matrices = product((False, True), MANAGEMENT_STATUSES[:5],
                       (None, '', '   ', '\t', '\n', 'F-1', '\u00a0', '\x1c'),
                       (None, 'ABIERTO', 'CERRADO', 'ANULADO', 'FACTURADO'),
                       (None, 'PENDIENTE_REVISION', 'PENDIENTE', 'EN_GESTION',
                        'REENVIADA', 'ACEPTADA', 'REEMPLAZADA', 'CANCELADA'))
    statements, expected = [], []
    for transaction, (_, code, _), invoice, source, cycle in matrices:
        _, name = displayed_management_status(code, invoice)
        if transaction and has_invoice(invoice):
            name = 'Entregado'
        elif transaction and source in {'ANULADO', 'CERRADO'}:
            name = 'Anulado' if source == 'ANULADO' else 'Pendiente'
        elif source == 'CERRADO':
            name = 'No facturable'
        name = management_status_from_return(cycle) or name
        expected.append(names[name])
        statements.append(select(display_code(literal(str(code)), literal(invoice),
                                             literal(source), literal(cycle), transaction)))
    # Small batches stay below PostgreSQL's parameter limit.
    actual = []
    from sqlalchemy import union_all
    for start in range(0, len(statements), 100):
        actual.extend((await billing_db.execute(union_all(*statements[start:start+100]))).scalars())
    assert actual == expected


@pytest.mark.parametrize('kind,model', [('admisiones', AdmissionModel),
                                       ('transacciones', TransactionModel)])
async def test_each_display_status_filter_pages_and_csv(client, admin, billing_db, kind, model):
    await _operational_rows(billing_db)
    template = (await billing_db.execute(select(model).order_by(model.source_id))).scalars().first()
    date_field = 'admission_date' if model is AdmissionModel else 'transaction_date'
    number_field = 'admission_number' if model is AdmissionModel else 'transaction_number'
    expected = {name: set() for _, _, name in MANAGEMENT_STATUSES}
    # Every status has two rows, so limit=1 actually walks multiple pages.
    for index, (_, code, name) in enumerate(MANAGEMENT_STATUSES):
        for copy in range(2):
            rid = uuid4()
            values = dict(id=rid, source_id=100+index*2+copy,
                          company_id=template.company_id, patient_id=template.patient_id,
                          total_value=100, invoice_number=None,
                          management_status_id=MANAGEMENT_STATUSES[min(index, 4)][0],
                          **{date_field: getattr(template, date_field), number_field: f'T{index}-{copy}'})
            if model is TransactionModel:
                values['patient_paid_value'] = 0
            if index >= 5:
                values['management_status_id'] = MANAGEMENT_STATUSES[3][0]
            await billing_db.execute(insert(model).values(**values))
            if index >= 5 or index == 3:
                cycle = 'REENVIADA' if index == 5 else 'PENDIENTE'
                review = 'PENDIENTE_REVISION' if index == 6 else 'APROBADA'
                if index == 3:
                    await billing_db.execute(update(model).where(model.id == rid).values(
                        management_status_id=MANAGEMENT_STATUSES[0][0]))
                await billing_db.execute(insert(ReturnModel).values(
                    record_type='ADMISION' if model is AdmissionModel else 'TRANSACCION',
                    record_id=rid, cycle=1, general_reason='test', status=cycle,
                    review_status=review, created_by=uuid4(), assigned_to=uuid4()))
            expected[name].add(str(rid))
    url = f'{CATALOGS}/{kind}'
    baseline = (await client.get(url, headers=admin, params=DECEMBER)).json()
    for row in baseline['items']:
        if row['id_origen'] < 100:
            expected[row['estado_gestion']].add(row['id'])
    assert {r['id'] for r in baseline['items']} == set().union(*expected.values())
    catalog = await client.get(f'{CATALOGS}/estados-gestion', headers=admin)
    assert len(catalog.json()['items']) == 7
    assert catalog.status_code == 200
    assert {(r['id'], r['codigo'], r['nombre']) for r in catalog.json()['items']} == {
        (str(rid), str(code), name) for rid, code, name in MANAGEMENT_STATUSES}
    for rid, _, name in MANAGEMENT_STATUSES:
        params = {**DECEMBER, 'estado_gestion': str(rid)}
        response = await client.get(url, headers=admin, params=params)
        assert response.status_code == 200
        page = response.json()
        assert {r['id'] for r in page['items']} == expected[name]
        assert page['total'] == len(expected[name])
        assert all(r['estado_gestion'] == name for r in page['items'])
        walked = []
        for offset in range(page['total']+1):
            result = await client.get(url, headers=admin, params={**params, 'limit': 1, 'offset': offset})
            assert result.status_code == 200
            assert result.json()['total'] == page['total']
            walked.extend(r['id'] for r in result.json()['items'])
        assert len(walked) == len(set(walked)) == len(expected[name])
        assert set(walked) == expected[name]
        export = await client.get(url+'/export', headers=admin,
                                 params={**params, 'formato': 'csv', 'columnas': ['id_origen:number']})
        assert export.status_code == 200
        rows = list(csv.reader(io.StringIO(export.content.decode('utf-8-sig')), delimiter=';'))
        assert {int(r[0]) for r in rows[1:]} == {r['id_origen'] for r in page['items']}
    assert (await client.get(url, headers=admin, params=DECEMBER)).json() == baseline
    unknown = await client.get(url, headers=admin, params={**DECEMBER, 'estado_gestion': str(uuid4())})
    assert unknown.status_code == 200
    assert unknown.json()['total'] == 0 and unknown.json()['items'] == []


@pytest.mark.parametrize('model', [AdmissionModel, TransactionModel])
async def test_cancelled_newest_return_masks_approved_older(client, admin, billing_db, model):
    await _operational_rows(billing_db)
    record = (await billing_db.execute(select(model).where(model.source_id.in_([11, 21])))).scalar_one()
    for cycle, review in [(1, 'APROBADA'), (2, 'CANCELADA')]:
        await billing_db.execute(insert(ReturnModel).values(
            record_type='ADMISION' if model is AdmissionModel else 'TRANSACCION',
            record_id=record.id, cycle=cycle, general_reason='test', status='PENDIENTE',
            review_status=review, created_by=uuid4(), assigned_to=uuid4()))
    kind = 'admisiones' if model is AdmissionModel else 'transacciones'
    response = await client.get(f'{CATALOGS}/{kind}', headers=admin, params=DECEMBER)
    assert response.status_code == 200
    assert next(r['estado_gestion'] for r in response.json()['items'] if r['id'] == str(record.id)) == 'Entregado'

