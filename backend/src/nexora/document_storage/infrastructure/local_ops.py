"""Native filesystem operations: Windows UNC (service account) or a configured local root."""

from __future__ import annotations

import os
from pathlib import Path

from nexora.document_storage.domain.location import InvalidLocationError, StorageLocation
from nexora.document_storage.domain.ports import StoredFile


class LocalOps:
    def sep(self) -> str:
        return os.sep

    def path(self, location: StorageLocation, segments: tuple[str, ...]) -> str:
        if location.kind == "unc":
            base = (location.share_path or "") + "".join(f"\\{p}" for p in location.parts)
        else:
            base = location.local_root or ""
        target = os.path.join(base, *segments) if segments else base
        # Symlinks/junctions must not lead outside the configured folder.
        real_base, real = os.path.realpath(base), os.path.realpath(target)
        if os.path.commonpath([os.path.normcase(real_base), os.path.normcase(real)]) != (
            os.path.normcase(real_base)
        ):
            raise InvalidLocationError("La ruta del archivo queda fuera del almacenamiento.")
        return target

    def share_root(self, location: StorageLocation) -> str | None:
        return location.share_path if location.kind == "unc" else None

    def is_dir(self, path: str) -> bool:
        return Path(path).is_dir()

    def exists(self, path: str) -> bool:
        return Path(path).exists()

    def dirs(self, path: str) -> list[str]:
        with os.scandir(path) as entries:
            return [e.name for e in entries if e.is_dir(follow_symlinks=False)]

    def files(self, path: str) -> list[StoredFile]:
        with os.scandir(path) as entries:
            return [
                StoredFile(e.name, e.stat(follow_symlinks=False).st_size)
                for e in entries
                if e.is_file(follow_symlinks=False)
                and not (getattr(e.stat(follow_symlinks=False), "st_file_attributes", 0) & 2)
            ]

    def makedirs(self, path: str) -> None:
        os.makedirs(path, exist_ok=True)

    def write_new(self, path: str, content: bytes) -> None:
        with open(path, "xb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())

    def rename(self, src: str, dst: str, *, overwrite: bool) -> None:
        if overwrite:
            os.replace(src, dst)
        elif os.name == "nt":
            os.rename(src, dst)  # fails if the target exists
        else:
            os.link(src, dst)  # fails if the target exists
            os.remove(src)

    def read(self, path: str) -> bytes:
        return Path(path).read_bytes()

    def remove(self, path: str) -> None:
        os.remove(path)
