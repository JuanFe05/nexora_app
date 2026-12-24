"""Document storage use cases: choose the adapter for a location and expose a safe API.

Which adapter serves a location (the physical-access decision):
* UNC + SMB credentials configured on the server -> SMB client (works from a Linux container,
  no mount and no privileges; changing the server or share needs no infrastructure change).
* UNC without credentials on Windows -> native UNC access with the service account.
* local absolute path -> only inside the explicitly configured local roots.
Anything else is reported as not reachable; there is never a local fallback.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Mapping
from dataclasses import dataclass, field

from nexora.document_storage.domain.location import (
    InvalidLocationError,
    StorageLocation,
    parse_location,
    relative_segments,
)
from nexora.document_storage.domain.ports import (
    AccessReport,
    AccessStatus,
    DocumentStore,
    StorageUnavailableError,
    StoredFile,
)


@dataclass(frozen=True)
class DocumentStorageConfig:
    """Infrastructure settings (never user input). Credentials never reach the frontend."""

    smb_username: str | None = None
    smb_password: str | None = None
    smb_domain: str | None = None
    smb_credentials: Mapping[str, tuple[str, str, str | None]] = field(default_factory=dict)
    smb_timeout_seconds: int = 10
    allowed_hosts: tuple[str, ...] = ()
    local_roots: tuple[str, ...] = ()
    windows: bool = field(default_factory=lambda: os.name == "nt")

    @property
    def smb_configured(self) -> bool:
        return bool(self.smb_username and self.smb_password) or bool(self.smb_credentials)

    def smb_credentials_for(self, host: str) -> tuple[str, str, str | None] | None:
        """(username, password, domain) for a server: its own entry, else the default."""
        for known, creds in self.smb_credentials.items():
            if known.casefold() == host.casefold():
                return creds
        if self.smb_username and self.smb_password:
            return self.smb_username, self.smb_password, self.smb_domain
        return None


NOT_REACHABLE = (
    "El servidor de NEXORA no tiene forma de acceder a esta ruta de red: configure las "
    "credenciales SMB del servicio (NEXORA_STORAGE_SMB_USERNAME y NEXORA_STORAGE_SMB_PASSWORD, "
    "o NEXORA_STORAGE_SMB_CREDENTIALS por servidor)."
)


class DocumentStorageService:
    def __init__(
        self,
        config: DocumentStorageConfig,
        *,
        smb: DocumentStore | None = None,
        native: DocumentStore | None = None,
    ) -> None:
        self._config = config
        self._smb = smb
        self._native = native

    @property
    def local_roots(self) -> tuple[str, ...]:
        return self._config.local_roots

    # -- location policy -------------------------------------------------------------------
    def parse(self, raw: str) -> StorageLocation:
        """Canonical location or `InvalidLocationError` (never touches the disk)."""
        location = parse_location(raw)
        cfg = self._config
        if location.kind == "unc":
            hosts = {h.casefold() for h in cfg.allowed_hosts}
            if hosts and (location.host or "").casefold() not in hosts:
                raise InvalidLocationError("El servidor de la ruta no está autorizado.")
        elif not any(_inside(root, location.local_root or "") for root in cfg.local_roots):
            raise InvalidLocationError(
                "Solo se admiten rutas de red UNC (\\\\servidor\\recurso\\carpeta)."
            )
        return location

    def _store(self, location: StorageLocation) -> DocumentStore:
        cfg = self._config
        if (
            location.kind == "unc"
            and self._smb is not None
            and cfg.smb_credentials_for(location.host or "") is not None
        ):
            return self._smb
        if (location.kind == "local" or cfg.windows) and self._native is not None:
            return self._native
        raise StorageUnavailableError(AccessReport(AccessStatus.NOT_CONFIGURED, NOT_REACHABLE))

    # -- operations (blocking; use the async wrappers from request handlers) -----------------
    def check(self, location: StorageLocation) -> AccessReport:
        try:
            return self._store(location).check(location)
        except StorageUnavailableError as exc:
            return exc.report

    def check_raw(self, raw: str) -> tuple[StorageLocation | None, AccessReport]:
        try:
            location = self.parse(raw)
        except InvalidLocationError as exc:
            return None, AccessReport(AccessStatus.ERROR, str(exc))
        return location, self.check(location)

    def list_folders(self, location: StorageLocation) -> list[str]:
        return self._store(location).list_folders(location)

    def list_files(
        self, location: StorageLocation, folder_segments: tuple[str, ...]
    ) -> list[StoredFile]:
        return self._store(location).list_files(location, folder_segments)

    def exists(self, location: StorageLocation, relative: tuple[str, ...]) -> bool:
        return self._store(location).exists(location, relative)

    def write(
        self,
        location: StorageLocation,
        relative: tuple[str, ...],
        content: bytes,
        *,
        overwrite: bool,
    ) -> None:
        self._store(location).write(location, relative, content, overwrite=overwrite)

    def move(
        self,
        location: StorageLocation,
        source: tuple[str, ...],
        target: tuple[str, ...],
    ) -> None:
        self._store(location).move(location, source, target)

    def read(self, location: StorageLocation, relative_path: str) -> bytes:
        return self._store(location).read(location, relative_segments(relative_path))

    def delete(self, location: StorageLocation, relative_path: str) -> None:
        self._store(location).delete(location, relative_segments(relative_path))

    # -- async facade ------------------------------------------------------------------------
    async def acheck(self, location: StorageLocation) -> AccessReport:
        return await asyncio.to_thread(self.check, location)

    async def awrite(
        self,
        location: StorageLocation,
        relative: tuple[str, ...],
        content: bytes,
        *,
        overwrite: bool,
    ) -> None:
        await asyncio.to_thread(self.write, location, relative, content, overwrite=overwrite)


def _inside(root: str, candidate: str) -> bool:
    try:
        return os.path.commonpath([os.path.normcase(root), os.path.normcase(candidate)]) == (
            os.path.normcase(root)
        )
    except ValueError:
        return False
