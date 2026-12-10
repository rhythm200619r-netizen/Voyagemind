from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx

logger = logging.getLogger(__name__)


def _parse_retry_after(header_value: str | None) -> float | None:
    if not header_value:
        return None
    try:
        seconds = float(header_value.strip())
    except ValueError:
        return None
    if seconds <= 0:
        return None
    return min(seconds, 30.0)


async def rapidapi_get_with_backoff(
    client: httpx.AsyncClient,
    url: str,
    *,
    headers: dict[str, str],
    params: dict[str, Any],
    max_attempts: int = 3,
    base_delay: float = 1.0,
) -> httpx.Response:
    """Execute a RapidAPI GET request with exponential backoff on HTTP 429."""
    last_exc: Exception | None = None

    for attempt in range(max_attempts):
        try:
            resp = await client.get(url, headers=headers, params=params)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last_exc = exc
            if attempt < max_attempts - 1:
                delay = base_delay * (2**attempt)
                logger.warning(
                    "RapidAPI transport error on %s (attempt %d/%d): %s; retrying in %.2fs",
                    url,
                    attempt + 1,
                    max_attempts,
                    exc,
                    delay,
                )
                await asyncio.sleep(delay)
                continue
            raise

        if resp.status_code == 429 and attempt < max_attempts - 1:
            retry_after = _parse_retry_after(resp.headers.get("Retry-After"))
            delay = retry_after if retry_after is not None else base_delay * (2**attempt)
            logger.warning(
                "RapidAPI 429 on %s (attempt %d/%d, Retry-After=%s); retrying in %.2fs",
                url,
                attempt + 1,
                max_attempts,
                resp.headers.get("Retry-After"),
                delay,
            )
            await asyncio.sleep(delay)
            continue

        if not resp.is_success:
            logger.warning(
                "RapidAPI non-2xx response on %s: status=%s body=%s",
                url,
                resp.status_code,
                resp.text[:500],
            )
        resp.raise_for_status()
        return resp

    if last_exc is not None:
        raise last_exc
    raise RuntimeError(f"RapidAPI request failed after {max_attempts} attempts: {url}")
