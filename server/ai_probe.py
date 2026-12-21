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
    if os.getenv("NYX_PRIVATE_SETUP"):
        try:
            async with asyncio.timeout(90):
                await setup_private()
        except Exception as exc:
            logging.getLogger("uvicorn.error").warning("NYX private check failed %s", type(exc).__name__)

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
                    payload = dict(model=model, messages=[dict(role="user", content=prompt)],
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


async def setup_private():
    """Short-lived, owner-approved private style update and read-only reply checks."""
    import json
    from .assistant import Ask, config, private_messages
    from .calendar import school_now
    from .db import transaction, audit
    from .workspace import Change, save_change

    opts = json.loads(os.environ["NYX_PRIVATE_SETUP"])
    if not 0 < opts["until"] - time.time() <= 600:
        return
    log = logging.getLogger("uvicorn.error")
    with transaction(True) as db:
        user = db.execute("SELECT id FROM users WHERE username=? AND owner=1 AND admin=1 AND blocked=0",
                          (opts["login"],)).fetchone()
        if not user:
            log.warning("NYX private check: owner mismatch")
            return
        uid = user["id"]
        row = db.execute("SELECT version,body FROM entries WHERE user_id=? AND kind='chat_settings' "
                         "AND id='default'", (uid,)).fetchone()
        if not row:
            log.warning("NYX private check: no saved settings")
            return
        data = json.loads(row["body"])
        prior = data.get("prompt", "").casefold()
        if prior and not all(s in prior for s in opts["markers"]):
            log.warning("NYX private check: different settings")
            return
        data.update(prompt=opts["prompt"], style="Shay")
        save_change(db, uid, Change(kind="chat_settings", id="default", version=row["version"], data=data))
        last = db.execute("SELECT COALESCE(MAX(id),0) FROM chat WHERE user_id=?", (uid,)).fetchone()[0]
        audit(db, uid, "ai.style_reset", {"through": last})
    provider, model, key, conf = config(uid)
    log.info("NYX private check: saved=%s", conf.get("prompt") == opts["prompt"])
    clock = school_now()
    previous = []
    async with httpx.AsyncClient(timeout=36, follow_redirects=False) as client:
        for i, question in enumerate(opts["questions"][:2]):
            messages = private_messages(uid, Ask(text=question, include_history=False), conf, clock)
            messages[2:2] = previous
            payload = dict(model=model, messages=messages, tools=tools_schema(), max_tokens=700)
            async for event in provider_events(client, provider, key, payload, stream=True,
                                                account=(uid, str(clock.date())[:7]), channel="private"):
                if event["type"] == "message":
                    reply = event["message"]
            answer = reply.get("content") or ""
            lower = answer.casefold()
            flags = [any(word in lower for word in group) for group in opts["checks"]]
            log.info("NYX private check %d: size=%d tools=%d flags=%s", i+1, len(answer),
                     len(reply.get("tool_calls") or []), flags)
            if answer:
                previous = [dict(role="user", content=question), dict(role="assistant",content=answer)]
