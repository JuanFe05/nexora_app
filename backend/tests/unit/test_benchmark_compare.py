"""Offline checks for the standalone benchmark (no application imports)."""
import importlib.util
import io
import json
from decimal import Decimal
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[2] / "scripts" / "benchmark_administrative_reports.py"


def load_benchmark():
    spec = importlib.util.spec_from_file_location("benchmark", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sample(seconds=2, digest="abc", phase="warm", error=None):
    return {"report": "general-billing", "period": "mes", "start": "2025-01-01",
            "end": "2025-01-31", "operation": "consult", "phase": phase,
            "seconds": seconds, "sha256": digest, "status": 200, "error": error}


def test_canonical_hash():
    bench = load_benchmark()
    assert bench.canonical_hash({"b": [1, "ñ"], "a": None}) == bench.canonical_hash(
        {"a": None, "b": [1, "ñ"]})
    assert bench.canonical_hash([1, 2]) != bench.canonical_hash([2, 1])
    assert bench.canonical_hash(Decimal("9007199254740992.01")) != bench.canonical_hash(
        Decimal("9007199254740992.02"))
    assert bench.canonical_json({"amount": Decimal("123.4500")}) == '{"amount":123.45}'


def test_compare_medians_phases_and_hashes():
    bench = load_benchmark()
    before = {"runs": [sample(8), sample(4), sample(20, phase="cold")]}
    after = {"runs": [sample(2), sample(1), sample(10, phase="cold")]}
    rows = bench.compare_results(before, after)
    assert len(rows) == 2
    assert {row["speedup"] for row in rows} == {2, 4}
    assert all(row["hashes_match"] is True for row in rows)
    after["runs"][0]["sha256"] = "different"
    assert next(row for row in bench.compare_results(before, after)
                if row["phase"] == "warm")["hashes_match"] is False


def test_compare_missing_failed_and_different_periods():
    bench = load_benchmark()
    for new in ([], [sample(error="timeout")]):
        row = bench.compare_results({"runs": [sample()]}, {"runs": new})[0]
        assert row["speedup"] is None
        assert row["hashes_match"] is None
    changed = sample()
    changed["end"] = "2025-02-28"
    assert len(bench.compare_results({"runs": [sample()]}, {"runs": [changed]})) == 2


def test_compare_cli(tmp_path, capsys):
    bench = load_benchmark()
    paths = [tmp_path / "before.json", tmp_path / "after.json"]
    for path, seconds in zip(paths, (4, 2), strict=True):
        path.write_text(json.dumps({"runs": [sample(seconds)]}), encoding="utf-8")
    assert bench.main(["compare", *map(str, paths)]) == 0
    assert capsys.readouterr().out == (
        "general-billing / mes (2025-01-01..2025-01-31) / consult / warm: "
        "2.00x; hashes iguales: sí; fallos 0 → 0\n")


@pytest.mark.parametrize("status,body,error", [
    (200, b'[{"a":1}]', None),
    (503, b'{"detail":"SQL timeout"}', '{"detail":"SQL timeout"}'),
    (200, b'{"error":"failed"}', '{"error":"failed"}'),
])
def test_http_samples_without_network(monkeypatch, status, body, error):
    bench = load_benchmark()

    def response(*args, **kwargs):
        stream = io.BytesIO(body)
        stream.code = status
        stream.headers = {"Content-Type": "application/json", "X-Total-Count": "7"}
        return stream

    monkeypatch.setattr(bench.urllib.request, "urlopen", response)
    result, payload = bench.request("http://localhost/api/v1", "/sample", 1)
    assert result["status"] == status
    assert result["bytes"] == len(body)
    assert result["total_count"] == 7
    assert result["seconds"] >= 0
    assert result["error"] == error
    assert result["sha256"] == (bench.canonical_hash(payload) if error is None else None)
    assert result["row_count"] == (1 if error is None else None)


def test_invalid_period():
    bench = load_benchmark()
    with pytest.raises(ValueError):
        bench.parse_period("mes:2025-02-01:2025-01-01")
