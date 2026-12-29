from datetime import datetime, timedelta
import json
import os
import unittest
from unittest.mock import patch, AsyncMock

import httpx

from . import rail_calendar as rail, rail_watch as watch, test_alerts as fixture
from .alerts import moments, Options, routes_for
from .calendar import MSK
from .db import transaction
from .weather import origin_cache

NOW = datetime(2026, 12, 29, 11, 0, tzinfo=MSK)
DAY = NOW.date()


def page(times=rail.HOME, way="out", when=NOW, missing=False):
    a, b = "s9602497", "s9603881"
    if way == "in":
        a, b = b, a
    rows = []
    for n, dep, arr in times:
        rows.append(dict(thread=dict(number=n, transport_type="suburban"),
                         departure=dep+":00", arrival=arr+":00",
                         schedule=[dict(month="12", year="2026",
                                        days=[int(not (missing and n == "6925" and day == 29))
                                              for day in range(1,32)])], to=dict(code=b)))
        rows[-1]["from"] = dict(code=a)
    return 'window.schedule = ' + json.dumps(rows) + ';window.scheduleUpdatedAt=' + str(int(when.timestamp()*1000)) + ';'


def post(body, at=NOW):
    return ('<div data-post="szppk/9876"><div class="tgme_widget_message_text js-message_text">'
            + body + '</div><time datetime="' + at.isoformat() + '"></time></div>')


def state(body="Новости", times=rail.HOME, when=NOW, missing=False):
    return watch.Snapshot({"out":watch.decode_calendar(page(times, when=when, missing=missing), "out", NOW)},
                          NOW, "channel", watch.channel(post(body), NOW), NOW, "test-13")


class SourceTests(unittest.IsolatedAsyncioTestCase):
    def test_calendar_times_only_in_coverage(self):
        times = tuple((n, "16:48", "18:17") if n == "6925" else (n, d, a) for n, d, a in rail.HOME)
        def pick(s, day=DAY):
            return next(t for t in s.resolve(day, []) if t["number"] == "6925")
        snapshot = state(times=times)
        self.assertEqual(pick(snapshot)["departure"], "16:48")
        self.assertEqual(pick(snapshot, DAY+timedelta(days=3))["departure"], "16:40")
        self.assertEqual(pick(state(times=times, when=NOW-timedelta(days=8)))["departure"], "16:40")
        self.assertTrue(pick(state(missing=True))["verify"])
        self.assertFalse(pick(state(missing=True))["cancelled"])
        saved = [dict(date=str(DAY), direction="out", number="6925", cancelled=True)]
        self.assertNotIn("6925", [t["number"] for t in snapshot.resolve(DAY, saved)])
        for body in ("<html>login</html>", page(rail.HOME[:4]), page(way="in"),
                     page(when=NOW+timedelta(days=1)), page(when=NOW-timedelta(days=40))):
            with self.assertRaises(ValueError):
                watch.decode_calendar(body, "out", NOW)

    def test_reports_never_infer_unconfirmed_minutes_or_cancellations(self):
        text = "На Финляндском направлении электрички следуют с задержкой до 35 минут"
        msg = state(text)
        self.assertEqual(msg.active(DAY)[0]["kind"], "delay")
        self.assertFalse(msg.active(DAY+timedelta(days=1)))
        self.assertFalse(state("Задержка поездов на другой линии").active(DAY))
        self.assertFalse(watch.channel(post(text, NOW - timedelta(hours=12)), NOW))
        for body in (text,"Возможна отмена № 6925", "Завтра поезд № 6925 отменен",
                     "Поезд № 6925 отменен на участке", "Сегодня поезд № 6925 и № 6929 отменены"):
            self.assertEqual(state(body).resolve(DAY, []), list(rail.baseline(DAY, [])))
        cancelled = state("Сегодня электропоезд № <b>6925</b> отменён.")
        self.assertEqual([t["number"] for t in cancelled.resolve(DAY, []) if t["cancelled"]], ["6925"])
        self.assertFalse(any(t["cancelled"] for t in cancelled.resolve(DAY+timedelta(days=1), [])))

    def test_exact_departure_change_only_once(self):
        def service(snapshot):
            return next(t for t in snapshot.resolve(DAY, []) if t["number"] == "6925")
        body = "Сегодня поезд № 6925 отправится на 15 минут позже."
        self.assertEqual(service(state(body))["delay"], 15)
        for msg in ("Сегодня поезд № 6925 задерживается на 15 минут.",
                    body.replace("на 15", "на 150"), body.replace("Сегодня", "Завтра"),
                    body.replace("на 15", "на 10–15"), body + " Возможно."):
            self.assertEqual(service(state(msg))["delay"], 0)
        times = tuple((n, "16:55", "18:24") if n == "6925" else (n, d, a) for n, d, a in rail.HOME)
        self.assertEqual(service(state(body,times=times))["delay"], 0)

    async def test_outage_cannot_reinstate_confirmed_cancellation(self):
        before = state("Сегодня поезд № 6925 отменен.")
        with patch("server.rail_watch.download", side_effect=httpx.TimeoutException("offline")):
            outage = await watch.update(NOW + timedelta(minutes=15), before)
            again = await watch.update(NOW + timedelta(minutes=30), outage)
            tomorrow = await watch.update(NOW + timedelta(days=1), again)
        self.assertIsNone(outage.checked)
        self.assertEqual([t["number"] for t in again.resolve(DAY, []) if t["cancelled"]], ["6925"])
        self.assertFalse(tomorrow.reports)
        with patch("server.rail_watch.download", return_value=post("Движение восстановлено")):
            recovered = await watch.update(NOW + timedelta(minutes=45), again)
        self.assertFalse(any(t["cancelled"] for t in recovered.resolve(DAY, [])))

    async def test_no_external_failure_breaks_planning(self):
        async def public(_, url):
            if url == watch.BULLETIN:
                raise httpx.TimeoutException("offline")
            if url == watch.NEWS:
                return '<article class="news__card"><span>29.12.2026</span><a href="/press_center/news/127/">График изменится на Финляндском направлении</a></article>'
            return page() if url == watch.PAGES["out"] else 'incomplete'
        with patch("server.rail_watch.download", side_effect=public) as remote:
            result = await watch.update(NOW, watch.Snapshot())
            self.assertEqual(result.source, "press")
            self.assertEqual(result.reports[0]["kind"], "schedule")
            self.assertEqual(len(result.boards), 1)
            second = await watch.update(NOW+timedelta(minutes=15), result)
            self.assertIs(second.boards, result.boards)
            self.assertEqual(remote.await_count, 6)
        with patch("server.rail_watch.download", side_effect=ValueError("error")):
            result = await watch.update(NOW, watch.Snapshot())
            self.assertIsNone(result.checked)
            self.assertEqual(result.resolve(DAY, []), list(rail.baseline(DAY, [])))


@patch.dict(os.environ, NYX_218_OWNER="Requiem")
class AccountTests(unittest.TestCase):
    who = fixture.Delivery.who

    def setUp(self):
        fixture.Delivery.setUp(self)
        with transaction(True) as db:
            db.execute("UPDATE users SET username='Requiem',owner=1,admin=1 WHERE id=1")
        self.user = "Requiem"
        clock = patch("server.workspace.school_now", return_value=NOW)
        clock.start()
        self.addCleanup(clock.stop)

    def alarm(self, version=0, number="6925"):
        data = dict(date=str(DAY), direction="out", number=number) if number else None
        return self.c.post("/api/changes", json=dict(username=self.user, changes=[
            dict(kind="ride_alarm", id=str(DAY)+".out", version=version, data=data)]))

    def test_monitor_and_origin_weather_are_private(self):
        with patch("server.rail_watch.snapshot", state()), patch.object(origin_cache,"get",AsyncMock(return_value={"hours":[]})) as fetch:
            self.assertEqual(self.c.get("/api/weather/origin").json()["place"], "Невская Дубровка")
            self.assertEqual(self.c.get("/api/schedule/revision").json()["rail_revision"], "test-13")
            d = self.c.get("/api/workspace?day="+str(DAY)).json()
            self.assertEqual(d["personal_rail"]["watch"]["calendars"]["out"]["trips"], 11)
            self.who(2)
            self.assertEqual(self.c.get("/api/weather/origin").status_code, 403)
            self.assertEqual(self.alarm().status_code, 403)
            self.assertNotIn("rail_revision", self.c.get("/api/schedule/revision").json())
            other = self.c.get("/api/workspace?day="+str(DAY)).json()
            for word in ("personal_rail", "ride_alarm", "szppk", "biletyplus"):
                self.assertNotIn(word, json.dumps(other))
            fetch.assert_awaited_once()

    def test_chosen_service_reminder_follows_the_train(self):
        self.assertEqual(self.alarm().status_code, 422)
        fixture.Delivery.update(self, departures=True, quiet=False)
        self.assertEqual(self.alarm(number="6903").status_code, 422)
        self.assertEqual(self.alarm(number="unknown").status_code, 422)
        self.assertEqual(self.alarm().status_code, 200)
        self.assertEqual(self.alarm().status_code, 409)
        def events():
            with transaction() as db:
                return [m for _, m, _, _ in moments(db, 1, DAY, Options(departures=True), routes_for(db,1,DAY,1))]
        self.assertEqual(events(), [1000,940])
        with patch("server.rail_watch.snapshot", state("Сегодня поезд № 6925 отправится на 10 минут позже.")):
            self.assertEqual(events(), [1010,950])
        with patch("server.rail_watch.snapshot", state("Сегодня поезд № 6925 отменен.")):
            self.assertFalse(events())
        self.c.post("/api/trips/import", json={"trips":[dict(date=str(DAY), direction="out",
                    number="6925",departure="16:40",arrival="18:09",delay=15)]})
        self.assertEqual(events(), [1015,955])
        self.assertEqual(fixture.Delivery.process(self, NOW.replace(hour=15, minute=25)), [])
        for _ in range(2):
            notes = fixture.Delivery.process(self, NOW.replace(hour=15, minute=40))
            self.assertEqual(len(notes), 1)
            self.assertIn("15:55", notes[0]["title"])
        self.assertEqual(self.alarm(1, None).status_code, 200)
        self.assertFalse(events())
