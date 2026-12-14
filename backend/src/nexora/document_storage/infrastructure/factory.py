"""Builds the document storage service from application settings (composition point)."""

from __future__ import annotations

from typing import TYPE_CHECKING

from nexora.document_storage.application.service import (
    DocumentStorageConfig,
    DocumentStorageService,
)
from nexora.document_storage.infrastructure.filesystem_store import FilesystemDocumentStore
from nexora.document_storage.infrastructure.local_ops import LocalOps

if TYPE_CHECKING:
    from nexora.bootstrap.settings import Settings


def build_document_storage(settings: Settings) -> DocumentStorageService:
    password = settings.storage_smb_password
    config = DocumentStorageConfig(
        smb_username=settings.storage_smb_username,
        smb_password=password.get_secret_value() if password else None,
        smb_domain=settings.storage_smb_domain,
        smb_timeout_seconds=settings.storage_smb_timeout_seconds,
        allowed_hosts=settings.storage_allowed_hosts,
        local_roots=settings.storage_local_roots,
    )
    smb = None
    if config.smb_configured:
        from nexora.document_storage.infrastructure.smb_ops import SmbOps

        smb = FilesystemDocumentStore(
            SmbOps(
                config.smb_username or "",
                config.smb_password or "",
                config.smb_domain,
                config.smb_timeout_seconds,
            )
        )
    return DocumentStorageService(config, smb=smb, native=FilesystemDocumentStore(LocalOps()))
