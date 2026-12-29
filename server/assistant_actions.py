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


def prepare_marks(db, uid, args, clock, rows):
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
    return changes, preview


def attendance_proposal(db, uid, args, clock, rows):
    changes, preview = prepare_marks(db, uid, args, clock, rows)
    if not changes:
        raise ValueError("В журнале уже стоят такие отметки.")
    return propose(db, uid, Batch(calendar_revision=calendar_revision(db), changes=changes), marks=preview)


def check_duplicate(db, uid, change):
    """Two pending copies of a report must not create duplicate grades or completed work."""
    data = change.data
    if change.version or not data or not (
            change.kind == "grade" or (change.kind == "task" and data.get("done"))):
        return
    similar = db.execute(
        """SELECT body FROM entries WHERE user_id=? AND kind=?
           AND json_extract(body, '$.subject')=? AND json_extract(body, '$.title')=?""",
        (uid, change.kind, data["subject"], data["title"]),
    )
    for row in similar:
        item = json.loads(row[0])
        if change.kind == "task" or (item["date"], item["grade"]) == (data["date"], data["grade"]):
            raise HTTPException(409, "Такая запись уже появилась. Проверь данные и запроси изменения заново.")


def resolve(db, uid, proposal, *, accept):
    row = db.execute("SELECT body FROM proposals WHERE id=? AND user_id=? AND expires>?",
                     (proposal, uid, int(time.time()))).fetchone()
    if not row:
        raise HTTPException(409, "Предложение уже закрыто или истекло. Обнови чат.")
    if accept:
        body = json.loads(row[0])
        if "changes" in body:
            batch = Batch.model_validate(body)
            if batch.calendar_revision is not None and batch.calendar_revision != calendar_revision(db):
                raise HTTPException(409, "Расписание изменилось. Запроси отметки заново.")
            slots = {}
            for change in batch.changes:
                if change.kind in {"task", "grade"}:
                    check_duplicate(db, uid, change)
                    save_change(db, uid, change)
                    continue
                if change.kind != "attendance":
                    raise HTTPException(422, "Неизвестный вид изменения")
                mark = change.data
                day = date.fromisoformat(mark["date"])
                if day not in slots:
                    slots[day] = {(s["start"], s["end"], s["subject"]) for s in lessons(db, day)}
                if (mark["start"], mark["end"], mark["subject"]) not in slots[day]:
                    raise HTTPException(409, "Урок изменился. Обнови расписание.")
                save_change(db, uid, change)
        else:
            if "ride" in body:
                from .engine import planning_group, train_after
                change = Change.model_validate(body["ride"])
                data = change.data
                trip = train_after(planning_group(db, uid), date.fromisoformat(data["date"]), body["end"])
                if not trip or (trip["number"], trip["dep"], trip["leave"]) != (
                        data["number"], body["dep"], body["leave"]):
                    raise HTTPException(409, "Рейс изменился. Уточни время выхода ещё раз.")
            else:
                change = Change.model_validate(body)
            check_duplicate(db, uid, change)
            save_change(db, uid, change)
    db.execute("DELETE FROM proposals WHERE id=? AND user_id=?", (proposal, uid))
    audit(db, uid, "ai.applied" if accept else "ai.declined", dict(proposal=proposal))


def load_turns(db, uid, *, context=False, anchor=None):
    """Newest first. Refresh proposal states, even for messages created by older clients."""
    boundary = """AND id > COALESCE((
        SELECT json_extract(detail,'$.through') FROM audit
        WHERE user_id=? AND action='ai.style_reset' ORDER BY id DESC LIMIT 1
    ),0)""" if context else ""
    args = [uid, uid] if context else [uid]
    if anchor is not None:
        # A reply is scoped to the chosen turn, not unrelated subsequent messages.
        boundary += " AND id=?"
        args.append(anchor)
    rows = db.execute(
        f"SELECT id,at,question,answer,tools FROM chat WHERE user_id=? {boundary} ORDER BY id DESC LIMIT ?",
        (*args, 12 if context else 60),
    )
    turns = [dict(r, tools=json.loads(r["tools"])) for r in rows]
    if anchor is not None and not turns:
        raise HTTPException(409, "Сообщение недоступно для уточнения. Выбери другое или отправь вопрос отдельно.")
    actions = [c for t in turns for c in t["tools"] if c.get("proposal")]
    if actions:
        keys = json.dumps([c["proposal"] for c in actions])
        states = dict(db.execute(
            """SELECT json_extract(detail,'$.proposal'),substr(action,4) FROM audit
               WHERE user_id=? AND action IN ('ai.applied','ai.declined','ai.replaced')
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

def selected_history(db, uid, form):
    if not form.include_history:
        if form.reply_to is not None:
            raise HTTPException(422, "Включи историю для ответа на сообщение.")
        return []
    return load_turns(db, uid, context=True, anchor=form.reply_to)


def study_batch(db, uid, changes, marks=(), *, revision=None):
    """One reviewable unit. Only the server constructs the list of changes."""
    from .calendar import subjects
    catalog = subjects(db)
    parts = []
    for c in changes:
        if c.kind == "attendance":
            continue
        if c.kind not in {"task", "grade"} or not c.data:
            raise ValueError("Такое изменение нужно подтвердить отдельно.")
        data = c.data
        part = dict(kind=c.kind, title=data["title"], subject=catalog.get(data.get("subject"), {}).get("short"))
        if c.kind == "grade":
            part.update(grade=data["grade"], date=data["date"])
        else:
            part.update(due=data["due"], done=data.get("done", False), new=not c.version)
        parts.append(part)
    if marks and revision is None:
        revision = calendar_revision(db)
    return dict(name="study_batch", **propose(
        db, uid, Batch(calendar_revision=revision, changes=changes),
        parts=parts, marks=list(marks), count=len(parts) + int(bool(marks)),
    ))


def combine_reviews(db, uid, calls):
    """Coalesce independent, validated model proposals. Never trust model-supplied ids."""
    allowed = {"mark_attendance", "create_task", "update_task", "complete_task", "record_grade"}
    acts = [c for c in calls if c.get("proposal") and c["name"] in allowed]
    if len(acts) < 2:
        return calls
    changes, marks = [], []
    revisions = set()
    for c in acts:
        row = db.execute("SELECT body FROM proposals WHERE user_id=? AND id=? AND expires>?",
                         (uid, c["proposal"], int(time.time()))).fetchone()
        if not row:
            return calls
        body = json.loads(row[0])
        if "changes" in body:
            batch = Batch.model_validate(body)
            revisions.add(batch.calendar_revision)
            changes.extend(batch.changes)
            marks.extend(c.get("marks", []))
        else:
            changes.append(Change.model_validate(body))
    if len(revisions) > 1 or len({(c.kind, c.id) for c in changes}) != len(changes):
        return calls
    review = study_batch(db, uid, changes, marks, revision=next(iter(revisions), None))
    db.executemany("DELETE FROM proposals WHERE user_id=? AND id=?", [(uid, c["proposal"]) for c in acts])
    return [c for c in calls if c not in acts] + [review]
