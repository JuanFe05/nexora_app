r"""SMB2/3 client operations (pure Python): reach `\\server\share` from a Linux container.

No mount and no privileges: the share is addressed over the network by name, so the server or
share can change from NEXORA without touching Docker. Credentials come from infrastructure only.
"""

from __future__ import annotations

import errno
import stat
from collections.abc import Callable
from typing import Any

import smbclient  # type: ignore[import-untyped]
from smbprotocol.exceptions import SMBOSError  # type: ignore[import-untyped]

from nexora.document_storage.domain.location import StorageLocation
from nexora.document_storage.domain.ports import StoredFile


class SmbOps:
    def __init__(
        self,
        credentials_for: Callable[[str], tuple[str, str, str | None] | None],
        timeout: int = 10,
    ) -> None:
        self._credentials_for = credentials_for
        self._timeout = timeout

    def _kw(self, path: str) -> dict[str, Any]:
        """Credentials of the server named in `\\\\host\\share\\...` (never from user input)."""
        host = path.lstrip("\\").split("\\", 1)[0]
        creds = self._credentials_for(host)
        if creds is None:
            raise PermissionError(errno.EACCES, "Sin credenciales SMB para el servidor.")
        username, password, domain = creds
        user = f"{domain}\\{username}" if domain and "\\" not in username else username
        return {"username": user, "password": password, "connection_timeout": self._timeout}

    def sep(self) -> str:
        return "\\"

    def path(self, location: StorageLocation, segments: tuple[str, ...]) -> str:
        parts = (*location.parts, *segments)
        return (location.share_path or "") + "".join(f"\\{p}" for p in parts)

    def share_root(self, location: StorageLocation) -> str | None:
        return location.share_path

    def _stat(self, path: str) -> Any | None:
        try:
            return smbclient.stat(path, **self._kw(path))
        except SMBOSError as exc:
            if exc.errno == errno.ENOENT:
                return None
            raise

    def is_dir(self, path: str) -> bool:
        info = self._stat(path)
        return info is not None and stat.S_ISDIR(info.st_mode)

    def exists(self, path: str) -> bool:
        return self._stat(path) is not None

    def dirs(self, path: str) -> list[str]:
        return [e.name for e in smbclient.scandir(path, **self._kw(path)) if e.is_dir()]

    def files(self, path: str) -> list[StoredFile]:
        return [
            StoredFile(e.name, e.stat(follow_symlinks=False).st_size)
            for e in smbclient.scandir(path, **self._kw(path))
            if e.is_file(follow_symlinks=False)
            and not (getattr(e.stat(follow_symlinks=False), "st_file_attributes", 0) & 2)
        ]

    def makedirs(self, path: str) -> None:
        smbclient.makedirs(path, exist_ok=True, **self._kw(path))

    def write_new(self, path: str, content: bytes) -> None:
        with smbclient.open_file(path, mode="xb", **self._kw(path)) as stream:
            stream.write(content)

    def rename(self, src: str, dst: str, *, overwrite: bool) -> None:
        if overwrite:
            smbclient.replace(src, dst, **self._kw(src))
        else:
            smbclient.rename(src, dst, **self._kw(src))  # fails if the target exists

    def read(self, path: str) -> bytes:
        with smbclient.open_file(path, mode="rb", **self._kw(path)) as stream:
            return bytes(stream.read())

    def remove(self, path: str) -> None:
        smbclient.remove(path, **self._kw(path))
