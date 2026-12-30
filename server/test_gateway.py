import json
from datetime import datetime
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from .calendar import MSK
from .auth import hash_password
from .db import migrate, transaction
from .main import app
from .test_system import SECRET, ORIGIN, DAY


class ClosedAccessTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / "test.sqlite3"
        env = patch.dict(os.environ, REQUIEM_DB=str(self.db), REQUIEM_ORIGIN=ORIGIN)
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(app, base_url=ORIGIN, headers={"origin":ORIGIN})
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        password = hash_password(SECRET)
        with transaction(True) as db:
            for name, o, a in [('operator',1,1),('participant',1,0)]:
                db.execute("INSERT INTO users(username,password,owner,admin) VALUES(?,?,?,?)",(name,password,o,a))

    def login(self, username, password=SECRET):
        return self.client.post('/api/login', json=dict(username=username,password=password))

    def account(self):
        return self.client.get('/api/admin/accounts').json()[1]

    @patch.dict(os.environ, SHAY_UNLIMITED="1")
    def test_unlimited_policy_preserves_saved_limit(self):
        self.login("operator")
        with transaction(True) as db:
            db.execute("UPDATE users SET token_limit=350 WHERE username='participant'")
        r = self.account()
        self.assertTrue(r["ai_unlimited"])
        self.assertIsNone(r["token_limit"])
        form = dict(role="Member", blocked=False, ai=True, schedule=False, catalog=False,
                    revision=r["revision"], token_limit=None)
        self.assertEqual(self.client.post(f"/api/admin/accounts/{r['id']}/policy", json=form).status_code, 200)
        with patch.dict(os.environ, SHAY_UNLIMITED="0"):
            self.assertEqual(self.account()["token_limit"], 350)

    def test_block_revoke_reset_and_grants(self):
        self.login('participant')
        old = self.client.cookies.get('__Host-requiem')
        self.login('operator')
        r=self.account()
        url='/api/admin/accounts/'+str(r['id'])
        form=dict(role='Admin',blocked=True,ai=False,schedule=True,catalog=False,revision=r['revision'],token_limit=0)
        self.assertEqual(self.client.post(url+'/policy',json=form).status_code,200)
        self.assertEqual(self.client.post(url+'/policy',json=form).status_code,409)
        self.assertEqual(self.login('participant').status_code,401)
        with TestClient(app,base_url=ORIGIN,cookies={'__Host-requiem':old}) as other:
            self.assertEqual(other.get('/api/session').status_code,401)
        self.assertEqual(self.client.post(url+'/policy',json={**form,'blocked':False,'revision':self.account()['revision']}).status_code,200)
        self.assertEqual(self.login('participant').json()['role'],'Admin')
        self.assertEqual(self.client.get('/api/admin/day?day='+DAY).status_code,200)
        self.assertEqual(self.client.post('/api/catalog',json=dict(id='x',short='X',full='X',version=0)).status_code,403)
        self.assertEqual(self.client.get('/api/ai/history').status_code,403)
        self.assertEqual(self.client.get('/api/admin/accounts').status_code,403)
        self.login('operator')
        self.assertEqual(self.client.post(url+'/password',json={'revision':self.account()['revision'],'password':SECRET+'2'}).status_code,200)
        self.assertEqual(self.login('participant',SECRET+'2').json()['must_change'],True)
        self.assertEqual(self.client.get('/api/workspace').status_code,403)
        self.assertEqual(self.client.post('/api/password',json={'current':SECRET+'2','replacement':SECRET+'2'}).status_code,422)
        self.assertEqual(self.client.post('/api/password',json={'current':SECRET+'2','replacement':SECRET+'3'}).status_code,200)
        self.assertEqual(self.client.get('/api/workspace').status_code,200)
        self.login('operator')
        self.assertEqual(self.client.post(url+'/remove',json={'revision':self.account()['revision'],'confirm_username':'wrong'}).status_code,422)
        self.assertEqual(self.client.post(url+'/remove',json={'revision':self.account()['revision'],'confirm_username':'participant'}).status_code,200)
        self.assertEqual(self.login('participant',SECRET+'3').status_code,401)
        backups=list(self.db.parent.glob('before-account-removal*.sqlite3'))
        self.assertEqual(len(backups),1)
        with sqlite3.connect(backups[0]) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM users').fetchone()[0],2)

    def test_group_teacher_defaults_apply_to_catalog_schedule_and_new_marks(self):
        self.login('operator')
        path = '/api/workspace?day=2020-11-27'
        before = self.client.get(path).json()['calendar_revision']
        mapping = dict(mdk0601='Первый', history='Второй', unknown='Лишний')
        with patch.dict(os.environ, NYX_SUBJECT_TEACHERS=json.dumps(mapping)):
            desk = self.client.get(path).json()
            self.assertNotEqual(desk['calendar_revision'], before)
            self.assertEqual(desk['subjects']['history']['teacher'], 'Второй')
            self.assertNotIn('unknown', desk['subjects'])
            self.assertEqual(desk['subjects']['lang']['teacher'], '')
            first = desk['lessons'][0]
            self.assertEqual(first['teacher'], 'Первый')
            mark = {k:first[k] for k in ('date','start','end','subject')}
            change = dict(kind='attendance', id=first['date']+'.'+first['start'],
                          version=0, data=dict(**mark,status='present'))
            response = self.client.post('/api/changes', json=dict(changes=[change]))
            self.assertEqual(response.status_code, 200, response.text)
            item = dict(id='mdk0601', short='Тест', full='Тест', version=0, teacher='Уточнение')
            self.assertEqual(self.client.post('/api/catalog', json=item).status_code, 200)
            updated = self.client.get(path).json()
            self.assertEqual(updated['lessons'][0]['teacher'], 'Уточнение')
            self.assertEqual(updated['records'][0]['data']['teacher'], 'Первый')

    @patch.dict(os.environ, NYX_SUBJECT_TEACHERS='{"mss":"Общий"}')
    def test_only_owner_can_change_shared_teacher(self):
        with transaction(True) as db:
            db.execute("UPDATE users SET owner=0,admin=1,catalog_grant=1 WHERE username='participant'")
        self.login('participant')
        item = dict(id='mss', short='Тест', full='Тест', version=0)
        self.assertEqual(self.client.post('/api/catalog', json=dict(item,teacher='Другой')).status_code,403)
        self.assertEqual(self.client.post('/api/catalog', json=item).status_code,403)
        self.assertEqual(self.client.post('/api/catalog', json=dict(item,teacher='Общий')).status_code,200)
        self.assertEqual(self.client.post('/api/catalog', json=dict(item,id='new',teacher='Другой')).status_code,403)

    @patch.dict(os.environ, NYX_SUBJECT_TEACHERS='{"mss":"Общий"}')
    def test_lesson_teacher_precedes_shared_and_private_subject_defaults(self):
        self.login('operator')
        day = '2020-11-27'
        slots = [dict(start='09:00', end='09:45', subjectId='mss', teacher='Замена'),
                 dict(start='09:55', end='10:40', subjectId='mss')]
        with transaction(True) as db:
            db.execute("INSERT INTO public_calendar(date,version,body,updated) VALUES(?,1,?,'test')",
                       (day, json.dumps(slots)))
        changes = [dict(kind='subject', id='mss', version=0,
                        data=dict(subject='mss', teacher='Профиль'))]
        for slot in slots:
            changes.append(dict(kind='attendance', id=day+'.'+slot['start'], version=0,
                                data=dict(date=day, subject='mss', start=slot['start'],
                                          end=slot['end'], status='present')))
        response = self.client.post('/api/changes', json=dict(changes=changes))
        self.assertEqual(response.status_code, 200, response.text)
        desk = self.client.get('/api/workspace?day='+day).json()
        self.assertEqual({r['data']['start']:r['data']['teacher'] for r in desk['records']
                          if r['kind']=='attendance'}, {'09:00':'Замена', '09:55':'Общий'})
        self.login('participant')
        self.assertNotIn('Профиль', self.client.get('/api/workspace?day='+day).text)

    def test_cancel_half_pair_restore_and_stats(self):
        self.login('operator')
        def desk(): return self.client.get('/api/workspace?day='+DAY).json()
        original = desk()['lessons']
        first = original[0]
        mark = {k:first[k] for k in ('date','start','end','subject')}
        c=dict(kind='attendance', id=DAY+'.'+first['start'], version=0, data=dict(**mark,status='present'))
        self.assertEqual(self.client.post('/api/changes',json={'changes':[c]}).status_code,200)
        rest=[dict(start=l['start'],end=l['end'],subjectId=l['subject']) for l in original[1:]]
        def update(version,lessons):
            return self.client.post('/api/calendar',json=dict(day=DAY,version=version,lessons=lessons,reason='fixture'))
        self.assertEqual(update(0,rest).status_code,200)
        view=desk()
        self.assertEqual(len(view['lessons']), len(original)-1)
        self.assertTrue(view['records'][0]['schedule_conflict'])
        self.assertEqual(sum(s['total'] for s in view['stats']),0)
        self.assertEqual(update(1,None).status_code,200)
        self.assertEqual(update(0,[]).status_code,409)
        view=desk()
        self.assertNotIn('schedule_conflict',view['records'][0])
        self.assertEqual(sum(s['total'] for s in view['stats']),1)
        self.assertEqual(len(self.client.get('/api/schedule/changes?day='+DAY).json()),2)

    def test_partial_makeup_and_transfer_after_cancellation(self):
        self.login("operator")
        def desk():
            return self.client.get("/api/workspace?day=" + DAY).json()
        def save(kind, key, data, version=0):
            return self.client.post("/api/changes", json={"changes": [
                dict(kind=kind, id=key, data=data, version=version)
            ]})
        first = desk()["lessons"][0]
        subject = first["subject"]
        key = DAY + "." + first["start"]
        fields = {k:first[k] for k in ("date", "subject", "start", "end")}
        partial = {**fields, "status": "partial", "minutes_present": 15}
        for invalid in (0, 999, None):
            self.assertEqual(save("attendance", key, {**partial, "minutes_present": invalid}).status_code, 422)
        self.assertEqual(save("attendance", key, partial).status_code, 200)
        self.assertEqual(save("subject", subject, dict(subject=subject, unit="minute")).status_code, 200)
        stats = lambda: next(s for s in desk()["stats"] if s["subject"] == subject)
        self.assertEqual(stats()["attended"], 15)
        self.assertEqual(stats()["partial"], 1)
        self.assertEqual(save("attendance", key, {**fields, "status": "absent"}, 1).status_code, 200)
        fact = dict(subject=subject, lesson_date=DAY, start=first["start"], date=DAY, minutes=25)
        self.assertEqual(save("makeup", key, {**fact, "date": "1990-01-01"}).status_code, 422)
        self.assertEqual(save("makeup", key, fact).status_code, 200)
        self.assertEqual(stats()["percent"], 0)
        self.assertEqual(stats()["makeups"], 1)
        backup = desk()["records"]
        self.assertEqual(self.client.post("/api/calendar", json=dict(day=DAY, version=0, lessons=[], reason="fixture")).status_code, 200)
        self.login("participant")
        self.assertFalse(desk()["records"])
        archive = {"format":1, "records":backup}
        self.assertEqual(self.client.post("/api/restore", json=archive).status_code, 200)
        self.assertEqual(self.client.post("/api/restore", json=archive).json()["saved"], 0)
        imported = desk()
        self.assertTrue(next(r for r in imported["records"] if r["kind"]=="attendance")["schedule_conflict"])
        self.assertEqual(stats()["total"], 0)
        self.assertEqual(stats()["makeups"], 1)

    def test_calendar_period_counts_ended_lessons_and_only_own_marks(self):
        url = "/api/study/calendar?start=" + DAY + "&end=" + DAY
        self.assertEqual(self.client.get(url).status_code, 401)
        self.login("operator")
        self.assertEqual(self.client.get("/api/study/calendar?start=2026-01-01&end=2026-12-01").status_code, 422)
        lesson = self.client.get("/api/workspace?day=" + DAY).json()["lessons"][0]
        mark = {k: lesson[k] for k in ("date", "start", "end", "subject")}
        change = dict(kind="attendance", id=DAY + "." + lesson["start"], version=0, data={**mark, "status": "absent"})
        self.assertEqual(self.client.post("/api/changes", json={"changes": [change]}).status_code, 200)
        def at(clock):
            instant = datetime.fromisoformat(DAY + "T" + clock).replace(tzinfo=MSK)
            with patch("server.calendar_view.school_now", return_value=instant):
                return self.client.get(url).json()["days"][0]
        self.assertEqual(at(lesson["start"])["completed"], 0)
        self.assertEqual(at(lesson["end"])["marked"], 1)
        self.assertEqual(at(lesson["end"])["completed"], 1)
        self.assertNotIn("slots",at(lesson["end"]))
        pack = url + "&include_slots=true"
        self.assertEqual(self.client.get("/api/study/calendar?start=2026-01-01&end=2026-01-08&include_slots=true").status_code,422)
        self.assertEqual(self.client.get(pack).json()["days"][0]["slots"][0]["status"], "absent")
        self.login("participant")
        self.assertEqual(at(lesson["end"])["marked"], 0)
        self.assertIsNone(self.client.get(pack).json()["days"][0]["slots"][0]["status"])
        self.login("operator")
        self.assertEqual(self.client.post("/api/calendar", json=dict(day=DAY, version=0, lessons=[], reason="fixture")).status_code, 200)
        cancelled = at("23:59")
        self.assertTrue(cancelled["changed"])
        self.assertEqual([cancelled[k] for k in ("lessons", "completed", "marked")], [0, 0, 0])

    def test_atomic_move_preview_pair_and_undo_restores_attendance(self):
        source, destination = DAY, "2026-11-29"
        form = dict(day=source,target_day=destination,version=0,target_version=0,
                    start="09:00",target_start="10:50",scope="pair",reason="fixture")
        self.login("participant")
        self.assertEqual(self.client.post("/api/calendar/move", json=form).status_code,403)
        self.login("operator")
        def desk(day):
            return self.client.get("/api/workspace?day="+day).json()
        original = desk(source)["lessons"]
        mark = {k:original[0][k] for k in ("date","start","end","subject")}
        change = dict(kind="attendance",id=DAY+".09:00",version=0,data={**mark, "status":"present"})
        self.assertEqual(self.client.post("/api/changes",json={"changes":[change]}).status_code,200)
        preview = self.client.post("/api/calendar/move-preview",json=form)
        self.assertEqual(preview.status_code,200)
        self.assertEqual([(i["start"],i["end"]) for i in preview.json()["added"]],
                         [("10:50","11:35"),("11:55","12:40")])
        self.assertEqual(desk(source)["lessons"],original)
        move = self.client.post("/api/calendar/move",json=form)
        self.assertEqual(move.status_code,200)
        self.assertEqual(self.client.post("/api/calendar/move",json=form).status_code,409)
        self.assertEqual(len(desk(source)["lessons"]),len(original)-2)
        self.assertTrue(desk(source)["records"][0]["schedule_conflict"])
        self.assertEqual(len(desk(destination)["lessons"]),2)
        with transaction(True) as db:
            db.execute("DELETE FROM audit WHERE action='calendar'")
        undo = self.client.post("/api/calendar/undo-move", json=move.json())
        self.assertEqual(undo.status_code,200)
        self.assertEqual(desk(source)["lessons"],original)
        self.assertNotIn("schedule_conflict",desk(source)["records"][0])
        self.assertFalse(desk(destination)["lessons"])
        self.assertEqual(self.client.post("/api/calendar/undo-move",json=move.json()).status_code,409)

    def test_move_conflicts_do_not_partially_change_either_date(self):
        self.login("operator")
        def calendar(day):
            return self.client.get("/api/admin/day?day="+day).json()
        form = dict(day=DAY,target_day="2026-11-27",version=0,target_version=0,
                    start="09:00",target_start="09:00",scope="lesson")
        self.assertEqual(self.client.post("/api/calendar/move",json=form).status_code,422)
        self.assertEqual(calendar(DAY)["version"],0)
        self.assertEqual(calendar(form["target_day"])["version"],0)
        sunday = "2026-11-29"
        move = self.client.post("/api/calendar/move",json={**form,"target_day":sunday})
        self.assertEqual(move.status_code,200)
        self.assertEqual(self.client.post("/api/calendar",json=dict(day=sunday,lessons=[],version=1)).status_code,200)
        before = calendar(DAY)
        self.assertEqual(self.client.post("/api/calendar/undo-move",json=move.json()).status_code,409)
        self.assertEqual(calendar(DAY),before)
        self.assertEqual(calendar(sunday)["version"],2)
        self.assertEqual(len(self.client.get("/api/schedule/changes?day="+DAY).json()),1)

    def test_v5_migration_preserves_session_and_snapshot(self):
        other=self.db.parent/'old.sqlite3'
        with sqlite3.connect(other) as db:
            for i in range(1,6):
                db.executescript(Path(__file__).with_name('migrations').joinpath(f'{i:03}.sql').read_text())
            db.execute('PRAGMA user_version=5')
            db.execute("INSERT INTO users(username,password,owner,admin) VALUES('legacy','existing-hash',1,0)")
            db.execute("INSERT INTO sessions VALUES('opaque',1,9999999999)")
            db.execute("INSERT INTO audit(user_id,at,action,detail) VALUES(1,'yesterday','calendar',?)",
                       (json.dumps({"day":DAY,"version":1,"previous":None,"lessons":[]}),))
            db.execute("INSERT INTO entries VALUES(1,'note','n',3,?, 'yesterday')",(json.dumps({'title':'Saved'}),))
        with patch.dict(os.environ,REQUIEM_DB=str(other)):
            migrate();migrate()
        backups=list(other.parent.glob('old.sqlite3.before-v*.sqlite3'))
        self.assertEqual(len(backups),1)
        target = max(int(p.stem) for p in Path(__file__).with_name('migrations').glob('*.sql'))
        for path,version in ((other,target),(backups[0],5)):
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],version)
                self.assertEqual(db.execute('SELECT username,password,owner,admin FROM users').fetchone(),('legacy','existing-hash',1,0))
                self.assertEqual(db.execute('SELECT token FROM sessions').fetchone()[0],'opaque')
                self.assertEqual(db.execute('SELECT version FROM entries').fetchone()[0],3)
                if path == other:
                    self.assertIsNotNone(db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_chat_user_id'").fetchone())
                    self.assertEqual(db.execute('SELECT day,author_id FROM schedule_history').fetchall(),[(DAY,1)])

    def test_successful_login_is_not_blocked_by_failed_attempt_limits(self):
        self.login("operator")
        with patch("server.auth.matches", return_value=True):
            for _ in range(35):
                self.assertEqual(self.login("participant").status_code, 200)

        with patch("server.auth.matches", return_value=False):
            for _ in range(12):
                self.assertEqual(self.login("participant", "incorrect").status_code, 401)
            limited = self.login("participant", "incorrect")
            self.assertEqual(limited.status_code, 429)
            self.assertTrue(0 < int(limited.headers["Retry-After"]) <= 900)
            self.assertEqual(self.login("operator", "incorrect").status_code, 401)
        self.assertEqual(self.login("participant").status_code, 200)

    def test_shared_network_and_first_login(self):
        self.login("operator")
        created = self.client.post("/api/admin/accounts", json=dict(
            username="third", password=SECRET, temporary=True))
        self.assertEqual(created.status_code, 201)
        with patch("server.auth.matches", return_value=False):
            for i in range(30):
                user = ("participant", "operator", "third")[i % 3]
                self.assertEqual(self.login(user, "incorrect").status_code, 401)
            self.assertEqual(self.login("third", "incorrect").status_code, 429)

        with (TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as member,
              TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as third):
            for client, name in [(member, "participant"), (third, "third")]:
                response = client.post("/api/login", json=dict(username=name, password=SECRET))
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["must_change"], name == "third")
            self.assertEqual(third.get("/api/workspace").status_code, 403)
            with patch("server.auth.matches", return_value=False):
                for i in range(9):
                    error = third.post("/api/password", json=dict(current="bad", replacement=SECRET+"2"))
                    self.assertEqual(error.status_code, 400 if i < 8 else 429)
            changed = third.post("/api/password", json=dict(current=SECRET, replacement=SECRET+"2"))
            self.assertEqual(changed.status_code, 200)
            self.assertFalse(third.get("/api/session").json()["must_change"])
            for client, name in [(self.client, "operator"), (member, "participant"), (third, "third")]:
                change = dict(kind="task", id="shared", version=0, data=dict(title=name, due=DAY))
                self.assertEqual(client.post("/api/changes", json=dict(changes=[change])).status_code, 200)
            for client, name in [(self.client, "operator"), (member, "participant"), (third, "third")]:
                desk = client.get("/api/workspace").json()
                self.assertEqual(desk["username"], name)
                self.assertEqual([r["data"]["title"] for r in desk["records"]], [name])
            self.assertEqual(third.post("/api/logout", json={}).status_code, 200)
            self.assertEqual(third.get("/api/session").status_code, 401)
            self.assertEqual(self.login("third", SECRET+"2").status_code, 200)

    def test_stale_tab_cannot_overwrite_another_account_or_version(self):
        self.login("participant")
        task = dict(kind="task", id="one", version=0, data=dict(title="original", due=DAY))
        def save(username):
            return self.client.post("/api/changes", json=dict(username=username, changes=[task]))
        self.assertEqual(save("operator").status_code, 409)
        self.assertEqual(save("participant").status_code, 200)
        task["data"]["title"] = "stale"
        self.assertEqual(save("participant").status_code, 409)
        self.assertEqual(self.client.get("/api/workspace").json()["records"][0]["data"]["title"], "original")

    def test_assistant_name_per_account(self):
        def names():
            rows = self.client.get("/api/workspace").json()["records"]
            return [r["data"]["name"] for r in rows if r["kind"] == "assistant_profile"]

        def update(name, version=0):
            change = dict(kind="assistant_profile", id="default", version=version,
                          data={"name": name} if name is not None else None)
            return self.client.post("/api/changes", json={"changes": [change]}).status_code

        self.login("operator")
        for invalid in ("   ", "a"*33, "x\ny", "<script>"):
            self.assertEqual(update(invalid), 422)
        self.assertEqual(update(" Луна "), 200)
        self.assertEqual(names(), ["Луна"])
        self.login("participant")
        self.assertEqual(names(), [])
        self.assertEqual(update("Орион"), 200)
        self.login("operator")
        self.assertEqual(names(), ["Луна"])
        self.assertEqual(update("Астра"), 409)
        self.assertEqual(update("Астра", 1), 200)
        self.assertEqual(update(None, 2), 200)
        self.assertEqual(names(), [])
        self.login("participant")
        self.assertEqual(names(), ["Орион"])

    def test_workspace_reuses_only_current_form_schemas(self):
        self.login("participant")
        first = self.client.get("/api/workspace").json()
        self.assertIn("task", first["schemas"])
        cached = self.client.get("/api/workspace", params={"schema_revision": first["schema_revision"]}).json()
        self.assertIsNone(cached["schemas"])
        updated = self.client.get("/api/workspace?schema_revision=old").json()
        self.assertEqual(updated["schemas"], first["schemas"])

    def test_day_reuses_only_unchanged_private_records(self):
        self.login("participant")
        first = self.client.get('/api/workspace?day=2020-11-25').json()
        token = {"X-Nyx-Records": first["records_revision"]}
        url = "/api/workspace?day=2020-11-26"
        result = self.client.get(url, headers=token)
        self.assertIn("no-store", result.headers["cache-control"])
        self.assertIsNone(result.json()["records"])
        self.assertEqual(result.json()["date"], "2020-11-26")
        self.assertEqual(result.json()["lessons"], self.client.get(url).json()["lessons"])
        self.assertIsInstance(self.client.get(url).json()["records"], list)
        self.login("operator")
        self.assertIsInstance(self.client.get(url, headers=token).json()["records"], list)
        self.login("participant")
        for version, data in enumerate([{"title": "Семинар", "due": DAY}, {"title": "Сдать чертёж", "due": DAY}, None]):
            change = dict(kind="task", id="test_revision", version=version, data=data)
            self.assertEqual(self.client.post("/api/changes", json={"changes": [change]}).status_code, 200)
            result = self.client.get(url, headers=token).json()
            self.assertIsInstance(result["records"], list)
            self.assertNotEqual(token["X-Nyx-Records"], result["records_revision"])
            token = {"X-Nyx-Records": result["records_revision"]}
            self.assertIsNone(self.client.get(url, headers=token).json()["records"])
        period = self.client.get("/api/study/calendar?start=" + DAY + "&end=" + DAY).json()
        self.assertEqual(period["username"], "participant")
        self.assertEqual(period["revision"], result["calendar_revision"])
        self.assertEqual(period["today"], result["today"])

    def test_backup_restores_records_on_fresh_database(self):
        from .manage import main
        backup = self.db.with_name("copy.sqlite3")
        restored = self.db.with_name("restored.sqlite3")
        self.login("participant")
        task = dict(kind="task", id="one", version=0, data=dict(title="original", due=DAY))
        self.assertEqual(self.client.post("/api/changes", json=dict(changes=[task])).status_code, 200)
        with patch("sys.argv", ["manage", "backup", str(backup)]):
            main()
        restored.write_bytes(backup.read_bytes())
        with patch.dict(os.environ, REQUIEM_DB=str(restored)):
            migrate()
            with transaction() as db:
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(self.login("participant").status_code, 200)
            self.assertEqual(self.client.get("/api/workspace").json()["records"][0]["data"]["title"], "original")
