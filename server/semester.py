"""Group 218. Unknown dates remain unscheduled until published."""
import os
import json
from datetime import date, timedelta

LAST = "2026-12-24"
FIRST = "2027-01-12"
DAYS = ("Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс")


def enabled():
    return os.getenv("NYX_PTK_GROUP") == "218"


def holiday(day):
    return enabled() and LAST < str(day) < FIRST


def new_term(day):
    return enabled() and str(day) >= FIRST


def lower_bound(day):
    return FIRST if new_term(day) else ""


def grade_day(grade):
    """A later retake of a closed term replaces that mark, never the new term's average."""
    current = grade["date"]
    if current > LAST and grade.get("previous") and enabled():
        original = grade["previous"][0]["date"]
        if original <= LAST:
            return original
    return current


def is_personal_owner(user):
    from .auth import role
    owner = os.getenv("NYX_218_OWNER", "").strip()
    return bool(owner and user and role(user) == "Owner" and user["username"].casefold() == owner.casefold())


def placement(db, uid, *, with_route=False):
    row = db.execute("SELECT body FROM entries WHERE user_id=? AND kind='placement' AND id='default'",
                     (uid,)).fetchone()
    if row:
        plan = json.loads(row[0])
        if not with_route:
            for key in ("to_site", "from_site", "route_note", "rail", "ready_minutes", "site_minutes",
                        "home_minutes", "margin", "boarding"):
                plan.pop(key, None)
        return plan
    # A preference belongs only to the configured owner, never to the group.
    user = db.execute("SELECT username,owner,admin FROM users WHERE id=?", (uid,)).fetchone()
    selected = is_personal_owner(user)
    return {"shift": "2" if selected else "", "days": []}


def upcoming(db, plan, today):
    """Five personal dates, subject to the same calendar overrides as the journal."""
    first = date.fromisoformat(FIRST)
    since = date.fromisoformat(plan.get("since") or FIRST)
    until = date.fromisoformat(plan["until"]) if plan.get("until") else date.max
    start = max(today, first, since)
    candidates = [first] if today <= first else []
    if plan.get("days") and start <= until:
        for offset in range(min(56, (until - start).days + 1)):
            day = start + timedelta(days=offset)
            if day != first and DAYS[day.weekday()] in plan["days"]:
                candidates.append(day)
    if not candidates:
        return []
    from .calendar import base_day
    published = {row[0] for row in db.execute(
        "SELECT date FROM public_calendar WHERE date BETWEEN ? AND ?",
        (str(candidates[0]), str(candidates[-1])),
    )}
    result = []
    for day in candidates:
        if str(day) not in published and status(day, base_day(day), None, plan) == "practice":
            result.append(str(day))
            if len(result) == 5:
                break
    return result


def describe(db, uid, day, slots, *, schedule_from=None):
    if not enabled():
        return None
    plan = placement(db, uid, with_route=schedule_from is not None)
    row = db.execute("SELECT body FROM public_calendar WHERE date=?", (str(day),)).fetchone()
    state = status(day, slots, json.loads(row[0]) if row else None, plan)
    result = dict(last=LAST, first=FIRST, status=state, plan=plan)
    if schedule_from is not None:
        result["upcoming"] = upcoming(db, plan, schedule_from)
    return result


def status(day, slots, raw, plan):
    if holiday(day):
        return "break"
    if not new_term(day) or slots:
        return "scheduled"
    from .calendar import day_key, weekly_template
    if raw is not None or (str(day) != FIRST and day_key(day) in weekly_template(day)):
        return "off"
    if str(day) == FIRST or (DAYS[day.weekday()] in plan.get("days", [])
                             and plan.get("since", FIRST) <= str(day) <= (plan.get("until") or "9999-12-31")):
        return "practice"
    return "pending"


def personal_events(info, events):
    if not info or info["status"] != "practice":
        return events
    p = info["plan"]
    shift = p.get("shift")
    label = ("Смена " + shift) if shift else "Смена не выбрана"
    start, end = p.get("start"), p.get("end")
    return [dict(kind="practice", title=p.get("title") or "Практика на заводе",
                 when=label + (" · " + start + ("–" + end if end else "") if start else ""),
                 **({"start": start} if start else {}),
                 note=label + (". По личному графику." if start else ". Время уточняется.") +
                      " До публикации уроков пропуски не начисляются.")]


def planned_days(db, plan):
    """Count only known shifts. Open-ended calendars have no invented denominator."""
    if not plan.get("until") or not plan.get("days"):
        return None
    from .calendar import base_day
    start = date.fromisoformat(plan.get("since") or FIRST)
    end = date.fromisoformat(plan["until"])
    span = (end - start).days
    if not 0 <= span <= 366:
        return None
    published = {r[0] for r in db.execute(
        "SELECT date FROM public_calendar WHERE date BETWEEN ? AND ?", (str(start), str(end)))}
    result = []
    for i in range(span + 1):
        day = start + timedelta(days=i)
        if str(day) not in published and status(day, base_day(day), None, plan) == "practice":
            result.append(str(day))
    return result
