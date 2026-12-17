"""Append-only transactional delivery; callers own the commit."""
import json
from time import monotonic

from sqlalchemy import text

_last_cleanup = 0.0


def payload(tipo, **values):
    return {"tipo": tipo, "id_devolucion": None, "ciclo": None, "tipo_registro": None,
            "numero": None, "estado": None, "id_notificacion": None} | values


async def append(session, tipo, data, *, user_id=None, scope=None):
    global _last_cleanup
    # Serialize allocation until commit: sequence order must also be visibility order.
    await session.execute(text("SELECT pg_advisory_xact_lock(190019)"))
    event_id = (await session.execute(text(
        "INSERT INTO billing.eventos_tiempo_real (id_usuario, alcance, tipo, datos) "
        "VALUES (:u, :s, :t, CAST(:d AS jsonb)) RETURNING id"
    ), {"u": user_id, "s": scope, "t": tipo, "d": json.dumps(data)})).scalar_one()
    await session.execute(text("SELECT pg_notify('nexora_events', :p)"),
                          {"p": json.dumps({"id": event_id})})
    if monotonic() - _last_cleanup > 3600:
        await session.execute(text(
            "DELETE FROM billing.eventos_tiempo_real WHERE fecha < now() - interval '7 days'"
        ))
        _last_cleanup = monotonic()
    return event_id
