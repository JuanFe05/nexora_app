"""One reconnecting LISTEN connection per API process."""
import asyncio
import logging

import psycopg

logger = logging.getLogger(__name__)


async def listen(broker, url):
    dsn = url.set(drivername="postgresql").render_as_string(hide_password=False)
    delay = 1
    while True:
        try:
            async with await psycopg.AsyncConnection.connect(dsn, autocommit=True) as conn:
                await conn.execute("LISTEN nexora_events")
                await broker.poll_once()
                delay = 1
                while True:
                    async for _ in conn.notifies(timeout=15, stop_after=1):
                        pass
                    await broker.poll_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("Realtime listener disconnected; reconnecting", exc_info=True)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)
