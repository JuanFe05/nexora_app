"""Resource invalidations in the caller's transaction, using the existing outbox."""
from nexora.billing.infrastructure.realtime import outbox

_KEY = "billing.resource_events"


async def _publish(session, event_type, data):
    # Use the root transaction identity, not session lifetime (sessions can be reused).
    # Begin before tracking so autobegin cannot change the identity after allocation.
    if not session.in_transaction():
        await session.begin()
    transaction = session.sync_session.get_transaction()
    previous, seen = session.info.get(_KEY, (None, set()))
    if previous is not transaction:
        seen = set()
        session.info[_KEY] = (transaction, seen)
    key = (event_type, data.get("tipo_registro"), data.get("id_registro"), data.get("catalogo"))
    if key in seen:
        return
    await outbox.append(session, event_type, data, scope="CATALOGOS")
    seen.add(key)


async def radicador_changed(session, tipo_registro, id_registro, causa):
    """Invalidate one record, or both Radicadores for a coarse synchronization."""
    await _publish(session, "radicador.changed", {
        "tipo_registro": tipo_registro,
        "id_registro": str(id_registro) if id_registro is not None else None,
        "causa": causa,
    })


async def catalog_changed(session, catalogo, causa):
    """Invalidate a catalog without adding per-user recipients or committing."""
    await _publish(session, "catalog.changed", {"catalogo": str(catalogo), "causa": causa})
