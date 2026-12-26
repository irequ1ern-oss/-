"""Group 218. Unknown dates remain unscheduled until published."""
import os
import json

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


def is_personal_owner(user):
    from .auth import role
    owner = os.getenv("NYX_218_OWNER", "").strip()
    return bool(owner and user and role(user) == "Owner" and user["username"].casefold() == owner.casefold())


def placement(db, uid):
    row = db.execute("SELECT body FROM entries WHERE user_id=? AND kind='placement' AND id='default'",
                     (uid,)).fetchone()
    if row:
        return json.loads(row[0])
    # A preference belongs only to the configured owner, never to the group.
    user = db.execute("SELECT username,owner,admin FROM users WHERE id=?", (uid,)).fetchone()
    selected = is_personal_owner(user)
    return {"shift": "2" if selected else "", "days": []}


def describe(db, uid, day, slots):
    if not enabled():
        return None
    plan = placement(db, uid)
    row = db.execute("SELECT body FROM public_calendar WHERE date=?", (str(day),)).fetchone()
    state = status(day, slots, json.loads(row[0]) if row else None, plan)
    return dict(last=LAST, first=FIRST, status=state, plan=plan)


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
