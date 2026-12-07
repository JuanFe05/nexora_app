"""Synchronization scopes, states, and dependency ordering."""

from enum import StrEnum
from types import MappingProxyType


class SyncScope(StrEnum):
    COMPLETA = "COMPLETA"
    ADMISIONES = "ADMISIONES"
    TRANSACCIONES = "TRANSACCIONES"


class SyncRunType(StrEnum):
    MANUAL = "MANUAL"
    AUTOMATICA = "AUTOMATICA"


class SyncStatus(StrEnum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    SUCCESS = "SUCCESS"
    PARTIAL = "PARTIAL"
    FAILED = "FAILED"


class EntityStatus(StrEnum):
    PENDING = SyncStatus.PENDING
    RUNNING = SyncStatus.RUNNING
    SUCCESS = SyncStatus.SUCCESS
    PARTIAL = SyncStatus.PARTIAL
    FAILED = SyncStatus.FAILED
    SKIPPED = "SKIPPED"


class SyncEntity(StrEnum):
    TIPOS_EMPRESAS = "tipos_empresas"
    TIPOS_DOCUMENTOS = "tipos_documentos"
    SEXOS = "sexos"
    ESTADOS_ORIGEN = "estados_origen"
    EMPRESAS = "empresas"
    PACIENTES = "pacientes"
    ADMISIONES = "admisiones"
    TRANSACCIONES = "transacciones"

    @property
    def order(self) -> int:
        return _ENTITY_ORDER[self]


_ENTITY_ORDER = {entity: order for order, entity in enumerate(SyncEntity, start=1)}
_MASTER_ENTITIES = tuple(SyncEntity)[:6]
ENTITIES_BY_SCOPE = MappingProxyType(
    {
        SyncScope.COMPLETA: tuple(SyncEntity),
        SyncScope.ADMISIONES: (*_MASTER_ENTITIES, SyncEntity.ADMISIONES),
        SyncScope.TRANSACCIONES: (*_MASTER_ENTITIES, SyncEntity.TRANSACCIONES),
    }
)
