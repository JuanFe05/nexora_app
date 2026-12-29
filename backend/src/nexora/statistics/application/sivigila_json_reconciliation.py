"""Stateless reconciliation: one invoice stream, tuple lookup, original JSON untouched."""

import json
from collections.abc import Iterable
from typing import Any

from nexora.statistics.application.report import Report
from nexora.statistics.application.sivigila_json import inspect_document
from nexora.statistics.domain.filters import InvalidReportFilter, ReportFilter
from nexora.statistics.domain.general_billing import month_name, normalize_text, parse_date

PROVIDERS = {
    "FLORIDA-CRA 19 # 10-32": "762750239501",
    "SEDE 3 CRA 19 # 10-52": "762750239501",
    "MIRANDA-CL 10 # 7-31": "194550801701",
    "CORINTO-CL 7 # 7 -79": "192120801702",
}
PROVIDERS_BY_SITE = {"".join(c for c in k.upper() if c.isalnum()): v for k, v in PROVIDERS.items()}
Key = tuple[str, str, str, str]
Index = dict[Key, set[str]]


def key(cups: Any, document: Any, value: Any) -> Key:
    parsed = parse_date(value)
    return (normalize_text(cups), normalize_text(document),
            f"{parsed.day:02d}" if parsed else "", month_name(value))


def _site_key(site: str | None) -> str:
    """Site names compare ignoring case, spaces and punctuation (e.g. «7 -79» vs «7-79»)."""
    return "".join(c for c in (site or "").upper() if c.isalnum())


def _invoice_cups(code: Any) -> str:
    """Invoice codes of eight digits carry a two-digit suffix; the CUPS is the first six."""
    text = normalize_text(code)
    return text[:6] if len(text) == 8 and text.isdigit() else text


def add_rows(index: Index, rows: Iterable[dict[str, Any]]) -> None:
    for row in rows:
        identity = key(_invoice_cups(row.get("cdgo_prcdmnto")), row.get("cc_afldo"),
                       row.get("fcha_dcto"))
        if all(identity):
            index.setdefault(identity, set()).add(normalize_text(row.get("sede")))


def validate_files(files: list[dict[str, Any]]) -> None:
    if not 1 <= len(files) <= 2:
        raise InvalidReportFilter("Se requieren entre uno y dos archivos.")
    regimes = [file.get("regimen") for file in files]
    if any(r not in ("subsidiado", "contributivo") for r in regimes):
        raise InvalidReportFilter("El régimen no es válido.")
    if len(set(regimes)) != len(regimes):
        raise InvalidReportFilter("No se permiten regímenes duplicados.")
    for file in files:
        data = file["documento"]
        inspect_document(json.dumps(data).encode("utf-8"))
        for user in data["usuarios"]:
            services = user.get("servicios")
            if services is None:
                continue
            if not isinstance(services, dict):
                raise InvalidReportFilter("El campo «servicios» debe ser un objeto.")
            for table in ("consultas", "procedimientos"):
                items = services.get(table)
                if items is not None and (
                    not isinstance(items, list) or not all(isinstance(i, dict) for i in items)
                ):
                    raise InvalidReportFilter(f"El campo «{table}» debe ser una lista de objetos.")


def _result(files: list[dict[str, Any]], index: Index) -> dict[str, Any]:
    detail = []
    summary = dict.fromkeys(("total_importados", "encontrados", "actualizados",
                             "sin_coincidencia", "ambiguos", "sedes_no_configuradas"), 0)
    counters = {"actualizado": "actualizados", "sin_coincidencia": "sin_coincidencia",
                "ambiguo": "ambiguos", "sede_no_configurada": "sedes_no_configuradas"}
    for file in files:
        positions = dict.fromkeys(("consultas", "procedimientos"), 0)
        for user_index, user in enumerate(file["documento"]["usuarios"]):
            for table in positions:
                for service_index, service in enumerate((user.get("servicios") or {}).get(table)
                                                        or []):
                    code_field = "codConsulta" if table == "consultas" else "codProcedimiento"
                    code = service.get(code_field)
                    document = user.get("numDocumentoIdentificacion")
                    value = str(service.get("fechaInicioAtencion") or "")[:10]
                    identity = key(code, document, value)
                    cups, patient, day, month = identity
                    sites = index.get(identity, set()) if all(identity) else set()
                    site = next(iter(sites)) if len(sites) == 1 else None
                    new = None
                    if not sites:
                        state = "sin_coincidencia"
                    elif len(sites) > 1:
                        state = "ambiguo"
                    elif _site_key(site) not in PROVIDERS_BY_SITE:
                        state = "sede_no_configurada"
                    else:
                        state = "actualizado"
                        new = PROVIDERS_BY_SITE[_site_key(site)]
                    detail.append({
                        "regimen": file["regimen"], "archivo": file["nombre"],
                        "usuario_indice": user_index, "servicio_indice": service_index,
                        "tipo": table, "fila": positions[table],
                        "cups_id_dia_mes": "".join(str(v) if v is not None else "" for v in
                                                  (code, document, day, month)),
                        "cups": cups, "documento": patient, "dia": day, "mes": month,
                        "estado": state, "sede": site,
                        "cod_prestador_anterior": service.get("codPrestador"),
                        "cod_prestador_nuevo": new,
                    })
                    positions[table] += 1
                    summary["total_importados"] += 1
                    summary[counters[state]] += 1
                    summary["encontrados"] += int(state != "sin_coincidencia")
    return {"resumen": summary, "detalle": detail}


def reconcile(files: list[dict[str, Any]], rows: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Pure entry point; returns patches only, never modifies source documents or identifiers."""
    validate_files(files)
    index: Index = {}
    add_rows(index, rows)
    return _result(files, index)


class Reconciliation:
    def __init__(self, report: Report) -> None:
        self.report = report

    async def build(self, files: list[dict[str, Any]], filters: ReportFilter) -> dict[str, Any]:
        validate_files(files)
        index: Index = {}
        async for chunk in self.report.export_chunks(filters):
            add_rows(index, chunk)
        return _result(files, index)
