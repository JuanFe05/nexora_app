"""Politica de la ruta raiz de almacenamiento de soportes y construccion de rutas del NAS.

Es logica pura (sin HTTP ni base de datos). La ruta raiz solo es aceptable si es absoluta, no
contiene segmentos `..` y queda dentro de una raiz permitida por configuracion del servidor.
"""

from __future__ import annotations

import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path, PurePath

STORAGE_KEY = "SOPORTES"
STORAGE_NAME = "Almacenamiento de soportes"
_UNSAFE = re.compile(r'[\x00-\x1f<>:"/\\|?*]')


class InvalidStoragePathError(ValueError):
    """The root path is rejected by policy; the message is safe to show to users."""


@dataclass(frozen=True)
class PathCheck:
    valid: bool
    message: str


def _contains(root: str, candidate: str) -> bool:
    try:
        return os.path.commonpath([os.path.normcase(root), os.path.normcase(candidate)]) == (
            os.path.normcase(root)
        )
    except ValueError:  # different drives
        return False


def normalize_root(raw: str, allowed_roots: tuple[str, ...]) -> str:
    """Return the canonical root or raise `InvalidStoragePathError` (never touches the disk)."""
    value = raw.strip()
    if not value:
        raise InvalidStoragePathError("Indique la ruta raíz de almacenamiento.")
    if "\x00" in value or ".." in PurePath(value).parts:
        raise InvalidStoragePathError("La ruta contiene segmentos no permitidos.")
    if not allowed_roots:
        raise InvalidStoragePathError("El servidor no tiene raíces de almacenamiento autorizadas.")
    path = Path(value)
    if not path.is_absolute() and not value.startswith("/"):
        raise InvalidStoragePathError("La ruta debe ser absoluta.")
    candidate = os.path.normpath(value)
    if not any(_contains(os.path.normpath(root), candidate) for root in allowed_roots):
        raise InvalidStoragePathError("La ruta está fuera del almacenamiento autorizado.")
    # Symlinks/junctions must not lead outside the authorized share.
    real = os.path.realpath(candidate)
    if not any(_contains(os.path.realpath(root), real) for root in allowed_roots):
        raise InvalidStoragePathError("La ruta está fuera del almacenamiento autorizado.")
    return candidate


def share_of(root: str, allowed_roots: tuple[str, ...]) -> str | None:
    """The authorized root (shared resource) that contains `root`, if any."""
    matches = [
        os.path.normpath(r)
        for r in allowed_roots
        if _contains(os.path.normpath(r), os.path.normpath(root))
    ]
    return max(matches, key=len, default=None)


def relative_to_share(root: str, share: str) -> str:
    relative = os.path.relpath(os.path.normpath(root), os.path.normpath(share))
    return "" if relative == "." else relative.replace("\\", "/")


MAX_FOLDERS = 500


def list_folders(path: str | None, allowed_roots: tuple[str, ...]) -> list[tuple[str, str]]:
    """Sub-directories (name, full path) of `path`; without `path` the authorized shares.

    Only directories, never files; hidden/system names and symlinks are skipped, and the
    target must resolve inside an authorized root.
    """
    if path is None:
        return [(os.path.normpath(root), os.path.normpath(root)) for root in allowed_roots]
    base = normalize_root(path, allowed_roots)
    folders: list[tuple[str, str]] = []
    try:
        with os.scandir(base) as entries:
            for entry in entries:
                if entry.name.startswith((".", "$")):
                    continue
                try:
                    if entry.is_dir(follow_symlinks=False):
                        folders.append((entry.name, os.path.join(base, entry.name)))
                except OSError:
                    continue
    except OSError:
        raise InvalidStoragePathError("No se pudo leer la carpeta seleccionada.") from None
    folders.sort(key=lambda item: item[0].casefold())
    return folders[:MAX_FOLDERS]


def check_directory(root: str, share: str | None = None) -> PathCheck:
    """Check that the share and folder exist and are readable and writable by the service."""
    path = Path(root)
    if share is not None and not Path(share).is_dir():
        return PathCheck(False, "El recurso compartido no está disponible.")
    if not path.is_dir():
        return PathCheck(False, "La carpeta indicada no existe o no es accesible.")
    if not os.access(path, os.R_OK | os.X_OK):
        return PathCheck(False, "Permisos insuficientes: el servidor no puede leer la carpeta.")
    try:
        with tempfile.NamedTemporaryFile(dir=path, prefix=".nexora-check-", delete=True):
            pass
    except PermissionError:
        return PathCheck(False, "Permisos insuficientes: el servidor no puede escribir aquí.")
    except OSError:
        return PathCheck(False, "Error de lectura o escritura en la carpeta.")
    return PathCheck(True, "La carpeta está disponible y tiene permisos de lectura y escritura.")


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


def validate_patterns(patterns: PathPatterns) -> PathPatterns:
    adm = validate_pattern("admision", patterns.admissions_folder, patterns.admissions_pattern)
    tra = validate_pattern(
        "transaccion", patterns.transactions_folder, patterns.transactions_pattern
    )
    return PathPatterns(*adm, *tra)


def record_folder(patterns: PathPatterns, slug: str, company: str, number: str) -> tuple[str, ...]:
    """Relative folder segments of one record, from the configured pattern and real data."""
    _, pattern = patterns.for_kind(slug)
    values = {EMPRESA_VAR: safe_segment(company), _RECORD_VARS[slug]: safe_segment(number)}
    segments = [part for part in pattern.split("/") if part]
    return tuple(_TOKEN.sub(lambda m: values[m.group(0)], part) for part in segments)


MAX_PDF_TAIL = 1024


def validate_pdf(content: bytes, max_bytes: int) -> str | None:
    """Return a user-facing error for content that is not a real, non-empty PDF, else None."""
    if not content:
        return "El archivo está vacío."
    if len(content) > max_bytes:
        return f"El archivo supera el límite de {max_bytes // (1024 * 1024)} MB."
    if not content.startswith(b"%PDF-"):
        return "El contenido no corresponde a un PDF válido."
    if b"%%EOF" not in content[-MAX_PDF_TAIL:]:
        return "El PDF está incompleto o dañado."
    return None


def resolve_inside(root: str, *segments: str) -> Path:
    """Join segments under `root`, refusing any result that escapes it."""
    base = Path(root).resolve()
    target = base.joinpath(*segments).resolve()
    if not _contains(str(base), str(target)):
        raise InvalidStoragePathError("La ruta del archivo queda fuera del almacenamiento.")
    return target


def write_atomic(target: Path, content: bytes) -> None:
    """Create the folder on first use and replace the file safely (temp file + rename)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(dir=target.parent, prefix=".nexora-", suffix=".part")
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_name, target)
    except BaseException:
        Path(temp_name).unlink(missing_ok=True)
        raise
