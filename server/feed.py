import json
from datetime import datetime, timedelta, timezone
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from .auth import current, throttle
from .workspace import store_trips, ImportTrips
from . import personal_rail
from .models import Model, Title
from .db import transaction

router = APIRouter(prefix="/api/transit")


@router.get("/source")
def source(user=Depends(current)):
    if not personal_rail.feed_url(user):
        return {"enabled": False, "updated": None}
    with transaction() as db:
        row = db.execute(
            "SELECT at FROM audit WHERE user_id=? AND action='transit.refresh' ORDER BY id DESC LIMIT 1",
            (user["id"],),
        ).fetchone()
    return {
        "enabled": True,
        "updated": row["at"] if row else None,
    }


class Refresh(Model):
    username: Title | None = None
    automatic: bool = False


@router.post("/refresh")
async def refresh(form: Refresh, user=Depends(current)):
    if not personal_rail.feed_allowed(user):
        raise HTTPException(403, "Источник недоступен")
    if form.username is not None and form.username != user["username"]:
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")
    url = personal_rail.feed_url(user)
    if not url:
        raise HTTPException(503, "Внешний источник не подключён")
    if form.automatic:
        if not personal_rail.eligible(user) or not form.username:
            raise HTTPException(403, "Источник недоступен")
        last = source(user)["updated"]
        if last and datetime.fromisoformat(last) > datetime.now(timezone.utc) - timedelta(hours=3):
            return {"saved": 0}
    throttle("feed:" + str(user["id"]), 6, 600)
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                buf = bytearray()
                async for chunk in resp.aiter_bytes():
                    buf.extend(chunk)
                    if len(buf) > 500000:
                        raise ValueError("feed too large")
        parsed = ImportTrips(trips=json.loads(buf))
    except (httpx.HTTPError, ValidationError, ValueError, TypeError) as exc:
        raise HTTPException(
            502,
            "Источник недоступен или вернул неверное расписание. Сохранённые данные доступны.",
        ) from exc
    return store_trips(parsed, user, from_source=True)
