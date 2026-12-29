"""Notes use the subject and the exact slot, never a teacher name or a public post."""
import unittest
from unittest.mock import patch

from . import test_alerts as fixture
from .models import Note


class NotebookTests(unittest.TestCase):
    who = fixture.Delivery.who

    def setUp(self):
        fixture.Delivery.setUp(self)
        self.slot = self.desk()["lessons"][0]
        self.note = dict(title="Сталь", text="Личная запись", subject=self.slot["subject"],
                         lesson=fixture.DAY + "." + self.slot["start"])

    def desk(self):
        return self.c.get("/api/workspace?day=" + fixture.DAY).json()

    def save(self, data, version=0):
        return self.c.post("/api/changes", json=dict(username=self.user, changes=[
            dict(kind="note", id="n", version=version, data=data)]))

    def test_existing_unlinked_note_and_exact_origin(self):
        self.assertEqual(Note(title="Общее").lesson, "")
        self.assertEqual(self.save(self.note).status_code, 200)
        notes = [r for r in self.desk()["records"] if r["kind"] == "note"]
        self.assertEqual(notes[0]["data"]["lesson"], self.note["lesson"])
        self.who(2)
        self.assertFalse(any(r["kind"] == "note" for r in self.desk()["records"]))
        self.assertEqual(self.save(dict(self.note, title="Моя копия")).status_code, 200)
        self.who(1)
        self.assertEqual(self.save(self.note).status_code, 409)
        self.assertEqual(self.save(dict(self.note, lesson="", subject=""), 1).status_code, 200)

    def test_wrong_or_replaced_slot_is_never_relinked(self):
        for lesson in ("2026-02-31.09:00", "2026-12-16.24:59", "2026-12-16.08:59"):
            self.assertEqual(self.save(dict(self.note, lesson=lesson)).status_code, 422)
        self.assertEqual(self.save(dict(self.note, subject="")).status_code, 422)
        with patch("server.workspace.lessons", return_value=[dict(self.slot, subject="other")]):
            self.assertEqual(self.save(self.note).status_code, 422)
        self.assertEqual(self.save(self.note).status_code, 200)
        with patch("server.workspace.lessons", return_value=[]):
            self.assertEqual(self.save(dict(self.note, text="Дополнение"), 1).status_code, 200)
