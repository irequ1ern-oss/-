import base64
import unittest
from datetime import date
from unittest.mock import patch

from . import test_alerts as fixture
from .engine import group
from .shift_routes import routes, timing
from .models import Placement

DAY = "2027-01-12"
PLAN = dict(shift="2", start="14:00", end="21:00", rail=True, home_minutes=10, site_minutes=35,
            ready_minutes=40, days=["Вт", "Ср"], until="2027-01-20", to_site=90)


def trip(key, dep, arr, way="in", **extra):
    return dict(kind="trip", id=key, version=0,
                data=dict(number=key, direction=way, date=DAY, departure=dep, arrival=arr, **extra))


def shift():
    return dict(kind="placement", id="default", version=0, data=PLAN)


def choices():
    return [shift(), trip("A", "11:15", "12:50"), trip("B", "11:50", "13:25"),
            trip("C", "12:01", "13:15", cancelled=True), trip("D", "12:10", "13:20", delay=10),
            trip("E", "21:49", "23:00", "out"), trip("F", "21:51", "23:15", "out"),
            trip("G", "23:25", "00:55", "out", overnight=True)]


class ShiftTrips(unittest.TestCase):
    def test_connections_independent_of_college_mode(self):
        g = group(choices())
        g["commute"] = [dict(mode="duration", inbound_minutes=55, outbound_minutes=44)]
        rides = routes(g, date.fromisoformat(DAY), PLAN)
        self.assertEqual([x["number"] for x in rides["in"]], ["B", "A", "D"])
        self.assertEqual([x["number"] for x in rides["out"]], ["F", "G"])
        self.assertEqual(rides["out"][1]["finish"], 1505)
        self.assertEqual(timing(PLAN, rides), (680, 1260))
        self.assertEqual(timing(PLAN, routes(group([]), date.fromisoformat(DAY), PLAN)), (750, None))
        with self.assertRaises(ValueError):
            Placement(**PLAN, boarding=21)

    def test_previous_day_night_train_and_next_day_return(self):
        g = group([trip("mid", "23:50", "00:25", overnight=True)])
        g["trip"][0]["date"] = "2027-01-11"
        g["trip"].append(dict(g["trip"][0], direction="out", date="2027-01-13", departure="00:05",
                              arrival="01:00", overnight=False))
        plan = dict(PLAN, start="01:10")
        rides = routes(g, date.fromisoformat(DAY), plan)
        self.assertEqual(timing(plan, rides), (-40, 1390))
        self.assertEqual(rides["out"][0]["finish"], 1510)


class ShiftFlow(unittest.TestCase):
    setUp = fixture.Delivery.setUp
    who = fixture.Delivery.who
    process = fixture.Delivery.process
    update = fixture.Delivery.update
    subscription = fixture.Delivery.subscription

    def send(self, *changes, expected=200):
        result = self.c.post("/api/changes", json=dict(username=self.user, changes=changes))
        self.assertEqual(result.status_code, expected, result.text)

    def test_alerts_follow_selected_service_and_sleep(self):
        self.send(*choices())
        self.update(quiet=False, departures=True)
        at = lambda hm: fixture.at(hm, DAY)
        self.assertIn("собираться", self.process(at("10:42"))[0]["title"])
        self.assertEqual(len(self.process(at("10:44"))), 1)
        self.assertIn("11:20", self.process(at("11:17"))[0]["title"])
        self.send(dict(kind="shift_ride", id=DAY+".in", version=0,
                       data=dict(date=DAY, direction="in", trip="D", after=713)))
        self.assertIn("11:53", self.process(at("11:46"))[0]["title"])
        self.assertIn("12:20", self.process(at("12:13"))[0]["title"])
        self.assertEqual(len(self.process(at("12:21"))), 4)
        self.assertEqual(len(self.process(at("21:52"))), 4)
        with patch("server.alerts.school_now", return_value=at("08:00")):
            form = dict(username=self.user, version=1, start=DAY)
            text = self.c.post("/api/oracle/calendar", json=form).json()["data"]
            self.assertIn("TRIGGER:PT0S", text)
            self.assertIn("TRIGGER:-PT10M", text)
            self.assertIn("DTSTART:20270112T092000Z", text)
            self.assertNotIn("DTSTART:20270112T085000Z", text)

    def test_cancelled_service_invalidates_pending_push(self):
        self.send(*choices())
        self.update(quiet=False, departures=True)
        self.c.post("/api/push/subscribe", json=self.subscription())
        at = fixture.at("11:40", DAY)
        self.process(at)
        item = choices()[2]
        item["version"] = 1
        item["data"]["cancelled"] = True
        self.send(item)
        with patch("server.push.time.time", return_value=int(at.timestamp())):
            self.assertIsNone(fixture.push.claim())

    @patch("server.workspace.school_now", return_value=fixture.at("21:30", DAY))
    def test_photo_and_diary_privacy_deletion_atomic_export(self, clock):
        self.send(*choices())
        photo = base64.b64encode(bytes.fromhex("ffd8ff" + "ab"*42 + "ffd9")).decode()
        item = dict(kind="shift_log", id=DAY, version=0, photo=photo,
                    data=dict(date=DAY, status="present", worked_minutes=375, work="<script>note</script>"))
        self.send(dict(item, photo="bad"), expected=422)
        self.send(item)
        self.send(item, expected=409)
        resource = f"/api/diary/photo/{DAY}?username=user1"
        export = "/api/diary/export"
        self.assertEqual(self.c.get(resource).content, base64.b64decode(photo))
        result = self.c.get("/api/workspace?day="+DAY)
        self.assertNotIn(photo, result.text)
        self.assertEqual(result.json()["photo_days"], [DAY])
        self.assertEqual(len(result.json()["semester"]["planned"]), 4)
        self.assertEqual(result.json()["semester"]["routes"][DAY]["leave"], 680)
        document = self.c.post(export, json={"username":"user1"}).text
        self.assertIn(photo, document)
        self.assertIn("6 ч 15 мин", document)
        self.assertIn("&lt;script&gt;note", document)
        self.assertNotIn("<script>", document)
        self.who(2)
        self.assertEqual(self.c.get(resource).status_code, 404)
        self.assertEqual(self.c.get(resource.replace("user1", "user2")).status_code, 404)
        self.assertEqual(self.c.post(export, json={"username":"user2"}).status_code, 404)
        self.who(1)
        self.send(dict(item, version=1, photo="", data=dict(item["data"], status="absent")), expected=422)
        self.assertEqual(self.c.get(resource).status_code, 200)
        self.send(dict(item, version=1, data=None, photo=None))
        self.assertEqual(self.c.get(resource).status_code, 404)

    def test_college_packing_alarm_opt_in_and_quiet_window(self):
        self.send(dict(kind="commute",id="default",version=0,data=dict(
            mode="duration",inbound_minutes=90,outbound_minutes=60,ready_minutes=45)))
        self.update(quiet=True, start="22:00", end="06:46", departures=True)
        self.assertEqual(self.process(fixture.at("06:48")), [])
        self.update(quiet=False, departures=True)
        self.assertEqual(len(self.process(fixture.at("06:49"))),1)
        self.assertEqual(len(self.process(fixture.at("07:15"))),2)
        self.assertEqual(len(self.process(fixture.at("07:30"))),2)
