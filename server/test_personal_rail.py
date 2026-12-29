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
from .engine import train_after
from .workspace import ImportTrips, store_trips
from .personal_rail import lookup
from .shift_routes import timing

DAY = "2026-12-16"
TRIP = dict(date=DAY, direction="out", number="T1", departure="17:00", arrival="18:25")


@patch.dict(os.environ, NYX_218_OWNER="requiem", TRANSIT_FEED_URL="https://feed.invalid/private")
class PrivateRail(unittest.TestCase):
    who = fixture.Delivery.who

    def setUp(self):
        fixture.Delivery.setUp(self)
        with transaction(True) as db:
            db.execute("UPDATE users SET username='Requiem', owner=1,admin=1 WHERE id=1")

    def desk(self):
        r = self.c.get("/api/workspace?day=" + DAY)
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
        self.assertNotIn("T1", json.dumps(self.desk()["records"]))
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
        self.assertIsNone(self.c.get("/api/transit?day="+DAY+"&release=15:00").json()["train"])
        self.c.post("/api/trips/import", json={"trips":[dict(TRIP,delay=5)]})
        self.assertEqual(sync(cancelled=True),0)
        with transaction(True) as db:
            self.assertEqual(records(db,1)[0]["data"]["delay"],5)
            self.assertFalse(records(db,2))
            db.execute("UPDATE users SET admin=0 WHERE id=1")
        with self.assertRaises(HTTPException) as error:
            sync()
        self.assertEqual(error.exception.status_code,403)
