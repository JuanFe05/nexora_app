"""Organizacion documental de los soportes de facturacion (logica pura, sin HTTP ni disco).

El destino fisico y el acceso a el viven en `nexora.document_storage`; aqui solo se decide como
se nombran y organizan las carpetas y archivos de cada admision/transaccion.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

STORAGE_KEY = "SOPORTES"
STORAGE_NAME = "Almacenamiento de soportes"
_UNSAFE = re.compile(r'[\x00-\x1f<>:"/\\|?*]')


class InvalidStoragePathError(ValueError):
    """The root path is rejected by policy; the message is safe to show to users."""


def safe_segment(value: str) -> str:
    """One path segment from business data: no separators, controls or trailing dots/spaces."""
    cleaned = _UNSAFE.sub("_", value.strip()).strip(" .")
    if not cleaned:
        raise InvalidStoragePathError("Un dato del registro no es válido para una carpeta.")
    return cleaned[:120]


def support_file_name(support_type: str, number: str, sequence: int) -> str:
    base = f"{support_type}_{safe_segment(number)}"
    return f"{base}_{sequence}.pdf" if support_type == "OTROS" else f"{base}.pdf"


EMPRESA_VAR = "{EMPRESA}"
MAX_PATTERN_LENGTH = 300
MAX_PATTERN_SEGMENTS = 8
_TOKEN = re.compile(r"\{[^{}]*\}")
_RECORD_VARS = {"admision": "{NUMERO_ADMISION}", "transaccion": "{NUMERO_TRANSACCION}"}


@dataclass(frozen=True)
class PathPatterns:
    """Configurable folder layout of the supports; variables are system data, never free text."""

    admissions_folder: str = "Admisiones"
    admissions_pattern: str = "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/"
    transactions_folder: str = "Transacciones"
    transactions_pattern: str = "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/"
    # Resubmitted (corrected) supports: {EMPRESA}/<correction_folder>/<kind folder>/<NUMERO>.
    correction_folder: str = "correcciones"

    def for_kind(self, slug: str) -> tuple[str, str]:
        """(folder name, pattern) of a record kind slug (`admision` or `transaccion`)."""
        if slug == "admision":
            return self.admissions_folder, self.admissions_pattern
        return self.transactions_folder, self.transactions_pattern


def _literal_segment(text: str, label: str) -> None:
    if not text.strip() or text.strip(" .") != text or _UNSAFE.search(text) or len(text) > 120:
        raise InvalidStoragePathError(f"{label}: nombre de carpeta no válido.")


def validate_pattern(slug: str, folder: str, pattern: str) -> tuple[str, str]:
    """Normalized (folder, pattern) or `InvalidStoragePathError`; pure, never touches the disk."""
    record_var = _RECORD_VARS[slug]
    label = "Ruta de admisiones" if slug == "admision" else "Ruta de transacciones"
    folder = folder.strip()
    pattern = pattern.strip().replace("\\", "/")
    if "{" in folder or "}" in folder:
        raise InvalidStoragePathError(f"{label}: el nombre de la carpeta no admite variables.")
    _literal_segment(folder, label)
    if len(pattern) > MAX_PATTERN_LENGTH or pattern.startswith("/") or "\x00" in pattern:
        raise InvalidStoragePathError(f"{label}: el patrón no es válido o es una ruta absoluta.")
    segments = [part.strip() for part in pattern.split("/") if part.strip()]
    if not segments or len(segments) > MAX_PATTERN_SEGMENTS:
        raise InvalidStoragePathError(f"{label}: el patrón debe tener entre 1 y 8 carpetas.")
    found: list[str] = []
    for segment in segments:
        if segment in {".", ".."}:
            raise InvalidStoragePathError(f"{label}: el patrón contiene segmentos no permitidos.")
        tokens = _TOKEN.findall(segment)
        found.extend(tokens)
        if any(token not in {EMPRESA_VAR, record_var} for token in tokens):
            raise InvalidStoragePathError(f"{label}: variable no permitida en el patrón.")
        literal = _TOKEN.sub("", segment)
        if literal and (_UNSAFE.search(literal) or "{" in literal or "}" in literal):
            raise InvalidStoragePathError(f"{label}: el patrón contiene caracteres no válidos.")
        if not literal and not tokens:
            raise InvalidStoragePathError(f"{label}: el patrón contiene segmentos vacíos.")
    if EMPRESA_VAR not in found or record_var not in found:
        raise InvalidStoragePathError(
            f"{label}: el patrón debe conservar {EMPRESA_VAR} y {record_var}."
        )
    if folder not in segments:
        raise InvalidStoragePathError(f"{label}: el patrón debe incluir la carpeta «{folder}».")
    return folder, "/".join(segments) + "/"


def _validate_correction_folder(name: str) -> str:
    """One plain folder name: the correction folder is a single segment, never a path."""
    cleaned = name.strip()
    if not cleaned or cleaned in {".", ".."} or "/" in cleaned or "\\" in cleaned:
        raise ValueError(
            "La carpeta de correcciones debe ser un solo nombre, sin separadores ni '.' o '..'."
        )
    if len(cleaned) > 120:
        raise ValueError("La carpeta de correcciones no puede superar 120 caracteres.")
    return cleaned


def validate_patterns(patterns: PathPatterns) -> PathPatterns:
    adm = validate_pattern("admision", patterns.admissions_folder, patterns.admissions_pattern)
    tra = validate_pattern(
        "transaccion", patterns.transactions_folder, patterns.transactions_pattern
    )
    correction = _validate_correction_folder(patterns.correction_folder)
    return PathPatterns(*adm, *tra, correction)


def record_folder(patterns: PathPatterns, slug: str, company: str, number: str) -> tuple[str, ...]:
    """Relative folder segments of one record, from the configured pattern and real data."""
    _, pattern = patterns.for_kind(slug)
    values = {EMPRESA_VAR: safe_segment(company), _RECORD_VARS[slug]: safe_segment(number)}
    segments = [part for part in pattern.split("/") if part]
    return tuple(_TOKEN.sub(lambda m: values[m.group(0)], part) for part in segments)


def correction_folder(
    patterns: PathPatterns, slug: str, company: str, number: str
) -> tuple[str, ...]:
    """Record folder with the correction folder placed right after the company folder."""
    segments = [part for part in patterns.for_kind(slug)[1].split("/") if part]
    cut = next((i + 1 for i, part in enumerate(segments) if EMPRESA_VAR in part), 0)
    base = record_folder(patterns, slug, company, number)
    return (*base[:cut], safe_segment(patterns.correction_folder), *base[cut:])


MAX_PDF_TAIL = 1024


def validate_pdf(content: bytes, max_bytes: int) -> str | None:
    """Return a user-facing error for content that is not a real, non-empty PDF, else None."""
    if not content:
        return "El archivo está vacío y no puede procesarse."
    if len(content) > max_bytes:
        return f"El archivo supera el tamaño máximo permitido de {max_bytes // (1024 * 1024)} MB."
    if not content.startswith(b"%PDF-"):
        return "Solo se permiten archivos PDF."
    if b"%%EOF" not in content[-MAX_PDF_TAIL:]:
        return "Solo se permiten archivos PDF."
    return None
