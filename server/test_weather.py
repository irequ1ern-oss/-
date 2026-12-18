import asyncio
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

from .weather import Cache, decode


class ForecastTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.fromisoformat("2026-12-18T15:08+03:00")
        current = dict(temperature_2m=-3.4, apparent_temperature=-8,
                       weather_code=71, wind_speed_10m=4, is_day=1)
        hourly = {key: [value] * 14 for key, value in current.items()}
        hourly["time"] = [(self.now + timedelta(hours=h)).strftime("%Y-%m-%dT%H:00")
                          for h in range(-1, 13)]
        hourly["precipitation_probability"] = [None, None, 0] + [75] * 11
        self.payload = dict(utc_offset_seconds=10800, hourly=hourly,
                            current=dict(current, time="2026-12-18T15:00"))

    def test_local_hour_and_unknown_chance(self):
        result = decode(self.payload, self.now)
        self.assertEqual(result["current"]["temp"], -3.4)
        self.assertEqual(result["hours"][0]["time"], "2026-12-18T15:00")
        self.assertIsNone(result["hours"][0]["chance"])
        self.assertEqual(result["hours"][1]["chance"], 0)

    def test_reject_stale_or_incomplete_data(self):
        with self.assertRaises(ValueError):
            decode(self.payload, self.now + timedelta(hours=2))
        self.payload["hourly"]["time"].pop(3)
        with self.assertRaises(ValueError):
            decode(self.payload, self.now)


class WeatherCacheTests(unittest.IsolatedAsyncioTestCase):
    async def test_shared_refresh_and_expiry(self):
        cache = Cache()
        data = {"hours": [{}]}
        with patch("server.weather.download", return_value=data) as fetch:
            self.assertEqual(await asyncio.gather(cache.get(), cache.get()), [data, data])
            self.assertEqual(fetch.await_count, 1)
            fetch.side_effect = TimeoutError
            cache.refresh = 0
            self.assertEqual(await cache.get(), data)
            cache.expires = 0
            self.assertIsNone(await cache.get())
            self.assertEqual(fetch.await_count, 2)
