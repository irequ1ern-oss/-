"""Opt-in deployment check for the primary OpenRouter route, without a user session."""

import asyncio
import logging
import os
import time

import httpx

from .ai_config import available_models, default_provider
from .ai_request import provider_events
from . import room_ai
from .assistant import tools_schema


async def check_primary_route():
    # Keep redeploys and routine restarts silent outside a short operator-set window.
    until = os.getenv("SHAY_PROBE_UNTIL", "")
    if not until.isascii() or not until.isdigit() or len(until) > 11 or not 0 < int(until) - time.time() <= 600:
        return
    log = logging.getLogger("uvicorn.error")
    routes = available_models()
    if default_provider() != "openrouter" or not routes or routes[0]["provider"] != "openrouter":
        log.warning("NYX provider check: primary route unavailable")
        return
    model = routes[0]["model"]
    log.info("NYX provider check: primary model %s", model)
    prompt = "Сколько будет два плюс три? Ответь только цифрой. Не используй инструменты."

    async def verify(stream):
        channel = "stream" if stream else "room"
        try:
            async with asyncio.timeout(65), httpx.AsyncClient(timeout=40) as client:
                if stream:
                    turns = [
                        dict(role="system", content="Тестовый профиль. Моя цель на сегодня — семь задач."),
                        dict(role="user", content="Сегодня я уже выполнил две задачи."),
                        dict(role="assistant", content="Учла."),
                        dict(role="user", content="Сколько ещё до моей цели? Ответь только цифрой. Не используй инструменты."),
                    ]
                    payload = dict(model=model, messages=turns,
                                   tools=tools_schema(), max_tokens=64)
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
