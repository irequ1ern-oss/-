"""Opt-in deployment check for the free OpenRouter route, without a user session."""

import asyncio
import logging
import os
import time

import httpx

from .ai_config import available_models, default_provider
from .ai_request import provider_events
from . import room_ai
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
    prompt = "Сколько будет два плюс три? Ответь только цифрой. Не используй инструменты."

    async def verify(stream):
        channel = "stream" if stream else "room"
        try:
            async with asyncio.timeout(65), httpx.AsyncClient(timeout=40) as client:
                if stream:
                    payload = dict(model=model, messages=[dict(role="user", content=prompt)],
                                   tools=tools_schema())
                    async for event in provider_events(
                        client, "openrouter", os.environ["SHAY_OPENROUTER_KEY"].strip(), payload,
                        stream=True, account=None, channel="probe-stream",
                    ):
                        if event["type"] == "message":
                            content = event["message"].get("content") or ""
                else:
                    content = await room_ai.complete(
                        client, {"provider": "openrouter", "model": model}, None, room_ai.SYSTEM, "",
                        [dict(author="test", id=1, nyx=False, text="@nyx " + prompt)],
                    )
                result = "answer verified" if content.strip() == "5" else "unexpected answer"
                log.info("NYX provider check: %s complete, %s", channel, result)
        except httpx.HTTPStatusError as exc:
            log.warning("NYX provider check: %s HTTP %s", channel, exc.response.status_code)
        except Exception as exc:
            log.warning("NYX provider check: %s %s", channel, type(exc).__name__)

    await asyncio.gather(verify(True), verify(False))
