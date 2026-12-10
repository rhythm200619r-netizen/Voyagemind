from __future__ import annotations

import logging
from typing import Any

import httpx
import pytest

from app.agents.shared import llm_client


class _FakeResponse:
    def __init__(self, status_code: int, json_data: dict[str, Any] | None = None, text: str = "") -> None:
        self.status_code = status_code
        self._json_data = json_data
        self.text = text

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> dict[str, Any]:
        if self._json_data is None:
            raise ValueError("No JSON")
        return self._json_data


@pytest.mark.asyncio
async def test_llm_client_falls_back_to_groq_and_logs_gemini_failure(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    calls: list[tuple[str, str]] = []

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url: str, headers: dict[str, str], json: dict[str, Any]):
            calls.append((url, json["model"]))
            if "generativelanguage.googleapis.com" in url:
                return _FakeResponse(401, text='{"error":{"message":"bad key"}}')
            return _FakeResponse(
                200,
                json_data={
                    "choices": [{"message": {"content": '{"destination": "LON"}'}}],
                    "usage": {"prompt_tokens": 11, "completion_tokens": 7},
                },
            )

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)
    monkeypatch.setattr(llm_client.settings, "gemini_api_key", "bad-key")
    monkeypatch.setattr(llm_client.settings, "gemini_model", "gemini-2.5-flash")
    monkeypatch.setattr(llm_client.settings, "groq_api_key", "groq-key")
    monkeypatch.setattr(llm_client.settings, "groq_model", "openai/gpt-oss-20b")

    with caplog.at_level(logging.ERROR):
        parsed, in_tok, out_tok = await llm_client.async_call_claude("sys", "usr")

    assert parsed == {"destination": "LON"}
    assert in_tok == 11
    assert out_tok == 7
    assert calls == [
        ("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "gemini-2.5-flash"),
        ("https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-20b"),
    ]
    assert "provider=gemini" in caplog.text
    assert "status=401" in caplog.text
    assert "bad key" in caplog.text
