"""One private route. Never add its stations to schemas, shared calendars or exports."""
import logging
import os
from urllib.parse import urlencode, urlsplit

from . import semester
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


def profile(user, day):
    if not eligible(user):
        return None

    def link(origin, destination):
        return "https://rasp.yandex.ru/search/suburban/?" + urlencode(
            {"fromId": origin, "toId": destination, "when": day.isoformat()}
        )

    home, city = "s9603881", "s9602497"
    return {"defaults": settings(), "out": link(city, home), "in": link(home, city)}


def lookup(db, uid):
    return db.execute("SELECT id,username,admin,owner,blocked FROM users WHERE id=?", (uid,)).fetchone()


def check():
    if not semester.enabled():
        return
    with transaction() as db:
        count = sum(eligible(u) for u in db.execute(
            "SELECT username,admin,owner,blocked FROM users WHERE owner=1 AND admin=1 AND blocked=0"))
    logging.getLogger("uvicorn.error").info("NYX personal commute eligible accounts=%d", count)
