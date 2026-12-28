import json
import os
from contextlib import asynccontextmanager
from unittest import TestCase
from unittest.mock import patch
import httpx
from .test_system import ORIGIN, SECRET
from .main import app
from .db import transaction
from .auth import hash_password
import tempfile
from fastapi.testclient import TestClient


def fixture_stream(rounds, requests=None):
    @asynccontextmanager
    async def stream(client, method, url, **kw):
        if requests is not None:
            requests.append(kw["json"]["messages"].copy())
        frames = rounds.pop(0)
        response = httpx.Response(
            200,
            request=httpx.Request(method, url),
            content="".join(
                "data: " + json.dumps(f, ensure_ascii=False) + "\n\n" for f in frames
            )
            + "data: [DONE]\n\n",
        )
        yield response

    return stream


def chunk(delta, reason=None):
    return {"choices": [{"index": 0, "delta": delta, "finish_reason": reason}]}


class StreamTest(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(
            os.environ,
            dict(
                REQUIEM_ORIGIN=ORIGIN,
                ALL_PROXY="",
                HTTPS_PROXY="",
                HTTP_PROXY="",
                all_proxy="",
                https_proxy="",
                http_proxy="",
                REQUIEM_DB=tmp.name + "/db",
                SHAY_PROVIDER="openai",
                SHAY_OPENAI_KEY="fixture",
                SHAY_OPENAI_MODELS="fixture",
            ),
        )
        env.start()
        self.addCleanup(env.stop)
        self.c = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
        self.c.__enter__()
        self.addCleanup(self.c.__exit__, None, None, None)
        with transaction(True) as db:
            db.execute("INSERT INTO users(username,password,owner,admin) VALUES(?,?,1,1)", ("tester",hash_password(SECRET)))
        self.assertEqual(
            self.c.post(
                "/api/login",
                json=dict(username="tester", password=SECRET),
            ).status_code,
            200,
        )

    @patch.dict(os.environ, NYX_PTK_GROUP="218", NYX_218_OWNER="tester")
    def test_multi_turn_schedule_sent_to_provider(self):
        from .test_private_context import MONDAY
        outgoing = []
        questions = ["Ехать сегодня?", "А завтра?", "А 12 января?", "Во сколько?", "А если пропущу?"]
        rounds = [[chunk({"content": "Проверка"}, "stop")] for _ in questions]
        with (patch("httpx.AsyncClient.stream", fixture_stream(rounds, outgoing)),
              patch("server.assistant.school_now", return_value=MONDAY),
              patch("server.assistant.now", return_value=MONDAY.isoformat())):
            for question in questions:
                result = self.c.post("/api/ai/ask", json={"text": question, "stream": True})
                self.assertEqual(json.loads(result.text.splitlines()[-1])["type"], "complete")
        briefs = [json.loads(next(m["content"] for m in messages
                                 if m["content"].startswith("Данные NYX")).split("\n", 1)[1])
                  for messages in outgoing]
        self.assertEqual([b["дата_вопроса"] for b in briefs],
                         ["2026-12-21", "2026-12-22"] + ["2027-01-12"] * 3)
        self.assertIn("если_пропустить_весь_день", briefs[0])
        self.assertEqual(briefs[1]["расписание"][0]["события"][0]["kind"], "exam")
        for brief in briefs[2:]:
            self.assertNotIn("если_пропустить_весь_день", brief)
            event = brief["расписание"][0]["события"][0]
            self.assertIn("Смена 2", event["when"])
            self.assertNotIn("start", event)

    def test_stream_tool_fragments_usage_and_stored_answer(self):
        usage = {"choices": [], "usage": {"total_tokens": 37}}
        rounds = [
            [
                chunk(
                    {
                        "tool_calls": [
                            {
                                "index": 0,
                                "id": "ref",
                                "function": {"name": "get_current", "arguments": "{"},
                            }
                        ]
                    }
                ),
                chunk(
                    {
                        "tool_calls": [
                            {
                                "index": 0,
                                "function": {"name": "_context", "arguments": "}"},
                            }
                        ]
                    },
                    "tool_calls",
                ),
                usage,
            ],
            [chunk({"content": "До "}), chunk({"content": "перемены."}, "stop"), usage],
        ]
        with patch("httpx.AsyncClient.stream", fixture_stream(rounds)):
            result = self.c.post(
                "/api/ai/ask",
                json={
                    "text": "Сколько осталось?",
                    "stream": True,
                    "include_history": False,
                },
            )
        self.assertEqual(result.status_code, 200)
        events = [json.loads(line) for line in result.text.splitlines()]
        self.assertEqual(
            [e["type"] for e in events], ["tool", "delta", "delta", "complete"]
        )
        self.assertEqual(events[0]["name"], "get_current_context")
        self.assertEqual(events[-1]["answer"], "До перемены.")
        self.assertEqual(
            self.c.get("/api/ai/history").json()[0]["answer"], "До перемены."
        )
        with transaction() as db:
            self.assertEqual(
                db.execute("SELECT tokens FROM ai_usage").fetchone()[0], 74
            )

    def test_alias_sent_as_preference_without_rewriting_chat(self):
        requests = []
        change = dict(kind="assistant_profile", id="default", version=0, data={"name": "Луна"})
        self.assertEqual(self.c.post("/api/changes", json={"changes": [change]}).status_code, 200)
        frames = [[chunk({"content": "Привет"}, "stop"), {"choices": [], "usage": {"total_tokens": 4}}]]
        with patch("httpx.AsyncClient.stream", fixture_stream(frames, requests)):
            self.c.post("/api/ai/ask", json={"text": "Вопрос", "stream": True})
        self.assertNotIn("Луна", requests[0][0]["content"])
        self.assertIn("Луна", requests[0][-2]["content"])
        self.assertEqual(requests[0][-2]["role"], "user")
        self.assertEqual(self.c.get("/api/ai/history").json()[0]["question"], "Вопрос")

    def test_interrupted_stream_keeps_history_clean(self):
        with patch(
            "httpx.AsyncClient.stream", fixture_stream([[chunk({"content": "Обрыв"})]])
        ):
            result = self.c.post("/api/ai/ask", json={"text": "ответ", "stream": True})
        self.assertEqual(json.loads(result.text.splitlines()[-1])["type"], "error")
        self.assertEqual(self.c.get("/api/ai/history").json(), [])

    def test_openrouter_chat_uses_server_credentials_and_lists_only_models(self):
        env = {
            "SHAY_PROVIDER": "openrouter",
            "SHAY_OPENROUTER_MODELS": " openrouter/free, openrouter/free ",
            "SHAY_OPENROUTER_KEY": "test-key-not-for-client",
            "SHAY_OPENAI_KEY": "",
            "SHAY_GEMINI_KEY": "",
        }
        frames = [[chunk({"content": "Готово"}, "stop"), {"choices": [], "usage": {"total_tokens": 23}}]]

        @asynccontextmanager
        async def verify(client, method, url, **kw):
            self.assertEqual(url, "https://openrouter.ai/api/v1/chat/completions")
            self.assertEqual(kw["headers"]["Authorization"], "Bearer " + env["SHAY_OPENROUTER_KEY"])
            self.assertEqual(kw["json"]["model"], "openrouter/free")
            self.assertIn("Дата и время в Москве", kw["json"]["messages"][0]["content"])
            self.assertTrue(kw["json"]["tools"])
            async with fixture_stream(frames)(client, method, url, **kw) as response:
                yield response

        with patch.dict(os.environ, env), patch("httpx.AsyncClient.stream", verify):
            workspace = self.c.get("/api/workspace")
            self.assertEqual(workspace.json()["ai_models"], [{"provider":"openrouter", "model":"openrouter/free"}])
            self.assertNotIn(env["SHAY_OPENROUTER_KEY"], workspace.text)
            result = self.c.post("/api/ai/ask", json={"text":"Тест", "stream": True})
            self.assertEqual(json.loads(result.text.splitlines()[-1])["answer"], "Готово")
            self.assertNotIn(env["SHAY_OPENROUTER_KEY"], result.text)

    def test_openrouter_refusal_does_not_spend_quota_or_expose_error_body(self):
        @asynccontextmanager
        async def reject(client, method, url, **kw):
            yield httpx.Response(402, request=httpx.Request(method, url), text="private diagnostic")

        with patch.dict(os.environ, SHAY_PROVIDER="openrouter", SHAY_OPENROUTER_KEY="fixture",
                        SHAY_OPENROUTER_MODELS="openrouter/free"), patch("httpx.AsyncClient.stream", reject):
            result = self.c.post("/api/ai/ask", json={"text":"Тест", "stream": True})
            self.assertIn("баланса", result.text)
            self.assertNotIn("private diagnostic", result.text)
            self.assertEqual(self.c.get("/api/ai/history").json(), [])
            with transaction() as db:
                self.assertEqual(db.execute("SELECT tokens FROM ai_usage").fetchone()[0], 0)

    def test_stream_switches_before_first_token_only(self):
        seen = []
        @asynccontextmanager
        async def stream(client, method, url, **kw):
            seen.append(kw["json"]["model"])
            if len(seen) == 1:
                yield httpx.Response(429, request=httpx.Request(method, url))
            elif len(seen) == 2:
                frames = [[chunk({"content": "Ответ"}, "stop"), {"usage":{"total_tokens":31}}]]
                async with fixture_stream(frames)(client, method, url, **kw) as response:
                    yield response
            else:
                async def broken():
                    yield b'data: {"choices":[{"delta":{"content":"start"}}]}\n\n'
                    raise httpx.ReadError("interrupted")
                yield httpx.Response(200, request=httpx.Request(method, url), content=broken())

        with patch.dict(os.environ, SHAY_PROVIDER="openrouter", SHAY_OPENROUTER_KEY="fixture",
                        SHAY_OPENROUTER_MODELS="paid,openrouter/free"), patch("httpx.AsyncClient.stream", stream):
            result = self.c.post("/api/ai/ask", json={"text":"Первый", "stream":True})
            self.assertEqual(json.loads(result.text.splitlines()[-1])["answer"], "Ответ")
            with transaction() as db:
                self.assertEqual(db.execute("SELECT tokens FROM ai_usage").fetchone()[0], 31)
            second = self.c.post("/api/ai/ask", json={"text":"Второй", "stream":True})
            self.assertIn("start", second.text)
            self.assertEqual(json.loads(second.text.splitlines()[-1])["type"], "error")
            self.assertEqual(seen, ["paid", "openrouter/free", "paid"])
            self.assertEqual(len(self.c.get("/api/ai/history").json()), 1)

    def test_primary_probe_expires_and_never_uses_history(self):
        import asyncio
        import time
        from .ai_probe import check_primary_route
        requests = []
        frames = [[chunk({"content": "5"}, "stop")]]
        async def fake_room(client, url, json, headers):
            self.assertNotIn("tools", json)
            self.assertIn("@nyx", json["messages"][-1]["content"])
            return httpx.Response(200, request=httpx.Request("POST", url),
                                  json={"choices":[{"message":{"content":"5"}}]})
        with patch.dict(os.environ, SHAY_PROVIDER="openrouter", SHAY_OPENROUTER_KEY="fixture",
                        SHAY_OPENROUTER_MODELS="paid,openrouter/free", SHAY_PROBE_UNTIL="1"), patch(
            "httpx.AsyncClient.stream", fixture_stream(frames, requests)
        ):
            with patch("httpx.AsyncClient.post") as post:
                asyncio.run(check_primary_route())
                post.assert_not_called()
            self.assertFalse(requests)
            os.environ["SHAY_PROBE_UNTIL"] = str(int(time.time()) + 120)
            with patch("httpx.AsyncClient.post", fake_room), self.assertLogs("uvicorn.error", level="INFO") as logs:
                asyncio.run(check_primary_route())
            self.assertTrue(any("primary model paid" in line for line in logs.output))
            self.assertEqual(sum("answer verified" in line for line in logs.output), 2)
            self.assertEqual(requests, [[
                dict(role="system", content="Тестовый профиль. Моя цель на сегодня — семь задач."),
                dict(role="user", content="Сегодня я уже выполнил две задачи."),
                dict(role="assistant", content="Учла."),
                dict(role="user", content="Сколько ещё до моей цели? Ответь только цифрой. Не используй инструменты."),
            ]])
            self.assertEqual(self.c.get("/api/ai/history").json(), [])

    def test_free_reasoning_only_then_text_charges_both_once(self):
        requests = []
        frames = [
            [chunk({"reasoning": "secret"}, "length"), {"usage":{"total_tokens":701}}],
            [chunk({"content":"Пять"}, "stop"), {"usage":{"total_tokens":32}}],
        ]
        with patch.dict(os.environ, SHAY_PROVIDER="openrouter", SHAY_OPENROUTER_KEY="fixture",
                        SHAY_OPENROUTER_MODELS="openrouter/free"), patch(
            "httpx.AsyncClient.stream", fixture_stream(frames, requests)
        ):
            result = self.c.post("/api/ai/ask", json={"text":"2+3?", "stream":True})
        self.assertEqual(len(requests), 2)
        self.assertNotIn("secret", result.text)
        self.assertEqual(json.loads(result.text.splitlines()[-1])["answer"], "Пять")
        self.assertEqual(len(self.c.get("/api/ai/history").json()), 1)
        with transaction() as db:
            self.assertEqual(db.execute("SELECT tokens FROM ai_usage").fetchone()[0], 733)

    def test_never_retry_refusal_or_visible_partial(self):
        for frame in [chunk({}, "content_filter"), chunk({"refusal":"private"}, "stop"),
                      chunk({"content":"partial"})]:
            requests = []
            with patch.dict(os.environ, SHAY_PROVIDER="openrouter", SHAY_OPENROUTER_KEY="fixture",
                            SHAY_OPENROUTER_MODELS="openrouter/free"), patch(
                "httpx.AsyncClient.stream", fixture_stream([[frame]], requests)
            ):
                result = self.c.post("/api/ai/ask", json={"text":"2+3?", "stream":True})
            self.assertEqual(len(requests), 1)
            self.assertEqual(json.loads(result.text.splitlines()[-1])["type"], "error")
        self.assertEqual(self.c.get("/api/ai/history").json(), [])
