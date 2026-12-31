import json
import os
import tempfile
import unittest
from datetime import date, datetime
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from .auth import hash_password
from .db import migrate, transaction, records
from .engine import budget, group, train_after, PRESETS, simulate, academic
from .main import app
from .oracle import evaluate, process
from .models import Rule, Subject
from .assistant import tool

DAY = "2026-11-26"
ORIGIN = "https://testserver"
SECRET = "isolated-test-fixture"


def trip(n, dep, arr, **kwargs):
    return (
        dict(
            date=DAY,
            number=n,
            departure=dep,
            arrival=arr,
            direction="out",
            overnight=False,
            cancelled=False,
            delay=0,
            **kwargs
        )
        if not kwargs
        else dict(
            dict(
                date=DAY,
                number=n,
                departure=dep,
                arrival=arr,
                direction="out",
                overnight=False,
                cancelled=False,
                delay=0,
            ),
            **kwargs
        )
    )


class EngineTests(unittest.TestCase):
    def test_compare_missing_a_short_lesson_and_attending_all(self):
        g = group([])
        g["subject"] = [Subject(subject="ig", unit="minute", target=70).model_dump()]
        ls = [dict(subject="ig", start="09:00", end="09:45"),
              dict(subject="ig", start="10:00", end="10:15")]
        impact = simulate(g, date.fromisoformat(DAY), ls, ["10:00"], PRESETS["Balance"])["impacts"][0]
        self.assertEqual((impact["full"], impact["after"], impact["target"]), (100, 75, 70))
        self.assertTrue(impact["meets"])

    def test_budget_bounds(self):
        self.assertIsNone(budget(0, 0, None, 80, 1)["percent"])
        self.assertIsNone(budget(0, 0, 0, 80, 1)["attainable"])
        self.assertEqual(
            budget(8, 10, 10, 80, 1),
            dict(percent=80.0, required=8, reserve=1, attainable=True),
        )
        self.assertTrue(budget(8, 10, 0, 80, 1)["attainable"])
        self.assertFalse(budget(5, 10, 2, 80, 0)["attainable"])
        self.assertEqual(budget(60, 75, 45, 80, 10)["reserve"], 0)
        self.assertEqual(budget(0, 0, 7, 0, 2)["reserve"], 5)

    def test_subject_rules_apply_to_current_and_recent_budget(self):
        g = group([])
        g["subject"].append(dict(subject="math", unit="minute", remaining=45))
        for day, status in [(1,"present"),(2,"partial"),(3,"excused"),(4,"late"),(5,"absent")]:
            g["attendance"].append(dict(
                date=f"2026-11-{day:02}", subject="math", start="09:00", end="09:45",
                status=status, minutes_present=17 if status=="partial" else None,
            ))
        def snapshot():
            return academic(g, "math", date(2026,11,20), PRESETS["Balance"])
        initial = snapshot()
        self.assertEqual((initial["attended"],initial["total"]),(107,180))
        profile = g["subject"][0]
        profile.update(late_rule="miss", excused_rule="credit", partial_rule="omit")
        customized = snapshot()
        self.assertEqual((customized["attended"],customized["total"]),(90,180))
        self.assertEqual(customized["recent"],50)
        self.assertEqual(customized["streak"],1)
        profile.update(unit="lesson", partial_rule="recorded", late_rule="omit")
        self.assertEqual((snapshot()["attended"],snapshot()["total"]),(3,4))
        self.assertEqual(g["attendance"][1]["minutes_present"],17)

    def test_boarding_boundaries_and_midnight(self):
        g = group([])
        g["trip"] = [
            trip("A", "16:40", "18:09"),
            trip("B", "18:10", "19:41"),
            trip("N", "23:48", "01:12", overnight=True),
        ]
        self.assertFalse(train_after(g, DAY, 940)["tight"])
        self.assertTrue(train_after(g, DAY, 945)["tight"])
        self.assertEqual(train_after(g, DAY, 946)["number"], "B")
        self.assertEqual(train_after(g, DAY, 1350)["arr"], 1512)
        self.assertIsNone(train_after(g, "2026-11-27", 0))
        self.assertIsNone(train_after(g, DAY, 1400))
        g["trip"][0]["cancelled"] = True
        self.assertEqual(train_after(g, DAY, 900)["number"], "B")

    def test_net_time_and_unknowns(self):
        g = group([])
        dd = date.fromisoformat(DAY)
        ls = [
            dict(subject="ig", start="14:50", end="15:35"),
            dict(subject="pe", start="15:45", end="16:30"),
        ]
        unknown = simulate(g, dd, ls, ["15:45"], PRESETS["Balance"])
        self.assertIsNone(unknown["net"])
        self.assertTrue(unknown["unknown"])
        self.assertTrue(unknown["blocked"])
        g["trip"] = [trip("A", "16:40", "18:09"), trip("B", "18:10", "19:41")]
        s = simulate(g, dd, ls, ["15:45"], PRESETS["Balance"])
        self.assertEqual((s["away_saved"], s["makeup"], s["net"]), (92, 30, 62))
        g["trip"] = g["trip"][1:]
        self.assertEqual(
            simulate(g, dd, ls, ["15:45"], PRESETS["Balance"])["away_saved"], 0
        )

    def test_door_to_door_times_and_switch_back(self):
        g = group([])
        day = date.fromisoformat(DAY)
        lessons = [dict(subject="ig", start="09:00", end="09:45"),
                   dict(subject="pe", start="10:00", end="10:45")]
        g["trip"] = [trip("B", "18:10", "19:41")]
        g["commute"] = [dict(mode="duration", inbound_minutes=24, outbound_minutes=33)]
        early = simulate(g, day, lessons, ["10:00"], PRESETS["Balance"])
        self.assertEqual((early["leave_home"], early["home_at"], early["away_saved"]), (516, 618, 60))
        self.assertIsNone(early["train"])
        home = simulate(g, day, lessons, ["09:00", "10:00"], PRESETS["Balance"])
        self.assertEqual(home["away_saved"], 162)
        g["commute"][0]["mode"] = "scheduled"
        self.assertEqual(train_after(g, DAY, 600)["number"], "B")

    def test_excused_and_minutes(self):
        g = group([])
        g["subject"] = [dict(subject="ig", unit="minute")]
        for mark, a, b in [
            ("present", "09:00", "09:45"),
            ("absent", "10:00", "10:30"),
            ("excused", "12:00", "12:45"),
        ]:
            g["attendance"].append(
                dict(subject="ig", date=DAY, start=a, end=b, status=mark)
            )
        stat = academic(g, "ig", date(2026, 11, 27), PRESETS["Balance"])
        self.assertEqual(
            (stat["attended"], stat["total"], stat["percent"]), (45, 75, 60)
        )


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pwd = hash_password(SECRET)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.env = patch.dict(
            os.environ,
            {
                "REQUIEM_ORIGIN": ORIGIN,
                "REQUIEM_DB": self.temp.name + "/app.db",
                "ALL_PROXY": "",
                "all_proxy": "",
                "HTTP_PROXY": "",
                "http_proxy": "",
                "HTTPS_PROXY": "",
                "https_proxy": "",
            },
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        with transaction(True) as db:
            for name, o, a in [("one", 1, 1), ("two", 1, 0), ("staff", 0, 1)]:
                db.execute(
                    "INSERT INTO users(username,password,owner,admin) VALUES(?,?,?,?)",
                    (name, self.pwd, o, a),
                )

            db.execute("UPDATE users SET ai_allowed=0 WHERE username='staff'")

    def login(self, name="one"):
        r = self.client.post("/api/login", json=dict(username=name, password=SECRET))
        self.assertEqual(r.status_code, 200, r.text)
        return r

    def put(self, kind, key, data, version=0):
        return self.client.post(
            "/api/changes",
            json={"changes": [dict(kind=kind, id=key, version=version, data=data)]},
        )

    def test_ai_usage_is_private_and_bounded(self):
        path = "/api/ai/usage"
        self.assertEqual(self.client.get(path).status_code, 401)
        self.login("staff")
        self.assertEqual(self.client.get(path).status_code, 403)
        self.login()
        with transaction(True) as db:
            db.executemany("INSERT INTO ai_usage VALUES(?,?,?)",
                           [(1, "2026-07", 99), (1, "2026-08", 12),
                            (1, "2027-01", 38), (2, "2027-01", 112)])
        with patch("server.assistant.school_now", return_value=datetime(2027, 1, 1)), patch.dict(
            os.environ, SHAY_UNLIMITED="1"
        ):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json(), {
                "month": "2027-01", "tokens": 38, "token_limit": None,
                "history": [{"month": month, "tokens": tokens} for month, tokens in [
                    ("2026-08", 12), ("2026-09", 0), ("2026-10", 0),
                    ("2026-11", 0), ("2026-12", 0), ("2027-01", 38),
                ]],
            })
            self.login("two")
            self.assertEqual(self.client.get(path).json()["tokens"], 112)

    def test_private_history_uses_user_index(self):
        with transaction() as db:
            plan = db.execute(
                "EXPLAIN QUERY PLAN SELECT id,at,question,answer,tools"
                " FROM chat WHERE user_id=? ORDER BY id DESC LIMIT 60", (1,)
            ).fetchall()
        self.assertIn("USING INDEX idx_chat_user_id", plan[0]["detail"])

    def test_corrected_assessment_is_one_grade_with_private_history(self):
        from .engine import grade_summary
        self.login()
        task = dict(title="ПР 5", subject="ig", due=DAY, stage="defense", note="Защитить")
        grade = dict(subject="ig", date=DAY, title="ПР 5", grade=2, work="a")
        self.assertEqual(self.put("task", "a", task).status_code, 200)
        self.assertEqual(self.put("grade", "first", grade).status_code, 200)
        self.assertEqual(self.put("grade", "dup", grade).status_code, 409)
        self.assertEqual(self.put("grade", "orphan", dict(grade, work="absent")).status_code, 422)
        self.assertEqual(self.put("grade", "bad", dict(grade, subject="pe")).status_code, 422)
        self.assertEqual(self.put("task", "a", dict(task, subject="pe"), 1).status_code, 422)
        # Legacy edits cannot drop the association, manufacture history or lose work notes.
        correction = dict(subject="ig", date="2026-11-27", title="ПР 5", grade=4)
        self.assertEqual(self.put("grade", "first", correction, 1).status_code, 200)
        self.assertEqual(self.put("grade", "first", dict(correction, previous=[]), 2).status_code, 200)
        self.assertEqual(self.put("task","a",dict(title="ПР 5",subject="ig",due=DAY,done=True),1).status_code,200)
        with transaction() as db:
            rows = records(db, 1)
        mark, = [r["data"] for r in rows if r["kind"] == "grade"]
        self.assertEqual(mark["work"], "a")
        self.assertEqual(mark["previous"], [dict(date=DAY, grade=2)])
        self.assertEqual(next(r for r in rows if r["kind"] == "task")["data"]["note"],"Защитить")
        totals = grade_summary(group(rows), "ig", date(2026, 11, 28))
        self.assertEqual((totals["mean"], totals["count"]), (4, 1))
        self.login("two")
        self.assertEqual(self.put("grade", "first", grade).status_code, 422)

    def test_linked_work_restore_and_detach(self):
        self.login()
        data = dict(subject="ig", title="ЛР 1", work="task", grade=5, date=DAY,
                    previous=[dict(date=DAY, grade=3)])
        rows = [dict(kind="grade", id="gr", data=data),
                dict(kind="task", id="task", data=dict(subject="ig", title="ЛР 1", due=DAY))]
        response = self.client.post("/api/restore", json=dict(format=1, records=rows))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.put("task", "task", None, 1).status_code, 200)
        with transaction() as db:
            grade, = [r for r in records(db, 1) if r["kind"] == "grade"]
        self.assertFalse(grade["data"].get("work"))
        self.assertEqual(grade["data"]["previous"], data["previous"])
        self.assertEqual(grade["version"], 2)

    def test_stale_correction_rolls_back_completion(self):
        self.login()
        task = dict(subject="ig", title="ПР", due=DAY, stage="defense")
        grade = dict(subject="ig", title="ПР", work="a", grade=2, date=DAY)
        self.put("task","a",task)
        self.put("grade","g",grade)
        result = self.client.post("/api/changes", json=dict(changes=[
            dict(kind="task", id="a", version=1, data=dict(task, done=True)),
            dict(kind="grade", id="g", version=0, data=dict(grade, grade=4))]))
        self.assertEqual(result.status_code, 409)
        with transaction() as db:
            rows = records(db, 1)
        self.assertEqual(next(r["data"]["stage"] for r in rows if r["kind"]=="task"), "defense")
        self.assertEqual(next(r["data"]["grade"] for r in rows if r["kind"]=="grade"), 2)

    def test_work_stages_legacy_repeat_and_reopen(self):
        self.login()
        def work():
            desk=self.client.get("/api/workspace?day="+DAY).json()
            return {r["id"]:r["data"] for r in desk["records"] if r["kind"]=="task"}
        t=dict(title="Схема",subject="ig",due=DAY,lesson=DAY+".09:00",repeat_days=7)
        self.assertEqual(self.put("task","a",{**t,"done":True}).status_code,200)
        self.assertEqual(work()["a"]["stage"],"submitted")
        self.assertEqual(self.put("task","b",{**t,"stage":"ready"}).status_code,200)
        self.assertFalse(work()["b"]["done"])
        self.assertEqual(self.put("task","b",{**t,"stage":"submitted"},1).status_code,200)
        rows=work()
        self.assertTrue(rows["b"]["done"])
        [child]=[v for k,v in rows.items() if k.startswith("repeat-")]
        self.assertEqual((child["lesson"],child["done"],child["stage"]),("",False,"todo"))
        self.assertEqual(self.put("task","b",{**t,"stage":"revise","done":False},2).status_code,200)
        self.assertEqual(work()["b"]["stage"],"revise")
        self.assertEqual(self.put("task","b",{**t,"done":True},3).status_code,200)
        self.assertEqual(len(work()),3)
        self.assertEqual(self.put("task","bad",{**t,"lesson":"2026-13-41.10:40"}).status_code,422)

    def test_impact_replaces_current_mark_without_double_count(self):
        self.login()
        day="2020-11-27"
        path="/api/workspace?day="+day
        def slot():
            return self.client.get(path).json()["lessons"][0]
        with patch("server.workspace.school_now",return_value=datetime(2020,11,27,17,0)):
            lesson=slot()
            data={k:lesson[k] for k in ("date","start","end","subject")}
            def impact():
                return self.client.get(path).json()["lesson_info"][lesson["start"]]["impact"]
            before=impact()
            self.assertEqual(before,dict(visit=100,miss=0))
            for i,mark in enumerate(("present","absent","excused")):
                self.assertEqual(self.put("attendance",day+"."+lesson["start"],dict(data,status=mark),i).status_code,200)
                self.assertEqual(impact(),before)


    def test_attendance_history_is_private_day_scoped_and_atomic(self):
        day = "2020-11-27"
        path = "/api/attendance/history?day=" + day
        self.assertEqual(self.client.get(path).status_code, 401)
        self.login()
        desk = self.client.get("/api/workspace?day=" + day).json()
        def batch(version, status):
            return [dict(kind="attendance", version=version, id=day+"."+slot["start"],
                         data={k:slot[k] for k in ("date","start","end","subject")} | {"status":status})
                    for slot in desk["lessons"][:2]]
        first = batch(0, "present")
        self.assertEqual(len(first), 2)
        def post(items, rev=desk["calendar_revision"]):
            return self.client.post("/api/changes",json=dict(changes=items, calendar_revision=rev))
        self.assertEqual(post(first, "old").status_code, 409)
        self.assertEqual(post(first).status_code, 200)
        next_batch = batch(1,"absent")
        self.assertEqual(post([next_batch[0],first[1]]).status_code, 409)
        self.assertEqual(len(self.client.get(path).json()["entries"]), 2)
        self.assertEqual(post(next_batch).status_code, 200)
        self.assertEqual(self.put("attendance", first[0]["id"], None, 2).status_code, 200)
        rows = self.client.get(path).json()["entries"]
        self.assertEqual(len(rows),5)
        self.assertEqual((rows[0]["action"],rows[0]["before"]), ("delete","absent"))
        self.assertEqual((rows[1]["before"],rows[1]["after"]), ("present","absent"))
        self.assertNotIn("teacher",rows[0])
        self.assertFalse(self.client.get(path[:-1]+"8").json()["entries"])
        self.login("two")
        self.assertFalse(self.client.get(path).json()["entries"])

    def test_edit_legacy_mark_without_reassigning_teacher(self):
        self.login()
        day = "2020-11-27"
        slot = self.client.get("/api/workspace?day=" + day).json()["lessons"][0]
        key = day + "." + slot["start"]
        row = {k: slot[k] for k in ("date","start","end","subject")}
        self.assertEqual(self.put("attendance", key, dict(row,status="absent")).status_code, 200)
        with transaction(True) as db:
            db.execute("UPDATE entries SET body=json_remove(body,'$.teacher') WHERE id=?", (key,))
        changed = dict(row, status="present", teacher="Новый преподаватель")
        self.assertEqual(self.put("attendance", key, changed, 1).status_code, 200)
        with transaction() as db:
            data = next(r["data"] for r in records(db, 1) if r["id"] == key)
        self.assertEqual((data["subject"],data["teacher"],data["status"]), (slot["subject"],"","present"))

    def test_workspace_account_has_no_administration(self):
        payload = {"username": "friend", "password": SECRET}
        path = "/api/admin/accounts"
        self.assertEqual(self.client.post(path, json=payload).status_code, 401)
        for name in ("two", "staff"):
            self.login(name)
            self.assertEqual(self.client.post(path, json=payload).status_code, 403)
        self.login()
        self.assertEqual(self.client.post(path, json=payload).status_code, 201)
        self.assertEqual(self.client.post(path, json=payload).status_code, 409)
        self.assertEqual(self.login("friend").json()["role"], "Member")
        self.assertEqual(self.client.get("/api/workspace").json()["records"], [])
        self.assertEqual(self.client.post(path, json=payload).status_code, 403)

    def test_guest_roles_session_rotation_and_logout(self):
        self.assertEqual(self.client.get("/api/workspace").status_code, 401)
        r = self.login()
        self.assertIn("HttpOnly", r.headers["set-cookie"])
        self.assertIn("Secure", r.headers["set-cookie"])
        self.assertEqual(self.client.get("/api/session").json()["username"], "one")
        prior = dict(self.client.cookies)
        self.assertEqual(
            self.client.post(
                "/api/password",
                json={"current": SECRET, "replacement": SECRET + "-new"},
            ).status_code,
            200,
        )
        with TestClient(app, base_url=ORIGIN, cookies=prior) as other:
            self.assertEqual(other.get("/api/session").status_code, 401)
        self.assertEqual(self.client.post("/api/logout", json={}).status_code, 200)
        self.assertEqual(self.client.get("/api/workspace").status_code, 401)
        self.login("staff")
        self.assertEqual(self.client.get("/api/workspace").status_code, 200)
        self.assertEqual(self.client.get("/api/ai/history").status_code, 403)
        self.login("two")
        self.assertEqual(self.client.get("/api/admin/day?day=" + DAY).status_code, 403)

    def test_owner_isolation_validation_conflict_and_atomicity(self):
        self.login()
        note = dict(title="Private", text="private note")
        self.assertEqual(self.put("note", "id", note).status_code, 200)
        self.assertEqual(self.put("note", "id", note).status_code, 409)
        r = self.client.post(
            "/api/changes",
            json={
                "changes": [
                    dict(kind="note", id="x", version=0, data=note),
                    dict(kind="note", id="y", version=0, data={"unexpected": 0}),
                ]
            },
        )
        self.assertEqual(r.status_code, 422)
        with transaction() as db:
            self.assertEqual(len(records(db, 1)), 1)
        self.login("two")
        self.assertEqual(self.client.get("/api/workspace").json()["records"], [])
        self.assertEqual(self.put("note", "id", None, 1).status_code, 409)
        self.assertEqual(
            self.client.post(
                "/api/changes",
                headers={"origin": "https://other.invalid"},
                json={"changes": []},
            ).status_code,
            403,
        )

    def test_migration_preserves_records(self):
        self.login()
        self.put("note", "n", dict(title="x", text="y"))
        migrate()
        migrate()
        with transaction() as db:
            self.assertEqual(records(db, 1)[0]["data"]["text"], "y")

    def test_overlap_and_dependencies(self):
        self.login()
        a = dict(date=DAY, start="10:00", end="11:00", category="travel")
        self.assertEqual(self.put("ledger", "a", a).status_code, 200)
        self.assertEqual(
            self.put("ledger", "b", dict(a, start="10:15")).status_code, 422
        )
        self.assertEqual(
            self.put("ledger", "b", dict(a, start="11:00", end="11:50")).status_code,
            200,
        )
        t = dict(title="A", due=DAY)
        self.put("task", "a", t)
        self.put("task", "b", dict(t, depends="a"))
        self.assertEqual(
            self.put("task", "a", dict(t, depends="b"), 1).status_code, 422
        )
        self.assertEqual(
            self.put("task", "b", dict(t, depends="a", done=True), 1).status_code, 422
        )

    def test_cancelled_day_and_forecast_separate(self):
        self.login()
        r = self.client.post("/api/calendar", json=dict(day=DAY, version=0, lessons=[]))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            self.client.get("/api/workspace?day=" + DAY).json()["lessons"], []
        )
        self.assertEqual(
            self.client.post(
                "/api/simulate", json=dict(day=DAY, skip=["15:45"])
            ).status_code,
            422,
        )
        self.assertEqual(
            self.put(
                "attendance",
                DAY + ".09:00",
                dict(
                    date=DAY, start="09:00", end="09:45", subject="ig", status="absent"
                ),
            ).status_code,
            422,
        )
        self.assertEqual(
            self.client.get("/api/optimize?start=" + DAY + "&days=7").status_code, 200
        )
        with transaction() as db:
            self.assertEqual(records(db, 1), [])

    def test_transit_import_retry_and_provider_unavailable(self):
        self.login()
        rows = [trip("x", "10:00", "11:00")]
        for _ in range(2):
            self.assertEqual(
                self.client.post("/api/trips/import", json={"trips": rows}).status_code,
                200,
            )
        self.assertEqual(len(self.client.get("/api/workspace").json()["records"]), 1)
        with patch.dict(
            os.environ, {"TRANSIT_FEED_URL": "https://example.invalid/feed"}
        ), patch("httpx.AsyncClient.stream", side_effect=httpx.ConnectError("offline")):
            self.assertEqual(
                self.client.post("/api/transit/refresh", json={}).status_code, 502
            )
        self.assertEqual(len(self.client.get("/api/workspace").json()["records"]), 1)

    def test_ai_invalid_and_approval_scoped_single_use(self):
        self.login()
        with transaction(True) as db:
            with self.assertRaises(ValidationError):
                tool(db, 1, "create_task", {"title": "x", "due": "bad"})
            with self.assertRaises(ValueError):
                tool(db, 1, "unregistered", {})
            proposal = tool(db, 1, "create_task", dict(title="Draft", due=DAY))[
                "proposal"
            ]
            self.assertFalse(records(db, 1))
        self.login("two")
        self.assertEqual(
            self.client.post("/api/ai/apply", json={"id": proposal}).status_code, 409
        )
        self.login()
        self.assertEqual(
            self.client.post("/api/ai/apply", json={"id": proposal}).status_code, 200
        )
        self.assertEqual(
            self.client.post("/api/ai/apply", json={"id": proposal}).status_code, 409
        )
        with patch.dict(os.environ, {"SHAY_OPENAI_KEY": ""}):
            self.assertEqual(
                self.client.post("/api/ai/ask", json={"text": "Привет"}).status_code,
                503,
            )

    def test_ai_two_round_trip_and_usage(self):
        self.login()
        outputs = [
            dict(
                role="assistant",
                content=None,
                tool_calls=[
                    dict(
                        type="function",
                        id="call-1",
                        function=dict(
                            name="get_schedule", arguments=json.dumps({"day": DAY})
                        ),
                    )
                ],
            ),
            dict(role="assistant", content="Урок начинается в 09:00."),
        ]
        mock = AsyncMock(
            side_effect=[
                httpx.Response(
                    200,
                    request=httpx.Request("POST", "https://example.invalid"),
                    json=dict(choices=[{"message": o}], usage={"total_tokens": 52}),
                )
                for o in outputs
            ]
        )
        with patch.dict(
            os.environ,
            {
                "SHAY_OPENAI_KEY": "test-only",
                "SHAY_OPENAI_MODELS": "fixture",
                "SHAY_PROVIDER": "openai",
            },
        ), patch("httpx.AsyncClient.post", mock):
            result = self.client.post("/api/ai/ask", json={"text": "Расписание"})
            self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["tools"], [{"name": "get_schedule"}])
        with transaction() as db:
            self.assertEqual(
                db.execute("SELECT tokens FROM ai_usage").fetchone()[0], 104
            )

    def test_clock_rule_dedup_and_quiet(self):
        self.login()
        r = dict(title="Брифинг", when="morning")
        self.put("rule", "one", r)
        stamp = datetime.fromisoformat(DAY + "T05:40")
        process(stamp)
        process(stamp)
        self.assertEqual(len(self.client.get("/api/oracle/notices").json()), 1)
        rule = Rule.model_validate(dict(r, at="01:00")).model_dump()
        self.assertIsNone(
            evaluate(rule, group([]), [], stamp.replace(hour=1, minute=0))
        )


if __name__ == "__main__":
    unittest.main()
