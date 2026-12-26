import json
import os
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

from .assistant import Ask, private_messages
from .calendar import MSK
from .db import audit, migrate, transaction
from .private_context import study_brief
from .substitutions import apply_notices

MONDAY = datetime(2026, 12, 21, 5, 52, tzinfo=MSK)


class PrivateContextTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        notices = {"2026-12-21": {"rows": [["3-5", "Физическая культура", "С/З"],
                                           ["6-8", "нет", ""]], "reminder": "Остаться после занятий"}}
        env = patch.dict(os.environ, REQUIEM_DB=temp.name + "/db", NYX_PTK_GROUP="218",
                         NYX_PTK_BULLETINS=json.dumps(notices))
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            for uid in (1, 2):
                db.execute("INSERT INTO users(username,password,owner,admin) VALUES(?, 'x',0,0)", (str(uid),))
                db.execute("INSERT INTO entries(user_id,kind,id,version,body,updated) VALUES(?,'task','t',1,?,'now')",
                           (uid, json.dumps(dict(title=f"task-{uid}", category="debt", due="2026-12-21",done=False))))
        apply_notices(MONDAY.date())

    def test_decision_is_grounded_before_tool_call(self):
        for question in ("Как думаешь, стоит ехать сегодня?", "Ехать мне на пары сегодня или нет?"):
            messages = private_messages(1, Ask(text=question), {"prompt":"Личная настройка"}, MONDAY)
            self.assertEqual(messages[-1]["content"], question)
            self.assertIn("2026-12-21 05:52, понедельник", messages[0]["content"])
            self.assertNotIn("Личная настройка", messages[0]["content"])
            self.assertIn("task-1", str(messages))
            self.assertNotIn("task-2", str(messages))
            day, tomorrow = json.loads(messages[-2]["content"].split("\n", 1)[1])["расписание"]
            self.assertEqual([s[4] for s in day["уроки"]], ["mss", "mss", "pe", "pe", "pe"])
            self.assertEqual(day["уроки"][-1][1], "13:45")
            self.assertEqual(day["отменены_номера"], [6, 7, 8])
            self.assertEqual(day["замены_номера"], [3, 4, 5])
            self.assertEqual(day["напоминание"], "Остаться после занятий")
            self.assertEqual(tomorrow["уроки"], [])
            self.assertEqual(tomorrow["события"][0]["kind"], "exam")

    def test_followup_history_and_reset_are_scoped(self):
        with transaction(True) as db:
            for uid in (1, 2):
                db.execute("INSERT INTO chat(user_id,at,question,answer,tools) VALUES(?,'now','Ехать на пары?',"
                           "'old reply','[]')", (uid,))
            audit(db, 1, "ai.style_reset", {"through": 2})
            db.execute("INSERT INTO chat(user_id,at,question,answer,tools) VALUES(1,'now','Привет','new reply','[]')")
        form = Ask(text="А завтра?")
        a = str(private_messages(1, form, {}, MONDAY))
        self.assertNotIn("old reply", a)
        self.assertIn("new reply", a)
        self.assertNotIn("task-1", a)
        b = str(private_messages(2, form, {}, MONDAY))
        self.assertIn("old reply", b)
        self.assertIn("расписание", b)
        self.assertNotIn("task-2", b)
        form.include_history = False
        self.assertNotIn("расписание", str(private_messages(2, form, {}, MONDAY)))
        with transaction() as db:
            self.assertIsNone(study_brief(db, 1, MONDAY, "Привет!"))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM chat").fetchone()[0], 3)

    def brief(self, question, clock=MONDAY, history=True):
        messages = private_messages(1, Ask(text=question, include_history=history), {}, clock)
        return next((json.loads(m["content"].split("\n", 1)[1]) for m in messages
                     if m["content"].startswith("Данные NYX")), None)

    def send(self, *questions, at="2026-12-21T02:51:00+00:00"):
        with transaction(True) as db:
            db.executemany("INSERT INTO chat(user_id,at,question,answer,tools) VALUES(1,?,?,'12 февраля','[]')",
                           [(at, q) for q in questions])

    def test_explicit_date_not_today_and_no_old_stats(self):
        for day in ("12 января", "12.01", "12.01.27", "2027-01-12"):
            brief = self.brief(f"А {day} можно пропустить?")
            self.assertEqual(brief["дата_вопроса"], "2027-01-12")
            self.assertEqual(brief["расписание"][0]["статус"], "практика")
            self.assertNotIn("если_пропустить_весь_день", brief)
            self.assertNotIn("Остаться после занятий", str(brief))
        self.assertIn("уточнение", self.brief("Пропустить пары 31 февраля?"))

    def test_exam_and_elliptical_followups(self):
        self.send("Ехать на пары?", "А завтра?", "Точно?", "Уверена?", "Во сколько?")
        for question in ("А если пропущу?", "А если не приду?", "Где?"):
            brief = self.brief(question)
            self.assertEqual(brief["дата_вопроса"], "2026-12-22")
            self.assertEqual(brief["расписание"][0]["события"][0]["kind"], "exam")
            self.assertNotIn("если_пропустить_весь_день", brief)
        self.assertEqual(self.brief("А сегодня?")["дата_вопроса"], "2026-12-21")
        self.assertIsNone(self.brief("А завтра?", history=False))
        self.send("Посоветуй фильм")
        self.assertIsNone(self.brief("А завтра?"))

    def test_day_specific_scenario(self):
        self.send("Расписание на послезавтра?")
        brief = self.brief("А если пропущу?")
        scenario = brief["если_пропустить_весь_день"]
        self.assertEqual(scenario["дата"], "2026-12-23")
        self.assertEqual({i["subject"] for i in scenario["impacts"]},
                         {s[4] for s in brief["расписание"][0]["уроки"]})
        self.assertNotIn("если_пропустить_весь_день", self.brief("Сегодня и завтра можно забить?"))
        self.assertNotIn("если_пропустить_весь_день", self.brief("Пропустить сегодня?", MONDAY.replace(hour=17)))

    def test_translation_at_midnight(self):
        self.send("Едем завтра на пары?", at="2026-12-21T20:55:00+00:00")
        after = MONDAY.replace(day=22, hour=0)
        self.assertEqual(self.brief("А во сколько?", after)["дата_вопроса"], "2026-12-22")
        self.send("Едем завтра на пары?", at="2026-12-21T21:01:00+00:00")
        self.assertEqual(self.brief("А во сколько?", after)["дата_вопроса"], "2026-12-23")
        self.assertIsNone(self.brief("А во сколько?", after.replace(day=25)))

    def test_short_questions_and_weekdays(self):
        self.assertEqual(self.brief("Во сколько заканчиваем?")["расписание"][0]["уроки"][-1][1], "13:45")
        self.assertEqual(self.brief("Пары в среду?")["дата_вопроса"], "2026-12-23")
        self.assertEqual(self.brief("Практика в пятницу?")["расписание"][0]["статус"], "каникулы")
        self.assertEqual(self.brief("Чё послезавтра?")["дата_вопроса"], "2026-12-23")

    def test_numeric_subject_and_unrelated_date(self):
        for subject in ("МДК 06.01", "МДК 04.02", "ОП.05"):
            self.assertEqual(self.brief(f"Сегодня есть пары по {subject}?")["дата_вопроса"], "2026-12-21")
        self.send("Мой день рождения 12 января")
        self.assertEqual(self.brief("А если пропущу пары?")["дата_вопроса"], "2026-12-21")
