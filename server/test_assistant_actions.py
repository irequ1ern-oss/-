"""Exercise private chat against isolated SQLite. No external model or account needed."""
import json
import os
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

from fastapi.testclient import TestClient

from .assistant import Ask, private_messages, tool, tools_schema
from .assistant_shortcuts import mark_command
from .auth import ai_user
from .calendar import MSK
from .db import audit, records, transaction
from .main import app
from .test_system import ORIGIN
from .workspace import Change, save_change

CLOCK = datetime(2026, 12, 16, 11, 13, tzinfo=MSK)


class InteractiveChat(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        for override in [
            patch.dict(os.environ, REQUIEM_DB=temp.name + "/db", REQUIEM_ORIGIN=ORIGIN,
                       NYX_PTK_GROUP="218", SHAY_UNLIMITED="1", SHAY_PROVIDER="openai",
                       SHAY_OPENAI_MODELS="test-only", SHAY_OPENAI_KEY="test-only"),
            patch("server.assistant.school_now", return_value=CLOCK),
            patch("server.workspace.school_now", return_value=CLOCK),
            patch("server.assistant.now", return_value=CLOCK.isoformat()),
            patch("server.assistant.provider_events", side_effect=AssertionError("unexpected external call")),
            patch.dict(app.dependency_overrides, {ai_user: lambda: self.user}),
        ]:
            override.start()
            self.addCleanup(override.stop)
        self.user = {"id": 1, "username": "one"}
        self.c = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
        self.c.__enter__()
        self.addCleanup(self.c.__exit__, None, None, None)
        with transaction(True) as db:
            db.executemany("INSERT INTO users(username,password,owner,admin) VALUES(?,'x',0,0)",
                           [("one",), ("two",)])

    def send(self, text, **opts):
        r = self.c.post("/api/ai/ask", json={"text": text, "stream": True, "interactive": True, **opts})
        self.assertEqual(r.status_code, 200, r.text)
        result = json.loads(r.text.splitlines()[-1])
        self.assertEqual(result["type"], "complete", result)
        return result

    def decide(self, call, path="apply", expected=200):
        r = self.c.post("/api/ai/" + path, json={"id": call["proposal"]})
        self.assertEqual(r.status_code, expected, r.text)

    def history(self):
        return self.c.get("/api/ai/history").json()

    def test_schedule_cards_followup_reset_and_zero_usage(self):
        data = self.send("План на сегодня")
        self.assertEqual(data["tools"][0]["card"]["slots"][0]["start"], "10:50")
        self.assertEqual(self.send("А завтра?")["tools"][0]["card"]["day"], "2026-12-17")
        self.assertEqual(self.send("А 22 декабря?")["tools"][0]["card"]["events"][0]["kind"], "exam")
        self.assertIn("Каникулы", self.send("Что у меня 28 декабря?")["answer"])
        self.assertIn("практик", self.send("Что у меня 12 января?")["answer"].lower())
        self.assertIn("не опубликовано", self.send("Расписание на 13 января")["answer"])
        self.assertEqual(self.send("Расписание на 31 февраля")["tools"], [])
        with transaction(True) as db:
            self.assertFalse(db.execute("SELECT 1 FROM ai_usage").fetchone())
            audit(db, 1, "ai.style_reset", {"through": 7})
        self.assertEqual(len(self.history()), 7)
        self.assertNotIn("Каникулы", str(private_messages(1, Ask(text="А завтра?"), {}, CLOCK)))

    def test_two_lessons_review_then_commit_and_replay(self):
        call = self.send("Отметь, что я был сегодня на первой паре")["tools"][0]
        self.assertEqual([m["title"] for m in call["marks"]], ["МДК 04.01", "История"])
        with transaction() as db:
            self.assertFalse(records(db, 1))
        self.user = {"id": 2, "username": "two"}
        self.assertEqual(self.history(), [])
        self.decide(call, expected=409)
        self.decide(call, "decline", 409)
        self.user = {"id": 1, "username": "one"}
        self.decide(call)
        self.decide(call, expected=409)
        self.assertEqual(self.history()[0]["tools"][0]["status"], "applied")
        self.assertIn("applied", str(private_messages(1, Ask(text="Готово?"), {}, CLOCK)))
        with transaction() as db:
            self.assertEqual([r["data"]["status"] for r in records(db, 1)], ["present", "present"])
            self.assertEqual(records(db, 2), [])
        self.assertEqual(self.send("Отметь сегодня присутствие на первую пару")["tools"], [])

    def test_stale_second_mark_rolls_back_first(self):
        pair = self.send("Отметь сегодня пропуск на первую пару")["tools"][0]
        one = self.send("Отметь сегодня присутствие в 09:55")["tools"][0]
        self.decide(one)
        self.decide(pair, expected=409)
        with transaction() as db:
            self.assertEqual([(r["id"], r["data"]["status"]) for r in records(db, 1)],
                             [("2026-12-16.09:55", "present")])
        self.decide(pair, "decline")
        self.assertEqual(self.history()[0]["tools"][0]["status"], "declined")

    def test_cancelled_future_and_stale_calendar(self):
        for text in ["Отметь сегодня пропуск на вторую пару", "Отметь завтра присутствие в 09:00",
                     "Отметь 22 декабря присутствие в 10:00", "Отметь сегодня опоздание в 09:03"]:
            self.assertEqual(self.send(text)["tools"], [])
        call = self.send("Отметь сегодня присутствие на 1 урок")["tools"][0]
        with patch("server.assistant_actions.calendar_revision", return_value="changed"):
            self.decide(call, expected=409)
        with transaction() as db:
            self.assertFalse(records(db, 1))
        self.assertIsNone(mark_command("не был на первой паре", CLOCK.date()))
        self.assertIsNone(mark_command("вчера и сегодня был на первой паре", CLOCK.date()))

    def test_private_memory_filters_and_opt_out(self):
        call = self.send("Запомни, что моя цель — красный диплом")["tools"][0]
        self.decide(call)
        with transaction(True) as db:
            for uid, key, active in ((1, "disabled", False), (2, "other-account", True)):
                save_change(db, uid, Change(kind="memory", id=key, version=0,
                    data=dict(title=key, category="personal", text="Моя цель " + key, active=active, source="test")))
        ask = Ask(text="Распланируй учёбу", include_history=False)
        messages = private_messages(1, ask, {}, CLOCK)
        self.assertIn("красный диплом", str(messages))
        self.assertNotIn("красный диплом", str(messages[0]))
        self.assertNotIn("disabled", str(messages))
        self.assertNotIn("other-account", str(messages))
        ask.include_memory = False
        ask.include_history = True
        self.assertNotIn("красный диплом", str(private_messages(1, ask, {}, CLOCK)))
        self.assertFalse(any("memory" in s["function"]["name"] for s in tools_schema(False)))
        self.assertFalse(self.send("Запомни, что я учусь по вечерам", include_memory=False)["tools"])

    def test_tasks_scope_expiration_and_rejection(self):
        mismatch = self.c.post("/api/ai/ask", json={"text":"Мои задачи", "interactive":True,"username":"two"})
        self.assertEqual(mismatch.status_code, 409)
        call = self.send("Создай задачу на завтра — дописать МДК 06.01")["tools"][0]
        self.assertEqual(call["change"]["data"]["due"], "2026-12-17")
        self.assertEqual(call["change"]["data"]["title"], "дописать МДК 06.01")
        with transaction(True) as db:
            db.execute("UPDATE proposals SET expires=0")
        self.decide(call, expected=409)
        self.assertEqual(self.history()[0]["tools"][0]["status"], "expired")
        another = self.send("Создай задачу сдать чертёж завтра")["tools"][0]
        self.decide(another, "decline")
        self.decide(another, expected=409)
        self.assertEqual(self.send("Что сдавать первым?")["tools"][0]["card"]["count"], 0)

    def test_model_tool_returns_real_card_and_waits_for_confirmation(self):
        calls = []

        async def fake(*args, **kwargs):
            calls.append(args[3])
            if len(calls) == 1:
                yield {"type":"message","message":{"tool_calls":[dict(id="mark",function=dict(
                    name="mark_attendance", arguments=json.dumps(dict(day="2026-12-16",starts=["09:00"],status="late"))
                )),dict(id="schedule",function=dict(name="get_schedule",arguments='{"day":"2026-12-16"}'))]}}
            else:
                yield {"type":"message","message":{"content":"Проверь отметку."}}

        with patch("server.assistant.provider_events", fake):
            result = self.send("В журнале у первого урока сегодня поставь опоздание")
        self.assertEqual(len(calls), 2)
        self.assertEqual(result["tools"][1]["card"]["slots"][0]["title"], "МДК 04.01")
        with transaction() as db:
            self.assertFalse(records(db, 1))
        self.decide(result["tools"][0])
        with transaction() as db:
            self.assertEqual(records(db, 1)[0]["data"]["status"], "late")

    def test_invalid_times_and_wrong_account_task(self):
        with transaction(True) as db:
            with self.assertRaises(ValueError):
                tool(db,1,"mark_attendance",dict(day="2026-12-16",starts=["10:31"],status="present"))
            with self.assertRaises(ValueError):
                tool(db,2,"complete_task",dict(id="missing"))

    def test_declined_and_deleted_notes_do_not_return_as_history(self):
        for case in ("decline", "apply"):
            c = self.send("Запомни, что я готовлюсь только с маркером 514")["tools"][0]
            self.decide(c, case)
            if case == "apply":
                with transaction(True) as db:
                    save_change(db, 1, Change(kind="memory", id=c["change"]["id"], version=1, data=None))
            self.assertNotIn("маркером", str(private_messages(1, Ask(text="Какие мои привычки?"), {}, CLOCK)))

    def test_disabled_memory_blocks_unadvertised_tool_too(self):
        sent = []

        async def fake(*args, **kwargs):
            sent.append(args[3])
            if len(sent) == 1:
                yield {"type":"message","message":{"tool_calls":[dict(id="read",function=dict(
                    name="search_memory", arguments='{"query":"курс"}'))]}}
            else:
                yield {"type":"message","message":{"content":"Память отключена."}}

        with patch("server.assistant.provider_events", fake):
            self.send("Вспомни мои цели", include_memory=False)
        self.assertIn("Память отключена", sent[-1]["messages"][-1]["content"])
        self.assertFalse(any("memory" in item["function"]["name"] for item in sent[0]["tools"]))

    def test_anchored_date_cannot_cross_opt_out_or_style_reset(self):
        self.send("Что у меня завтра?")

        async def fake(*args, **kwargs):
            yield {"type":"message","message":{"content":"Нужна тема."}}

        with patch("server.assistant.provider_events", fake):
            self.assertEqual(self.send("А послезавтра?", include_history=False)["answer"], "Нужна тема.")
            self.send("Что у меня завтра?")
            with transaction(True) as db:
                audit(db, 1, "ai.style_reset", {"through": 3})
            self.assertEqual(self.send("А сегодня?")["answer"], "Нужна тема.")

    def test_task_card_and_risk_card_use_current_data(self):
        self.decide(self.send("Добавь задачу подготовить отчёт сегодня")["tools"][0])
        self.assertEqual(self.send("План на сегодня")["tools"][1]["card"]["rows"][0]["title"], "подготовить отчёт")
        self.decide(self.send("Отметь сегодня пропуск в 09:00")["tools"][0])
        self.assertEqual(self.send("Риски по посещаемости")["tools"][0]["card"]["rows"][0]["percent"], 0)
        self.assertIn("МДК 04.01", self.send("Где больше пропусков?")["answer"])
        self.user = {"id": 2, "username": "two"}
        self.assertFalse(self.send("Риски по посещаемости")["tools"])
        self.assertEqual(self.send("Мои задачи")["tools"][0]["card"]["count"], 0)
