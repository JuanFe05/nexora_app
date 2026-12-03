"""Dependency-free HTTP benchmark; output contains metadata/hashes, not report data."""

import argparse
import hashlib
import http.client
import json
import os
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from decimal import Decimal
from pathlib import Path

REPORTS = (
    "general-consumption", "general-billing", "lab-consumption", "incapacities",
    "quality-surveys", "management-secretariat", "sivigila",
)
DEFAULT_PERIODS = (
    "mes:2025-01-01:2025-01-31", "trimestre:2025-01-01:2025-03-31",
    "trece-meses:2024-01-01:2025-01-31",
)
PAGED = {"general-billing", "incapacities", "management-secretariat"}
# Static copies of the frontend's export catalogs: no application/dependency imports.
COLUMNS = {
    "general-billing": (
        "sede:text", "emprs:text",
        "prfjo_dcto:text", "cnsctvo_dcto:text",
        "dscrp_transcn:text", "fcha_dcto:date",
        "pnto_atncn:text", "lna_prdcto:text",
        "admision:text", "cdgo_prcdmnto:text",
        "rslcn:text", "procedimiento:text",
        "cdgo_tpo_dcmnto:text", "cc_afldo:text",
        "nombre_completo:text", "fcha_ncmnto:date",
        "edad:number", "tipo_edad:text",
        "grupo_etario:text", "genero:text",
        "mncpo_rsdncia:text", "drccn:text",
        "fcha_ingrso_pcnte:date", "fcha_egreso:date",
        "prfsnl_salud_ordn:text", "prfsnl_salud_rlza:text",
        "cdgo_dgnstco:text", "dscrpcn_dgnstco:text",
        "vlr_srvcs:number", "vlr_smnstrs:number",
        "cntdd:number", "vlr_untro:number",
        "cntdd1:number", "total_cntdd1:number",
        "vlr_copago:number", "pago_tpo1:number",
        "pago_tpo2:number", "usrio_mdfca:text",
        "nmro_atrzcn_eps:text", "cnsctvo_fctra_agrpda:text",
        "no_remision:text", "fcha_rmsn:date",
        "no_envio:text", "mes_dcto:text",
    ),
    "incapacities": (
        "tipo_idntfccn:text", "nmro_idntfccn:text",
        "prmr_nmbre:text", "sgndo_nmbre:text",
        "prmr_aplldo:text", "sgndo_aplldo:text",
        "fcha_atncn:date", "idntfccn_sde:text",
        "sede:text", "fcha_incpcdd:date",
        "fcha_fin_incpcdd:date", "ds_incpcdd:number",
        "prrga:text", "Contingencia:text",
        "tpo_idntfccn_prfsnl:text", "idntfccn_prfsnl:text",
        "rgstro_mdco:text", "nombre_medico:text",
        "especialidad:text", "fecha_probable_parto:text",
        "fecha_probable_nacimiento:text", "cdgo_dgnstco:text",
        "diagnostico:text", "lateralidad:text",
        "clse_atencn:text", "estado_incapacidad:text",
        "cnsctvo_incpcdds:text",
    ),
    "lab-consumption": (
        "cnsctvo_dcto:text", "cdgo_prcdmnto:text",
        "lna_prdcto:text", "procedimiento:text",
        "cntdd:number", "fcha_ingrso_pcnte:date",
        "fcha_dcto:date", "admision:text",
        "estado:text", "emprs:text",
        "dscrp_transcn:text", "sede:text",
    ),
    "quality-surveys": (
        "sede:text", "cdgo_tpo_dcmnto:text",
        "cc_afldo:text", "nombre_completo:text",
        "genero:text", "tlfno_afldo:text",
        "emprs:text", "prfsnl_salud_rlza:text",
        "cdgo_prcdmnto:text", "procedimiento:text",
        "lna_prdcto:text",
    ),
    "management-secretariat": (
        "sede", "emprs",
        "nmro_dcto", "factura",
        "fcha_dcto", "lna_prdcto",
        "admision", "cdgo_prcdmnto",
        "procedimiento", "cdgo_tpo_dcmnto",
        "cc_afldo", "nombre_completo",
        "fcha_ingrso_pcnte", "fcha_egreso",
        "prfsnl_salud_ordn", "prfsnl_salud_rlza",
        "cdgo_dgnstco", "dscrpcn_dgnstco",
        "vlr_srvcs", "vlr_smnstrs",
        "cntdd", "vlr_untro",
        "cntdd1", "total_cntdd1",
        "vlr_copago", "pago_tpo1",
        "pago_tpo2", "usrio_mdfca",
        "nmro_atrzcn_eps", "mes_dcto",
    ),
    "general-consumption": (
        "sede:text", "emprs:text",
        "prfjo_dcto:text", "cnsctvo_dcto:text",
        "dscrp_transcn:text", "fcha_dcto:date",
        "pnto_atncn:text", "lna_prdcto:text",
        "admision:text", "cdgo_prcdmnto:text",
        "rslcn:text", "procedimiento:text",
        "cdgo_tpo_dcmnto:text", "cc_afldo:text",
        "nombre_completo:text", "fcha_ncmnto:date",
        "edad:number", "tipo_edad:text",
        "grupo_etario:text", "genero:text",
        "mncpo_rsdncia:text", "drccn:text",
        "fcha_ingrso_pcnte:date", "fcha_egreso:date",
        "prfsnl_salud_ordn:text", "prfsnl_salud_rlza:text",
        "cdgo_dgnstco:text", "dscrpcn_dgnstco:text",
        "vlr_srvcs:number", "vlr_smnstrs:number",
        "cntdd:number", "vlr_untro:number",
        "cntdd1:number", "total_cntdd1:number",
        "vlr_copago:number", "pago_tpo1:number",
        "pago_tpo2:number", "usrio_mdfca:text",
        "nmro_atrzcn_eps:text", "mes_dcto:text",
    ),
}


def canonical_json(value):
    """Sort keys without rounding SQL decimal JSON numbers through binary floats."""
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("Número JSON no finito")
        raw = format(value, "f")
        return raw.rstrip("0").rstrip(".") if "." in raw else raw
    if isinstance(value, dict):
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + canonical_json(value[k])
                              for k in sorted(value)) + "}"
    if isinstance(value, list):
        return "[" + ",".join(canonical_json(v) for v in value) + "]"
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def canonical_hash(value):
    """Object key order is irrelevant; array order and JSON types remain significant."""
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def parse_period(raw):
    name, start, end = raw.split(":")
    if not name or date.fromisoformat(start) > date.fromisoformat(end):
        raise ValueError("Período inválido: nombre:YYYY-MM-DD:YYYY-MM-DD")
    return {"period": name, "start": start, "end": end}


def compare_results(before, after):
    """Compare only successful samples of identical requests, split cold/warm."""
    fields = ("report", "period", "start", "end", "operation", "phase")
    groups = []
    for document in (before, after):
        grouped = {}
        for run in document["runs"]:
            key = tuple(run[field] for field in fields)
            grouped.setdefault(key, []).append(run)
        groups.append(grouped)
    rows = []
    for key in sorted(groups[0].keys() | groups[1].keys()):
        row = dict(zip(fields, key, strict=True))
        valid = [[r for r in group.get(key, []) if r.get("error") is None
                  and r.get("status") is not None and 200 <= r["status"] < 300]
                 for group in groups]
        medians = [statistics.median(r["seconds"] for r in runs) if runs else None
                   for runs in valid]
        hashes = [{r.get("sha256") for r in runs} for runs in valid]
        row.update(before_seconds=medians[0], after_seconds=medians[1],
                   speedup=medians[0] / medians[1] if all(medians) else None,
                   hashes_match=(hashes[0] == hashes[1] and len(hashes[0]) == 1)
                   if all(valid) and all(None not in h for h in hashes) else None,
                   before_failures=len(groups[0].get(key, [])) - len(valid[0]),
                   after_failures=len(groups[1].get(key, [])) - len(valid[1]))
        rows.append(row)
    return rows


def request(base, path, timeout, token=None, body=None, export=False):
    """Read to EOF; preserve partial status/bytes on transport failures."""
    headers = {"Accept": "*/*" if export else "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        data = canonical_json(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, data=data, headers=headers)  # noqa: S310
    result = {"status": None, "seconds": None, "bytes": 0, "row_count": None,
              "total_count": None, "sha256": None, "error": None}
    started = time.perf_counter()
    chunks = []
    digest = hashlib.sha256()
    payload = None
    try:
        try:
            response = urllib.request.urlopen(req, timeout=timeout)  # noqa: S310
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            result["status"] = response.code
            result["content_type"] = response.headers.get("Content-Type", "")
            total = response.headers.get("X-Total-Count")
            result["total_count"] = int(total) if total and total.isdigit() else None
            while block := response.read(65536):
                result["bytes"] += len(block)
                digest.update(block)
                if not export or "json" in result["content_type"] or response.code >= 400:
                    chunks.append(block)
        result["seconds"] = time.perf_counter() - started
        if chunks or not export:
            raw = b"".join(chunks)
            try:
                payload = json.loads(raw, parse_float=Decimal)
            except (ValueError, UnicodeError):
                if not export or result["status"] >= 400:
                    result["error"] = "Respuesta no JSON: " + raw[:300].decode("utf-8", "replace")
            if isinstance(payload, dict) and any(k in payload for k in ("detail", "error")):
                result["error"] = canonical_json(payload)[:500]
        if not 200 <= result["status"] < 300:
            result["error"] = result["error"] or f"HTTP {result['status']}: {str(payload)[:500]}"
        if result["error"] is None:
            result["sha256"] = digest.hexdigest() if export else canonical_hash(payload)
            if isinstance(payload, list):
                result["row_count"] = len(payload)
            elif isinstance(payload, dict):
                counts = {k: len(v) for k, v in payload.items() if isinstance(v, list)}
                result["table_row_counts"] = counts
                result["row_count"] = counts.get("rows")
                if result["row_count"] is None:
                    result["row_count"] = counts.get("general")
    except (OSError, ValueError, http.client.HTTPException) as exc:
        result["error"] = f"{type(exc).__name__}: {exc}"
    finally:
        if result["seconds"] is None:
            result["seconds"] = time.perf_counter() - started
        if export:
            result["time_to_last_byte_seconds"] = result["seconds"]
    return result, payload


def report_path(report):
    suffix = {"incapacities": "disability-management",
              "management-secretariat": "management-secretariat/detailed-invoices"}
    return "/statistics/administrative/" + suffix.get(report, report)


def run(args, periods):
    login, session = request(args.base_url, "/auth/login", args.timeout,
                             body={"identificador": args.username, "contrasena": args.password})
    token = session.get("access_token") if isinstance(session, dict) else None
    # Never persist the login body, token, password, or user identity.
    document = {"schema_version": 1, "base_url": args.base_url, "periods": periods,
                "reports": args.reports, "repeat": args.repeat,
                "include_export": args.include_export,
                "timeout": args.timeout, "page_limit": 50, "page_offset": 0,
                "runs": [], "authentication": {"status": login["status"],
                                               "ok": bool(token) and not login["error"]}}
    for report in args.reports:
        for period in periods:
            query = {"fecha_inicial": period["start"], "fecha_final": period["end"]}
            for index in range(args.repeat):
                meta = {"report": report, **period, "iteration": index + 1,
                        "phase": "cold" if index == 0 else "warm"}
                params = dict(query)
                if report in PAGED:
                    params.update(limit=50, offset=0)
                path = report_path(report)
                if token and not login["error"]:
                    consult, payload = request(args.base_url, path + "?" +
                                               urllib.parse.urlencode(params), args.timeout, token)
                else:
                    consult = {"status": login["status"], "seconds": 0, "bytes": 0,
                               "sha256": None, "row_count": None, "error": "Autenticación fallida"}
                    payload = None
                document["runs"].append({**meta, "operation": "consult", **consult})
                if args.include_export:
                    if not token or (report == "sivigila" and consult["error"]):
                        exported = {"status": None, "seconds": 0, "bytes": 0, "sha256": None,
                                    "error": "Exportación omitida: consulta/autenticación fallida"}
                    elif report == "sivigila":
                        exported, _ = request(args.base_url, path + "/export/xlsx", args.timeout,
                                              token, payload, export=True)
                    else:
                        export_params = list(query.items()) + [("formato", "csv")]
                        export_params += [("columnas", col) for col in COLUMNS[report]]
                        exported, _ = request(args.base_url, path + "/export?" +
                                              urllib.parse.urlencode(export_params), args.timeout,
                                              token, export=True)
                    document["runs"].append({**meta, "operation": "export", **exported})
                # Checkpoint after every sample; response data are discarded.
                Path(args.output).write_text(json.dumps(document, ensure_ascii=False, indent=2),
                                             encoding="utf-8")
    return document


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    measure = subs.add_parser("run", help="Medir contra backend real; no modifica informes")
    measure.add_argument("--base-url", required=True, help="URL incluyendo prefijo API (/api/v1)")
    measure.add_argument("--username", default=os.environ.get("NEXORA_BENCH_USER"))
    measure.add_argument("--password", default=os.environ.get("NEXORA_BENCH_PASSWORD"))
    measure.add_argument("--reports", nargs="+", choices=REPORTS, default=list(REPORTS))
    measure.add_argument("--periods", nargs="+", default=list(DEFAULT_PERIODS),
                         help="nombre:inicio:fin (ISO, inclusivos), fechas fijas")
    measure.add_argument("--repeat", type=int, default=4,
                         help="Total: primera fría + N-1 calientes")
    measure.add_argument("--timeout", type=float, default=600, help="Timeout de socket en segundos")
    measure.add_argument("--include-export", action="store_true")
    measure.add_argument("--output", required=True)
    compare = subs.add_parser("compare", help="Comparar medianas y hashes sin red")
    compare.add_argument("before")
    compare.add_argument("after")
    args = parser.parse_args(argv)
    if args.command == "compare":
        documents = [json.loads(Path(p).read_text(encoding="utf-8"))
                     for p in (args.before, args.after)]
        for row in compare_results(*documents):
            speed = f"{row['speedup']:.2f}x" if row["speedup"] is not None else "N/D"
            match = {True: "sí", False: "NO", None: "N/D"}[row["hashes_match"]]
            print(f"{row['report']} / {row['period']} ({row['start']}..{row['end']}) / "
                  f"{row['operation']} / {row['phase']}: {speed}; hashes iguales: {match}; "
                  f"fallos {row['before_failures']} → {row['after_failures']}")
        return 0
    parsed_url = urllib.parse.urlsplit(args.base_url)
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        parser.error("--base-url debe ser HTTP(S)")
    if parsed_url.username or parsed_url.password or parsed_url.query or parsed_url.fragment:
        parser.error("--base-url no admite credenciales, query ni fragmento")
    args.base_url = args.base_url.rstrip("/")
    if not args.username or not args.password:
        parser.error("Indica usuario/contraseña o NEXORA_BENCH_USER / NEXORA_BENCH_PASSWORD")
    if args.repeat < 1 or args.timeout <= 0:
        parser.error("--repeat y --timeout deben ser positivos")
    try:
        periods = [parse_period(p) for p in args.periods]
    except ValueError as exc:
        parser.error(str(exc))
    if (len({p["period"] for p in periods}) != len(periods)
            or len(set(args.reports)) != len(args.reports)):
        parser.error("No se permiten nombres de períodos/informes duplicados")
    document = run(args, periods)
    failures = sum(bool(r["error"]) for r in document["runs"])
    print(f"{len(document['runs'])} muestras; {failures} fallos; salida: {args.output}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
