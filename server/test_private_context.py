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
