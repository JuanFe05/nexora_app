"""Bounded ephemeral results and per-key single-flight for consumption reports."""

import asyncio
from collections import OrderedDict
from collections.abc import AsyncIterator, Hashable
from contextlib import asynccontextmanager
from typing import Any


class ConsumptionCache:
    def __init__(self, ttl_seconds: float = 60, max_entries: int = 2) -> None:
        if ttl_seconds <= 0 or max_entries < 1:
            raise ValueError("El TTL y el máximo de entradas deben ser positivos.")
        self._ttl, self._maximum = ttl_seconds, max_entries
        self._cache: OrderedDict[Hashable, tuple[dict[str, Any], asyncio.TimerHandle]] = (
            OrderedDict()
        )
        self._locks: dict[Hashable, tuple[asyncio.Lock, int]] = {}

    @asynccontextmanager
    async def flight(self, key: Hashable) -> AsyncIterator[None]:
        lock, users = self._locks.get(key, (asyncio.Lock(), 0))
        self._locks[key] = (lock, users + 1)
        try:
            async with lock:
                yield
        finally:
            _, users = self._locks[key]
            if users == 1:
                del self._locks[key]
            else:
                self._locks[key] = (lock, users - 1)

    def expire(self, key: Hashable) -> None:
        if entry := self._cache.pop(key, None):
            entry[1].cancel()

    def get(self, key: Hashable) -> dict[str, Any] | None:
        if entry := self._cache.get(key):
            self._cache.move_to_end(key)
            return entry[0]
        return None

    def store(self, key: Hashable, result: dict[str, Any]) -> None:
        self.expire(key)
        while len(self._cache) >= self._maximum:
            self.expire(next(iter(self._cache)))
        timer = asyncio.get_running_loop().call_later(self._ttl, self.expire, key)
        self._cache[key] = (result, timer)

    def clear(self) -> None:
        for key in list(self._cache):
            self.expire(key)

    async def aclose(self) -> None:
        # Shutdown waits for active builders before dropping their clinical results.
        for lock, _ in list(self._locks.values()):
            async with lock:
                pass
        self.clear()
