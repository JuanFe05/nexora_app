from typing import Protocol
from uuid import UUID

from nexora.billing.domain.sync import SyncStatus


class SyncExecutor(Protocol):
    async def execute(self, run_id: UUID) -> SyncStatus: ...
