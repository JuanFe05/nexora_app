from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text

from nexora.billing.application.sync.rows import normalize_row
from nexora.billing.domain.sync import SyncEntity
from nexora.billing.infrastructure.sync.sql_loader import SqlTemplateError, load_query

SQL_DIR = Path(__file__).resolve().parents[5] / "data_ips"


@pytest.mark.parametrize("entity", [SyncEntity.ADMISIONES, SyncEntity.TRANSACCIONES])
def test_real_query_binds(entity):
    query = load_query(SQL_DIR, entity)
    assert set(text(query.sql).compile().params) == {"fecha_inicial", "fecha_final"}


def test_loader_escapes_literal_binds_and_rejects_drift(tmp_path):
    path = tmp_path / "Admisiones_Nexora.sql"
    start = "DECLARE @fcha_inicio DATE = '20261201';"
    path.write_text(start, encoding="utf-8-sig")
    with pytest.raises(SqlTemplateError, match="@fcha_fin"):
        load_query(tmp_path, SyncEntity.ADMISIONES)
    path.write_text(
        start + "\nDECLARE @fcha_fin    DATE = '20261203';\nSELECT ':literal';",
        encoding="utf-8-sig",
    )
    sql = load_query(tmp_path, SyncEntity.ADMISIONES).sql
    assert set(text(sql).compile().params) == {"fecha_inicial", "fecha_final"}
    assert "SELECT ':literal';" in str(text(sql).compile())


def test_normalization():
    tz = ZoneInfo("America/Bogota")
    assert normalize_row(
        {
            "prmr_nmbre": " Ana ",
            "sgndo_nmbre": " ",
            "cnsctvo_admsn": 0,
            "fcha_admsn": "2026-12-01 03:04:05",
            "fcha_dcto": "2026-12-02 03:04:05",
            "fcha_ncmnto": "1999-02-03",
            "vlr_ttl": 25,
            "vlr_lqdd_pcnte": 5,
            "vlr_crgo_entdd": 20,
            "nmro_trnsccn": 123,
            "nmro_fctra": "",
            "cnsctvo_fctra_agrpda": " ",
            "cod_estdo_admsn": 1,
            "cod_estdo_trnsccn": " 2 ",
        },
        tz,
    ) == {
        "prmr_nmbre": "Ana",
        "sgndo_nmbre": None,
        "cnsctvo_admsn": None,
        "fcha_admsn": datetime(2026, 12, 1, 3, 4, 5, tzinfo=tz),
        "fcha_dcto": datetime(2026, 12, 2, 3, 4, 5, tzinfo=tz),
        "fcha_ncmnto": date(1999, 2, 3),
        "vlr_ttl": Decimal("25"),
        "vlr_lqdd_pcnte": Decimal("5"),
        "vlr_crgo_entdd": Decimal("20"),
        "nmro_trnsccn": "123",
        "nmro_fctra": None,
        "cnsctvo_fctra_agrpda": None,
        "cod_estdo_admsn": "1",
        "cod_estdo_trnsccn": "2",
    }
