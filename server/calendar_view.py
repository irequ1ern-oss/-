"""Read a bounded range of the shared timetable with the current user's marks."""
from . import semester, personal_rail, rail_watch
import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from .auth import current
from .calendar import calendar_revision, day_range, resolved_lessons, school_now, special_events, subjects
from .db import transaction
from .auto_attendance import catch_up

router = APIRouter(prefix="/api")


@router.get("/schedule/revision")
def get_revision(user=Depends(current)):
    with transaction() as db:
        result = {"revision":calendar_revision(db), "today":str(school_now().date()), "username":user["username"]}
        if personal_rail.eligible(user):
            result["rail_revision"] = rail_watch.snapshot.revision
            result["alarm_version"] = db.execute(
                "SELECT coalesce((SELECT version FROM notice_settings WHERE user_id=?),0)", (user["id"],)
            ).fetchone()[0]
        return result


@router.get("/study/calendar")
def calendar_period(start: date, end: date, user=Depends(current), include_slots: bool = False):
    days = (end - start).days + 1
    if include_slots and days > 7:
        raise HTTPException(422, "Для офлайн-копии выбери до семи дней")
    if not 1 <= days <= 42:
        raise HTTPException(422, "Выбери период от одного до 42 дней")
    now = school_now()
    today, clock = now.date(), now.strftime("%H:%M")
    catch_up(user, today)
    with transaction() as db:
        revision = calendar_revision(db)
        catalog = subjects(db)
        plan = semester.placement(db, user["id"]) if semester.enabled() else None
        overrides = {row["date"]: json.loads(row["body"]) for row in db.execute(
            "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?",
            (str(start), str(end)),
        )}
        marks = {}
        for row in db.execute(
            """SELECT body,automatic FROM entries WHERE user_id=? AND kind='attendance'
               AND json_extract(body, '$.date') BETWEEN ? AND ?""",
            (user["id"], str(start), str(end)),
        ):
            mark = json.loads(row["body"])
            marks[mark["date"], mark["start"], mark["end"], mark["subject"]] = (mark["status"], row["automatic"], mark.get("minutes_present"))
    result = []
    for day in day_range(start, days):
        key = str(day)
        items = resolved_lessons(day, overrides.get(key), catalog)
        events = special_events(day, overrides.get(key))
        state = semester.status(day, items, overrides.get(key), plan) if plan is not None else "scheduled"
        events = semester.personal_events(dict(status=state, plan=plan), events)
        ended = [l for l in items if day < today or day == today and l["end"] <= clock]
        marked = sum((key, l["start"], l["end"], l["subject"]) in marks for l in ended)
        counts = dict(present=0, absent=0, excused=0, pending=0, automatic=0)
        tracked = not user["attendance_from"] or key >= user["attendance_from"]
        for slot in items:
            value = marks.get((key, slot["start"], slot["end"], slot["subject"]))
            if value:
                status, automatic, _ = value
                counts[status if status in ("absent", "excused") else "present"] += 1
                counts["automatic"] += automatic
            elif tracked and slot in ended:
                counts["pending"] += 1
        result.append({
            **counts, "tracked": tracked, "state": state,
            "date": key, "lessons": len(items), "completed": len(ended), "marked": marked,
            "changed": overrides.get(key) is not None or any(e["kind"] != "practice" for e in events),
            "events": events,
            "start": items[0]["start"] if items else None,
            "end": items[-1]["end"] if items else None,
            "subjects": list(dict.fromkeys(l["title"] for l in items)),
        })
        if include_slots:
            # Offline packs project only the matching scheduled lessons. No notes,
            # account records or orphaned marks from a superseded timetable.
            slots = []
            for slot in items:
                value = marks.get((key, slot["start"], slot["end"], slot["subject"]))
                slots.append(dict(slot, status=value[0] if value else None,
                                  automatic=bool(value and value[1]),
                                  minutes_present=value[2] if value else None))
            result[-1]["slots"] = slots
    return {"days": result, "since": user["attendance_from"], "as_of": now.isoformat(timespec="minutes"),
            "username": user["username"], "revision": revision, "today": str(today)}


@router.get("/study/outlook")
def study_outlook(user=Depends(current)):
    """One bounded read for six editable weeks. No journal mutation or guessed classes."""
    now = school_now()
    today = now.date()
    dates = day_range(today, 42)
    with transaction() as db:
        catalog = subjects(db)
        plan = semester.placement(db, user["id"]) if semester.enabled() else None
        revision = calendar_revision(db)
        overrides = {row["date"]: json.loads(row["body"]) for row in db.execute(
            "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?",
            (str(today), str(dates[-1])),
        )}
    days = []
    for day in dates:
        raw = overrides.get(str(day))
        slots = resolved_lessons(day, raw, catalog)
        state = semester.status(day, slots, raw, plan) if plan is not None else "scheduled"
        events = semester.personal_events(dict(status=state, plan=plan), special_events(day, raw))
        days.append(dict(
            date=str(day), state=state, events=events,
            slots=[dict(start=s["start"], end=s["end"], subject=s["subject"]) for s in slots
                   if day != today or s["end"] > now.strftime("%H:%M")],
        ))
    return dict(username=user["username"], today=str(today), revision=revision, days=days)
