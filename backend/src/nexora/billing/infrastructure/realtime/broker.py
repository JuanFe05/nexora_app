"""Bounded per-worker queues; PostgreSQL is the source of truth."""
import asyncio
from dataclasses import dataclass, field

from sqlalchemy import text


@dataclass(eq=False)
class Subscription:
    user_id: str
    auxiliary: bool
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=256))
    dropped: bool = False

    def matches(self, row):
        return str(row["id_usuario"]) == self.user_id or (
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
            "SELECT * FROM billing.eventos_tiempo_real WHERE id > :id "
            "AND (id_usuario = CAST(:u AS uuid) OR (alcance = 'AUXILIAR' AND :a)) "
            "ORDER BY id LIMIT 200"
        ), {"id": after, "u": sub.user_id, "a": sub.auxiliary})).mappings()
        return [dict(row) for row in rows]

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
                            if sub.matches(row):
                                try:
                                    sub.queue.put_nowait(dict(row))
                                except asyncio.QueueFull:
                                    sub.dropped = True
                                    self.unsubscribe(sub)
                        self.last_id = row["id"]
                    if len(rows) < 500:
                        break
