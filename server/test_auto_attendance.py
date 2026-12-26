import os
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

from .auto_attendance import close_days
from .calendar import MSK, lessons
from .calendar_view import calendar_period
from .db import migrate, transaction, records
from .workspace import Change, save_change


class AutoAttendanceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "test.sqlite3"
        env = patch.dict(os.environ, REQUIEM_DB=str(self.path))
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            for name in ("one", "two"):
                db.execute(
                    "INSERT INTO users(username,password,owner,admin,attendance_from) VALUES(?, 'x',1,0,'2026-11-26')",
                    (name,),
                )
            self.slots = lessons(db, date(2026, 11, 26))

    def rows(self, uid=1):
        with transaction() as db:
            return records(db, uid)

    @patch.dict(os.environ, NYX_PTK_GROUP="218")
    def test_events_replace_lessons_without_automatic_absences(self):
        from .calendar import day_events
        from .room_ai import group_timetable
        from .substitutions import changed_week

        exam = date(2026, 12, 22)
        with transaction(True) as db:
            db.execute("UPDATE users SET attendance_from='2026-12-22'")
            self.assertEqual(changed_week(db, exam), ["2026-12-22", "2026-12-24"])
            week = group_timetable(db, exam)
            self.assertEqual(week[str(exam)]["lessons"], [])
            first, visit = week[str(exam)]["events"]
            self.assertEqual((first["code"], first["start"], first["room"]), ("ОП.02", "10:00", "27"))
            self.assertEqual(visit["when"], "После экзамена")
            self.assertNotIn("start", visit)
            second, = week["2026-12-24"]["events"]
            self.assertEqual((second["code"], second["start"], second["room"]), ("ОП.05", "10:00", "28"))
            self.assertTrue(week["2026-12-23"]["lessons"])
            practice, = day_events(db, date(2027, 1, 12))
            self.assertEqual(practice["kind"], "practice")
            self.assertNotIn("start", practice)
            self.assertNotIn("end", practice)
            self.assertFalse(lessons(db, date(2027, 1, 13)))
        for uid in (1, 2):
            close_days(uid, date(2027, 1, 13))
            dates = {r["data"]["date"] for r in self.rows(uid)}
            self.assertIn("2026-12-23", dates)
            self.assertFalse(dates & {"2026-12-22", "2026-12-24", "2027-01-12"})
        with transaction(True) as db:
            db.execute("INSERT INTO public_calendar VALUES('2026-12-22',1,'[]','now')")
            self.assertEqual(day_events(db, exam), [])
            with patch.dict(os.environ, NYX_PTK_GROUP="other"):
                self.assertTrue(lessons(db, date(2026, 12, 24)))

    def test_midnight_and_concurrent_catchup(self):
        close_days(1, date(2026, 11, 26))
        self.assertFalse(self.rows())
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda _: close_days(1, date(2026, 11, 27)), range(2)))
        self.assertEqual(len(self.rows()), len(self.slots))
        self.assertTrue(all(r["automatic"] and r["data"]["status"] == "absent" for r in self.rows()))
        self.assertFalse(self.rows(2))
        with transaction() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM audit WHERE action='attendance.auto'").fetchone()[0], 1)

    def test_partial_day_excused_cancelled_and_weekend(self):
        with transaction(True) as db:
            slot = self.slots[0]
            data = {k: slot[k] for k in ("date","start","subject","end")}
            save_change(db, 1, Change(kind="attendance", id=slot["date"]+"."+slot["start"],
                                       version=0, data={**data, "status":"excused"}))
            db.execute("INSERT INTO public_calendar VALUES('2026-11-27',1,'[]','now')")
        close_days(1, date(2026, 11, 30))
        self.assertEqual(len(self.rows()), 1)
        self.assertEqual(self.rows()[0]["data"]["status"], "excused")
        close_days(1, date(2026, 12, 1))
        self.assertIn("2026-11-30", [r["data"]["date"] for r in self.rows()])

    def test_auto_correction_and_removal_survive_restart(self):
        close_days(1, date(2026, 11, 27))
        x, *rest = self.rows()
        with transaction(True) as db:
            save_change(db, 1, Change(kind="attendance",id=x["id"],version=1,data={**x["data"],"status":"present"}))
            for r in rest:
                save_change(db, 1, Change(kind="attendance",id=r["id"],version=1,data=None))
        migrate()
        close_days(1, date(2026, 11, 27))
        self.assertEqual(len(self.rows()),1)
        self.assertFalse(self.rows()[0].get("automatic"))
        with transaction(True) as db:
            save_change(db, 1, Change(kind="attendance",id=x["id"],version=2,data=None))
        close_days(1, date(2026, 11, 27))
        self.assertFalse(self.rows())

    def test_undo_only_restores_an_actual_auto_mark(self):
        close_days(1, date(2026, 11, 27))
        x = self.rows()[0]
        def edit(version, status, undo=False):
            with transaction(True) as db:
                save_change(db, 1, Change(kind="attendance", id=x["id"], version=version,
                                          data={**x["data"], "status":status}, restore_auto=undo))
            return next(r for r in self.rows() if r["id"] == x["id"]).get("automatic")
        self.assertFalse(edit(1, "present"))
        self.assertTrue(edit(2, "absent", True))
        self.assertFalse(edit(3, "excused"))
        self.assertFalse(edit(4, "absent"))
        self.assertFalse(edit(5, "absent", True))

    def test_calendar_catches_up_and_counts_changed_schedule(self):
        with transaction(True) as db:
            db.execute("""INSERT INTO public_calendar VALUES('2026-11-26',1,
                '[{"start":"10:00","end":"10:45","subjectId":"ig"}]','now')""")
            user = db.execute("SELECT * FROM users WHERE id=1").fetchone()
        with patch("server.calendar_view.school_now",return_value=datetime(2026,11,27,0,0,tzinfo=MSK)):
            days = calendar_period(date(2026,11,25),date(2026,11,27),user)["days"]
        self.assertFalse(days[0]["tracked"])
        self.assertEqual(days[0]["pending"],0)
        self.assertEqual([days[1][k] for k in ("lessons","absent","automatic","marked")],[1,1,1,1])
        self.assertEqual(days[2]["absent"],0)
        self.assertEqual(self.rows()[0]["id"],"2026-11-26.10:00")

    def test_upgrade_uses_moscow_creation_or_first_activity_and_handles_reused_ids(self):
        old = self.path.parent / "legacy.sqlite3"
        with sqlite3.connect(old) as db:
            for i in range(1,8):
                db.executescript(Path(__file__).with_name('migrations').joinpath(f'{i:03}.sql').read_text())
            db.execute("PRAGMA user_version=7")
            db.executemany("INSERT INTO users(username,password,owner,admin) VALUES(?, 'x',1,0)", [("a",),("b",),("c",)])
            db.executemany("INSERT INTO audit(user_id,at,action,detail) VALUES(?,?,?,?)", [
                (1, "2026-11-25T21:40:00+00:00", "account.created", '{"account_id":2}'),
                (1, "2026-11-26T10:00:00+00:00", "account.created", '{"account_id":3}'),
                (1, "2026-11-27T10:00:00+00:00", "account.removed", '{"account_id":3}'),
                (3, "2026-11-29T10:00:00+00:00", "login", '{}'),
            ])
        with patch.dict(os.environ, REQUIEM_DB=str(old)):
            migrate()
            with transaction() as db:
                self.assertEqual([r[0] for r in db.execute("SELECT attendance_from FROM users ORDER BY id")],
                                 ["2026-11-26","2026-11-26","2026-11-29"])
