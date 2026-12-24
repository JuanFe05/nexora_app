"""Persistence of the support storage root (single configuration row + change audit)."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.application.storage import STORAGE_KEY, STORAGE_NAME, PathPatterns
from nexora.billing.infrastructure.persistence.models import (
    StorageConfigAuditModel,
    StorageConfigModel,
)


@dataclass(frozen=True)
class StorageConfig:
    name: str
    root_path: str
    updated_at: datetime | None
    updated_by: str | None
    patterns: PathPatterns = PathPatterns()


class SqlAlchemyStorageRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _row(self, *, lock: bool = False) -> StorageConfigModel | None:
        query = select(StorageConfigModel).where(StorageConfigModel.code == STORAGE_KEY)
        if lock:
            query = query.with_for_update()
        return (await self._session.execute(query)).scalar_one_or_none()

    async def get(self) -> StorageConfig | None:
        row = await self._row()
        if row is None:
            return None
        author = None
        if row.updated_by_user_id is not None:
            # `iam.usuario` belongs to another context: read-only, logical reference.
            author = (
                await self._session.execute(
                    text(
                        "SELECT concat_ws(' ', primer_nombre, primer_apellido) "
                        "FROM iam.usuario WHERE id = :id"
                    ),
                    {"id": row.updated_by_user_id},
                )
            ).scalar_one_or_none()
        patterns = PathPatterns(
            row.admissions_folder,
            row.admissions_pattern,
            row.transactions_folder,
            row.transactions_pattern,
            row.correction_folder,
        )
        return StorageConfig(row.name, row.root_path, row.updated_at, author, patterns)

    async def save(self, root_path: str, patterns: PathPatterns, user_id: UUID) -> None:
        row = await self._row(lock=True)
        previous = row.root_path if row else None
        if row is None:
            row = StorageConfigModel(code=STORAGE_KEY, name=STORAGE_NAME, root_path=root_path)
            self._session.add(row)
        row.root_path = root_path
        row.admissions_folder = patterns.admissions_folder
        row.admissions_pattern = patterns.admissions_pattern
        row.transactions_folder = patterns.transactions_folder
        row.transactions_pattern = patterns.transactions_pattern
        row.correction_folder = patterns.correction_folder
        row.updated_by_user_id = user_id
        self._session.add(
            StorageConfigAuditModel(
                code=STORAGE_KEY, previous_path=previous, new_path=root_path, user_id=user_id
            )
        )
        await self._session.flush()
        await self._session.refresh(row)
