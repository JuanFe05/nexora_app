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
BASE_FOLDER = "Facturacion"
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


def record_folder(company: str, kind_folder: str, number: str) -> tuple[str, ...]:
    """Relative folder segments: Facturacion/Empresa/(Admisiones|Transacciones)/Numero."""
    return (BASE_FOLDER, safe_segment(company), kind_folder, safe_segment(number))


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
