"""Close completely unmarked school days once, in Moscow calendar time."""

import asyncio
import json
import logging
from datetime import date, timedelta

from .calendar import lessons, school_now
from .db import audit, now, transaction


def close_days(uid, today):
    # The same writer lock protects manual changes, the midnight job and catch-up.
    with transaction(True) as db:
        user = db.execute(
            "SELECT attendance_from,attendance_next,blocked FROM users WHERE id=?", (uid,)
        ).fetchone()
        if not user or not user["attendance_from"]:
            return
        start = max(user["attendance_from"], user["attendance_next"] or user["attendance_from"])
        if start >= str(today):
            return
        if not user["blocked"]:
            occupied = {r[0] for r in db.execute(
                """SELECT DISTINCT json_extract(body,'$.date') FROM entries
                   WHERE user_id=? AND kind='attendance' AND id>=? AND id<?""",
                (uid, start, str(today)),
            )}
            day = date.fromisoformat(start)
            while day < today:
                if str(day) not in occupied:
                    slots = lessons(db, day, profile_user_id=uid)
                    for slot in slots:
                        mark = {k: slot[k] for k in ("date", "start", "end", "subject", "teacher")}
                        mark["status"] = "absent"
                        db.execute(
                            """INSERT INTO entries(user_id,kind,id,version,body,updated,automatic)
                               VALUES(?,'attendance',?,1,?,?,1)""",
                            (uid, f"{day}.{slot['start']}", json.dumps(mark, ensure_ascii=False), now()),
                        )
                    if slots:
                        audit(db, uid, "attendance.auto", {"date": str(day), "lessons": len(slots)})
                day += timedelta(days=1)
        # Also close days off, partial days and skipped days. Deleting a mark
        # later must never cause the job to recreate it.
        db.execute("UPDATE users SET attendance_next=? WHERE id=?", (str(today), uid))


def catch_up(user, today):
    if (user["attendance_next"] or user["attendance_from"] or str(today)) < str(today):
        close_days(user["id"], today)


def due_accounts(today):
    with transaction() as db:
        return [r[0] for r in db.execute(
            "SELECT id FROM users WHERE COALESCE(attendance_next,attendance_from)<?", (str(today),)
        )]


async def scheduler():
    log = logging.getLogger("uvicorn.error")
    while True:
        stamp = school_now()
        try:
            for uid in await asyncio.to_thread(due_accounts, stamp.date()):
                try:
                    await asyncio.to_thread(close_days, uid, stamp.date())
                except Exception:
                    log.exception("Failed to close attendance days")
        except Exception:
            log.exception("Failed to find pending attendance days")
        seconds = 86400 - (stamp.hour * 3600 + stamp.minute * 60 + stamp.second)
        await asyncio.sleep(min(300, seconds))
