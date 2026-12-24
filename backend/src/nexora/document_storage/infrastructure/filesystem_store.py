"""One `DocumentStore` over a small filesystem-operations protocol (local/UNC or SMB).

The folder logic (availability probe, safe create, no accidental overwrite, error vocabulary)
lives here once; only the way to touch the bytes differs between adapters.
"""

from __future__ import annotations

import contextlib
import errno
import socket
import uuid
from typing import Protocol

from nexora.document_storage.domain.location import (
    InvalidLocationError,
    StorageLocation,
    check_segment,
)
from nexora.document_storage.domain.ports import (
    AccessReport,
    AccessStatus,
    DocumentExistsError,
    StorageUnavailableError,
    StoredFile,
)

MAX_FOLDERS = 500
_STATUS_BAD_NETWORK_NAME = 0xC00000CC
_NT_AUTH = {
    0xC000006D,  # LOGON_FAILURE
    0xC000006A,  # WRONG_PASSWORD
    0xC0000064,  # NO_SUCH_USER
    0xC0000071,  # PASSWORD_EXPIRED
    0xC0000072,  # ACCOUNT_DISABLED
    0xC0000234,  # ACCOUNT_LOCKED_OUT
    0xC000006E,  # ACCOUNT_RESTRICTION
}
_STATUS_ACCESS_DENIED = 0xC0000022
_PROBE = b"nexora-storage-check"
_WIN_UNREACHABLE = {53, 64, 67, 1231, 1225, 121}  # network path/name not found, unreachable
_WIN_AUTH = {1326, 1219, 1203, 86}
_UNREACHABLE_ERRNO = {
    errno.ECONNREFUSED,
    errno.ECONNRESET,
    errno.ECONNABORTED,
    errno.ETIMEDOUT,
    errno.EHOSTUNREACH,
    errno.ENETUNREACH,
    errno.EHOSTDOWN,
    errno.ENETDOWN,
}


class FsOps(Protocol):
    def path(self, location: StorageLocation, segments: tuple[str, ...]) -> str: ...
    def sep(self) -> str: ...
    def share_root(self, location: StorageLocation) -> str | None: ...
    def is_dir(self, path: str) -> bool: ...
    def exists(self, path: str) -> bool: ...
    def dirs(self, path: str) -> list[str]: ...
    def files(self, path: str) -> list[StoredFile]: ...
    def makedirs(self, path: str) -> None: ...
    def write_new(self, path: str, content: bytes) -> None: ...
    def rename(self, src: str, dst: str, *, overwrite: bool) -> None: ...
    def read(self, path: str) -> bytes: ...
    def remove(self, path: str) -> None: ...


def report_for(exc: BaseException) -> AccessReport:
    """Translate any low-level failure into a clear, actionable status."""
    winerror = getattr(exc, "winerror", None)
    code = getattr(exc, "errno", None)
    name = type(exc).__name__
    if getattr(exc, "ntstatus", None) == _STATUS_BAD_NETWORK_NAME:
        return AccessReport(
            AccessStatus.SHARE_NOT_FOUND, "El recurso compartido no existe en el servidor."
        )
    ntstatus = getattr(exc, "ntstatus", None)
    if ntstatus == _STATUS_ACCESS_DENIED:
        return AccessReport(
            AccessStatus.PERMISSION_DENIED,
            "Permisos insuficientes: el servicio no puede leer o escribir en la carpeta.",
        )
    if (
        "Authentication" in name
        or "LogonFailure" in name
        or winerror in _WIN_AUTH
        or ntstatus in _NT_AUTH
    ):
        return AccessReport(
            AccessStatus.AUTH_FAILED,
            "El servidor rechazó las credenciales del servicio. Revise el usuario y la contraseña "
            "SMB configurados en la infraestructura.",
        )
    if isinstance(exc, PermissionError) or code in (errno.EACCES, errno.EPERM) or winerror == 5:
        return AccessReport(
            AccessStatus.PERMISSION_DENIED,
            "Permisos insuficientes: el servicio no puede leer o escribir en la carpeta.",
        )
    if (
        isinstance(exc, (ConnectionError, TimeoutError, socket.gaierror, socket.timeout))
        or code in _UNREACHABLE_ERRNO
        or winerror in _WIN_UNREACHABLE
        or "Connection" in name
        or "Timeout" in name
    ):
        return AccessReport(
            AccessStatus.UNREACHABLE,
            "No se pudo conectar con el servidor de archivos: está desconectado o no responde.",
        )
    if isinstance(exc, FileNotFoundError) or code == errno.ENOENT:
        return AccessReport(
            AccessStatus.NOT_FOUND, "La carpeta indicada no existe en el recurso compartido."
        )
    return AccessReport(AccessStatus.ERROR, "Error de lectura o escritura en el almacenamiento.")


class FilesystemDocumentStore:
    def __init__(self, ops: FsOps) -> None:
        self._ops = ops

    def check(self, location: StorageLocation) -> AccessReport:
        ops = self._ops
        try:
            share = ops.share_root(location)
            if share is not None and not ops.is_dir(share):
                return AccessReport(
                    AccessStatus.SHARE_NOT_FOUND,
                    "El recurso compartido no existe o no está disponible.",
                )
            base = ops.path(location, ())
            if not ops.is_dir(base):
                return AccessReport(
                    AccessStatus.NOT_FOUND,
                    "La carpeta indicada no existe en el recurso compartido.",
                )
            probe = base + ops.sep() + f".nexora-check-{uuid.uuid4().hex}.tmp"
            try:
                ops.write_new(probe, _PROBE)
                if ops.read(probe) != _PROBE:
                    return AccessReport(AccessStatus.ERROR, "Error de lectura en la carpeta.")
            finally:
                with contextlib.suppress(OSError):
                    ops.remove(probe)
        except OSError as exc:
            return report_for(exc)
        return AccessReport(
            AccessStatus.AVAILABLE,
            "La carpeta está disponible y tiene permisos de lectura y escritura.",
        )

    def list_folders(self, location: StorageLocation) -> list[str]:
        try:
            names = self._ops.dirs(self._ops.path(location, ()))
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc
        visible = [n for n in names if not n.startswith((".", "$"))]
        return sorted(visible, key=str.casefold)[:MAX_FOLDERS]

    def list_files(
        self, location: StorageLocation, folder_segments: tuple[str, ...]
    ) -> list[StoredFile]:
        for segment in folder_segments:
            check_segment(segment)
        try:
            if not self._ops.is_dir(self._ops.path(location, ())):
                raise FileNotFoundError()
            try:
                files = self._ops.files(self._ops.path(location, folder_segments))
            except FileNotFoundError:
                return []
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc
        visible = []
        for entry in files:
            try:
                check_segment(entry.name)
            except InvalidLocationError:
                continue
            if not entry.name.startswith((".", "$")) and entry.name.lower().endswith(".pdf"):
                visible.append(entry)
        return sorted(visible, key=lambda entry: entry.name.casefold())[:MAX_FOLDERS]

    def exists(self, location: StorageLocation, segments: tuple[str, ...]) -> bool:
        try:
            return self._ops.exists(self._ops.path(location, segments))
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc

    def write(
        self,
        location: StorageLocation,
        segments: tuple[str, ...],
        content: bytes,
        *,
        overwrite: bool,
    ) -> None:
        ops = self._ops
        try:
            if not ops.is_dir(ops.path(location, ())):
                raise StorageUnavailableError(
                    AccessReport(
                        AccessStatus.NOT_FOUND,
                        "La carpeta de destino no existe en el recurso compartido.",
                    )
                )
            target = ops.path(location, segments)
            if not overwrite and ops.exists(target):
                raise DocumentExistsError(segments[-1])
            parent = ops.path(location, segments[:-1])
            ops.makedirs(parent)
            temp = f"{parent}{ops.sep()}.nexora-{uuid.uuid4().hex}.part"
            try:
                ops.write_new(temp, content)
                ops.rename(temp, target, overwrite=overwrite)
            except BaseException:
                with contextlib.suppress(OSError):
                    ops.remove(temp)
                raise
        except FileExistsError as exc:
            raise DocumentExistsError(segments[-1]) from exc
        except StorageUnavailableError, DocumentExistsError:
            raise
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc

    def move(
        self,
        location: StorageLocation,
        source: tuple[str, ...],
        target: tuple[str, ...],
    ) -> None:
        """Relocate a file without overwriting: an existing target raises DocumentExistsError."""
        ops = self._ops
        try:
            if not ops.exists(ops.path(location, source)):
                raise StorageUnavailableError(
                    AccessReport(AccessStatus.NOT_FOUND, "El archivo a mover no existe.")
                )
            ops.makedirs(ops.path(location, target[:-1]))
            ops.rename(ops.path(location, source), ops.path(location, target), overwrite=False)
        except FileExistsError as exc:
            raise DocumentExistsError(target[-1]) from exc
        except StorageUnavailableError, DocumentExistsError:
            raise
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc

    def read(self, location: StorageLocation, segments: tuple[str, ...]) -> bytes:
        try:
            return self._ops.read(self._ops.path(location, segments))
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc

    def delete(self, location: StorageLocation, segments: tuple[str, ...]) -> None:
        try:
            self._ops.remove(self._ops.path(location, segments))
        except FileNotFoundError:
            return
        except OSError as exc:
            raise StorageUnavailableError(report_for(exc)) from exc
