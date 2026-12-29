"""End-to-end private chat checks against SQLite with the external provider forbidden."""
import json
import os
import unittest
from unittest.mock import patch

from . import test_assistant_actions as fixture
from .alerts import Options
from .assistant import Ask, private_messages
from .db import audit, records, transaction
from .workspace import Change, save_change

DAY = "2026-12-16"
REPORT = "Я сегодня пришёл ко второй паре, получил пятёрку по ПФО и сдал десятую практическую"


class Dialogue(unittest.TestCase):
    setUp = fixture.InteractiveChat.setUp
    decide = fixture.InteractiveChat.decide
    def history(self):
        return self.c.get("/api/ai/history?dialogue=true").json()

    def send(self, q, **kwargs):
        return fixture.InteractiveChat.send(self, q, dialogue=True, **kwargs)

    def call(self, q, **kwargs):
        return self.send(q, **kwargs)["tools"][0]

    def card(self, q, **kwargs):
        return self.call(q, **kwargs)["card"]

    def owner(self):
        env = patch.dict(os.environ, NYX_218_OWNER="Requiem")
        env.start()
        self.addCleanup(env.stop)
        with transaction(True) as db:
            db.execute("UPDATE users SET username='Requiem',admin=1,owner=1 WHERE id=1")
            db.execute("INSERT INTO notice_settings VALUES(1,1,?,0)", (Options(departures=True).model_dump_json(),))

    def put(self, kind, key, version=0, **data):
        with transaction(True) as db:
            save_change(db, 1, Change(kind=kind, id=key, version=version, data=data))

    def rows(self):
        with transaction() as db:
            return records(db, 1)

    def test_one_preview_transaction_replay_and_account(self):
        self.put("task", "t", title="ПР-10. Чертёж", subject="pfo", due=DAY)
        review = self.call(REPORT)
        self.assertEqual(len(review["marks"]), 1)  # 11:13, second half has not started yet
        self.assertEqual(review["marks"][0]["start"], "10:50")
        self.assertEqual(review["count"], 3)
        self.assertFalse(review["parts"][1]["new"])
        self.assertEqual(len(self.rows()), 1)
        self.user = {"id": 2, "username": "two"}
        self.decide(review, expected=409)
        self.user = {"id": 1, "username": "one"}
        self.decide(review)
        self.decide(review, expected=409)
        self.assertEqual(self.history()[0]["tools"][0]["status"], "applied")
        rows = {r["kind"]: r["data"] for r in self.rows()}
        self.assertEqual(rows["grade"]["grade"], 5)
        self.assertEqual(rows["task"]["stage"], "submitted")
        self.assertEqual(rows["attendance"]["status"], "present")
        self.assertEqual(self.card("Мои оценки по ПФО")["mean"], 5)
        self.assertFalse(self.send(REPORT)["tools"])

    def test_changed_task_and_decline_leave_no_partial_writes(self):
        self.put("task", "t", title="Практическая №10", subject="pfo", due=DAY)
        review = self.call(REPORT)
        self.put("task", "t", 1, title="Другое", subject="pfo", due=DAY)
        self.decide(review, expected=409)
        self.assertEqual([r["kind"] for r in self.rows()], ["task"])
        review = self.call(REPORT)
        self.assertTrue(review["parts"][1]["new"])
        self.decide(review, "decline")
        self.assertEqual([r["kind"] for r in self.rows()], ["task"])

    def test_duplicate_title_never_selects_random_task(self):
        for i in ("1", "2"):
            self.put("task", i, title="ПР 10", subject="pfo", due=DAY)
        self.assertIn("несколько", self.send(REPORT)["answer"])
        self.assertIn("наступил", self.send("Завтра получил 4 по истории")["answer"])
        self.assertFalse(self.send("Я был на четвёртой паре")["tools"])
        with transaction() as db:
            self.assertFalse(db.execute("SELECT id FROM proposals").fetchall())

    def test_real_followups_match_shown_order_even_after_reordering(self):
        self.put("task", "a", title="Первая", subject="mss", due="2026-12-15")
        self.put("task", "b", title="Вторая", subject="mss", due="2026-12-19")
        self.assertEqual(self.card("Что у меня осталось по ПФО?")["count"], 0)
        anchor = self.send("А по МСС?")
        self.assertEqual(anchor["tools"][0]["card"]["count"], 2)
        self.put("task", "x", title="Срочная", subject="mss", due="2026-11-29")
        self.assertEqual(self.card("А оценки?")["subject"], "mss")
        move = self.call("Вторую перенеси на пятницу", reply_to=anchor["id"])
        self.assertEqual(move["change"]["id"], "b")
        self.assertEqual(move["change"]["data"]["due"], "2026-12-18")
        fix = self.call("Нет, на четверг")
        self.assertEqual(fix["change"]["data"]["due"], "2026-12-17")
        self.assertEqual(self.history()[-2]["tools"][0]["status"], "replaced")
        self.decide(move, expected=409)
        self.decide(fix)
        self.assertIn("изменилась", self.send("Закрой вторую", reply_to=anchor["id"])["answer"])
        with transaction() as db:
            self.assertFalse(db.execute("SELECT 1 FROM ai_usage").fetchone())

    def test_structured_context_excludes_other_messages_and_deleted_tasks(self):
        self.put("task", "a", title="Чертёж", subject="pfo", due=DAY)
        anchor = self.send("Мои задачи")
        self.send("Мои оценки по истории")
        form = Ask(text="Расскажи подробнее", reply_to=anchor["id"], dialogue=True)
        msgs = str(private_messages(1, form, {}, fixture.CLOCK))
        self.assertIn("задачи_по_номерам", msgs)
        self.assertIn("Чертёж", msgs)
        self.assertNotIn("Мои оценки по истории", msgs)
        with transaction(True) as db:
            save_change(db, 1, Change(kind="task", id="a", version=1, data=None))
        self.assertNotIn("задачи_по_номерам", str(private_messages(1, form, {}, fixture.CLOCK)))

    def test_no_anchor_crosses_users_history_off_or_reset(self):
        msg = self.send("Мои задачи")
        payload = dict(interactive=True, dialogue=True, text="Задачи", reply_to=msg["id"])
        self.assertEqual(self.c.post("/api/ai/ask", json=dict(payload, include_history=False)).status_code, 422)
        self.user = {"id": 2, "username": "two"}
        self.assertEqual(self.c.post("/api/ai/ask", json=payload).status_code, 409)
        self.user = {"id": 1, "username": "one"}
        with transaction(True) as db:
            audit(db, 1, "ai.style_reset", {"through": msg["id"]})
        self.assertEqual(self.c.post("/api/ai/ask", json=payload).status_code, 409)
        self.assertFalse(self.send("Перенеси вторую на пятницу", include_history=False)["tools"])

    def test_train_comparison_and_personal_alarm(self):
        self.owner()
        self.assertFalse(self.card("А если уйду после третьей пары?")["skipped"])
        card = self.card("А после второй?")
        self.assertEqual(card["trip"]["number"], "6921")
        self.assertIsNone(card["home"])
        self.assertEqual(card["saved"], 131)
        self.assertEqual(card["impacts"][0]["after"], 0)
        alarm = self.call("Напомни выйти")
        self.assertEqual(alarm["leave"], "13:25")
        self.assertFalse(self.rows())
        self.decide(alarm)
        self.assertEqual(self.rows()[0]["kind"], "ride_alarm")
        self.assertEqual(self.card("А завтра?", reply_to=self.history()[1]["id"])["day"], "2026-12-17")
        self.user = {"id": 2, "username": "two"}
        other = self.card("А если уйду после второй пары?")
        self.assertFalse(other["rail"])
        self.assertIsNone(other["trip"])
        self.assertFalse(self.send("Когда ближайшая электричка домой?")["tools"])

    def test_holiday_exam_and_cancelled_trains(self):
        self.owner()
        self.assertEqual(self.card("А если уйду после второй пары 28 декабря?")["status"], "каникулы")
        self.assertEqual(self.card("А если уйду после второй пары 22 декабря?")["events"][0]["kind"], "exam")
        self.put("trip", "t", date=DAY, direction="out", number="6921", departure="14:25",
                 arrival="15:58", cancelled=True)
        self.assertEqual(self.card("А если сегодня уйду после второй?")["trip"]["number"], "6925")
        self.assertEqual(self.card("А после второй?")["saved"], 0)

    def test_course_variations_and_no_task_completion_on_question(self):
        self.assertEqual(self.card("Оценки по инжграфике")["subject"], "ig")
        self.assertEqual(self.card("А по исторри?")["subject"], "history")
        self.assertEqual(self.card("Задачи по МДК 06.01")["subject"], "mdk0601")
        with patch("server.assistant.provider_events", fake_text):
            self.assertFalse(self.send("А что если я сдал десятую практическую?")["tools"])
        self.assertFalse(self.rows())

    def test_duplicate_unconfirmed_messages_and_voice_punctuation(self):
        one = self.call("Я пришёл ко 2-й паре. Получил 5 по ПФО. Сдал 10-ю практическую.")
        another = self.call(REPORT)
        self.assertEqual(one["count"], 3)
        self.decide(one)
        self.decide(another, expected=409)
        self.assertEqual(len(self.rows()), 3)
        a = self.call("Поставили 4 по метрологии")
        b = self.call("Поставили четвёрку по МСС")
        self.decide(b)
        self.decide(a, expected=409)
        self.assertEqual(self.card("Оценки по МСС")["count"], 1)

    def test_stale_train_cannot_set_old_reminder(self):
        self.owner()
        self.put("travel", "default", last_mile=12, metro=28, walk=12, cushion=20, boarding=15)
        train = self.card("Во сколько буду дома, если уйду после 2-й пары?")
        self.assertEqual(train["home"], 970)
        review = self.call("Напомни о выходе")
        self.put("trip", "shift", date=DAY, direction="out", number="6921", departure="14:25",
                 arrival="15:58", delay=10)
        self.decide(review, expected=409)
        self.assertFalse(any(row["kind"] == "ride_alarm" for row in self.rows()))
        new = self.card("Когда ближайшая электричка домой?")
        self.assertEqual(new["trip"]["dep"], 875)

    def test_marks_already_entered_prevail_over_hypotheses(self):
        self.put("attendance", DAY+".09:00", date=DAY, subject="mdk0401", status="absent",
                 start="09:00", end="09:45")
        self.put("critical", "c", date=DAY, start="13:00", title="Защита")
        card = self.card("А если уйду после второй пары?")
        self.assertTrue(any("Защита" in msg for msg in card["alerts"]))
        self.assertEqual(len(self.rows()), 2)
        future = fixture.CLOCK.replace(hour=14)
        with patch("server.workspace.school_now", return_value=future):
            self.put("attendance", DAY+".13:00", date=DAY, subject="obp", status="present",
                     start="13:00", end="13:45")
        projected = self.card("А после второй?")
        self.assertEqual(projected["impacts"][0]["after"], 50)
        self.assertTrue(any("выставленные" in msg for msg in projected["alerts"]))

    def test_personal_profile_cannot_be_borrowed_by_admin_or_changed_name(self):
        self.owner()
        with transaction(True) as db:
            db.execute("UPDATE users SET username='different' WHERE id=1")
        self.assertFalse(self.card("А если уйду после второй пары?")["rail"])
        with transaction(True) as db:
            db.execute("UPDATE users SET username='Requiem',owner=0 WHERE id=1")
        self.assertFalse(self.card("А если уйду после второй пары?")["rail"])

    def test_legacy_and_attachment_never_create_blind_changes(self):
        with patch("server.assistant.provider_events", fake_text):
            self.assertFalse(self.send(REPORT, attachment="контекст")["tools"])
            self.assertFalse(fixture.InteractiveChat.send(self, REPORT)["tools"])
        with transaction() as db:
            self.assertFalse(db.execute("SELECT id FROM proposals").fetchall())

    def test_previous_clients_see_text_without_an_incomplete_confirmation(self):
        self.owner()
        self.call(REPORT)
        self.call("Мои оценки")
        self.call("А если уйду после второй пары?")
        legacy = self.c.get("/api/ai/history").json()
        self.assertTrue(all(not row["tools"] and "Обнови NYX" in row["answer"] for row in legacy))
        self.assertEqual(self.history()[0]["tools"][0]["count"], 3)
        self.assertEqual(self.history()[-1]["tools"][0]["card"]["kind"], "journey")

    def test_model_batch_stays_in_review(self):
        payloads = []
        async def two_calls(*args, **kwargs):
            payloads.append(args[3])
            if len(payloads) == 1:
                def tool(name, **values):
                    return dict(id=name, function=dict(name=name, arguments=json.dumps(values)))
                yield dict(type="message", message=dict(tool_calls=[
                    tool("record_grade", subject="истории", date=DAY, grade=4, title="Доклад"),
                    tool("create_task", title="Повторить", due=DAY)]))
            else:
                yield dict(type="message", message=dict(content="Проверь изменения."))
        with patch("server.assistant.provider_events", two_calls):
            result = self.send("Поставь мне за доклад четыре по истории и добавь задачу повторить")
        self.assertEqual(len(result["tools"]), 1)
        self.assertFalse(self.rows())
        self.decide(result["tools"][0])
        self.assertEqual({r["kind"] for r in self.rows()}, {"grade", "task"})


async def fake_text(*args, **kwargs):
    yield dict(type="message", message=dict(content="Уточни вопрос."))
