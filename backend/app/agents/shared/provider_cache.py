from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar

HOTEL_SEARCH_TTL = 6 * 60 * 60
FLIGHT_SEARCH_TTL = 3 * 60 * 60
LOOKUP_TTL = 24 * 60 * 60

logger = logging.getLogger(__name__)

_MAX_ENTRIES = 256
_cache: dict[tuple, tuple[float, Any]] = {}
_inflight: dict[tuple, asyncio.Task[Any]] = {}
_lock = asyncio.Lock()
_T = TypeVar("_T")


def _is_empty_result(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, (list, tuple)):
        if not value:
            return True
        return isinstance(value, tuple) and _is_empty_result(value[0])
    return False


async def _run_factory(
    key: tuple,
    ttl_seconds: int,
    factory: Callable[[], Awaitable[_T]],
) -> _T:
    try:
        value = await factory()
        if not _is_empty_result(value):
            async with _lock:
                _cache.pop(key, None)
                while len(_cache) >= _MAX_ENTRIES:
                    _cache.pop(next(iter(_cache)))
                _cache[key] = (time.monotonic() + ttl_seconds, value)
        return value
    finally:
        async with _lock:
            _inflight.pop(key, None)


async def cached(key: tuple, ttl_seconds: int, factory: Callable[[], Awaitable[_T]]) -> _T:
    """Return a fresh cached value or share one in-flight factory call."""
    async with _lock:
        now = time.monotonic()
        entry = _cache.get(key)
        if entry is not None:
            expires_at, value = entry
            if expires_at > now:
                logger.info("Provider cache hit: %s", key[0] if key else None)
                return value
            del _cache[key]

        task = _inflight.get(key)
        if task is None:
            logger.info("Provider cache miss: %s", key[0] if key else None)
            task = asyncio.create_task(_run_factory(key, ttl_seconds, factory))
            _inflight[key] = task
        else:
            logger.info("Provider cache miss (in-flight): %s", key[0] if key else None)

    return await asyncio.shield(task)
