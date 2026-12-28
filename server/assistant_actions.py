"""Single-use owner-scoped proposals. The model never writes to the journal."""
import json
import time
from datetime import date
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import Field

from .calendar import calendar_revision, lessons
from .db import audit
from .models import Clock, Model
from .workspace import Batch, Change, save_change


class MarkAttendance(Model):
    day: date
    starts: list[Clock] = Field(min_length=1, max_length=16)
    status: Literal["present", "absent", "late", "excused"]


def propose(db, uid, payload, **preview):
    key, stamp = str(uuid4()), int(time.time())
    db.execute("DELETE FROM proposals WHERE expires<=?", (stamp,))
    db.execute("INSERT INTO proposals VALUES(?,?,?,?)", (key, uid, payload.model_dump_json(), stamp + 3600))
    return dict(proposal=key, status="awaiting_confirmation", expires=stamp + 3600, **preview)


def attendance_proposal(db, uid, args, clock, rows):
    slots = {s["start"]: s for s in lessons(db, args.day, profile_user_id=uid)}
    marks = {r["id"]: r for r in rows if r["kind"] == "attendance"}
    changes, preview = [], []
    for start in sorted(set(args.starts)):
        if (args.day, start) > (clock.date(), clock.strftime("%H:%M")):
            raise ValueError("Можно отметить только начавшиеся уроки. Уточни дату или время.")
        slot = slots.get(start)
        if not slot:
            raise ValueError("На это время нет урока. Проверь расписание с учётом замен.")
        key = f"{args.day}.{start}"
        previous = marks.get(key)
        if previous and previous.get("schedule_conflict"):
            raise ValueError("Расписание изменилось. Сверь старую отметку в журнале.")
        before = previous["data"]["status"] if previous else None
        if before == args.status:
            continue
        data = dict(date=str(args.day), start=start, end=slot["end"], subject=slot["subject"], status=args.status)
        changes.append(Change(kind="attendance", id=key, version=previous["version"] if previous else 0, data=data))
        preview.append(dict(**data, before=before, title=slot["title"]))
    if not changes:
        raise ValueError("В журнале уже стоят такие отметки.")
    return propose(db, uid, Batch(calendar_revision=calendar_revision(db), changes=changes), marks=preview)


def resolve(db, uid, proposal, *, accept):
    row = db.execute("SELECT body FROM proposals WHERE id=? AND user_id=? AND expires>?",
                     (proposal, uid, int(time.time()))).fetchone()
    if not row:
        raise HTTPException(409, "Предложение уже закрыто или истекло. Обнови чат.")
    if accept:
        body = json.loads(row[0])
        if "changes" in body:
            batch = Batch.model_validate(body)
            if batch.calendar_revision != calendar_revision(db):
                raise HTTPException(409, "Расписание изменилось. Запроси отметки заново.")
            slots = {}
            for change in batch.changes:
                mark = change.data
                day = date.fromisoformat(mark["date"])
                if day not in slots:
                    slots[day] = {(s["start"], s["end"], s["subject"]) for s in lessons(db, day)}
                if (mark["start"], mark["end"], mark["subject"]) not in slots[day]:
                    raise HTTPException(409, "Урок изменился. Обнови расписание.")
                save_change(db, uid, change)
        else:
            save_change(db, uid, Change.model_validate(body))
    db.execute("DELETE FROM proposals WHERE id=? AND user_id=?", (proposal, uid))
    audit(db, uid, "ai.applied" if accept else "ai.declined", dict(proposal=proposal))


def load_turns(db, uid, *, context=False):
    """Newest first. Refresh proposal states, even for messages created by older clients."""
    boundary = """AND id > COALESCE((
        SELECT json_extract(detail,'$.through') FROM audit
        WHERE user_id=? AND action='ai.style_reset' ORDER BY id DESC LIMIT 1
    ),0)""" if context else ""
    rows = db.execute(
        f"SELECT id,at,question,answer,tools FROM chat WHERE user_id=? {boundary} ORDER BY id DESC LIMIT ?",
        (uid, uid, 12) if context else (uid, 60),
    )
    turns = [dict(r, tools=json.loads(r["tools"])) for r in rows]
    actions = [c for t in turns for c in t["tools"] if c.get("proposal")]
    if actions:
        keys = json.dumps([c["proposal"] for c in actions])
        states = dict(db.execute(
            """SELECT json_extract(detail,'$.proposal'),substr(action,4) FROM audit
               WHERE user_id=? AND action IN ('ai.applied','ai.declined')
               AND json_extract(detail,'$.proposal') IN (SELECT value FROM json_each(?))""", (uid, keys)))
        active = dict(db.execute(
            """SELECT id,expires FROM proposals WHERE user_id=? AND expires>?
               AND id IN (SELECT value FROM json_each(?))""", (uid, int(time.time()), keys)))
        for action in actions:
            key = action["proposal"]
            if key in active:
                action.update(status="awaiting_confirmation", expires=active[key])
            else:
                action["status"] = states.get(key, "expired")
    return turns
