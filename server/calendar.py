from . import semester
import hashlib
import json
import os
from functools import lru_cache
from datetime import timedelta, datetime, date
from zoneinfo import ZoneInfo
from .db import ROOT

MSK = ZoneInfo("Europe/Moscow")
SCHEDULE = json.loads((ROOT / "data/schedule.json").read_text())
TERM_WEEKS = json.loads((ROOT / "data/semester-218.json").read_text())
BELLS = json.loads((ROOT / "data/bells.json").read_text())
SUBJECTS = {s["id"]: s for s in SCHEDULE["subjects"]}


def school_now():
    return datetime.now(MSK)


def minute(clock):
    h, m = map(int, clock.split(":"))
    return h * 60 + m


# Only confirmed dates for group 218. No end times or lesson attendance
# can be inferred from an exam start or a visit after the exam.
SPECIAL_DAYS = {
    "2026-12-22": [
        dict(kind="exam", title=SUBJECTS["mss"]["full"], start="10:00", room="27",
             code="ОП.02"),
        dict(kind="visit", title="Получение пропусков", when="После экзамена",
             note="Всей группой идём на завод за пропусками."),
    ],
    "2026-12-24": [
        dict(kind="exam", title=SUBJECTS["matved"]["full"], start="10:00", room="28",
             code="ОП.05", note="В ведомости указано 24 декабря, но день недели подписан как вторник. Уточни дату у куратора."),
    ],
    "2027-01-12": [
        dict(kind="practice", title="Начало практики на заводе", when="Время уточняется",
             note="Дни и время смен пока не подтверждены."),
    ],
}


def special_events(day, override=None):
    if override is not None or os.getenv("NYX_PTK_GROUP") != "218":
        return []
    return SPECIAL_DAYS.get(str(day), [])


def day_events(db, day):
    if not special_events(day):
        return []
    row = db.execute("SELECT body FROM public_calendar WHERE date=?", (str(day),)).fetchone()
    return special_events(day, json.loads(row[0]) if row else None)


def day_key(day):
    return ("mon", "tue", "wed", "thu", "fri", "sat", "sun")[day.weekday()]


def weekly_template(day):
    if not semester.new_term(day):
        return SCHEDULE["week"]
    return TERM_WEEKS.get(semester.FIRST, {})


def base_day(day):
    if semester.holiday(day) or special_events(day):
        return []
    return weekly_template(day).get(day_key(day), [])


def intervals(raw):
    for item in raw:
        start, end = item["start"], item["end"]
        pair = next((b for b in BELLS if b["start"] == start and b["end"] == end), None)
        slots = (
            [(start, pair["pause"]), (pair["resume"], end)] if pair and not item.get("single") else [(start, end)]
        )
        for a, b in slots:
            yield a, b, item


def lessons(db, day, *, profile_user_id=None):
    row = db.execute("SELECT body FROM public_calendar WHERE date=?", (str(day),)).fetchone()
    raw = json.loads(row[0]) if row else None
    catalog = subjects(db)
    if profile_user_id is not None:
        # A teacher on the actual slot (e.g. a substitute) wins over defaults.
        for profile in db.execute(
            "SELECT id,body FROM entries WHERE kind='subject' AND user_id=?",
            (profile_user_id,),
        ):
            teacher = json.loads(profile["body"]).get("teacher")
            if teacher and profile["id"] in catalog and not catalog[profile["id"]].get("teacher"):
                catalog[profile["id"]]["teacher"] = teacher
    return resolved_lessons(day, raw, catalog)


def resolved_lessons(day, raw, catalog):
    if semester.holiday(day):
        return []
    return [dict(date=str(day), start=a, end=b, subject=item["subjectId"],
                 title=catalog[item["subjectId"]]["short"],
                 room=item.get("room") or " / ".join(item.get("rooms", [])),
                 teacher=item.get("teacher") or catalog[item["subjectId"]].get("teacher", ""))
            for a,b,item in intervals(raw if raw is not None else base_day(day))]


def flag_conflicts(db, rows):
    marks = [r for r in rows if r["kind"] == "attendance"]
    if not marks:
        return rows
    dates = {m["data"]["date"] for m in marks}
    overrides = {r["date"]: json.loads(r["body"]) for r in db.execute(
        "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?", (min(dates),max(dates))
    ) if r["date"] in dates}
    slots = {}
    for day in dates:
        raw = [] if semester.holiday(day) else overrides.get(day)
        slots[day] = {(a,b,item["subjectId"]) for a,b,item in intervals(
            base_day(date.fromisoformat(day)) if raw is None else raw)}
    for row in marks:
        mark = row["data"]
        if (mark["start"],mark["end"],mark["subject"]) not in slots[mark["date"]]:
            row["schedule_conflict"] = True
    return rows


def day_range(start, count):
    return [start + timedelta(days=i) for i in range(count)]


@lru_cache(maxsize=1)
def teacher_defaults(raw):
    """Group-specific defaults live in the service config, outside the public app."""
    try:
        values = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    if not isinstance(values, dict):
        return {}
    return {key: name.strip() for key, name in values.items()
            if isinstance(name, str) and 0 < len(name.strip()) <= 120}


def subjects(db):
    result = {k: dict(v, teacher="", version=0) for k, v in SUBJECTS.items()}
    for row in db.execute("SELECT * FROM catalog"):
        result[row["id"]] = dict(json.loads(row["body"]), version=row["version"])
    defaults = teacher_defaults(os.getenv("NYX_SUBJECT_TEACHERS", "{}"))
    if os.getenv("NYX_PTK_GROUP") == "218":
        defaults = defaults | teacher_defaults(os.getenv("NYX_PTK_218_TEACHERS", "{}"))
    for key, name in defaults.items():
        if key in result and not (result[key].get("teacher") or "").strip():
            result[key]["teacher"] = name
    return result


def calendar_revision(db):
    history, catalog = db.execute(
        "SELECT (SELECT COALESCE(MAX(id),0) FROM schedule_history), "
        "(SELECT COALESCE(SUM(version),0) FROM catalog)"
    ).fetchone()
    defaults = os.getenv("NYX_SUBJECT_TEACHERS", "")
    if os.getenv("NYX_PTK_GROUP") == "218":
        defaults += json.dumps(TERM_WEEKS) + semester.LAST + semester.FIRST + os.getenv("NYX_PTK_218_TEACHERS", "") + os.getenv("NYX_PTK_BULLETINS", "")
    events = SPECIAL_DAYS if os.getenv("NYX_PTK_GROUP") == "218" else {}
    revision = hashlib.sha256((defaults + json.dumps(events)).encode()).hexdigest()[:16]
    return f"{history}-{catalog}-{revision}"
