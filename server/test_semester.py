import os
import json
import tempfile
import unittest
from datetime import datetime, date
from unittest.mock import patch
from fastapi import HTTPException
from .advice import facts
from .assistant import private_messages, Ask, tool
from .auto_attendance import close_days
from .calendar import MSK, lessons
from .calendar_view import calendar_period
from .db import migrate, transaction, records
from .engine import group, academic, PRESETS, simulate
from .workspace import Change, save_change, next_exam
from .rankings import board
from .semester import placement

@patch.dict(os.environ, NYX_PTK_GROUP="218", NYX_218_OWNER="owner-demo")
class SemesterTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, REQUIEM_DB=temp.name+"/sample.sqlite3")
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            for name in ("owner-demo", "Student"):
                db.execute("INSERT INTO users(username,password,owner,admin,attendance_from) VALUES(?,'x',1,1,'2026-12-23')", (name,))

    def test_only_confirmed_weekdays_resume_substitutions(self):
        from .calendar import TERM_WEEKS, SCHEDULE
        from .substitutions import sync
        from .test_substitutions import document
        day=date(2027,1,15)
        self.assertEqual(sync(document(day=day), day), "no updates")
        with patch.dict(TERM_WEEKS, {"2027-01-12":{"fri": SCHEDULE["week"]["fri"]}}):
            self.assertIn("changed=6",sync(document(day=day), day))
            with transaction() as db:
                self.assertEqual(len(lessons(db,day)),7)
                self.assertFalse(lessons(db,date(2027,1,14)))

    def test_home_exam_respects_horizon_group_and_replaced_days(self):
        with transaction(True) as db:
            self.assertIsNone(next_exam(db, date(2026, 12, 18)))
            self.assertEqual(next_exam(db, date(2026, 12, 19))["date"], "2026-12-22")
            self.assertEqual(next_exam(db, date(2026, 12, 22))["date"], "2026-12-24")
            db.execute("INSERT INTO public_calendar VALUES('2026-12-22',1,'[]','now')")
            self.assertIsNone(next_exam(db, date(2026, 12, 19)))
            with patch.dict(os.environ, NYX_PTK_GROUP=""):
                self.assertIsNone(next_exam(db, date(2026, 12, 22)))

    def test_grades_keep_original_semester_without_copying_retake(self):
        from .engine import term_grades, grade_summary
        from .semester import grade_day
        before = dict(subject="pfo", date="2026-12-24", grade=3)
        gap = dict(subject="pfo", date="2026-12-25", grade=5)
        fresh = dict(subject="pfo", date="2027-01-12", grade=5)
        retake = dict(subject="pfo", date="2027-01-12", grade=4,
                      previous=[dict(date="2026-12-23", grade=2), dict(date="2027-01-03", grade=3)])
        g = dict(grade=[before, gap, fresh, retake], subject=[])
        self.assertEqual(term_grades(g, date(2027, 1, 11)), [before])
        self.assertEqual(term_grades(g, date(2027, 1, 12)), [fresh])
        self.assertEqual(grade_summary(g, "pfo", date(2027, 1, 12))["mean"], 5)
        self.assertEqual(grade_day(retake), "2026-12-23")
        self.assertEqual(retake["date"], "2027-01-12")
        g["grade"] = [dict(retake, date="2027-01-04")]
        self.assertEqual(grade_summary(g, "pfo", date(2027, 1, 11))["mean"], 4)
        with patch.dict(os.environ, NYX_PTK_GROUP=""):
            self.assertEqual(grade_day(retake), "2027-01-12")
            self.assertEqual(term_grades(g, date(2027, 1, 12)), g["grade"])

    def test_calendar_boundaries(self):
        close_days(1, date(2027,1,18))
        with transaction() as db:
            self.assertEqual({r["data"]["date"] for r in records(db, 1)}, {"2026-12-23"})
            self.assertFalse(lessons(db, date(2026,12,25)))
            self.assertFalse(lessons(db, date(2027,1,11)))
            self.assertFalse(lessons(db, date(2027,1,13)))
            self.assertEqual(placement(db,1)["shift"], "2")
            self.assertEqual(placement(db,2)["shift"], "")
            self.assertIn("каникулы",facts(db,1,datetime(2026,12,26,tzinfo=MSK))[0])
            self.assertIn("уточняется",facts(db,1,datetime(2027,1,12,tzinfo=MSK))[0])

    def test_goal_shortcut_uses_only_valid_losses_under_personal_rules(self):
        base = dict(date="2026-12-23", subject="math", start="09:00", end="09:45")
        g = group([
            dict(kind="attendance", id=str(i), schedule_conflict=i == 3,
                 data=dict(base, start=f"09:0{i}", status=status, minutes_present=12))
            for i, status in enumerate(["partial", "late", "excused", "absent"])
        ])
        profile = dict(subject="math", unit="minute")
        g["subject"].append(profile)
        def loss():
            return academic(g, "math", date(2026, 12, 24), PRESETS["Balance"])["last_loss"]
        self.assertEqual(loss(), dict(date="2026-12-23", start="09:00", status="partial"))
        profile["late_rule"] = "miss"
        self.assertEqual(loss()["start"], "09:01")
        profile.update(unit="lesson", late_rule="omit")
        self.assertIsNone(loss())

    def test_stale_auto_marks_and_new_stats(self):
        close_days(1,date(2027,1,12))
        with transaction(True) as db:
            s = records(db,1)[0]["data"]["subject"]
            raw = json.dumps([dict(subjectId=s,start="10:00",end="10:45")])
            for day in ("2026-12-25","2027-01-12"):
                db.execute("INSERT INTO public_calendar VALUES(?,1,?,'now')",(day,raw))
                mark = dict(date=day,start="10:00",end="10:45",subject=s,teacher="",status="present" if "01-12" in day else "absent")
                db.execute("INSERT INTO entries(user_id,kind,id,version,body,updated,automatic) VALUES(1,'attendance',?,1,?,'now',?)",
                           (day+".10:00",json.dumps(mark),int(day=="2026-12-25")))
            rows = records(db,1)
            self.assertTrue(next(r for r in rows if r["id"]=="2026-12-25.10:00")["schedule_conflict"])
            g = group(rows)
            st = PRESETS["Balance"]
            self.assertEqual(academic(g,s,date(2027,1,13),st)["percent"],100)
            self.assertIsNone(academic(g,s,date(2027,1,13),st)["last_loss"])
            self.assertEqual(academic(g,s,date(2026,12,25),st)["percent"],0)
            day = date(2027,1,12)
            self.assertIsNone(simulate(g,day,lessons(db,day),["10:00"],st)["impacts"][0]["before"])
            self.assertFalse(board(db,1,"absences",90,day)["own"]["absent"])
            self.assertTrue(board(db,1,"absences",0,day)["own"]["absent"])

    def test_private_shifts(self):
        with transaction(True) as db:
            save_change(db,2,Change(kind="placement",id="default",version=0,data=dict(shift="1",days=["Ср"],start="08:10",end="12:30")))
            with self.assertRaises(HTTPException):
                save_change(db,1,Change(kind="placement",id="default",version=0,data=dict(shift="2",start="17:00",end="15:00")))
            users = db.execute("SELECT * FROM users ORDER BY id").fetchall()
            self.assertNotIn("08:10",str(tool(db,1,"get_schedule",{"day":"2027-01-13"})))
            self.assertIn("08:10",str(tool(db,2,"get_schedule",{"day":"2027-01-13"})))
        d=date(2027,1,13)
        self.assertEqual(calendar_period(d,d,users[0])["days"][0]["state"],"pending")
        self.assertEqual(calendar_period(d,d,users[1])["days"][0]["state"],"practice")
        close_days(2,date(2027,1,14))
        with transaction() as db:
            self.assertFalse([r for r in records(db,2) if r["kind"]=="attendance" and r["data"]["date"]>=str(d)])

    def test_personal_route_and_calendar_exceptions(self):
        from .semester import describe
        today = date(2026, 12, 27)
        with transaction(True) as db:
            plan = dict(shift="2", start="14:05", end="22:30", days=["Ср","Чт"],
                        to_site=90, from_site=115, route_note="Только моя пересадка",
                        until="2027-01-21")
            save_change(db, 2, Change(kind="placement", id="default", version=0, data=plan))
            db.execute("INSERT INTO public_calendar VALUES('2027-01-13',1,'[]','now')")
            info = describe(db, 2, today, [], schedule_from=today)
            self.assertEqual(info["upcoming"], ["2027-01-12","2027-01-14","2027-01-20","2027-01-21"])
            self.assertEqual(info["plan"]["to_site"], 90)
            self.assertNotIn("route_note", describe(db, 2, today, [])["plan"])
            self.assertNotIn("to_site", describe(db, 1, today, [], schedule_from=today)["plan"])
            self.assertNotIn(plan["route_note"], str(tool(db, 2, "get_schedule", {"day":"2027-01-14"})))
            self.assertFalse(describe(db, 2, today, [], schedule_from=date(2027,1,22))["upcoming"])

    def test_shift_excludes_published_weekdays_and_rejects_bad_durations(self):
        from .semester import upcoming
        from .calendar import TERM_WEEKS
        with transaction(True) as db:
            for value in (-1,721):
                with self.assertRaises(HTTPException):
                    save_change(db, 2, Change(kind="placement",id="default",version=0,data=dict(from_site=value)))
            with patch.dict(TERM_WEEKS, {"2027-01-12":{"wed":[]}}):
                self.assertEqual(upcoming(db, {"days":["Ср","Пт"],"since":"2027-01-20","until":"2027-01-25"},
                                          date(2027,1,14)), ["2027-01-22"])

    def test_practice_register_is_private_and_never_awards_attendance(self):
        day = date(2027, 1, 12)
        with transaction(True) as db, patch("server.workspace.school_now", return_value=datetime(2027,1,12,16,30,tzinfo=MSK)):
            save_change(db,2,Change(kind="placement",id="default",version=0,
                           data=dict(shift="1",days=["Ср"],start="08:10",end="12:30")))
            def mark(day, status="present", minutes=None, version=0, key=None):
                save_change(db,2,Change(kind="shift_log",id=key or str(day),version=version,
                            data=dict(date=str(day), status=status, commute_minutes=minutes)))
            from .substitutions import changed_week
            self.assertNotIn(str(day), changed_week(db,day))
            mark(day,minutes=140)
            self.assertFalse(records(db,1))
            log = [r for r in records(db,2) if r["kind"]=="shift_log"]
            self.assertEqual(log[0]["data"]["commute_minutes"],140)
            self.assertFalse(group(records(db,2))["attendance"])
            with self.assertRaises(HTTPException):
                mark(day,version=0)
            with self.assertRaises(HTTPException):
                mark(day,status="absent",minutes=56,version=1)
            for other in ("2027-01-13","2027-01-11","2026-12-16"):
                with self.assertRaises(HTTPException):
                    mark(other)
            with self.assertRaises(HTTPException):
                mark(day,key="other")
            mark(day,status="excused",version=1)
            save_change(db,2,Change(kind="shift_log",id=str(day),version=2,data=None))
            self.assertEqual(len(records(db,2)),1)

    def test_practice_register_respects_personal_days_and_start(self):
        with transaction(True) as db, patch("server.workspace.school_now", return_value=datetime(2027,1,20,7,tzinfo=MSK)):
            save_change(db,2,Change(kind="placement",id="default",version=0,
                           data=dict(shift="1",days=["Ср"],start="08:10",end="12:30")))
            for when in ["2027-01-20","2027-01-19"]:
                with self.assertRaises(HTTPException):
                    save_change(db,2,Change(kind="shift_log",id=when,version=0,data=dict(date=when,status="present")))
            save_change(db,2,Change(kind="shift_log",id="2027-01-13",version=0,
                        data=dict(date="2027-01-13",status="present")))

    def test_followups(self):
        with transaction(True) as db:
            for q in ["Начало","Ехать на завод?","Когда?","Уверена?","Точно?"]:
                db.execute("INSERT INTO chat(user_id,at,question,answer,tools) VALUES(1,'now',?,'ok','[]')",(q,))
        clock = datetime(2026,12,27,8,tzinfo=MSK)
        messages=private_messages(1,Ask(text="А во сколько?"),{},clock)
        self.assertIn("Начало",str(messages))
        self.assertIn("каникулы",str(messages))
        self.assertNotIn("Начало",str(private_messages(1,Ask(text="А во сколько?",include_history=False),{},clock)))
        self.assertNotIn("Начало",str(private_messages(2,Ask(text="Ехать?"),{},clock)))

    def test_advice_is_scoped_and_never_renders_model_text(self):
        import asyncio
        from .advice import advice, Request
        clock = datetime(2026,12,26,8,tzinfo=MSK)
        with transaction(True) as db:
            user = dict(db.execute("SELECT * FROM users WHERE id=1").fetchone())
            for i in range(2):
                save_change(db,1,Change(kind="task",id=str(i),version=0,data=dict(title=f"Задание {i}",due="2026-12-26")))
        form=Request(username=user["username"],day="2026-12-26")
        async def pretend(*args, **kwargs):
            yield dict(type="message",message={"content":"invented advice"})
        with patch("server.advice.school_now",return_value=clock), patch("server.advice.config",return_value=("openrouter","fake","",{})), patch("server.advice.provider_events",pretend):
            with self.assertRaises(HTTPException):
                asyncio.run(advice(Request(username="other",day=form.day),user))
            result = asyncio.run(advice(form,user))
            self.assertIn("каникулы",result["text"])
            self.assertNotIn("invented",result["text"])
            self.assertIn("Задание",result["text"])
        with transaction() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM chat").fetchone()[0],0)

    def test_model_selection_with_real_options(self):
        import asyncio
        from .advice import advice, Request
        clock = datetime(2026,12,26,8,tzinfo=MSK)
        with transaction(True) as db:
            user = dict(db.execute("SELECT * FROM users WHERE id=1").fetchone())
            for i in range(2):
                save_change(db,1,Change(kind="task",id=str(i),version=0,data=dict(title=f"Задание {i}",due="2026-12-26")))
        async def pick(*args, **kwargs):
            self.assertEqual(kwargs["account"][0], 1)
            yield dict(type="message",message={"content":"2"})
        with patch("server.advice.school_now",return_value=clock), patch("server.advice.config",return_value=("openrouter","fake","",{})), patch("server.advice.provider_events",pick):
            with transaction() as db:
                choices=facts(db,1,clock)
            result=asyncio.run(advice(Request(username=user["username"],day="2026-12-26"),user))
            self.assertEqual(result["text"],choices[1])
