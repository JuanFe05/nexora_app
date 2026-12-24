"""Port of the document store and the outcome vocabulary shared by every adapter."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol

from nexora.document_storage.domain.location import StorageLocation


class AccessStatus(StrEnum):
    AVAILABLE = "disponible"
    UNREACHABLE = "desconectada"  # server down, network error, timeout
    AUTH_FAILED = "credenciales"  # the service credentials were rejected
    SHARE_NOT_FOUND = "recurso_no_existe"
    NOT_FOUND = "carpeta_no_existe"
    PERMISSION_DENIED = "sin_permisos"
    NOT_CONFIGURED = "sin_configurar"  # the server has no way to reach this location
    ERROR = "error"


@dataclass(frozen=True)
class AccessReport:
    status: AccessStatus
    message: str

    @property
    def ok(self) -> bool:
        return self.status is AccessStatus.AVAILABLE


class StorageUnavailableError(OSError):
    """The location cannot be used right now; carries a user-facing report."""

    def __init__(self, report: AccessReport) -> None:
        super().__init__(report.message)
        self.report = report


class DocumentExistsError(OSError):
    """A document already exists at the target and overwriting was not requested."""


@dataclass(frozen=True)
class StoredFile:
    name: str
    size_bytes: int


class DocumentStore(Protocol):
    """Physical storage. Blocking calls: run them in a worker thread from async code."""

    def check(self, location: StorageLocation) -> AccessReport: ...

    def list_folders(self, location: StorageLocation) -> list[str]: ...

    def list_files(
        self, location: StorageLocation, folder_segments: tuple[str, ...]
    ) -> list[StoredFile]: ...

    def exists(self, location: StorageLocation, segments: tuple[str, ...]) -> bool: ...

    def move(
        self,
        location: StorageLocation,
        source: tuple[str, ...],
        target: tuple[str, ...],
    ) -> None: ...

    def write(
        self,
        location: StorageLocation,
        segments: tuple[str, ...],
        content: bytes,
        *,
        overwrite: bool,
    ) -> None: ...

    def read(self, location: StorageLocation, segments: tuple[str, ...]) -> bytes: ...

    def delete(self, location: StorageLocation, segments: tuple[str, ...]) -> None: ...
