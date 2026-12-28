"""NYX delivery tests use real Web Push serialization and a local transport double."""
import json
import os
import tempfile
import time
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
import requests

from . import auth, push
from .alerts import Options, moments, process_alerts
from .calendar import MSK
from .db import migrate, transaction
from .engine import group
from .main import app
from .schedule_edits import save

ORIGIN = "https://nyx.example.test"
DAY = "2026-12-16"


def at(value, date=DAY):
    return datetime.fromisoformat(date+"T"+value).replace(tzinfo=MSK)


class Delivery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        env = patch.dict(os.environ, REQUIEM_DB=temp.name+"/nyx.db", REQUIEM_ORIGIN=ORIGIN,
                         NYX_PTK_GROUP="218", RAILWAY_SERVICE_ID="test", VAPID_PRIVATE_KEY="",
                         VAPID_PUBLIC_KEY="", VAPID_CONTACT="")
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(setattr, push, "_local", push._local)
        migrate()
        push.prepare()
        self.c = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
        self.addCleanup(self.c.close)
        with transaction(True) as db:
            for i in [1, 2]:
                db.execute("INSERT INTO users(username,password,owner,admin,must_change) VALUES(?,'x',0,0,0)", ("user"+str(i),))
                db.execute("INSERT INTO sessions VALUES(?,?,?)",
                           (auth.digest(str(i)), i, int(time.time())+3600))
        self.who(1)

    def who(self, i):
        self.c.cookies.set(auth.cookie_name(), str(i))
        self.user = "user"+str(i)

    def update(self, expected=200, **values):
        version = self.c.get("/api/oracle/settings").json()["version"]
        res = self.c.post("/api/oracle/settings", json=dict(username=self.user, version=version, options=values))
        self.assertEqual(res.status_code, expected, res.text)

    def process(self, stamp):
        with transaction(True) as db:
            process_alerts(db, stamp)
        return self.c.get("/api/oracle/notices").json()

    def subscription(self, label="one"):
        from py_vapid import Vapid
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        from base64 import urlsafe_b64encode
        vapid = Vapid()
        vapid.generate_keys()
        key = vapid.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return dict(endpoint="https://fcm.googleapis.com/fcm/send/"+label,
                    keys=dict(auth=urlsafe_b64encode(os.urandom(16)).decode().rstrip("="),
                              p256dh=urlsafe_b64encode(key).decode().rstrip("=")))

    def test_device_opt_in_probe_and_logout(self):
        key = self.c.get("/api/push/config").json()["public_key"]
        self.assertEqual(len(key), 87)
        push.prepare()
        self.assertEqual(self.c.get("/api/push/config").json()["public_key"], key)
        self.assertEqual((self.directory/".nyx-push.pem").stat().st_mode & 0o077, 0)
        sub = self.subscription()
        self.assertEqual(self.c.post("/api/push/subscribe", json=sub).status_code, 200)
        self.assertTrue(self.c.get("/api/push/config").json()["bound"])
        self.who(2)
        self.assertFalse(self.c.get("/api/push/config").json()["bound"])
        self.assertEqual(self.c.post("/api/push/subscribe", json=sub).status_code, 409)
        self.who(1)
        body = dict(username=self.user, endpoint=sub["endpoint"])
        self.assertEqual(self.c.post("/api/push/test", json=body).status_code, 200)
        response = requests.Response()
        response.status_code = 201
        with patch("requests.Session.send", return_value=response) as sent:
            self.assertTrue(push.deliver())
            self.assertFalse(push.deliver())
            self.assertEqual(sent.call_count, 1)
            request = sent.call_args.args[0]
            self.assertIn("Authorization", request.headers)
            self.assertFalse(sent.call_args.kwargs["allow_redirects"])
        self.c.post("/api/push/test", json=body)
        self.c.post("/api/logout", json={})
        self.assertFalse(push.claim())
        with transaction() as db:
            self.assertFalse(db.execute("SELECT * FROM push_devices").fetchall())

    def test_reminders_are_personal_versioned_and_deduplicated(self):
        self.assertEqual(self.process(at("08:45")), [])
        self.update(quiet=True, start="08:30", end="09:30", classes=True)
        self.assertEqual(self.process(at("08:45")), [])
        self.update(classes=True)
        self.assertEqual(len(self.process(at("08:45"))), 1)
        self.assertEqual(len(self.process(at("08:46"))), 1)
        self.assertEqual(len(self.process(at("09:40"))), 2)
        self.assertEqual(len(self.process(at("10:35"))), 3)
        self.assertEqual(len(self.process(at("11:40"))), 3)  # second half, same room and subject
        self.assertEqual(len(self.process(at("13:59"))), 3)
        self.assertEqual(len(self.process(at("08:45", "2026-12-28"))), 3)
        self.assertEqual(self.c.post("/api/oracle/settings",
                         json=dict(username=self.user, version=0, options={})).status_code, 409)
        self.update(422, quiet=True, start="23:00", end="23:00")
        self.who(2)
        self.assertEqual(self.process(at("08:45")), [])
        self.assertEqual(self.c.post("/api/oracle/seen", json=dict(username="user1", through=10)).status_code, 409)

    def test_revisions_coalesce_and_read_through(self):
        def change(n):
            with transaction(True) as db:
                save(db, 1, at("08:00").date(), n, None, [], "test")
        change(0)
        self.update(changes=True)
        self.assertEqual(self.process(at("08:00")), [])
        change(1)
        change(2)
        self.assertEqual(self.process(at("05:00")), [])
        notes = self.process(at("05:30"))
        self.assertEqual(len(notes), 1)
        self.assertEqual(notes[0]["target_day"], DAY)
        change(3)
        self.process(at("06:30"))
        self.c.post("/api/oracle/seen", json=dict(username=self.user, through=notes[0]["id"]))
        self.assertEqual([n["seen"] for n in self.process(at("06:31"))], [0, 1])
        self.update(changes=False)
        change(4)
        self.update(changes=True)
        self.assertEqual(len(self.process(at("07:30"))), 2)

    def test_shift_crosses_midnight_and_unknown_times_stay_empty(self):
        self.update(departures=True, classes=True, quiet=False)
        self.assertEqual(self.process(at("08:00", "2027-01-12")), [])
        with transaction(True) as db:
            prefs = dict(shift="2", start="00:45", end="09:00", to_site=60, days=[])
            db.execute("INSERT INTO entries(user_id,kind,id,version,body,updated) VALUES(1,'placement','default',1,?,'')", (json.dumps(prefs),))
        notes = self.process(at("23:30", "2027-01-11"))
        self.assertEqual(notes[0]["target_day"], "2027-01-12")
        self.assertIn("23:45", notes[0]["title"])
        self.assertEqual(len(self.process(at("00:30","2027-01-12"))), 2)
        self.assertEqual(len(self.process(at("08:45","2027-01-12"))), 3)

    def test_commute_exam_and_late_delivery(self):
        with transaction() as db:
            opts = Options(classes=True, departures=True)
            data = group([])
            data["commute"].append(dict(mode="duration", inbound_minutes=112, outbound_minutes=168))
            self.assertEqual([t[1] for t in moments(db, 1, at("08:00").date(), opts, data)
                              if t[0] == "departures"], [428, 880])
            exam = list(moments(db, 1, at("08:00", "2026-12-22").date(), opts, data))
            self.assertEqual([t[1] for t in exam], [600, 488])
        self.c.post("/api/push/subscribe", json=self.subscription())
        self.update(classes=True)
        self.process(at("08:45"))
        with patch("pywebpush.webpush") as send:
            with patch("server.push.time.time", return_value=int(at("09:04").timestamp())):
                self.assertFalse(push.deliver())
            send.assert_not_called()

    def test_cancellation_and_quiet_hours_invalidate_pending_delivery(self):
        self.c.post("/api/push/subscribe", json=self.subscription())
        self.update(classes=True, changes=False, start="08:46", end="09:30")
        self.process(at("08:45"))
        with patch("server.push.time.time", return_value=int(at("08:46").timestamp())):
            self.assertIsNone(push.claim())
        self.process(at("09:40"))
        with transaction(True) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM push_queue").fetchone()[0], 1)
            save(db, 1, at("09:40").date(), 0, None, [], "cancel")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM push_queue").fetchone()[0], 0)

    def test_resume_before_bell_only_and_respect_original_quiet_time(self):
        self.update(classes=True)
        notes = self.process(at("08:56"))
        self.assertEqual(len(notes), 1)
        self.assertEqual(len(self.process(at("08:59"))), 1)
        self.update(classes=True, start="09:30", end="09:45")
        self.assertEqual(len(self.process(at("09:49"))), 1)
        self.assertEqual(len(self.process(at("10:51"))), 1)

    def test_private_calendar_is_a_snapshot_with_local_alarms(self):
        self.update(classes=True, departures=True, start="09:30", end="10:00")
        form = dict(username=self.user, start=DAY, version=1)
        with patch("server.alerts.school_now", return_value=at("08:00")):
            data = self.c.post("/api/oracle/calendar", json=form).json()
            self.assertGreater(data["events"], data["alarms"])
            self.assertGreater(data["alarms"], 0)
            text = data["data"]
            self.assertEqual(data["events"], text.count("BEGIN:VEVENT"))
            self.assertEqual(data["alarms"], text.count("TRIGGER:-PT15M"))
            self.assertIn("DTSTART:20261216T060000Z", text)
            self.assertIn("DTSTART:20261222T070000Z", text)
            self.assertNotIn("user1", text)
            self.assertFalse(any(len(line.encode())>75 for line in text.splitlines()))
            self.assertTrue(text.endswith("END:VCALENDAR\r\n"))
            self.assertEqual(self.c.post("/api/oracle/calendar", json={**form,"version":0}).status_code,409)
            self.assertIsNone(self.c.post("/api/oracle/calendar", json={**form,"start":"2026-12-28"}).json()["data"])
            self.who(2)
            self.assertEqual(self.c.post("/api/oracle/calendar", json=form).status_code,409)
        from .alerts import fold, calendar_text
        line = "SUMMARY:" + calendar_text("Я"*70 + ",;\r\nEND:VEVENT")
        result = "".join(fold(line))
        self.assertEqual(result.replace("\r\n ", "")[:-2], line)
        self.assertNotIn("\r\nEND:VEVENT", result)

    def test_payload_privacy_and_removal_of_invalid_subscriptions(self):
        sub = self.subscription()
        self.c.post("/api/push/subscribe", json=sub)
        self.update(classes=True)
        self.process(at("08:45"))
        from pywebpush import WebPushException
        response = requests.Response()
        response.status_code = 410
        with patch("server.push.time.time", return_value=int(at("08:46").timestamp())), patch(
                "pywebpush.webpush", side_effect=WebPushException("gone", response=response)) as send:
            self.assertTrue(push.deliver())
            payload = json.loads(send.call_args.kwargs["data"])
            self.assertEqual(payload["body"], "Скоро занятие")
            self.assertNotIn("09:00", str(payload))
        self.assertFalse(self.c.get("/api/push/config").json()["bound"])
