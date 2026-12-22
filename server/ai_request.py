"""One bounded provider exchange. Never log prompts or raw provider output."""
import json
import logging
import httpx
from fastapi import HTTPException

from .ai_config import PROVIDERS, ai_unlimited, available_models, monthly_tokens
from .ai_stream import completion_events
from .db import transaction

log = logging.getLogger("uvicorn.error")


class EmptyAnswer(ValueError):
    pass


def usage_month(clock, offset=0):
    """Use one calendar bucket format for private AI, group AI and reporting."""
    year, month = divmod(clock.year * 12 + clock.month - 1 + offset, 12)
    return f"{year:04d}-{month + 1:02d}"


def reserve(uid, month, amount):
    with transaction(True) as db:
        user = db.execute("SELECT username,blocked,ai_allowed,token_limit,admin,owner FROM users WHERE id=?", (uid,)).fetchone()
        if not user or user["blocked"] or not (user["ai_allowed"] or user["owner"] and user["admin"]):
            raise HTTPException(403, "Доступ к ИИ отозван")
        limit = monthly_tokens(user)
        db.execute("INSERT OR IGNORE INTO ai_usage VALUES(?,?,0)", (uid, month))
        if not db.execute(
            "UPDATE ai_usage SET tokens=tokens+? WHERE user_id=? AND month=? AND (? IS NULL OR tokens+?<=?)",
            (amount, uid, month, limit, amount, limit),
        ).rowcount:
            raise HTTPException(429, "Исчерпан личный месячный лимит токенов")


async def provider_events(client, provider, key, payload, *, stream, account, channel):
    """Fall back only within the configured provider, before exposing a reply."""
    free = "openrouter/free"
    fallback = (
        provider == "openrouter" and payload["model"] != free
        and not channel.startswith("probe-")
        and {"provider": provider, "model": free} in available_models()
    )
    started = False
    try:
        async for event in model_events(client, provider, key, payload, stream=stream,
                                        account=account, channel=channel):
            started = True
            yield event
        return
    except (httpx.HTTPStatusError, httpx.TransportError, EmptyAnswer) as exc:
        if started or not fallback:
            raise
        if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code not in (
            402, 404, 408, 429, 500, 502, 503, 504
        ):
            raise
        log.info("NYX AI %s switching to free route (%s)", channel, type(exc).__name__)
    async for event in model_events(client, provider, key, dict(payload, model=free),
                                    stream=stream, account=account, channel=channel):
        yield event


async def model_events(client, provider, key, payload, *, stream, account, channel):
    """Retry only an empty Free completion, before any text or tool is delivered."""
    free = provider == "openrouter" and payload["model"] == "openrouter/free"
    url = PROVIDERS[provider] + "/chat/completions"
    headers = {"Authorization": "Bearer " + key}
    if stream:
        payload = dict(payload, stream=True, stream_options={"include_usage": True})
    for attempt in range(2 if free else 1):
        request = payload.copy()
        if free:
            # Reasoning can exhaust the output budget before the first visible token.
            request["max_tokens"] = 4096 if attempt else 3072
            if not attempt:
                request["reasoning"] = {"effort": "minimal", "exclude": True}
        # Keep bounded probes and internal summaries. User replies use provider defaults.
        if ai_unlimited() and account and channel in ("private", "room"):
            request.pop("max_tokens", None)
        held = len(json.dumps(request, ensure_ascii=False).encode()) + 1024 + request.get("max_tokens", 0)
        if account:
            reserve(*account, held)
        charged = held
        delivered = False
        try:
            if stream:
                async with client.stream("POST", url, json=request, headers=headers) as response:
                    async for event in completion_events(response):
                        if event["type"] == "delta":
                            delivered = True
                            yield event
                        else:
                            result = event
            else:
                response = await client.post(url, json=request, headers=headers)
                response.raise_for_status()
                body = response.json()
                choice = body["choices"][0]
                result = dict(type="message", message=choice["message"],
                              finish=choice.get("finish_reason"),
                              usage=(body.get("usage") or {}).get("total_tokens"))
            usage = result["usage"]
            if type(usage) is int and usage >= 0:
                charged = usage
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            log.warning("NYX AI %s HTTP %d", channel, status)
            if status in {400, 401, 402, 403, 404, 422, 429}:
                charged = 0
            raise
        except httpx.ConnectError:
            charged = 0
            raise
        finally:
            if account and charged != held:
                with transaction(True) as db:
                    db.execute("UPDATE ai_usage SET tokens=tokens+? WHERE user_id=? AND month=?",
                               (charged - held, *account))
        message = result["message"]
        text = message.get("content")
        finish = result["finish"]
        if finish in ("content_filter", "error") or result.get("refused") or message.get("refusal"):
            raise ValueError("Completion refused or failed")
        if (isinstance(text, str) and text.strip()) or (request.get("tools") and message.get("tool_calls")):
            yield result
            return
        retry = (free and not attempt and not delivered and not message.get("tool_calls")
                 and finish in (None, "stop", "length"))
        log.warning("NYX AI %s empty answer, truncated=%s retry=%s", channel, finish == "length", retry)
        if not retry:
            raise EmptyAnswer()
