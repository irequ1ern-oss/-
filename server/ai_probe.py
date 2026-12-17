"""Opt-in deployment check for the free OpenRouter route, without a user session."""

import asyncio
import logging
import os
import time

import httpx

from .ai_config import PROVIDERS, available_models, default_provider
from .ai_stream import completion_events
from .assistant import tools_schema


async def check_free_route():
    # Keep redeploys and routine restarts silent outside a short operator-set window.
    until = os.getenv("SHAY_PROBE_UNTIL", "")
    if not until.isascii() or not until.isdigit() or len(until) > 11 or not 0 < int(until) - time.time() <= 600:
        return
    log = logging.getLogger("uvicorn.error")
    model = "openrouter/free"
    if default_provider() != "openrouter" or {"provider": "openrouter", "model": model} not in available_models():
        log.warning("NYX provider check: free route unavailable")
        return
    try:
        async with asyncio.timeout(55), httpx.AsyncClient(timeout=25) as client:
            async with client.stream(
                "POST", PROVIDERS["openrouter"] + "/chat/completions",
                headers={"Authorization": "Bearer " + os.environ["SHAY_OPENROUTER_KEY"].strip()},
                json=dict(
                    model=model, max_tokens=700, stream=True, stream_options={"include_usage": True},
                    messages=[{"role": "user", "content": "Сколько будет два плюс три? Ответь только цифрой. Не используй инструменты."}],
                    tools=tools_schema(),
                ),
            ) as response:
                async for event in completion_events(response):
                    if event["type"] == "message":
                        content = event["message"].get("content") or ""
                        if content.strip() == "5":
                            log.info("NYX provider check: stream complete, answer verified")
                        else:
                            log.warning("NYX provider check: unexpected answer")
    except httpx.HTTPStatusError as exc:
        log.warning("NYX provider check: HTTP %s", exc.response.status_code)
    except Exception as exc:
        log.warning("NYX provider check: %s", type(exc).__name__)
