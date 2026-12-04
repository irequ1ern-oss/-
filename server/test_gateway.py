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
        self.login("participant")
        self.assertEqual(at(lesson["end"])["marked"], 0)
        self.login("operator")
        self.assertEqual(self.client.post("/api/calendar", json=dict(day=DAY, version=0, lessons=[], reason="fixture")).status_code, 200)
        cancelled = at("23:59")
        self.assertTrue(cancelled["changed"])
        self.assertEqual([cancelled[k] for k in ("lessons", "completed", "marked")], [0, 0, 0])

    def test_v5_migration_preserves_session_and_snapshot(self):
        other=self.db.parent/'old.sqlite3'
        with sqlite3.connect(other) as db:
            for i in range(1,6):
                db.executescript(Path(__file__).with_name('migrations').joinpath(f'{i:03}.sql').read_text())
            db.execute('PRAGMA user_version=5')
            db.execute("INSERT INTO users(username,password,owner,admin) VALUES('legacy','existing-hash',1,0)")
            db.execute("INSERT INTO sessions VALUES('opaque',1,9999999999)")
            db.execute("INSERT INTO entries VALUES(1,'note','n',3,?, 'yesterday')",(json.dumps({'title':'Saved'}),))
        with patch.dict(os.environ,REQUIEM_DB=str(other)):
            migrate();migrate()
        backups=list(other.parent.glob('old.sqlite3.before-v*.sqlite3'))
        self.assertEqual(len(backups),1)
        for path,version in ((other,6),(backups[0],5)):
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],version)
                self.assertEqual(db.execute('SELECT username,password,owner,admin FROM users').fetchone(),('legacy','existing-hash',1,0))
                self.assertEqual(db.execute('SELECT token FROM sessions').fetchone()[0],'opaque')
                self.assertEqual(db.execute('SELECT version FROM entries').fetchone()[0],3)
