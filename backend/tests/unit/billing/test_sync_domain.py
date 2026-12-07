"""Stable values and dependency order for billing synchronization."""

from nexora.billing.domain.sync import (
    ENTITIES_BY_SCOPE,
    EntityStatus,
    SyncEntity,
    SyncRunType,
    SyncScope,
    SyncStatus,
)


def test_sync_vocabulary():
    assert tuple(SyncScope) == ("COMPLETA", "ADMISIONES", "TRANSACCIONES")
    assert tuple(SyncRunType) == ("MANUAL", "AUTOMATICA")
    assert tuple(SyncStatus) == ("PENDING", "RUNNING", "SUCCESS", "PARTIAL", "FAILED")
    assert tuple(EntityStatus) == (*SyncStatus, "SKIPPED")


def test_entities_keep_dependency_order_in_every_scope():
    entities = tuple(SyncEntity)
    assert entities == (
        "tipos_empresas",
        "tipos_documentos",
        "sexos",
        "estados_origen",
        "empresas",
        "pacientes",
        "admisiones",
        "transacciones",
    )
    assert [entity.order for entity in entities] == list(range(1, 9))
    expected = {
        SyncScope.COMPLETA: entities,
        SyncScope.ADMISIONES: entities[:7],
        SyncScope.TRANSACCIONES: (*entities[:6], entities[7]),
    }
    assert dict(ENTITIES_BY_SCOPE) == expected
