import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from unittest.mock import patch

from .achievements import GOALS, SCORING, leaderboard, collection, progress, unlock
from .calendar import lessons
from .db import migrate, transaction
from .workspace import Change, save_change, workspace

TODAY = date(2026, 12, 17)


class AchievementTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, REQUIEM_DB=str(Path(tmp.name) / "achievements.db"))
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            db.executemany("INSERT INTO users(username,password,owner,admin) VALUES(?,'x',1,0)", [("a",), ("b",)])
            self.user = dict(db.execute("SELECT * FROM users WHERE id=1").fetchone())

    def test_journal_and_schedule(self):
        with transaction(True) as db:
            marks = [dict(kind="attendance", data=dict(slot, status="present"))
                     for n in range(7,12) for slot in lessons(db, date(2026,12,n))]
            values = progress(db, marks, TODAY)
            self.assertEqual(set(GOALS), set(values))
            self.assertEqual((values["week"],values["marathon"],values["perfect"],values["dawn"]),(5,8,5,5))
            self.assertGreater(values["sport"],0)
            marks[0]["data"]["status"] = "late"
            marks[1]["data"]["status"] = "partial"
            marks[2]["schedule_conflict"] = True
            marks[3]["automatic"] = True
            marks[4]["data"]["status"] = "excused"
            marks[5]["data"]["status"] = "absent"
            values = progress(db, marks, TODAY)
            self.assertEqual(values["group"], len(marks)-4)
            self.assertEqual(values["dawn"],4)
            self.assertEqual(values["perfect"],4)
            db.execute("""INSERT INTO public_calendar VALUES('2026-12-07',1,
                '[{"start":"16:55","end":"17:40","subjectId":"ig"}]','now')""")
            row = dict(kind="attendance",data=dict(lessons(db,date(2026,12,7))[0],status="present"))
            self.assertEqual(progress(db, [row], TODAY)["perfect"],1)

    def test_grades_are_dated_and_subject_specific(self):
        def grade(subject, n, value):
            return dict(kind="grade",data=dict(date=f"2026-12-{n:02}",subject=subject,grade=value))
        with transaction() as db:
            rows = [grade("ig",4,2),grade("history",5,5),grade("ig",4,5),grade("ig",18,5)]
            values = progress(db,rows,TODAY)
            self.assertEqual((values["comeback"],values["scholar"],values["stars"]),(0,2,2))
            self.assertEqual(progress(db,[grade("ig",6,5)]+rows,TODAY)["comeback"],1)

    def test_unlock_is_permanent_private_and_idempotent(self):
        with transaction(True) as db:
            for n in range(3):
                save_change(db,1,Change(kind="task",id=str(n),version=0,
                    data=dict(title="Практика",category="practice",due=str(TODAY),done=True)))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: unlock(self.user,TODAY),range(2)))
        self.assertEqual(results[0],results[1])
        with transaction(True) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM achievements").fetchone()[0],2)
            self.assertFalse(collection(db,2,[],TODAY)["workshop"]["earned"])
            db.execute("DELETE FROM entries WHERE user_id=1")
        migrate()
        info = workspace(day=TODAY,user=self.user)["achievements"]
        self.assertEqual(info["workshop"]["earned"],str(TODAY))
        self.assertFalse(info["sprint"]["earned"])
        with transaction(True) as db:
            db.execute("DELETE FROM audit WHERE user_id=1")
            db.execute("DELETE FROM users WHERE id=1")
            self.assertFalse(db.execute("SELECT 1 FROM achievements").fetchone())

    def test_workspace_unlocks_earlier_marks(self):
        with transaction(True) as db:
            slot = lessons(db,date(2026,12,7))[0]
            save_change(db,1,Change(kind="attendance",id=slot["date"]+"."+slot["start"],version=0,
                data={**{k:slot[k] for k in ("date","start","subject","end")},"status":"present"}))
        self.assertTrue(workspace(day=TODAY,user=self.user)["achievements"]["first"]["earned"])

    def test_zero_attendance_requires_real_absences_for_the_same_subject(self):
        def mark(status, subject="ig", **flags):
            return dict(kind="attendance", data=dict(subject=subject,status=status,date=str(TODAY),start="09:00"),**flags)
        grade = dict(kind="grade",data=dict(date=str(TODAY),subject="history",grade=5))
        with transaction() as db:
            rows = [mark("absent") for _ in range(4)] + [mark("excused"),mark("absent",schedule_conflict=True),grade]
            self.assertEqual(progress(db, rows, TODAY)["ghost"],4)
            rows.append(mark("absent",automatic=True))
            self.assertEqual(progress(db,rows,TODAY)["cat"],0)
            grade["data"]["subject"] = "ig"
            self.assertEqual(collection(db,1,rows,TODAY)["cat"]["subject"],"ig")
            self.assertEqual(progress(db,rows,TODAY)["cat"],5)
            for status in ("late","partial","present"):
                self.assertEqual(progress(db,rows+[mark(status)],TODAY)["ghost"],0)
            for i in range(5):
                rows.append(dict(kind="attendance",data=dict(subject="ig",date=str(TODAY),start=f"{10+i}:00",status="present")))
            values = progress(db,rows,TODAY)
            self.assertEqual((values["balance"],values["return"],values["factory"]),(10,5,5))

    def test_leaderboard_totals_and_visibility(self):
        self.assertEqual(set(SCORING["badges"]), set(GOALS))
        with transaction(True) as db:
            self.assertEqual(leaderboard(db, TODAY)["players"], [])
            db.execute("INSERT INTO profiles VALUES(1,'Ник','личное',1)")
            db.executemany("INSERT INTO achievements VALUES(?,?,?,'private')", [
                (1, "iron", "2026-11-30"), (1, "first", "2026-12-01"),
                (1, "ghost", str(TODAY)), (1, "five", "2026-12-18"), (2, "done", str(TODAY))])
            board = leaderboard(db, TODAY)
            self.assertEqual(board["period"], "2026-12")
            self.assertEqual(board["players"][0], dict(username="a", nickname="Ник", avatar=None,
                             xp=275, count=3, legends=1, month=75))
            self.assertEqual(board["players"][1]["month"], 25)
            self.assertEqual(leaderboard(db, date(2027, 1, 1))["players"][0]["month"], 0)
            db.execute("UPDATE users SET blocked=1 WHERE id=2")
            self.assertEqual(leaderboard(db, TODAY)["players"], board["players"][:1])
            db.execute("UPDATE users SET must_change=1 WHERE id=1")
            self.assertEqual(leaderboard(db, TODAY)["players"], [])
