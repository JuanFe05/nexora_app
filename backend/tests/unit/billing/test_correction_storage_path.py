"""Resubmitted supports live under {EMPRESA}/<correcciones>/<Admisiones|Transacciones>/<NUMERO>."""

import pytest

from nexora.billing.application.storage import PathPatterns, correction_folder


def test_correction_folder_goes_under_company_then_correction_then_kind() -> None:
    assert correction_folder(PathPatterns(), "admision", "HEV", "123") == (
        "HEV",
        "correcciones",
        "Admisiones",
        "123",
    )
    assert correction_folder(PathPatterns(), "transaccion", "HEV", "9") == (
        "HEV",
        "correcciones",
        "Transacciones",
        "9",
    )


def test_correction_folder_name_is_configurable() -> None:
    patterns = PathPatterns(correction_folder="Reenvios")
    assert correction_folder(patterns, "admision", "HEV", "1") == (
        "HEV",
        "Reenvios",
        "Admisiones",
        "1",
    )


def test_validate_patterns_keeps_the_correction_folder() -> None:
    from nexora.billing.application.storage import validate_patterns

    assert validate_patterns(PathPatterns(correction_folder="Reenvios")).correction_folder == (
        "Reenvios"
    )


@pytest.mark.parametrize("name", ["", "   ", "a/b", "a\\b", "..", "."])
def test_correction_folder_must_be_a_single_plain_segment(name: str) -> None:
    from nexora.billing.application.storage import validate_patterns

    with pytest.raises(ValueError):
        validate_patterns(PathPatterns(correction_folder=name))
