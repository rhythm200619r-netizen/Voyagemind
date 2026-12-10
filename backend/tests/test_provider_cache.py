import asyncio

import pytest

from app.agents.shared.provider_cache import cached


@pytest.mark.asyncio
async def test_second_call_uses_cached_value():
    calls = 0

    async def factory():
        nonlocal calls
        calls += 1
        return ["result"]

    first = await cached(("hit",), 60, factory)
    second = await cached(("hit",), 60, factory)

    assert first == second == ["result"]
    assert calls == 1


@pytest.mark.asyncio
async def test_expired_value_is_refetched():
    calls = 0

    async def factory():
        nonlocal calls
        calls += 1
        return calls

    assert await cached(("expiry",), 0, factory) == 1
    assert await cached(("expiry",), 60, factory) == 2
    assert calls == 2


@pytest.mark.asyncio
async def test_exceptions_are_not_cached():
    calls = 0
    expected_error = ValueError("provider failed")

    async def factory():
        nonlocal calls
        calls += 1
        raise expected_error

    for _ in range(2):
        with pytest.raises(ValueError) as error:
            await cached(("exception",), 60, factory)
        assert error.value is expected_error
    assert calls == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("empty_value", [[], (), None])
async def test_empty_results_are_not_cached(empty_value):
    calls = 0

    async def factory():
        nonlocal calls
        calls += 1
        return empty_value

    await cached(("empty", type(empty_value).__name__), 60, factory)
    await cached(("empty", type(empty_value).__name__), 60, factory)
    assert calls == 2


@pytest.mark.asyncio
async def test_empty_hotel_result_tuple_is_not_cached():
    calls = 0

    async def factory():
        nonlocal calls
        calls += 1
        return [], 3

    await cached(("empty-hotels",), 60, factory)
    await cached(("empty-hotels",), 60, factory)
    assert calls == 2


@pytest.mark.asyncio
async def test_concurrent_identical_calls_share_factory_task():
    calls = 0
    started = asyncio.Event()
    release = asyncio.Event()

    async def factory():
        nonlocal calls
        calls += 1
        started.set()
        await release.wait()
        return ["result"]

    first = asyncio.create_task(cached(("concurrent",), 60, factory))
    await started.wait()
    second = asyncio.create_task(cached(("concurrent",), 60, factory))
    await asyncio.sleep(0)
    release.set()

    assert await first == await second == ["result"]
    assert calls == 1
