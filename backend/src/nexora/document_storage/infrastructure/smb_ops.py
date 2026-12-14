r"""SMB2/3 client operations (pure Python): reach `\\server\share` from a Linux container.

No mount and no privileges: the share is addressed over the network by name, so the server or
share can change from NEXORA without touching Docker. Credentials come from infrastructure only.
"""

from __future__ import annotations

import errno
import stat
from typing import Any

import smbclient  # type: ignore[import-untyped]
from smbprotocol.exceptions import SMBOSError  # type: ignore[import-untyped]

from nexora.document_storage.domain.location import StorageLocation


class SmbOps:
    def __init__(
        self, username: str, password: str, domain: str | None = None, timeout: int = 10
    ) -> None:
        self._user = f"{domain}\\{username}" if domain and "\\" not in username else username
        self._password = password
        self._timeout = timeout

    def _kw(self) -> dict[str, Any]:
        return {
            "username": self._user,
            "password": self._password,
            "connection_timeout": self._timeout,
        }

    def sep(self) -> str:
        return "\\"

    def path(self, location: StorageLocation, segments: tuple[str, ...]) -> str:
        parts = (*location.parts, *segments)
        return (location.share_path or "") + "".join(f"\\{p}" for p in parts)

    def share_root(self, location: StorageLocation) -> str | None:
        return location.share_path

    def _stat(self, path: str) -> Any | None:
        try:
            return smbclient.stat(path, **self._kw())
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
        return [e.name for e in smbclient.scandir(path, **self._kw()) if e.is_dir()]

    def makedirs(self, path: str) -> None:
        smbclient.makedirs(path, exist_ok=True, **self._kw())

    def write_new(self, path: str, content: bytes) -> None:
        with smbclient.open_file(path, mode="xb", **self._kw()) as stream:
            stream.write(content)

    def rename(self, src: str, dst: str, *, overwrite: bool) -> None:
        if overwrite:
            smbclient.replace(src, dst, **self._kw())
        else:
            smbclient.rename(src, dst, **self._kw())  # fails if the target exists

    def read(self, path: str) -> bytes:
        with smbclient.open_file(path, mode="rb", **self._kw()) as stream:
            return bytes(stream.read())

    def remove(self, path: str) -> None:
        smbclient.remove(path, **self._kw())
