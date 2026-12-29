"""Opt-in NYX reminders. Dates and triggers follow the Moscow school clock."""
import json
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field

from . import semester, shift_routes, personal_rail
from .auth import current
from .calendar import BELLS, MSK, day_events, lessons, minute, school_now
from .db import transaction
from .engine import planning_group, group, train_after, train_before
from .models import Clock, Model, Title

router = APIRouter(prefix="/api/oracle")


class Options(Model):
    changes: bool = False
    classes: bool = False
    departures: bool = False
    lead: Literal[5, 10, 15, 30, 60] = 15
    quiet: bool = True
    start: Clock = "22:00"
    end: Clock = "05:30"


class Update(Model):
    version: int = Field(ge=0)
    username: Title
    options: Options


class Seen(Model):
    username: Title
    through: int = Field(ge=1)


def owner(form, user):
    if user["username"] != form.username:
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")


def read_settings(db, user):
    row = db.execute("SELECT version,body FROM notice_settings WHERE user_id=?", (user["id"],)).fetchone()
    return dict(username=user["username"], version=row["version"] if row else 0,
                options=json.loads(row["body"]) if row else Options().model_dump())


@router.get("/settings")
def settings(user=Depends(current)):
    with transaction() as db:
        return read_settings(db, user)


@router.post("/settings")
def update(form: Update, user=Depends(current)):
    owner(form, user)
    prefs = form.options
    if prefs.quiet and prefs.start == prefs.end:
        raise HTTPException(422, "Выбери разное время начала и конца тихих часов.")
    uid = user["id"]
    with transaction(True) as db:
        previous = read_settings(db, user)
        if form.version != previous["version"]:
            raise HTTPException(409, "Настройки изменились на другом устройстве. Обнови страницу.")
        # Do not announce old revisions on initial opt-in or after a pause.
        latest = db.execute("SELECT coalesce(max(id),0) FROM schedule_history").fetchone()[0]
        keep = prefs.changes and previous["options"]["changes"]
        db.execute("""INSERT INTO notice_settings VALUES(?,?,?,?)
                      ON CONFLICT(user_id) DO UPDATE SET version=excluded.version, body=excluded.body,
                      schedule_cursor=CASE WHEN ? THEN schedule_cursor ELSE excluded.schedule_cursor END""",
                   (uid, form.version + 1, prefs.model_dump_json(), latest, keep))
        for kind in ("changes", "classes", "departures"):
            if not getattr(prefs, kind):
                db.execute("""DELETE FROM push_queue WHERE notice IN
                             (SELECT id FROM notices WHERE user_id=? AND event LIKE ?)""", (uid, "nyx:" + kind + ":%"))
        return read_settings(db, user)


@router.post("/seen")
def seen(form: Seen, user=Depends(current)):
    owner(form, user)
    with transaction(True) as db:
        db.execute("UPDATE notices SET seen=1 WHERE user_id=? AND id<=? AND seen=0", (user["id"], form.through))
    return {"ok": True}


def enqueue(db, uid, event, title, stamp, target=None, expires=None):
    row = db.execute("""INSERT OR IGNORE INTO notices(user_id,event,at,title,target_day,valid_until)
                      VALUES(?,?,?,?,?,?)""",
                     (uid, event, stamp.isoformat(timespec="seconds"), title, target, expires))
    if row.rowcount:
        db.execute("""INSERT INTO push_queue(notice,endpoint,available)
                      SELECT ?,endpoint,0 FROM push_devices WHERE user_id=?""", (row.lastrowid, uid))
    return row.rowcount


def silent(opts, at):
    if not opts.quiet:
        return False
    start, end = minute(opts.start), minute(opts.end)
    return start <= at < end if start <= end else at >= start or at < end


def updates(db, uid, cursor, stamp, latest):
    if latest <= cursor:
        return
    today = str(stamp.date())
    # Several published edits to the same date during quiet hours become a single notice.
    for day, revision in db.execute("""SELECT day,max(id) FROM schedule_history
            WHERE id>? AND day>=? GROUP BY day ORDER BY day DESC""", (cursor, today)):
        when = datetime.fromisoformat(day).date()
        if semester.holiday(when):
            continue
        label = "Сегодня" if day == today else when.strftime("%d.%m")
        slots = lessons(db, when)
        from .substitutions import bulletin
        changes = (bulletin(db, when) or {}).get("changes", [])
        detail = "изменения в расписании"
        if changes:
            first = changes[0]
            detail = ("замена" if first["subject"] else "отмена") + " в " + first["start"]
            if len(changes) > 1:
                detail += f" и ещё {len(changes) - 1}"
        elif slots:
            detail += " · начало в " + slots[0]["start"]
        enqueue(db, uid, f"nyx:changes:{day}:{revision}", label + " · " + detail, stamp, day,
                int((stamp + timedelta(hours=2)).timestamp()))
    db.execute("UPDATE notice_settings SET schedule_cursor=? WHERE user_id=?", (latest, uid))


def moments(db, uid, day, opts, routes):
    slots = lessons(db, day)
    term = semester.describe(db, uid, day, slots)
    practice = term and term["status"] == "practice"
    plan = semester.placement(db, uid, with_route=True) if practice else {}
    first = minute(slots[0]["start"]) if slots else None
    end = minute(slots[-1]["end"]) if slots else None
    if practice:
        first = minute(plan["start"]) if plan.get("start") else None
        end = minute(plan["end"]) if plan.get("end") else None
        if first is not None and opts.classes:
            yield "classes", first, "Практика", "shift"
    else:
        for i, slot in enumerate(slots if opts.classes else []):
            prior = slots[i - 1] if i else None
            if (prior and prior["subject"] == slot["subject"] and prior["room"] == slot["room"]
                    and any(b["start"] == prior["start"] and b["resume"] == slot["start"] for b in BELLS)):
                continue
            yield "classes", minute(slot["start"]), slot["title"], slot["start"]
        for item in day_events(db, day):
            if item.get("kind") == "exam" and item.get("start"):
                exam = minute(item["start"])
                first = min(exam, first) if first is not None else exam
                if opts.classes:
                    yield "classes", exam, "Экзамен · " + item["title"], item["start"]
    if not opts.departures:
        return
    outbound = inbound = None
    selected_in = None
    direct = next((p for p in routes["commute"] if p["mode"] == "duration"), None)
    if practice:
        rides = shift_routes.routes(routes, day, plan)
        inbound, outbound = shift_routes.timing(plan, rides)
        for way in ("in", "out"):
            if rides[way]:
                yield "departures", rides[way][0]["dep"], "Электричка", "rail-" + way
    elif direct:
        if first is not None and direct.get("inbound_minutes") is not None:
            inbound = first - direct["inbound_minutes"]
        if direct.get("outbound_minutes") is not None:
            outbound = end
    else:
        selected_in = personal_rail.saved_alarm(routes, day, "in")
        selected_out = personal_rail.saved_alarm(routes, day, "out")
        if selected_in:
            inbound, service = selected_in
            yield "departures", service, "Электричка", "rail-in"
        elif first is not None:
            arrival = train_before(routes, day, first)
            if arrival:
                inbound = arrival.get("leave")
                yield "departures", arrival["dep"], "Электричка", "rail-in"
        if selected_out:
            outbound, service = selected_out
            yield "departures", service, "Электричка", "rail-out"
        elif end is not None:
            train = train_after(routes, day, end)
            if train:
                outbound = max(end, train["leave"])
                yield "departures", train["dep"], "Электричка", "rail-out"
    if inbound is not None:
        schedule = plan if practice else (routes["commute"] or [{}])[0]
        ready = schedule.get("ready_minutes", 0)
        if ready > opts.lead:
            yield "departures", inbound - ready, "Пора собираться", "ready"
        label = "Выход из дома" if selected_in else "Выход на практику" if practice else "Выход на занятия"
        yield "departures", inbound, label, "in"
    if outbound is not None:
        yield "departures", outbound, "Выход домой", "out"


def routes_for(db, uid, start, days):
    rows = db.execute("""SELECT kind,id,body FROM entries
                         WHERE user_id=? AND kind IN ('trip','travel','commute','shift_ride','ride_alarm')
                         AND (kind NOT IN ('trip','shift_ride','ride_alarm') OR json_extract(body,'$.date') BETWEEN ? AND ?)""",
                      (uid, str(max(start, date.min + timedelta(days=1)) - timedelta(days=1)), str(start + timedelta(days=days))))
    return planning_group(db, uid, [dict(kind=kind, id=key, data=json.loads(body)) for kind, key, body in rows])


def alarm_lead(opts, slot):
    if slot == "ready":
        return 0
    return min(opts.lead, 10) if slot.startswith("rail-") else opts.lead


def reminder_text(kind, slot):
    if slot == "ready":
        return "Пора собираться"
    if slot.startswith("rail-"):
        return "Скоро отправление"
    return "Скоро занятие" if kind == "classes" else "Скоро выходить"


def process_alerts(db, stamp):
    stamp = stamp.astimezone(MSK) if stamp.tzinfo else stamp.replace(tzinfo=MSK)
    at = stamp.hour * 60 + stamp.minute
    latest = db.execute("SELECT coalesce(max(id),0) FROM schedule_history").fetchone()[0]
    for row in db.execute("""SELECT n.* FROM notice_settings n JOIN users u ON n.user_id=u.id
                             WHERE u.blocked=0 AND u.must_change=0"""):
        uid = row["user_id"]
        opts = Options.model_validate_json(row["body"])
        if silent(opts, at):
            continue
        if opts.changes:
            updates(db, uid, row["schedule_cursor"], stamp, latest)
        if not (opts.departures or opts.classes):
            continue
        routes = routes_for(db, uid, stamp.date() - timedelta(days=1), 4) if opts.departures else group([])
        # A train home can leave after midnight. An early shift may need a previous-day alarm.
        offsets = range(-1, 3) if opts.departures else range(2 if at >= 1440 - opts.lead else 1)
        for offset in offsets:
            day = stamp.date() + timedelta(days=offset)
            midnight = datetime.combine(day, time(), MSK)
            for kind, mins, label, slot in moments(db, uid, day, opts, routes):
                moment = midnight + timedelta(minutes=mins)
                planned = moment - timedelta(minutes=alarm_lead(opts, slot))
                # After sleep, permit five minutes for a packing prompt but never replay expired trips.
                expiry = moment + timedelta(minutes=5) if slot == "ready" else moment
                if not planned <= stamp < expiry:
                    continue
                if silent(opts, planned.hour * 60 + planned.minute):
                    continue
                key = f"nyx:{kind}:{day}:{slot}:{mins}"
                enqueue(db, uid, key, label + " · " + moment.strftime("%H:%M"),
                        stamp, str(day), int(expiry.timestamp()))


class Week(Model):
    username: Title
    version: int = Field(ge=0)
    start: date


def calendar_text(text):
    return " ".join(text.split()).replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;")


def fold(line):
    # iCalendar folds at 75 octets, without splitting a Cyrillic character.
    length = 0
    for char in line:
        width = len(char.encode("utf-8"))
        if length + width > 75:
            yield "\r\n "
            length = 1
        length += width
        yield char
    yield "\r\n"


def utc(value):
    return value.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


@router.post("/calendar")
def calendar_week(form: Week, user=Depends(current)):
    """One local snapshot. No public feed, account token or background calendar access."""
    owner(form, user)
    stamp = school_now()
    start = form.start
    if start < stamp.date() or start > date.max - timedelta(days=8):
        raise HTTPException(422, "Выбери сегодняшнюю или будущую дату.")
    with transaction() as db:
        prefs = read_settings(db, user)
        if form.version != prefs["version"]:
            raise HTTPException(409, "Настройки изменились. Обнови страницу.")
        opts = Options.model_validate(prefs["options"])
        routes = routes_for(db, user["id"], start, 7) if opts.departures else group([])
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//NYX//Study reminders//RU", "CALSCALE:GREGORIAN"]
        events = alarms = 0
        for offset in range(7):
            day = start + timedelta(days=offset)
            midnight = datetime.combine(day, time(), MSK)
            for kind, mins, label, slot in moments(db, user["id"], day, opts, routes):
                instant = midnight + timedelta(minutes=mins)
                if instant <= stamp:
                    continue
                lead = alarm_lead(opts, slot)
                remind = instant - timedelta(minutes=lead)
                events += 1
                # Point-in-time reminders do not imply an exam or travel duration.
                lines += ["BEGIN:VEVENT", f"UID:nyx-{day}-{kind}-{slot.replace(':', '')}@nyx.local",
                          "DTSTAMP:" + utc(stamp), "DTSTART:" + utc(instant),
                          "SUMMARY:" + calendar_text(label), "TRANSP:TRANSPARENT", "CLASS:PRIVATE"]
                if remind > stamp and not silent(opts, remind.hour * 60 + remind.minute):
                    alarms += 1
                    text = reminder_text(kind, slot)
                    trigger = f"-PT{lead}M" if lead else "PT0S"
                    lines += ["BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:" + trigger,
                              "DESCRIPTION:NYX · " + text, "END:VALARM"]
                lines.append("END:VEVENT")
        lines.append("END:VCALENDAR")
    data = "".join(part for line in lines for part in fold(line)) if events else None
    return dict(data=data, events=events, alarms=alarms)
