import json
import os
import unittest

import httpx
from fastapi import HTTPException
from datetime import date
from unittest.mock import patch

from . import test_alerts as fixture
from .alerts import routes_for
from .db import records, transaction
from .engine import train_after, train_before, planning_group, services
from .rail_calendar import baseline, weekend
from .models import Trip
from .shift_routes import routes
from .workspace import ImportTrips, store_trips
from .personal_rail import lookup
from .shift_routes import timing

DAY = "2026-12-16"
TRIP = dict(date=DAY, direction="out", number="6925", departure="17:00", arrival="18:25")


@patch.dict(os.environ, NYX_218_OWNER="requiem", TRANSIT_FEED_URL="https://feed.invalid/private")
class PrivateRail(unittest.TestCase):
    who = fixture.Delivery.who

    def setUp(self):
        fixture.Delivery.setUp(self)
        with transaction(True) as db:
            db.execute("UPDATE users SET username='Requiem', owner=1,admin=1 WHERE id=1")

    def desk(self, day=DAY):
        r = self.c.get("/api/workspace?day=" + day)
        self.assertEqual(r.status_code, 200, r.text[:200])
        return r.json()

    def test_owner_only_on_shared_device(self):
        d = self.desk()
        rail = d["personal_rail"]
        self.assertIn("fromId=s9602497&toId=s9603881&when="+DAY, rail["out"])
        self.assertIn("fromId=s9603881&toId=s9602497&when="+DAY, rail["in"])
        self.assertTrue(d["transit_feed"])
        self.assertNotIn("feed.invalid", json.dumps(d))
        self.assertFalse(any(r["kind"] == "travel" for r in d["records"]))
        for admin, owner in ((0, 0), (1, 0), (1, 1)):
            self.who(2)
            with transaction(True) as db:
                db.execute("UPDATE users SET admin=?,owner=? WHERE id=2", (admin, owner))
            other = self.desk()
            self.assertNotIn("personal_rail", other)
            self.assertFalse(other["transit_feed"])
            for name in ("Дубровка", "Финляндский", "9603881", "9602497"):
                self.assertNotIn(name, json.dumps(other, ensure_ascii=False))
            self.assertEqual(other["schemas"]["travel"]["properties"]["metro"]["default"], 0)
            self.assertEqual(self.c.get("/api/transit/source").json(), {"enabled": False, "updated": None})
            with patch("httpx.AsyncClient.stream") as request:
                for payload in ({}, {"username":"Requiem","automatic":True}):
                    self.assertEqual(self.c.post("/api/transit/refresh", json=payload).status_code, 403)
                request.assert_not_called()
            self.assertEqual(self.c.post("/api/trips/import", json={
                "username": "Requiem", "trips":[TRIP]}).status_code, 409)
        self.who(1)
        for setting in ("", "user2"):
            with patch.dict(os.environ, NYX_218_OWNER=setting):
                self.assertNotIn("personal_rail", self.desk())
                self.assertEqual(self.c.post("/api/transit/refresh", json={}).status_code, 403)
        with transaction(True) as db:
            db.execute("UPDATE users SET owner=0 WHERE id=1")
        self.assertNotIn("personal_rail", self.desk())

    def test_consistent_exit_and_no_shared_trips(self):
        self.assertEqual(self.c.post("/api/trips/import", json={"trips":[TRIP]}).status_code, 200)
        url = "/api/transit?day="+DAY+"&release=15:00"
        train = self.c.get(url).json()["train"]
        self.assertEqual((train["leave"], train["latest"], train["home"]), (960,965,None))
        with transaction() as db:
            day = date.fromisoformat(DAY)
            self.assertEqual(train_after(routes_for(db,1,day,1), day,900),train)
            self.assertIsNone(train_after(routes_for(db,2,day,1), day,900))
        self.who(2)
        self.assertIsNone(self.c.get(url).json()["train"])
        self.c.post("/api/trips/import", json={"trips":[TRIP]})
        self.assertEqual(self.c.get(url).json()["train"]["leave"],1020)
        self.who(1)
        self.c.post("/api/trips/import", json={"route":{"walk":7}, "trips":[TRIP]})
        self.assertEqual(self.c.get(url).json()["train"]["leave"],1013)
        self.assertEqual(timing({"start":"08:00","end":"15:00"}, {"in":[], "out":[]}), (None,None))

    def test_feed_and_notifications_stay_in_the_right_account(self):
        def schedule(request):
            self.assertEqual(str(request.url), "https://feed.invalid/private")
            return httpx.Response(200, json=[TRIP])

        client = httpx.AsyncClient(transport=httpx.MockTransport(schedule))
        with patch("server.feed.httpx.AsyncClient", return_value=client):
            result = self.c.post("/api/transit/refresh", json={"username":"Requiem","automatic":True})
        self.assertEqual(result.json(), {"saved":1})
        self.user = "Requiem"
        fixture.Delivery.update(self, departures=True, quiet=False)
        self.who(2)
        fixture.Delivery.update(self, departures=True, quiet=False)
        self.assertEqual(fixture.Delivery.process(self, fixture.at("15:45")), [])
        self.assertEqual(fixture.Delivery.process(self, fixture.at("16:50")), [])
        self.assertFalse(any(r["kind"] == "trip" for r in self.desk()["records"]))
        self.who(1)
        notes = self.c.get("/api/oracle/notices").json()
        self.assertEqual(len(notes), 2)
        self.assertIn("16:00", notes[-1]["title"])
        self.assertIn("17:00", notes[0]["title"])

    def test_sync_preserves_manual_changes_and_rechecks_account(self):
        with transaction() as db:
            user = dict(lookup(db,1))
        def sync(**changes):
            return store_trips(ImportTrips(trips=[dict(TRIP, **changes)]), user, from_source=True)["saved"]
        self.assertEqual(sync(),1)
        self.assertEqual(sync(),0)
        self.assertEqual(sync(delay=15),1)
        with patch("httpx.AsyncClient.stream") as network:
            response = self.c.post("/api/transit/refresh", json={"username":"Requiem","automatic":True})
            self.assertEqual(response.json(), {"saved":0})
            network.assert_not_called()
        self.assertEqual(sync(cancelled=True),1)
        self.assertEqual(self.c.get("/api/transit?day="+DAY+"&release=15:00").json()["train"]["number"], "6929")
        self.c.post("/api/trips/import", json={"trips":[dict(TRIP,delay=5)]})
        self.assertEqual(sync(cancelled=True),0)
        with transaction(True) as db:
            self.assertEqual(records(db,1)[0]["data"]["delay"],5)
            self.assertFalse(records(db,2))
            db.execute("UPDATE users SET admin=0 WHERE id=1")
        with self.assertRaises(HTTPException) as error:
            sync()
        self.assertEqual(error.exception.status_code,403)

    def test_calendar_and_boundaries(self):
        for day in ("2026-12-30", "2027-01-11", "2027-01-12", "2027-02-20"):
            self.assert_day(day, False)
        for day in ("2026-12-31", "2027-01-01", "2027-01-09", "2027-01-10", "2027-01-17",
                    "2027-02-22", "2027-03-08", "2027-11-05"):
            self.assert_day(day, True)
        for day in (date(2026, 12, 12), date(2027, 12, 12)):
            self.assertFalse(list(baseline(day, [])))
        d = self.desk("2027-01-01")
        ts = d["personal_rail"]["timetable"]
        self.assertTrue(ts["weekend"])
        self.assertEqual(len(ts["services"]), 22)
        self.assertEqual(len({t["id"] for t in ts["services"]}), 22)
        self.assertFalse(any(r["kind"] == "trip" for r in d["records"]))
        self.assertNotIn("timetable", self.desk("2026-12-12")["personal_rail"])

    def assert_day(self, stamp, off):
        day = date.fromisoformat(stamp)
        self.assertEqual(weekend(day), off)
        trains = [Trip(**t) for t in baseline(day, [])]
        self.assertEqual(len(trains), 22)
        self.assertTrue(all(t.date == day for t in trains))
        self.assertEqual([t.number for t in trains if t.overnight], ["6941"])
        for way in ("in", "out"):
            times = [t.departure for t in trains if t.direction == way]
            self.assertEqual(len(times), 11)
            self.assertEqual(sorted(set(times)), times)
        self.assertEqual([(t.number, t.departure, t.arrival) for t in trains if t.number in ("6922", "6924")],
                         [("6922", "13:13", "14:52") if off else ("6924", "14:08", "15:36")])

    def test_timing_without_saved_trips(self):
        day = date(2027, 1, 12)
        with transaction() as db:
            group = planning_group(db, 1)
            self.assertFalse(services(planning_group(db, 2), day, "out"))
            first = train_before(group, day, 9 * 60)
            self.assertEqual((first["number"], first["dep"], first["college"], first["leave"]),
                             ("6906", 384, 516, None))
            early = train_after(group, day, 940)
            self.assertEqual((early["number"], early["leave"], early["latest"]), ("6925", 940, 945))
            late = train_after(group, day, 1373)
            self.assertEqual((late["number"], late["dep"], late["arr"]), ("6941", 1428, 1512))
            self.assertIsNone(train_after(group, day, 1374))
            self.assertEqual(late, train_after(routes_for(db, 1, day, 1), day, 1373))
            group["commute"] = [dict(mode="duration")]
            self.assertIsNone(train_after(group, day, 940))

    def test_delay_cancellation_and_reset_apply_to_one_day_only(self):
        day = date.fromisoformat(DAY)
        url = "/api/transit?day="+DAY+"&release=15:00"
        def adjust(**values):
            self.assertEqual(self.c.post("/api/trips/import", json={
                "trips":[dict(TRIP, **values)]}).status_code, 200)
        adjust(delay=12)
        self.assertEqual(self.c.get(url).json()["train"]["leave"], 972)
        d = self.desk()
        self.assertEqual(len(d["personal_rail"]["timetable"]["services"]), 21)
        with transaction() as db:
            g = planning_group(db, 1)
            self.assertEqual(len(services(g, day, "out")), 11)
            self.assertEqual(train_after(g, date(2026, 12, 17), 900)["dep"], 1000)
        adjust(cancelled=True)
        self.assertEqual(self.c.get(url).json()["train"]["number"], "6929")
        old = next(t for t in self.desk()["records"] if t["kind"] == "trip")
        res = self.c.post("/api/changes", json={"username":"Requiem", "changes":[dict(
            kind="trip", id=old["id"], version=old["version"], data=None)]})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.c.get(url).json()["train"]["leave"], 940)

    def test_practice_pick_follows_adjusted_service(self):
        day = date(2027, 1, 12)
        plan = dict(rail=True, start="12:00", end="16:00", home_minutes=10, site_minutes=35)
        with transaction() as db:
            g = planning_group(db, 1)
            g["commute"] = [dict(mode="duration")]
            choices = routes(g, day, plan)
            self.assertEqual(choices["in"][0]["number"], "6914")
            self.assertEqual(choices["out"][0]["number"], "6929")
            picked = choices["out"][1]
            g["shift_ride"].append(dict(date=str(day), direction="out", trip=picked["id"]))
            self.assertEqual(routes(g, day, plan)["out"][0], picked)
            g["trip"].append(dict(date=str(day), direction="out", number=picked["number"],
                                  _id="edit", departure="19:10", arrival="20:42", delay=3))
            self.assertEqual(routes(g, day, plan)["out"][0]["id"], "edit")
            g["trip"][0]["cancelled"] = True
            self.assertEqual(routes(g, day, plan)["out"][0]["number"], "6929")
            self.assertEqual(routes(g, day, dict(plan, end="23:30"))["out"][0]["dep"], 1440+405)
