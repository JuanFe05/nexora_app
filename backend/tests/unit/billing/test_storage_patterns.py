"""Folder patterns of the support storage: validation and rendering (pure logic)."""

import pytest

from nexora.billing.application.storage import (
    InvalidStoragePathError,
    PathPatterns,
    record_folder,
    validate_pattern,
    validate_patterns,
)


def test_defaults_render_company_kind_and_record_folders():
    patterns = PathPatterns()
    assert record_folder(patterns, "admision", "EMPRESA_A", "ADM-75006") == (
        "EMPRESA_A",
        "Admisiones",
        "ADM-75006",
    )
    assert record_folder(patterns, "transaccion", "EMPRESA_A", "TRA-001") == (
        "EMPRESA_A",
        "Transacciones",
        "TRA-001",
    )
    assert validate_patterns(patterns) == patterns


def test_custom_pattern_and_unsafe_data_stay_one_segment_each():
    patterns = PathPatterns(
        admissions_folder="Ingresos", admissions_pattern="Ingresos/{EMPRESA}/{NUMERO_ADMISION}"
    )
    assert record_folder(patterns, "admision", "A/B", "1:2") == ("Ingresos", "A_B", "1_2")
    assert validate_pattern("admision", "Ingresos", patterns.admissions_pattern)[1] == (
        "Ingresos/{EMPRESA}/{NUMERO_ADMISION}/"
    )


@pytest.mark.parametrize(
    ("slug", "folder", "pattern"),
    [
        ("admision", "Admisiones", "{EMPRESA}/Admisiones/"),  # missing record variable
        ("admision", "Admisiones", "Admisiones/{NUMERO_ADMISION}"),  # missing company
        ("admision", "Admisiones", "{EMPRESA}/Admisiones/{NUMERO_TRANSACCION}"),  # mixed kinds
        ("transaccion", "Transacciones", "{EMPRESA}/Transacciones/{NUMERO_ADMISION}"),
        ("admision", "Admisiones", "{EMPRESA}/Admisiones/{OTRA}/{NUMERO_ADMISION}"),  # unknown
        ("admision", "Admisiones", "../{EMPRESA}/Admisiones/{NUMERO_ADMISION}"),
        ("admision", "Admisiones", "/{EMPRESA}/Admisiones/{NUMERO_ADMISION}"),
        ("admision", "Admisiones", "C:/{EMPRESA}/Admisiones/{NUMERO_ADMISION}"),
        ("admision", "Admisiones", "{EMPRESA}/Admisiones*/{NUMERO_ADMISION}"),
        ("admision", "Otra", "{EMPRESA}/Admisiones/{NUMERO_ADMISION}"),  # folder not in pattern
        ("admision", "A{EMPRESA}", "{EMPRESA}/A{EMPRESA}/{NUMERO_ADMISION}"),
        ("admision", "", "{EMPRESA}/{NUMERO_ADMISION}"),
    ],
)
def test_invalid_patterns_are_rejected(slug, folder, pattern):
    with pytest.raises(InvalidStoragePathError):
        validate_pattern(slug, folder, pattern)
