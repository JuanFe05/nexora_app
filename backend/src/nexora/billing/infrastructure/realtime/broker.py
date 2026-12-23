"""Bounded per-worker queues; PostgreSQL is the source of truth."""
import asyncio
from dataclasses import dataclass, field

from sqlalchemy import text

# Permission(s) that scope a catalog event: one per catalog. Radicador events need their
# own Radicador view; the two status lookups also serve both Radicadores; a coarse
# synchronization (no resource) reaches whoever sees either Radicador.
_REQUIRED = """CASE
    WHEN datos->>'tipo_registro' = 'ADMISION' THEN ARRAY['facturacion.catalogos.admisiones.ver']
    WHEN datos->>'tipo_registro' = 'TRANSACCION'
        THEN ARRAY['facturacion.catalogos.transacciones.ver']
    WHEN datos->>'catalogo' IN ('estados-origen', 'estados-gestion') THEN ARRAY[
        'facturacion.catalogos.' || replace(datos->>'catalogo', '-', '_') || '.ver',
        'facturacion.catalogos.admisiones.ver', 'facturacion.catalogos.transacciones.ver']
    WHEN datos->>'catalogo' IS NOT NULL
        THEN ARRAY['facturacion.catalogos.' || replace(datos->>'catalogo', '-', '_') || '.ver']
    ELSE ARRAY['facturacion.catalogos.admisiones.ver', 'facturacion.catalogos.transacciones.ver']
END"""

# Catalog scope uses current active roles and direct grants minus revocations.
# Recipient UUID alone is not authority for a historical return event. Keep this
# predicate shared by replay and delivery, and apply it before the replay LIMIT.
# SQL concatenates only this trusted constant; every external value is bound.
_AUTHORIZED = """
(id_usuario = CAST(:u AS uuid) OR (alcance = 'AUXILIAR' AND :a)
 OR (alcance = 'CATALOGOS' AND EXISTS (
    SELECT 1 FROM iam.usuario u WHERE u.id = CAST(:u AS uuid) AND u.estado = 'activo'
    AND (
        EXISTS (SELECT 1 FROM iam.asignacion_rol ar JOIN iam.rol r ON r.id = ar.rol_id
                WHERE ar.usuario_id = u.id AND r.estado = 'activo'
                  AND r.codigo = 'ADMINISTRADOR')
        OR EXISTS (
            SELECT 1 FROM iam.permiso p WHERE p.codigo = ANY({REQ})
            AND NOT EXISTS (SELECT 1 FROM iam.permiso_usuario pu
                            WHERE pu.usuario_id = u.id AND pu.permiso_id = p.id
                              AND pu.tipo = 'revocado')
            AND (
                EXISTS (SELECT 1 FROM iam.permiso_usuario pu
                        WHERE pu.usuario_id = u.id AND pu.permiso_id = p.id
                          AND pu.tipo = 'otorgado')
                OR EXISTS (
                    SELECT 1 FROM iam.asignacion_rol ar JOIN iam.rol r ON r.id = ar.rol_id
                    JOIN iam.rol_permiso rp ON rp.rol_id = r.id
                    WHERE ar.usuario_id = u.id AND r.estado = 'activo'
                      AND rp.permiso_id = p.id)
            )
        )
    )
 )))
AND (:a OR datos->>'id_devolucion' IS NULL OR EXISTS (
    SELECT 1 FROM billing.devoluciones d
    WHERE CAST(d.id_devolucion AS text) = datos->>'id_devolucion'
      AND d.id_usuario_asignado = CAST(:u AS uuid)
))
""".replace("{REQ}", _REQUIRED)


@dataclass(eq=False)
class Subscription:
    user_id: str
    auxiliary: bool
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=256))
    dropped: bool = False

    def matches(self, row):
        return row["alcance"] == "CATALOGOS" or str(row["id_usuario"]) == self.user_id or (
            row["alcance"] == "AUXILIAR" and self.auxiliary
        )


class Broker:
    def __init__(self, database):
        self.database = database
        self.subscribers = set()
        self.last_id = 0
        self.lock = asyncio.Lock()

    def subscribe(self, user_id, auxiliary):
        sub = Subscription(str(user_id), auxiliary)
        self.subscribers.add(sub)
        return sub

    def unsubscribe(self, sub):
        self.subscribers.discard(sub)

    async def replay(self, session, sub, after):
        rows = (await session.execute(text(
            "SELECT * FROM billing.eventos_tiempo_real WHERE id > :id AND "  # noqa: S608
            + _AUTHORIZED + " ORDER BY id LIMIT 200"
        ), {"id": after, "u": sub.user_id, "a": sub.auxiliary})).mappings()
        return [dict(row) for row in rows]

    async def authorized(self, sub, row, session=None):
        """Recheck queued/prefetched rows against current permission or assignment."""
        if not sub.matches(row):
            return False
        if row["alcance"] != "CATALOGOS" and (
            sub.auxiliary or not row["datos"].get("id_devolucion")
        ):
            return True
        if session is None:
            async for current in self.database.session():
                return await self.authorized(sub, row, current)
            return False
        result = await session.execute(text(
            "SELECT EXISTS (SELECT 1 FROM billing.eventos_tiempo_real "  # noqa: S608
            "WHERE id = :event_id AND " + _AUTHORIZED + ")"
        ), {"event_id": row["id"], "u": sub.user_id, "a": sub.auxiliary})
        return bool(result.scalar())

    async def poll_once(self):
        async with self.lock:
            async for session in self.database.session():
                while True:
                    rows = (await session.execute(text(
                        "SELECT * FROM billing.eventos_tiempo_real WHERE id > :id "
                        "ORDER BY id LIMIT 500"
                    ), {"id": self.last_id})).mappings().all()
                    for row in rows:
                        for sub in tuple(self.subscribers):
                            if await self.authorized(sub, row, session):
                                try:
                                    sub.queue.put_nowait(dict(row))
                                except asyncio.QueueFull:
                                    sub.dropped = True
                                    self.unsubscribe(sub)
                        self.last_id = row["id"]
                    if len(rows) < 500:
                        break
