r"""Storage location value object: where documents live, parsed and validated as pure text.

A location is the physical place configured by an administrator: a Windows UNC share path
(`\\server\share\folder`) or, when explicitly enabled, an absolute local directory. Parsing is
textual on purpose: `Path.is_absolute()` does not recognise UNC paths on Linux.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

_SPLIT = re.compile(r"[\\/]+")
_DRIVE = re.compile(r"^[A-Za-z]:[\\/]")
_UNSAFE = re.compile(r'[\x00-\x1f<>:"|?*]')
_SEGMENT_UNSAFE = re.compile(r'[\x00-\x1f<>:"|?*\\/]')
UNC_HINT = "Use el formato \\\\servidor\\recurso\\carpeta."
MAX_LOCATION_LENGTH = 500


class InvalidLocationError(ValueError):
    """The path is rejected by policy; the message is safe to show to users."""


def is_unc(value: str) -> bool:
    r"""`\\host\share...` or `//host/share...` (not device paths such as `\\?\`)."""
    return value[:2] in ("\\\\", "//") and value[2:3] not in ("", "/", "\\", "?", ".")


def check_segment(segment: str) -> str:
    """One folder/file name: no separators, controls, traversal or trailing dots/spaces."""
    if (
        not segment
        or segment in {".", ".."}
        or _SEGMENT_UNSAFE.search(segment)
        or segment != segment.strip()
        or segment.endswith(".")
        or len(segment) > 255
    ):
        raise InvalidLocationError("La ruta contiene nombres de carpeta no permitidos.")
    return segment


@dataclass(frozen=True)
class StorageLocation:
    """Configured destination. `parts` are the folders under the share (UNC) or the root (local)."""

    kind: Literal["unc", "local"]
    host: str | None
    share: str | None
    parts: tuple[str, ...]
    local_root: str | None = None

    @property
    def share_path(self) -> str | None:
        r"""`\\host\share`: the SMB resource, distinct from the folder inside it."""
        return f"\\\\{self.host}\\{self.share}" if self.kind == "unc" else None

    @property
    def folder(self) -> str:
        """Folder inside the share (UNC) or the full local path."""
        if self.kind == "unc":
            return "/".join(self.parts)
        return self.local_root or ""

    @property
    def text(self) -> str:
        """Canonical text stored in the database, exactly as the administrator configured it."""
        if self.kind == "unc":
            return "\\\\" + "\\".join((self.host or "", self.share or "", *self.parts))
        return self.local_root or ""

    def child(self, *segments: str) -> StorageLocation:
        for segment in segments:
            check_segment(segment)
        if self.kind == "unc":
            return StorageLocation("unc", self.host, self.share, (*self.parts, *segments))
        return StorageLocation(
            "local", None, None, (), _join_local(self.local_root or "", segments)
        )

    def parent(self) -> StorageLocation | None:
        if self.kind == "unc" and self.parts:
            return StorageLocation("unc", self.host, self.share, self.parts[:-1])
        return None


def _join_local(root: str, segments: tuple[str, ...]) -> str:
    sep = "\\" if "\\" in root or _DRIVE.match(root) else "/"
    return sep.join((root.rstrip("\\/"), *segments)) if segments else root


def parse_location(raw: str) -> StorageLocation:
    """Parse `raw` into a location or raise `InvalidLocationError`. Never touches the disk."""
    value = raw.strip()
    if not value:
        raise InvalidLocationError("Indique la ruta de almacenamiento.")
    if len(value) > MAX_LOCATION_LENGTH or "\x00" in value:
        raise InvalidLocationError("La ruta no es válida.")
    if ".." in _SPLIT.split(value):
        raise InvalidLocationError("La ruta contiene segmentos no permitidos.")
    if is_unc(value):
        parts = tuple(p for p in _SPLIT.split(value) if p)
        if len(parts) < 2:
            raise InvalidLocationError(
                f"La ruta de red debe incluir servidor y recurso. {UNC_HINT}"
            )
        if any(_UNSAFE.search(p) or p != p.strip() or p.endswith(".") for p in parts):
            raise InvalidLocationError("La ruta de red contiene caracteres no permitidos.")
        return StorageLocation("unc", parts[0], parts[1], parts[2:])
    if value.startswith("/") or _DRIVE.match(value):
        return StorageLocation("local", None, None, (), value.rstrip("\\/") or value)
    raise InvalidLocationError(f"La ruta debe ser una ruta de red UNC. {UNC_HINT}")


def relative_segments(relative_path: str) -> tuple[str, ...]:
    """Validated segments of a stored `a/b/c.pdf` relative path."""
    segments = tuple(p for p in relative_path.split("/") if p)
    if not segments:
        raise InvalidLocationError("La ruta del archivo no es válida.")
    return tuple(check_segment(s) for s in segments)
