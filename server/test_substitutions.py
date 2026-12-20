import os
import tempfile
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from .auto_attendance import close_days
from .calendar import calendar_revision, lessons
from .db import migrate, transaction, records
from .schedule_edits import save, snapshot
from .substitutions import sync, bulletin, apply_notices

FRIDAY = date(2026, 12, 18)
ROWS = [
    ["112", "1", "", "Чужой предмет", ""],
    ["218", "1", "МДК.06.01", "История России", "Тест А. 6"],
    ["218", "3", "МДК.06.01", "Физическая культура", "Тест Б. С/З"],
    ["218", "4", "МДК 04.01", "История России", "Тест А. 6"],
    ["218", "5,7", "МДК.06.01", "Безопасность жизнедеятельности", ""],
    ["218", "6", "МДК.06.01", "Иностранный язык (английский)", "Тест Л. 21/Тест К. 23"],
    ["218", "8", "", "нет", ""],
]


def document(rows=ROWS, day=FRIDAY):
    rows = [["№ гр.", "Урок", "По расписанию", "Замена", "Преподаватель"], *rows]
    return f"<p>Дата {day:%d.%m.%Y} г.</p><table>" + "".join(
        "<tr>" + "".join(f"<td><p><span>{v}</span></p></td>" for v in row) + "</tr>"
        for row in rows) + "</table>"


class SubstitutionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, REQUIEM_DB=temp.name + "/db")
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            db.execute("INSERT INTO users(username,password,owner,admin,attendance_from) "
                       "VALUES('student','x',1,0,?)", (str(FRIDAY),))
            self.revision = calendar_revision(db)

    def test_import_idempotence_and_absence(self):
        self.assertIn("changed=6 cancelled=1", sync(document(), FRIDAY))
        self.assertEqual(sync(document(), FRIDAY), "no updates")
        with transaction() as db:
            self.assertNotEqual(calendar_revision(db), self.revision)
            self.assertEqual(snapshot(db, FRIDAY)[1], 1)
            rows = lessons(db, FRIDAY)
            self.assertEqual([r["subject"] for r in rows],
                             ["history", "history", "pe", "history", "bzh", "lang", "bzh"])
            self.assertEqual(rows[5]["room"], "21 / 23")
            self.assertEqual(rows[5]["teacher"], "Тест Л. / Тест К.")
            self.assertEqual(rows[-1]["end"], "15:35")
            self.assertEqual(bulletin(db, FRIDAY)["changes"][-1]["previous"], "lang")
        close_days(1, FRIDAY + timedelta(days=1))
        with transaction() as db:
            self.assertEqual(len(records(db, 1)), 7)

    def test_revisions_and_manual_priority(self):
        sync(document(), FRIDAY - timedelta(days=1))
        sync(document([["218", "5–6", "МДК.06.01", "БЖ", ""]]), FRIDAY)
        with transaction(True) as db:
            raw, version = snapshot(db, FRIDAY)
            self.assertEqual((version, len(raw)), (2, 8))
            save(db, 1, FRIDAY, version, raw, [], "Выходной")
        self.assertIn("manual", sync(document(), FRIDAY))
        with transaction() as db:
            self.assertEqual(lessons(db, FRIDAY), [])
            self.assertIsNone(bulletin(db, FRIDAY))

    def test_skip_past_malformed_and_unrelated(self):
        sync(document(), FRIDAY + timedelta(days=1))
        sync(document(ROWS[:1]), FRIDAY)
        with transaction() as db:
            self.assertEqual(calendar_revision(db), self.revision)
        sync(document(), FRIDAY)
        for row in (["218", "2", "", "Неизвестный", ""], ROWS[1], ["218", "0", "", "БЖ", ""],
                    ["218", "2", "БЖ", "нет", ""]):
            self.assertIn("ambiguous", sync(document([*ROWS, row]), FRIDAY))
        with self.assertRaises(ValueError):
            sync("<html>error</html>", FRIDAY)
        with transaction() as db:
            self.assertEqual(snapshot(db, FRIDAY)[1], 1)

    def test_confirm_withdrawal_only_when_table_still_present(self):
        pending = set()
        sync(document(), FRIDAY, pending)
        sync(document(ROWS[:1]), FRIDAY, pending)
        with transaction() as db:
            self.assertEqual(len(lessons(db, FRIDAY)), 7)
        sync(document(ROWS[:1]), FRIDAY, pending)
        with transaction() as db:
            self.assertEqual(len(lessons(db, FRIDAY)), 8)
            self.assertIsNone(bulletin(db, FRIDAY))

    def test_teacher_only_and_cancel_all(self):
        thursday = FRIDAY - timedelta(days=1)
        sync(document([["218", "7,8", "Физическая культура", "Физическая культура", "Тест Я."]], thursday), thursday)
        with transaction() as db:
            self.assertEqual(lessons(db, thursday)[-1]["teacher"], "Тест Я.")
        sync(document([["218", "1-8", "", "нет", ""]]), FRIDAY)
        with transaction() as db:
            self.assertEqual(lessons(db, FRIDAY), [])
            self.assertEqual(len(bulletin(db, FRIDAY)["changes"]), 8)

    @patch.dict(os.environ, NYX_PTK_GROUP="218", NYX_PTK_218_TEACHERS='{"pe":"Основной"}',
                NYX_PTK_BULLETINS='{"2026-12-21":{"rows":[["3,4,5","Физическая культура","С/З"],'
                                  '["6,7,8","нет",""]],"reminder":"Сдать долги"}}')
    def test_notice_until_official_substitution(self):
        day = date(2026, 12, 21)
        apply_notices(FRIDAY)
        apply_notices(day)
        pending = set()
        for _ in range(2):
            sync(document(ROWS[:1], day), day, pending)
        with transaction() as db:
            self.assertEqual(snapshot(db, day)[1], 1)
            rows = lessons(db, day)
            self.assertEqual([x["subject"] for x in rows], ["mss", "mss", "pe", "pe", "pe"])
            self.assertEqual(rows[-1]["end"], "13:45")
            self.assertEqual({(x["teacher"], x["room"]) for x in rows[2:]}, {("Основной", "Спортзал")})
            info = bulletin(db, day)
            self.assertEqual(info["reminder"], "Сдать долги")
            self.assertIsNone(info["url"])
            self.assertEqual([c["number"] for c in info["changes"] if not c["subject"]], [6, 7, 8])
        corrected = [["218", "3,4,5", "", "Физическая культура", "Замена С/З"],
                     ["218", "6,7,8", "", "нет", ""]]
        sync(document(corrected, day), day)
        apply_notices(day)
        with transaction() as db:
            self.assertEqual(snapshot(db, day)[1], 2)
            self.assertEqual(lessons(db, day)[2]["teacher"], "Замена")
            self.assertTrue(bulletin(db, day)["url"])
            self.assertEqual(bulletin(db, day)["reminder"], "Сдать долги")
        close_days(1, day + timedelta(days=1))
        with transaction() as db:
            self.assertEqual(len([r for r in records(db, 1) if r["data"]["date"] == str(day)]), 5)
