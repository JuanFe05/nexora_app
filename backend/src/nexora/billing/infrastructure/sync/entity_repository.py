"""Batch source-owned PostgreSQL upserts and foreign-key resolution."""

from collections import defaultdict
from collections.abc import Iterable
from itertools import groupby, islice
from typing import Any, cast

from sqlalchemy import Table, func, literal_column, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.application.sync.rows import BatchResult, Key, Record, Reference, source_hash
from nexora.billing.domain.sync import SyncEntity as E
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    CompanyModel,
    CompanyTypeModel,
    DocumentTypeModel,
    PatientModel,
    SexModel,
    SourceStatusModel,
    TransactionModel,
)

BATCH_SIZE = 500
_TARGETS: dict[E, tuple[Table, tuple[str, ...]]] = {
    E.TIPOS_EMPRESAS: (cast(Table, CompanyTypeModel.__table__), ("id_origen",)),
    E.TIPOS_DOCUMENTOS: (cast(Table, DocumentTypeModel.__table__), ("id_origen",)),
    E.SEXOS: (cast(Table, SexModel.__table__), ("id_origen",)),
    E.ESTADOS_ORIGEN: (cast(Table, SourceStatusModel.__table__), ("id_origen",)),
    E.EMPRESAS: (cast(Table, CompanyModel.__table__), ("id_origen",)),
    E.PACIENTES: (cast(Table, PatientModel.__table__), ("id_origen",)),
    E.ADMISIONES: (cast(Table, AdmissionModel.__table__), ("id_origen",)),
    E.TRANSACCIONES: (cast(Table, TransactionModel.__table__), ("id_origen",)),
}
#: Secondary unique keys whose violation is a row error, not an entity failure.
_OPERATIONAL_UNIQUES = {
    E.ADMISIONES: ("uq_admisiones_numero_admision", "numero_admision"),
    E.TRANSACCIONES: ("uq_transacciones_numero_transaccion", "numero_transaccion"),
    E.TIPOS_DOCUMENTOS: ("uq_tipos_documentos_codigo_tipo_documento", "codigo_tipo_documento"),
    E.SEXOS: ("uq_sexos_codigo_sexo", "codigo_sexo"),
    E.ESTADOS_ORIGEN: ("uq_estados_origen_codigo_estado_origen", "codigo_estado_origen"),
    E.PACIENTES: ("uq_pacientes_documento", "numero_documento"),
}
#: Natural keys of rows created before source ids were available (`id_origen IS NULL`). Such a row
#: is adopted (its `id_origen` is filled in) instead of duplicated.
_LEGACY_KEYS: dict[E, tuple[str, ...]] = {
    E.TIPOS_DOCUMENTOS: ("codigo_tipo_documento",),
    E.SEXOS: ("codigo_sexo",),
    E.ESTADOS_ORIGEN: ("codigo_estado_origen",),
    E.PACIENTES: ("id_tipo_documento", "numero_documento"),
}


def _keys(columns: list[Any], keys: set[Key]) -> Any:
    if len(columns) == 1:
        return columns[0].in_([key[0] for key in keys])
    return tuple_(*columns).in_(keys)


async def _lookup(session: AsyncSession, entity: E, keys: set[Key]) -> dict[Key, Any]:
    """Map source ids (`id_origen`) to internal UUIDs; source ids are never stored in FK columns."""
    table, names = _TARGETS[entity]
    columns = [table.c[name] for name in names]
    id_column = next(iter(table.primary_key.columns))
    rows = await session.execute(select(*columns, id_column).where(_keys(columns, keys)))
    return {tuple(row[:-1]): row[-1] for row in rows}


async def _adopt_legacy(session: AsyncSession, entity: E, records: list[Record]) -> None:
    """Fill `id_origen` on rows synchronized before source ids existed, matched by natural key."""
    natural = _LEGACY_KEYS.get(entity)
    if natural is None:
        return
    table, _ = _TARGETS[entity]
    columns = [table.c[name] for name in natural]
    wanted = {tuple(record.values[name] for name in natural): record for record in records}
    found = await session.execute(
        select(*columns).where(_keys(columns, set(wanted)), table.c.id_origen.is_(None))
    )
    for row in found:
        record = wanted[tuple(row)]
        await session.execute(
            table.update()
            .where(*(column == value for column, value in zip(columns, row, strict=True)))
            .where(table.c.id_origen.is_(None))
            .values(id_origen=record.values["id_origen"])
        )


async def _resolve(
    session: AsyncSession, records: list[Record], result: BatchResult
) -> Iterable[Record]:
    keys: dict[E, set[Key]] = defaultdict(set)
    for record in records:
        for ref in record.values.values():
            if isinstance(ref, Reference) and not (ref.optional and None in ref.key):
                keys[ref.entity].add(ref.key)
    lookups = {entity: await _lookup(session, entity, needed) for entity, needed in keys.items()}
    resolved = []
    for record in records:
        values = record.values.copy()
        for column, ref in record.values.items():
            if not isinstance(ref, Reference):
                continue
            value = lookups.get(ref.entity, {}).get(ref.key)
            if value is None and not (ref.optional and None in ref.key):
                result.reject(record.position, f"Referencia de origen desconocida: {column}")
                break
            values[column] = value
        else:
            resolved.append(Record(record.position, values, record.insert_only))
    return resolved


async def upsert_entity(
    session: AsyncSession, entity: E, records: Iterable[Record], result: BatchResult
) -> None:
    records = iter(records)
    while batch := list(islice(records, BATCH_SIZE)):
        resolved = list(await _resolve(session, batch, result))
        if resolved:
            await _adopt_legacy(session, entity, resolved)
            await _upsert_batch(session, entity, resolved, result)


async def _upsert_batch(
    session: AsyncSession, entity: E, records: list[Record], result: BatchResult
) -> None:
    table, names = _TARGETS[entity]
    keys = [tuple(record.values[name] for name in names) for record in records]
    columns = [table.c[name] for name in names]
    hashed = "hash_origen" in table.c
    source_columns = list(records[0].values)
    compared = ["hash_origen"] if hashed else source_columns
    old = await session.execute(
        select(*columns, *(table.c[name] for name in compared)).where(_keys(columns, set(keys)))
    )
    existing = {tuple(row[: len(names)]): tuple(row[len(names) :]) for row in old}
    deleted_keys = set()
    if entity in (E.ADMISIONES, E.TRANSACCIONES):
        deleted = await session.execute(
            select(*columns).where(
                _keys(columns, set(keys)), table.c.eliminado_origen_en.is_not(None)
            )
        )
        deleted_keys = {tuple(row) for row in deleted}
    pending = []
    for key, record in zip(keys, records, strict=True):
        values = record.values.copy()
        if hashed:
            values["hash_origen"] = source_hash(values)
        previous = existing.get(key)
        if (
            previous is not None
            and key not in deleted_keys
            and (record.insert_only or previous == tuple(values[name] for name in compared))
        ):
            result.unchanged += 1
            continue
        if entity in (E.ADMISIONES, E.TRANSACCIONES):
            values["eliminado_origen_en"] = None
        pending.append((record, previous is None, values))

    # Group adjacent insert-only records separately without changing source order.
    for insert_only, group in groupby(pending, key=lambda item: item[0].insert_only):
        await _write(session, entity, list(group), insert_only, result)


def _statement(entity: E, rows: list[dict[str, Any]], insert_only: bool) -> Any:
    table, names = _TARGETS[entity]
    stamps = {"fecha_sincronizacion": func.now()}
    # Use the database default, not the ORM's equivalent client-side default.
    management: dict[str, Any] = (
        {"id_estado_gestion": literal_column("DEFAULT")}
        if entity in (E.ADMISIONES, E.TRANSACCIONES)
        else {}
    )
    stmt = insert(table).values([{**values, **stamps, **management} for values in rows])
    if insert_only:
        return stmt.on_conflict_do_nothing(index_elements=names)
    updates = {name: stmt.excluded[name] for name in rows[0] if name not in names}
    changed = (
        table.c.hash_origen.is_distinct_from(stmt.excluded.hash_origen)
        if "hash_origen" in table.c
        else None
    )
    if entity in (E.ADMISIONES, E.TRANSACCIONES):
        if changed is None:
            raise ValueError("Las entidades de hechos requieren hash de origen")
        changed = changed | table.c.eliminado_origen_en.is_not(None)
    return stmt.on_conflict_do_update(
        index_elements=names,
        set_={**updates, **stamps, "fecha_actualizacion": func.now()},
        where=changed,
    )


async def _write(
    session: AsyncSession,
    entity: E,
    pending: list[tuple[Record, bool, dict[str, Any]]],
    insert_only: bool,
    result: BatchResult,
) -> None:
    constraint = _OPERATIONAL_UNIQUES.get(entity)
    try:
        statement = _statement(entity, [row for _, _, row in pending], insert_only)
        if constraint:
            async with session.begin_nested():
                await session.execute(statement)
        else:
            await session.execute(statement)
    except IntegrityError as exc:
        # Only the secondary operational number UK is a recoverable row error.
        diag = getattr(exc.orig, "diag", None)
        if not constraint or getattr(diag, "constraint_name", None) != constraint[0]:
            raise
        if len(pending) == 1:
            result.reject(pending[0][0].position, f"Valor duplicado: {constraint[1]}")
        else:
            for item in pending:
                await _write(session, entity, [item], insert_only, result)
    else:
        inserted = sum(is_new for _, is_new, _ in pending)
        result.inserted += inserted
        result.updated += len(pending) - inserted


async def mark_deletions(
    session: AsyncSession, entity: E, start: Any, end: Any, fetched: set[int], result: BatchResult
) -> None:
    """Only a completely fetched, nonempty chunk is authoritative about absence."""
    table, _ = _TARGETS[entity]
    date_column = table.c.fecha_admision if entity == E.ADMISIONES else table.c.fecha_transaccion
    rows = await session.execute(
        table.update()
        .where(
            date_column >= start,
            date_column < end,
            table.c.eliminado_origen_en.is_(None),
            table.c.id_origen.not_in(fetched),
        )
        .values(eliminado_origen_en=func.now())
        .returning(table.c.id_origen)
    )
    result.deleted += len(rows.all())
