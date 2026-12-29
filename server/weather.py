"""Area forecasts from fixed public coordinates. No user or schedule data leaves NYX."""
import asyncio
import logging
import math
import time
from datetime import datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException

from .auth import current
from .calendar import school_now

router = APIRouter(prefix="/api")
FIELDS = ("temperature_2m", "apparent_temperature", "weather_code", "wind_speed_10m", "is_day")
QUERY = dict(latitude=59.94, longitude=30.32, timezone="Europe/Moscow", forecast_days=2,
             wind_speed_unit="ms", current=",".join(FIELDS),
             hourly=",".join((*FIELDS, "precipitation_probability")))
LOG = logging.getLogger("uvicorn.error")


def reading(data, index=None):
    def get(name):
        return data[name] if index is None else data[name][index]

    temp, feels, code, wind, daylight = (get(k) for k in FIELDS)
    if not all(math.isfinite(x) for x in (temp, feels, code, wind)) or daylight not in (0, 1):
        raise ValueError("invalid weather values")
    return dict(time=get("time"), temp=temp, feels=feels, code=code, wind=wind, day=bool(daylight))


def decode(data, now):
    if data["utc_offset_seconds"] != 10800:
        raise ValueError("wrong timezone")
    current_weather = reading(data["current"])
    stamp = datetime.fromisoformat(current_weather["time"])
    if abs(now.replace(tzinfo=None) - stamp) > timedelta(hours=1):
        raise ValueError("outdated forecast")
    hourly = data["hourly"]
    hours = []
    start = now.replace(tzinfo=None, minute=0, second=0, microsecond=0)
    for i, label in enumerate(hourly["time"]):
        hour = datetime.fromisoformat(label)
        if hour < start:
            continue
        if hour != start + timedelta(hours=len(hours)):
            raise ValueError("missing forecast hour")
        row = reading(hourly, i)
        chance = hourly["precipitation_probability"][i]
        if chance is not None and not 0 <= chance <= 100:
            raise ValueError("invalid probability")
        hours.append(dict(row, chance=chance))
    if len(hours) < 12:
        raise ValueError("incomplete forecast")
    return dict(current=current_weather, hours=hours, updated=now.isoformat(timespec="minutes"))


async def download(query=QUERY):
    async with httpx.AsyncClient(timeout=6) as client:
        response = await client.get("https://api.open-meteo.com/v1/forecast", params=query)
        response.raise_for_status()
        return decode(response.json(), school_now())


class Cache:
    def __init__(self, query=QUERY):
        self.query = query
        self.lock = asyncio.Lock()
        self.value = None
        self.refresh = self.expires = 0

    async def get(self):
        async with self.lock:
            if time.monotonic() >= self.refresh:
                try:
                    self.value = await asyncio.wait_for(download(self.query), timeout=9)
                except (httpx.HTTPError, TimeoutError, ImportError, KeyError,
                        ValueError, TypeError, IndexError) as exc:
                    LOG.warning("NYX weather unavailable: %s", type(exc).__name__)
                    self.refresh = time.monotonic() + 300
                else:
                    LOG.info("NYX weather ready: %d hourly samples", len(self.value["hours"]))
                    self.refresh = time.monotonic() + 1800
                    self.expires = time.monotonic() + 10800
            return self.value if time.monotonic() < self.expires else None


cache = Cache()


@router.get("/weather")
async def weather(user=Depends(current)):
    return await cache.get()


# Approximate station area, never a user's address or GPS data.
origin_cache = Cache(dict(QUERY, latitude=59.844, longitude=30.929))


@router.get("/weather/origin")
async def origin_forecast(user=Depends(current)):
    from .personal_rail import eligible
    if not eligible(user):
        raise HTTPException(403, "Этот маршрут недоступен")
    value = await origin_cache.get()
    return dict(value, place="Невская Дубровка") if value else None
