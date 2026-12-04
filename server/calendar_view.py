"""Read a bounded range of the shared timetable with the current user's marks."""
import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from .auth import current
from .calendar import calendar_revision, day_range, resolved_lessons, school_now, subjects
from .db import transaction

router = APIRouter(prefix="/api")


@router.get("/schedule/revision")
def get_revision(user=Depends(current)):
    with transaction() as db:
        return {"revision":calendar_revision(db), "today":str(school_now().date()), "username":user["username"]}


@router.get("/study/calendar")
def calendar_period(start: date, end: date, user=Depends(current)):
    days = (end - start).days + 1
    if not 1 <= days <= 42:
        raise HTTPException(422, "Выбери период от одного до 42 дней")
    now = school_now()
    today, clock = now.date(), now.strftime("%H:%M")
    with transaction() as db:
        catalog = subjects(db)
        overrides = {row["date"]: json.loads(row["body"]) for row in db.execute(
            "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?",
            (str(start), str(end)),
        )}
        marks = set()
        for row in db.execute(
            """SELECT body FROM entries WHERE user_id=? AND kind='attendance'
               AND json_extract(body, '$.date') BETWEEN ? AND ?""",
            (user["id"], str(start), str(end)),
        ):
            mark = json.loads(row["body"])
            marks.add((mark["date"], mark["start"], mark["end"], mark["subject"]))
    result = []
    for day in day_range(start, days):
        key = str(day)
        items = resolved_lessons(day, overrides.get(key), catalog)
        ended = [l for l in items if day < today or day == today and l["end"] <= clock]
        marked = sum((key, l["start"], l["end"], l["subject"]) in marks for l in ended)
        result.append({
            "date": key, "lessons": len(items), "completed": len(ended), "marked": marked,
            "changed": overrides.get(key) is not None,
            "start": items[0]["start"] if items else None,
            "end": items[-1]["end"] if items else None,
            "subjects": list(dict.fromkeys(l["title"] for l in items)),
        })
    return {"days": result, "as_of": now.isoformat(timespec="minutes")}
