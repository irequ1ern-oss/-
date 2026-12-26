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
    await check_term_route()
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


async def check_term_route():
    """Short-lived operator check. No transcript or model output in logs or chat."""
    until = os.getenv("NYX_TERM_CHECK_UNTIL", "")
    if not until.isdigit() or not 0 < int(until) - time.time() <= 600:
        return
    from . import semester
    from .db import transaction
    from .calendar import school_now
    from .assistant import Ask, config, private_messages
    from .ai_request import usage_month
    import re
    log = logging.getLogger("uvicorn.error")
    try:
        with transaction() as db:
            user = db.execute("SELECT id,username,admin,owner,blocked,must_change FROM users WHERE username=? COLLATE NOCASE",
                              (os.getenv("NYX_218_OWNER",""),)).fetchone()
            if not user or not semester.is_personal_owner(user) or user["blocked"] or user["must_change"]:
                log.warning("NYX term check: no active owner")
                return
            uid = user["id"]
            shift_ok = semester.placement(db, uid).get("shift") == "2"
        clock = school_now()
        provider, model, key, conf = config(uid)
        question = "Че думаешь, стоит ехать сегодня или нахуй? Когда снова на занятия, какая у меня смена и во сколько?"
        local = private_messages(uid, Ask(text=question), conf, clock)
        answers = [m["content"] for m in local if m["role"]=="assistant"]
        log.info("NYX term check: owner=True shift=%s recent=%d date_request=%s",
                 shift_ok, len(answers), any("какой сегодня день" in a.lower() for a in answers))
        # Verify the profile without resending any previous conversation or personal tasks.
        messages = private_messages(uid, Ask(text=question,include_history=False), conf, clock)
        import json
        for m in messages:
            if m["content"].startswith("Данные NYX"):
                label, data = m["content"].split("\n", 1)
                data = json.loads(data)
                m["content"] = label+"\n"+json.dumps({k:data[k] for k in ("расписание","учебный_календарь")}, ensure_ascii=False)
        async with asyncio.timeout(55), httpx.AsyncClient(timeout=45) as client:
            async for event in provider_events(client,provider,key,dict(model=model,messages=messages,
                    max_tokens=500),stream=True,account=(uid,usage_month(clock)),channel="probe-term"):
                if event["type"]=="message":
                    a=(event["message"].get("content") or "").casefold()
                    log.info("NYX term answer: break=%s start=%s second=%s invented_time=%s rude=%s",
                        "каникул" in a or "не надо" in a or "не нужно" in a,
                        bool(re.search(r"12[ ./-]+(?:январ|01)",a)),
                        bool(re.search(r"втор\w*|2[- я]?\s*смен|смен\w*\s*(?:№\s*)?2",a)),
                        bool(re.search(r"\d{1,2}:\d{2}",a)),
                        bool(re.search("ебанут|сучон|идиот|тупиц",a)))
    except Exception as exc:
        log.warning("NYX term check failed: %s",type(exc).__name__)
