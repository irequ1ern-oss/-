import json
import os
import tempfile
import unittest
from datetime import date
from unittest.mock import patch

from fastapi.testclient import TestClient

from .auth import hash_password
from .calendar import lessons
from .db import transaction
from .main import app
from .rankings import board, totals
from .test_system import ORIGIN, SECRET


class RankingTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, REQUIEM_DB=tmp.name + "/group.db", REQUIEM_ORIGIN=ORIGIN)
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        with transaction(True) as db:
            key = hash_password(SECRET)
            for name in ("alpha", "beta"):
                db.execute("INSERT INTO users(username,password,owner,admin) VALUES(?,?,0,0)", (name, key))

    def test_only_selected_group_is_shared(self):
        url = "/api/leaderboard/study?category=grades"
        path = "/api/leaderboard/sharing"
        form = dict(category="grades", enabled=True, username="alpha")
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.client.post(path, json=form).status_code, 401)
        with transaction(True) as db:
            db.execute("""INSERT INTO entries(user_id,kind,id,version,body,updated)
                          VALUES(1,'grade','g',1,?,'now')""",
                       (json.dumps(dict(date="2026-01-01", subject="private", grade=5)),))
        url += "&days=0"
        self.client.post("/api/login", json=dict(username="alpha", password=SECRET))
        result = self.client.get(url).json()
        self.assertEqual(result["players"], [])
        self.assertEqual(result["own"]["fives"], 1)
        self.assertIsNone(result["own"]["mean"])
        self.assertEqual(self.client.post(path, json={**form, "username": "beta"}).status_code, 409)
        self.assertEqual(self.client.post(path, json={**form, "category": "all"}).status_code, 422)
        self.assertTrue(self.client.post(path, json=form).json()["shared"])
        self.client.post("/api/login", json=dict(username="beta", password=SECRET))
        self.assertEqual(self.client.get(url).json()["players"], [
            dict(username="alpha", nickname="", avatar=None, fives=1, subjects=1, twos=0, mean=None)])
        self.assertFalse(self.client.get("/api/leaderboard/study?category=absences").json()["players"])
        self.assertEqual(self.client.get("/api/leaderboard/study?category=grades&days=-1").status_code, 422)
        self.client.post("/api/login", json=dict(username="alpha", password=SECRET))
        self.assertFalse(self.client.post(path, json={**form, "enabled": False}).json()["shared"])
        self.assertEqual(self.client.get(url).json()["players"], [])

    def test_attendance_time_window_and_schedule(self):
        today = date(2026, 12, 17)
        with transaction(True) as db:
            for stamp, status in [("2026-12-10","present"), ("2026-12-11","absent"),
                                  ("2026-12-17","present"), ("2026-12-18","absent")]:
                day = lessons(db, date.fromisoformat(stamp))
                self.assertGreaterEqual(len(day), 5)
                for i, lesson in enumerate(day):
                    mark = status if stamp != "2026-12-17" else (
                        ["late","partial","excused","absent","present"][i] if i < 5 else "present")
                    if stamp == "2026-12-17" and i == 4:
                        lesson["subject"] = "conflict"
                    db.execute("""INSERT INTO entries(user_id,kind,id,version,body,updated,automatic)
                                  VALUES(1,'attendance',?,1,?,'now',?)""",
                               (stamp+lesson["start"], json.dumps(dict(lesson, status=mark)), int(status=="absent")))
                if stamp == "2026-12-11":
                    previous = len(day)
            # Reset (null) restores the base timetable. An empty list cancels the day.
            db.execute("INSERT INTO public_calendar VALUES('2026-12-11',1,'null','now')")
            self.assertEqual(board(db, 1, "absences", 7, today)["own"]["absent"], previous + 1)
            db.execute("UPDATE public_calendar SET body='[]' WHERE date='2026-12-11'")
            self.assertEqual(board(db, 1, "absences", 7, today)["own"]["absent"], 1)
            db.execute("UPDATE public_calendar SET body='null' WHERE date='2026-12-11'")
            absence = board(db, 1, "absences", 7, today)["own"]
            self.assertEqual(absence, dict(absent=previous+1, missedDays=1, late=1, lost=(previous+1)*45))
            before = board(db, 1, "journal", 7, today)["own"]
            self.assertEqual(before["days"], 1)
            self.assertEqual(before["perfect"], 0)
            self.assertEqual(board(db, 1, "journal", 28, today)["own"]["perfect"], 1)
            self.assertEqual(before["visited"], len(lessons(db,today))-3)
            self.assertEqual(before["rate"], round(100*before["visited"]/(before["visited"]+previous+1),1))

    def test_totals(self):
        self.assertIsNone(totals("journal", [], {})["rate"])
        self.assertEqual(totals("grades", [dict(grade=n,subject="x") for n in (5,5,2)], {}),
                         dict(fives=2, subjects=1, twos=1, mean=4))
        self.assertEqual(totals("tasks", [dict(category=n,done=True,spent=35)
                        for n in ("debt","personal","practice","reminder")]+[dict(done=False)], {}),
                         dict(done=2, practice=1, debts=1, spent=70))
