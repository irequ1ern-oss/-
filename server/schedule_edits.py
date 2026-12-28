"""Versioned shared timetable edits. A move and its reversal each commit both dates together."""
from . import semester
import json
from datetime import date
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field

from .auth import current, schedule_editor
from .calendar import BELLS, base_day, intervals, minute, subjects
from .db import audit, now, transaction
from .models import Clock, Model

router = APIRouter(prefix="/api")


class Interval(Model):
    start: Clock
    end: Clock
    subjectId: str
    teacher: str = Field(default="", max_length=120)
    room: str = Field(default="", max_length=100)
    rooms: list[str] = Field(default_factory=list, max_length=8)
    single: bool = False


class CalendarDay(Model):
    reason: str = Field(default="", max_length=300)
    day: date
    version: int = Field(ge=0)
    lessons: list[Interval] | None = Field(max_length=32)


class Move(Model):
    day: date
    target_day: date
    version: int = Field(ge=0)
    target_version: int = Field(ge=0)
    start: Clock
    target_start: Clock
    scope: Literal["lesson", "pair"]
    reason: str = Field(default="", max_length=300)


class MoveId(Model):
    move_id: str = Field(pattern=r"^[a-f0-9]{32}$")


def snapshot(db, day):
    row = db.execute("SELECT body,version FROM public_calendar WHERE date=?", (str(day),)).fetchone()
    return (json.loads(row["body"]), row["version"]) if row else (None, 0)


def checked(db, day, expected):
    body, version = snapshot(db, day)
    if version != expected:
        raise HTTPException(409, "Расписание изменилось. Обнови обе даты перед повтором.")
    return body


def validate(items, catalog):
    if items is None:
        return
    if len(items) > 32:
        raise HTTPException(422, "На одну дату можно назначить до 32 интервалов")
    previous = ""
    for item in items:
        if item["subjectId"] not in catalog or item["end"] <= item["start"] or item["start"] < previous:
            raise HTTPException(422, "Проверь предмет, порядок и пересечения уроков")
        previous = item["end"]


def save(db, uid, day, version, raw, new, reason, **event):
    if new and semester.holiday(day):
        raise HTTPException(422, "На каникулах занятия не назначаются")
    detail = dict(day=str(day), version=version+1, previous=raw, lessons=new, reason=reason, **event)
    if uid is not None:
        audit(db, uid, "calendar", detail)
    db.execute("INSERT INTO schedule_history(day,author_id,at,move_id,detail) VALUES(?,?,?,?,?)",
               (str(day), uid, now(), event.get("move_id"), json.dumps(detail, ensure_ascii=False)))
    # Invalidate queued reminders even if the recipient opted out of change alerts.
    db.execute("""DELETE FROM push_queue WHERE notice IN
                  (SELECT id FROM notices WHERE target_day=? AND event LIKE 'nyx:%')""", (str(day),))
    db.execute(
        "INSERT OR REPLACE INTO public_calendar VALUES(?,?,?,?)",
        (str(day), version + 1, json.dumps(new, ensure_ascii=False), now()),
    )


@router.get("/calendar")
def calendar_changes(user=Depends(current)):
    with transaction() as db:
        return [dict(date=r["date"], version=r["version"], lessons=json.loads(r["body"]))
                for r in db.execute("SELECT * FROM public_calendar ORDER BY date")]


@router.post("/calendar")
def change_calendar(form: CalendarDay, user=Depends(schedule_editor)):
    items = None if form.lessons is None else [l.model_dump(exclude_defaults=True) for l in form.lessons]
    with transaction(True) as db:
        raw = checked(db, form.day, form.version)
        validate(items, subjects(db))
        save(db, user["id"], form.day, form.version, raw, items, form.reason)
    return {"saved": True}


@router.get("/admin/day")
def admin_day(day: date, user=Depends(schedule_editor)):
    with transaction() as db:
        raw, version = snapshot(db, day)
        original = base_day(day)
        return dict(version=version, lessons=original if raw is None else raw, original=original)


@router.get("/schedule/changes")
def schedule_history(day: date, user=Depends(current)):
    with transaction() as db:
        return [dict(at=r["at"], author=r["username"], **json.loads(r["detail"])) for r in db.execute(
            """SELECT a.at,a.detail,CASE WHEN json_extract(a.detail,'$.source')='ptk-218' THEN 'ПТК'
                 ELSE COALESCE(u.username,'Удалённый аккаунт') END AS username
               FROM schedule_history a LEFT JOIN users u ON u.id=a.author_id
               WHERE a.day=? ORDER BY a.id DESC LIMIT 100""", (str(day),))]


def expanded(day, raw):
    return [dict(item, start=a, end=b, single=True)
            for a,b,item in intervals(base_day(day) if raw is None else raw)]


def clock(value):
    if not 0 <= value < 24 * 60:
        raise HTTPException(422, "Урок должен помещаться в выбранную дату")
    return f"{value // 60:02}:{value % 60:02}"


def relocated(items, form):
    first = next((i for i in items if i["start"] == form.start), None)
    if not first:
        raise HTTPException(409, "Исходный урок больше не найден")
    if form.scope == "lesson":
        end = minute(form.target_start) + minute(first["end"]) - minute(first["start"])
        return [first], [dict(first, start=form.target_start, end=clock(end))]
    origin = next((b for b in BELLS if b["start"] <= first["start"] and first["end"] <= b["end"]), None)
    dest = next((b for b in BELLS if b["start"] == form.target_start), None)
    if not origin or not dest:
        raise HTTPException(422, "Для пары выбери интервал расписания звонков")
    selected = [i for i in items if origin["start"] <= i["start"] and i["end"] <= origin["end"]]
    if len(selected) < 2:
        raise HTTPException(422, "В этом интервале один урок. Выбери перенос урока.")
    moved = []
    for item in selected:
        anchor = "start" if item["end"] <= origin["pause"] else "resume"
        limit = "pause" if anchor == "start" else "end"
        if item["start"] < origin[anchor]:
            raise HTTPException(422, "Урок пересекает перемену. Для нестандартного интервала выбери перенос урока.")
        delta = minute(dest[anchor]) - minute(origin[anchor])
        start, end = clock(minute(item["start"]) + delta), clock(minute(item["end"]) + delta)
        if end > dest[limit]:
            raise HTTPException(422, "Урок не помещается между выбранными звонками")
        moved.append(dict(item, start=start, end=end))
    return selected, moved


def move_plan(db, form):
    if form.day == form.target_day:
        raise HTTPException(422, "Выбери другую дату. Время внутри дня меняется в редакторе.")
    raw = checked(db, form.day, form.version)
    target_raw = checked(db, form.target_day, form.target_version)
    source = expanded(form.day, raw)
    removed, added = relocated(source, form)
    starts = {slot["start"] for slot in removed}
    remainder = [s for s in source if s["start"] not in starts]
    occupied = expanded(form.target_day, target_raw)
    catalog = subjects(db)
    for new in added:
        clash = next((s for s in occupied if s["start"] < new["end"] and new["start"] < s["end"]), None)
        if clash:
            title = catalog[clash["subjectId"]]["short"]
            raise HTTPException(422, f"На выбранной дате {clash['start']}–{clash['end']} уже стоит {title}. Выбери другое время.")
    destination = sorted(occupied + added, key=lambda s:s["start"])
    validate(destination, catalog)
    return raw, target_raw, remainder, destination, removed, added


@router.post("/calendar/move-preview")
def preview_move(form: Move, user=Depends(schedule_editor)):
    with transaction() as db:
        *_, removed, added = move_plan(db, form)
        return {"removed": removed, "added": added}


@router.post("/calendar/move")
def move(form: Move, user=Depends(schedule_editor)):
    with transaction(True) as db:
        raw, target_raw, remainder, destination, removed, added = move_plan(db, form)
        move_id = uuid4().hex
        for day, version, previous, updated, other in (
            (form.day, form.version, raw, remainder, form.target_day),
            (form.target_day, form.target_version, target_raw, destination, form.day),
        ):
            save(db, user["id"], day, version, previous, updated, form.reason,
                 move_id=move_id, operation="move", linked_day=str(other))
    return {"move_id": move_id}


@router.post("/calendar/undo-move")
def undo_move(form: MoveId, user=Depends(schedule_editor)):
    with transaction(True) as db:
        events = [json.loads(row[0]) for row in db.execute(
            """SELECT detail FROM schedule_history WHERE move_id=?
               AND json_extract(detail,'$.operation')='move'""", (form.move_id,))]
        if len(events) != 2:
            raise HTTPException(404, "Перенос не найден")
        for event in events:
            day = event["day"]
            raw = checked(db, day, event["version"])
            save(db, user["id"], day, event["version"], raw, event["previous"],
                 "Отмена переноса", move_id=form.move_id, operation="undo_move", linked_day=event["linked_day"])
    return {"saved": True}
