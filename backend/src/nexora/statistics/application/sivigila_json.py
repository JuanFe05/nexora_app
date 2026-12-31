"""Validación JSON sin estado: valida y aplana sin conservar archivos ni datos de usuarios."""

import json
from typing import Any

from nexora.statistics.domain.filters import InvalidReportFilter
from nexora.statistics.domain.general_billing import month_name, parse_date

REGIMES = {"subsidiado": "Régimen Subsidiado", "contributivo": "Régimen Contributivo"}
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
# Diagnóstico que reemplaza un «codDiagnosticoPrincipal» vacío al importar.
DEFAULT_DIAGNOSIS = "Z000"


def _reject_constant(value: str) -> None:
    raise ValueError(f"Constante no permitida: {value}")


def inspect_document(content: bytes) -> dict[str, Any]:
    """Valida JSON estricto y la estructura mínima; devuelve solo el resumen, sin datos clínicos."""
    if not content:
        raise InvalidReportFilter("El archivo está vacío.")
    try:
        data = json.loads(content.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (ValueError, RecursionError) as exc:
        raise InvalidReportFilter("El archivo no contiene un JSON válido en UTF-8.") from exc
    if not isinstance(data, dict):
        raise InvalidReportFilter("La estructura del archivo no es la esperada.")
    for key in ("numDocumentoIdObligado", "numFactura"):
        value = data.get(key)
        if not isinstance(value, str) or not value.strip():
            raise InvalidReportFilter(f"Falta el campo «{key}» o está vacío.")
    users = data.get("usuarios")
    if not isinstance(users, list) or not users or not all(isinstance(u, dict) for u in users):
        raise InvalidReportFilter("El campo «usuarios» debe ser una lista de usuarios no vacía.")
    return {
        "num_documento_id_obligado": data["numDocumentoIdObligado"].strip(),
        "num_factura": data["numFactura"].strip(),
        "total_usuarios": len(users),
    }


def flatten_document(data: dict[str, Any], regime: str, name: str) -> dict[str, Any]:
    """Aplana conservando valores originales y trazabilidad.

    Única excepción: un «codDiagnosticoPrincipal» vacío o ausente queda como «Z000».
    """
    reserved_keys = {
        "tipoRegimen", "archivoOrigen", "numDocumentoUsuario", "numDocumentoIdObligado",
        "diaAtencion", "mesAtencion", "CUPS_ID_DIA_MES",
    }

    def validate(value: Any, *, root: bool = False) -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                # El documento raíz es obligatorio y fuente del derivado.
                if key in reserved_keys and not (root and key == "numDocumentoIdObligado"):
                    raise InvalidReportFilter(f"El archivo usa un campo reservado: «{key}».")
                validate(child)
        elif isinstance(value, list):
            for child in value:
                validate(child)

    validate(data, root=True)
    trace = {"tipoRegimen": "Subsidiado" if regime == "subsidiado" else "Contributivo"}

    def row(added: dict[str, Any], source: dict[str, Any]) -> dict[str, Any]:
        # A source key must never replace the regime or the patient association.
        if reserved := next((key for key in added if key in source), None):
            raise InvalidReportFilter(f"El archivo usa un campo reservado: «{reserved}».")
        return {key: json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list))
                else value for key, value in (source | added).items()}

    rows: dict[str, list[dict[str, Any]]] = {
        "transaccion": [row(trace,
                            {k: v for k, v in data.items() if k != "usuarios"})],
        "usuarios": [], "consultas": [], "procedimientos": [],
    }
    for user in data["usuarios"]:
        rows["usuarios"].append(row(trace,
                                    {k: v for k, v in user.items() if k != "servicios"}))
        services = user.get("servicios")
        if services is None:
            continue
        if not isinstance(services, dict):
            raise InvalidReportFilter("El campo «servicios» debe ser un objeto.")
        for table in ("consultas", "procedimientos"):
            items = services.get(table)
            if items is None:
                continue
            if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
                raise InvalidReportFilter(f"El campo «{table}» debe ser una lista de objetos.")
            for item in items:
                if not str(item.get("codDiagnosticoPrincipal") or "").strip():
                    item = item | {"codDiagnosticoPrincipal": DEFAULT_DIAGNOSIS}
                date = str(item.get("fechaInicioAtencion") or "")[:10]
                parsed = parse_date(date)
                day = f"{parsed.day:02d}" if parsed else ""
                month = month_name(date)
                code = "codConsulta" if table == "consultas" else "codProcedimiento"
                rows[table].append(row({
                    "numFactura": data["numFactura"],
                    "usuario_consecutivo": user.get("consecutivo"),
                    "usuario_tipoDocumentoIdentificacion": user.get("tipoDocumentoIdentificacion"),
                    "numDocumentoUsuario": user.get("numDocumentoIdentificacion"),
                    "numDocumentoIdObligado": data["numDocumentoIdObligado"],
                    "diaAtencion": day, "mesAtencion": month, **trace,
                    "CUPS_ID_DIA_MES": "".join(str(v) if v is not None else "" for v in (
                        item.get(code), user.get("numDocumentoIdentificacion"), day, month,
                    )),
                }, item))
    result = {}
    for table, items in rows.items():
        added = ["tipoRegimen"]
        if table in ("consultas", "procedimientos"):
            added = ["numFactura", "usuario_consecutivo",
                     "usuario_tipoDocumentoIdentificacion", "numDocumentoUsuario",
                     "numDocumentoIdObligado", "diaAtencion", "mesAtencion",
                     "tipoRegimen", "CUPS_ID_DIA_MES"]
        # Gather every source key before appending associations and derived fields,
        # including keys first encountered in a later row.
        keys = dict.fromkeys(key for item in items for key in item)
        columns = [key for key in keys if key not in added]
        columns.extend(key for key in added if key in keys)
        result[table] = {
            "columns": [{"id": key, "label": key, "type": "text"} for key in columns],
            "rows": items,
        }
    return result


def process_document(content: bytes, regime: str, name: str) -> dict[str, Any]:
    """Valida y aplana un archivo en una sola pasada; no conserva nada."""
    if not name.lower().endswith(".json"):
        raise InvalidReportFilter("Solo se admiten archivos .json.")
    summary = inspect_document(content)
    tables = flatten_document(json.loads(content.decode("utf-8-sig")), regime, name)
    return {
        "regimen": regime,
        "nombre": name,
        "tamano": len(content),
        "num_factura": summary["num_factura"],
        "num_documento_id_obligado": summary["num_documento_id_obligado"],
        "total_usuarios": summary["total_usuarios"],
        "tablas": tables,
    }
