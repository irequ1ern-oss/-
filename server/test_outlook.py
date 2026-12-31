"""Private, read-only analytics and the same credit rules used in chat."""
from datetime import date
import unittest
from unittest.mock import patch

from . import calendar_view, test_assistant_actions as fixture
from .auth import current
from .db import transaction
from .engine import academic, group, PRESETS, simulate
from .main import app
from . import test_dialogue


class Outlook(unittest.TestCase):
    put = test_dialogue.Dialogue.put
    rows = test_dialogue.Dialogue.rows
    send = test_dialogue.Dialogue.send

    def setUp(self):
        fixture.InteractiveChat.setUp(self)
        with transaction() as db:
            self.account = dict(db.execute("SELECT * FROM users WHERE id=1").fetchone())
        for o in (patch.dict(app.dependency_overrides, {current: lambda: self.account}),
                  patch.object(calendar_view, 'school_now', return_value=fixture.CLOCK)):
            o.start()
            self.addCleanup(o.stop)

    def test_credit_and_semester(self):
        self.put("subject","bzh",subject="bzh",unit="minute",late_rule="miss")
        for t, end, status, minutes in [("10:50","11:35","partial",15),("11:55","12:40","late",None)]:
            self.put("attendance","2026-12-09."+t, date="2026-12-09",start=t,end=end,
                     status=status,subject="bzh",minutes_present=minutes)
        workspace=self.c.get("/api/workspace").json()
        rows = [r for r in workspace["records"] if r["kind"]=="attendance"]
        self.assertEqual(sorted(r["credit"] for r in rows), [[0,45],[15,45]])
        stat = next(s for s in workspace["stats"] if s["subject"]=="bzh")
        self.assertEqual(stat["percent"],16.7)
        self.assertEqual(self.send("Посещаемость по БЖ")["tools"][0]["card"]["rows"][0]["percent"],16.7)
        self.put("grade","old", date="2026-12-16",subject="bzh",grade=3,title="Контрольная")
        jan = fixture.CLOCK.replace(year=2027, month=1, day=12)
        with patch("server.workspace.school_now",return_value=jan),patch("server.assistant.school_now",return_value=jan):
            stats = self.c.get("/api/workspace").json()["stats"]
            self.assertEqual(next(s for s in stats if s["subject"]=="bzh")["grades"]["count"],0)
            self.assertEqual(self.send("Мои оценки")["tools"][0]["card"]["count"],0)

    def test_retake_is_archived_in_workspace_and_not_added_to_spring(self):
        self.put("task", "fall", subject="pfo", title="Осень", due="2026-12-15")
        self.put("grade", "result", subject="pfo", title="Осень", date="2026-12-16", grade=2, work="fall")
        jan = fixture.CLOCK.replace(year=2027, month=1, day=12)
        with patch("server.workspace.school_now", return_value=jan):
            self.put("grade", "result", 1, subject="pfo", title="Осень", date="2027-01-12", grade=4, work="fall")
            self.put("grade", "new", subject="pfo", title="Весна", date="2027-01-12", grade=5)
            data = self.c.get("/api/workspace").json()
            summary = next(s for s in data["stats"] if s["subject"] == "pfo")["grades"]
            self.assertEqual((summary["count"], summary["mean"]), (1, 5))
            previous = next(r for r in data["records"] if r["id"] == "result")
            self.assertEqual(previous["semester_date"], "2026-12-16")
            self.assertEqual(previous["data"]["date"], "2027-01-12")
            self.assertEqual(previous["data"]["grade"], 4)
            self.assertNotIn("semester_date", previous["data"])
            self.assertNotIn("semester_date", next(r for r in data["records"] if r["id"] == "new"))

    def test_personal_week(self):
        self.put("placement","default",days=["Ср"],shift="2")
        before=self.rows()
        resp=self.c.get("/api/study/outlook")
        self.assertEqual(resp.status_code,200)
        data = resp.json()
        self.assertEqual(data["username"],"one")
        self.assertEqual(len(data["days"]),42)
        days={d["date"]: d for d in data["days"]}
        self.assertEqual(days["2026-12-16"]["slots"][0]["start"],"10:50")
        self.assertEqual(days["2026-12-22"]["events"][0]["kind"],"exam")
        self.assertEqual(days["2026-12-30"]["state"],"break")
        self.assertFalse(days["2026-12-30"]["slots"])
        self.assertEqual(days["2027-01-13"]["state"],"practice")
        self.assertEqual(days["2027-01-14"]["state"],"pending")
        self.assertFalse(days["2027-01-14"]["slots"])
        self.assertEqual(self.rows(),before)
        self.account.update(id=2,username="two")
        self.assertEqual(self.c.get("/api/study/outlook").json()["days"][28]["state"],"pending")

    def test_simulation_keeps_marks_outside_selection(self):
        day = date(2026, 12, 16)
        slots = [dict(subject="pfo",start="09:00",end="09:45"),
                 dict(subject="pfo",start="09:55",end="10:40")]
        g = group([dict(kind="subject",id="pfo",data=dict(subject="pfo",unit="minute",goal_grade=4)),
                   dict(kind="attendance",id="a",data=dict(slots[0],date=str(day),
                        status="partial",minutes_present=15))])
        result = simulate(g,day,slots,["09:55"],PRESETS["Balance"])["impacts"][0]
        self.assertEqual((result["full"],result["after"]), (66.7,16.7))

    def test_exact_ratio_and_rounding(self):
        g=group([dict(kind="subject",id="math",data=dict(subject="math",unit="minute")),
                 dict(kind="attendance",id="a",data=dict(subject="math",start="09:00",end="09:16",
                      date="2026-12-16",status="partial",minutes_present=5))])
        self.assertEqual(academic(g,"math",date(2026,12,17),PRESETS['Balance'])["percent"],31.3)

    def test_honors_are_opt_in_and_private(self):
        counts=dict(fives=6,fours=3,lower=0,left=2,gia=1,gia_status="pending")
        self.put("honors","default",**counts)
        self.assertTrue(any(r["kind"]=="honors" for r in self.rows()))
        with self.assertRaisesRegex(Exception,"409"):
            self.put("honors","default",**counts)
        with self.assertRaisesRegex(Exception,"422"):
            self.put("honors","second",**counts)
        with self.assertRaisesRegex(Exception,"422"):
            self.put("honors","default",version=1,**(counts|dict(lower=-1)))
        self.account.update(id=2,username="two")
        self.assertFalse(any(r["kind"]=="honors" for r in self.c.get("/api/workspace").json()["records"]))
