from __future__ import annotations

import asyncio
from contextvars import ContextVar
import json
import logging
import re
from typing import Any

import httpx

from app.settings import settings

logger = logging.getLogger(__name__)
_last_provider_var: ContextVar[str | None] = ContextVar("last_llm_provider", default=None)


def get_last_llm_provider() -> str | None:
    return _last_provider_var.get()

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai"
GROQ_BASE = "https://api.groq.com/openai/v1"
GEMINI_MODEL = settings.gemini_model
GROQ_MODEL = settings.groq_model


def _strip_markdown_fences(content: str) -> str:
    cleaned = re.sub(r"^```(?:json)?\s*", "", content, flags=re.MULTILINE)
    cleaned = re.sub(r"```\s*$", "", cleaned, flags=re.MULTILINE)
    return cleaned.strip()


def _parse_retry_after_seconds(response: httpx.Response) -> float:
    """Parse Retry-After header or Groq rate-limit message wait duration (clamped 0.5..20s)."""
    header_val = response.headers.get("retry-after") or response.headers.get("Retry-After")
    if header_val:
        try:
            return min(20.0, max(0.5, float(header_val.strip())))
        except ValueError:
            pass
    match = re.search(r"try again in\s+([0-9]+(?:\.[0-9]+)?)s", response.text, flags=re.IGNORECASE)
    if match:
        try:
            return min(20.0, max(0.5, float(match.group(1))))
        except ValueError:
            pass
    return 2.0


async def _call_openai_compat(
    *,
    provider: str,
    base_url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
) -> tuple[dict[str, Any], int, int] | None:
    """Call an OpenAI-compatible chat completions endpoint and parse JSON output."""
    effective_max_tokens = min(max_tokens, 3500) if provider == "groq" else max_tokens
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "max_tokens": effective_max_tokens,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
    }
    try:
        async with httpx.AsyncClient(timeout=45) as client:
            response = await client.post(
                f"{base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if response.status_code == 503 and provider == "gemini":
                logger.warning(
                    "LLM TRANSIENT 503 | provider=%s | model=%s | retrying_in=1.0s",
                    provider,
                    model,
                )
                await asyncio.sleep(1.0)
                response = await client.post(
                    f"{base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
            if response.status_code == 429 and provider == "groq":
                wait_seconds = _parse_retry_after_seconds(response)
                logger.warning(
                    "LLM RATE LIMITED | provider=%s | model=%s | status=429 | retry_after=%.2fs",
                    provider,
                    model,
                    wait_seconds,
                )
                await asyncio.sleep(wait_seconds)
                response = await client.post(
                    f"{base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
            if not response.is_success and provider == "groq" and response.status_code == 400 and "json_validate_failed" in response.text:
                retry_payload = {k: v for k, v in payload.items() if k != "response_format"}
                retry_payload["max_tokens"] = min(effective_max_tokens, 3500)
                response = await client.post(
                    f"{base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json=retry_payload,
                )
            if not response.is_success:
                if response.status_code == 404:
                    logger.error(
                        "LLM MODEL NOT FOUND | provider=%s | model=%s | status=404 | body=%s",
                        provider,
                        model,
                        response.text[:1000],
                    )
                else:
                    logger.error(
                        "LLM CALL FAILED | provider=%s | model=%s | status=%s | body=%s",
                        provider,
                        model,
                        response.status_code,
                        response.text[:1000],
                    )
                return None
            data = response.json()
    except Exception as exc:  # noqa: BLE001
        logger.error(
            "LLM CALL FAILED | provider=%s | model=%s | error=%s: %s",
            provider,
            model,
            type(exc).__name__,
            exc,
        )
        return None

    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        logger.error(
            "LLM CALL FAILED | provider=%s | model=%s | malformed_response=%s | body=%s",
            provider,
            model,
            exc,
            str(data)[:1000],
        )
        return None

    if not isinstance(content, str) or not content.strip():
        logger.error(
            "LLM CALL FAILED | provider=%s | model=%s | empty_content",
            provider,
            model,
        )
        return None

    cleaned = _strip_markdown_fences(content)
    try:
        parsed_json = json.loads(cleaned)
    except json.JSONDecodeError as json_exc:
        logger.error(
            "LLM JSON PARSE FAILED | provider=%s | model=%s | error=%s | raw=%s",
            provider,
            model,
            json_exc,
            cleaned[:1000],
        )
        return None

    if not isinstance(parsed_json, dict):
        logger.error(
            "LLM JSON PARSE FAILED | provider=%s | model=%s | non_object_json=%s",
            provider,
            model,
            type(parsed_json).__name__,
        )
        return None

    usage = data.get("usage", {}) if isinstance(data.get("usage"), dict) else {}
    input_tokens = int(usage.get("prompt_tokens", 0) or 0)
    output_tokens = int(usage.get("completion_tokens", 0) or 0)
    return parsed_json, input_tokens, output_tokens


async def async_call_claude(
    system_prompt: str,
    user_prompt: str,
    model: str | None = None,
    temperature: float = 0.0,
    max_tokens: int = 1500,
) -> tuple[dict[str, Any], int, int]:
    """Call Gemini (primary) with automatic Groq fallback and parse JSON output."""
    full_messages: list[dict[str, str]] = []
    if system_prompt:
        full_messages.append({"role": "system", "content": system_prompt})
    if user_prompt:
        full_messages.append({"role": "user", "content": user_prompt})

    gemini_model = model or settings.gemini_model
    if settings.gemini_api_key:
        result = await _call_openai_compat(
            provider="gemini",
            base_url=GEMINI_BASE,
            api_key=settings.gemini_api_key,
            model=gemini_model,
            messages=full_messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        if result is not None:
            _last_provider_var.set("gemini")
            logger.info("LLM CALL OK | provider=gemini | model=%s", gemini_model)
            return result
        _last_provider_var.set("gemini_failed")
    else:
        logger.warning("GEMINI_API_KEY not set in .env; trying Groq fallback")

    if settings.groq_api_key:
        _last_provider_var.set("groq")
        groq_result = await _call_openai_compat(
            provider="groq",
            base_url=GROQ_BASE,
            api_key=settings.groq_api_key,
            model=settings.groq_model,
            messages=full_messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        if groq_result is not None:
            logger.info("LLM CALL OK | provider=groq | model=%s", settings.groq_model)
            return groq_result
    else:
        logger.error("GROQ_API_KEY not set in .env; no fallback LLM available")

    return {}, 0, 0
