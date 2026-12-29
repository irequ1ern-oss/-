"""One private route. Never add its stations to schemas, shared calendars or exports."""
import logging
import os
from urllib.parse import urlencode, urlsplit

from . import rail_calendar, semester
from .db import transaction
from .models import Travel


def eligible(user):
    # The deployment's designated owner and this particular account must agree.
    return (semester.enabled() and semester.is_personal_owner(user)
            and user["username"].casefold() == "requiem" and not user["blocked"])


def feed_allowed(user):
    if semester.enabled() or os.getenv("NYX_218_OWNER", "").strip():
        return eligible(user)
    return True  # Non-personal installations can still use their shared transport feed.


def feed_url(user):
    if not feed_allowed(user):
        return ""
    url = os.getenv("TRANSIT_FEED_URL", "").strip()
    try:
        parts = urlsplit(url)
        return url if parts.scheme == "https" and parts.hostname else ""
    except ValueError:
        return ""


def settings():
    return Travel(station="Финляндский вокзал", destination="Невская Дубровка",
                  metro=28, walk=12, cushion=20, boarding=15).model_dump()


def profile(user, day, g):
    if not eligible(user):
        return None

    def link(origin, destination):
        return "https://rasp.yandex.ru/search/suburban/?" + urlencode(
            {"fromId": origin, "toId": destination, "when": day.isoformat()}
        )

    home, city = "s9603881", "s9602497"
    result = {"defaults": settings(), "out": link(city, home), "in": link(home, city)}
    watch = g.get("_personal_calendar")
    if watch:
        result["watch"] = watch.status(day)
    if watch and rail_calendar.START <= day < rail_calendar.LIMIT:
        result["timetable"] = dict(
            as_of=rail_calendar.AS_OF,
            weekend=rail_calendar.weekend(day),
            services=[dict(id=rail_calendar.base_id(t), data=t)
                      for t in watch.resolve(day, g["trip"])],
        )
    return result


def lookup(db, uid):
    return db.execute("SELECT id,username,admin,owner,blocked FROM users WHERE id=?", (uid,)).fetchone()


def check():
    if not semester.enabled():
        return
    with transaction() as db:
        count = sum(eligible(u) for u in db.execute(
            "SELECT username,admin,owner,blocked FROM users WHERE owner=1 AND admin=1 AND blocked=0"))
    from .calendar import school_now
    size = sum(1 for _ in rail_calendar.baseline(school_now().date(), []))
    logging.getLogger("uvicorn.error").info(
        "NYX personal commute eligible accounts=%d baseline services=%d", count, size)


def saved_alarm(g, day, way):
    """Alarm for a chosen service, never a frozen departure minute."""
    if not g.get("_personal_calendar"):
        return None
    r = next((a for a in g["ride_alarm"] if a["date"] == str(day) and a["direction"] == way), None)
    if not r:
        return None
    from .engine import services, travel_config
    t = next((t for t in services(g, day, way) if t["number"] == r["number"]), None)
    if not t:
        return None
    route = travel_config(g)
    access = route["last_mile"] if way == "in" else route["walk"] + route["metro"]
    if access is None:
        return None
    return t["dep"] - access - route["cushion"], t["dep"]
