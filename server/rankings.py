"""Opt-in academic rankings, separate from the shared achievement collection."""
from . import semester
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import StrictBool

from .auth import current
from .calendar import base_day, intervals, minute, school_now
from .db import transaction
from .room import Actor, guard

router = APIRouter(prefix="/api/leaderboard")
Category = Literal["journal", "absences", "grades", "tasks"]


class Sharing(Actor):
    category: Category
    enabled: StrictBool


@router.post("/sharing")
def change_sharing(form: Sharing, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        if form.enabled:
            db.execute("INSERT OR IGNORE INTO leaderboard_sharing VALUES(?,?)", (user["id"], form.category))
        else:
            db.execute("DELETE FROM leaderboard_sharing WHERE user_id=? AND category=?", (user["id"], form.category))
    return {"shared": form.enabled}


def totals(category, entries, slots):
    if category == "tasks":
        done = [v for v in entries if v["done"] and v["category"] not in ("personal", "reminder")]
        return dict(done=len(done), practice=sum(v["category"] == "practice" for v in done),
                    debts=sum(v["category"] == "debt" for v in done),
                    spent=sum(v.get("spent", 0) for v in done))
    if category == "grades":
        grades = [v["grade"] for v in entries]
        return dict(mean=round(sum(grades) / len(grades), 2) if len(grades) >= 3 else None,
                    fives=grades.count(5), twos=grades.count(2),
                    subjects=len({v["subject"] for v in entries if v["grade"] == 5}))

    attended = absent = late = lost = 0
    full_days, missed_days = Counter(), Counter()
    seen = set()
    for v in entries:
        day, status = v["date"], v["status"]
        if (v["start"], v["end"], v["subject"]) not in slots[day]:
            continue  # The schedule changed after the mark was recorded.
        if status == "absent":
            absent += 1
            missed_days[day] += 1
            lost += minute(v["end"]) - minute(v["start"])
        elif status in ("present", "late", "partial"):
            attended += 1
            seen.add(day)
            late += status == "late"
            if status == "present":
                full_days[day] += 1
    if category == "absences":
        return dict(absent=absent, missedDays=sum(n == len(slots[d]) for d, n in missed_days.items()),
                    late=late, lost=lost)
    count = attended + absent
    # Match the journal's percentage, including rounding half up to one decimal.
    rate = ((attended * 1000 + count // 2) // count) / 10 if count >= 5 else None
    return dict(rate=rate, visited=attended, days=len(seen),
                perfect=sum(n == len(slots[d]) for d, n in full_days.items()))


def board(db, uid, category, days, today):
    start = (today - timedelta(days=days - 1)).isoformat() if days else ""
    kind = {"grades": "grade", "tasks": "task"}.get(category, "attendance")
    active = db.execute("""
        SELECT u.id,u.username,p.nickname,a.token,s.user_id IS NOT NULL AS shared
        FROM users u LEFT JOIN leaderboard_sharing s ON s.user_id=u.id AND s.category=?
        LEFT JOIN profiles p ON p.user_id=u.id
        LEFT JOIN profile_photos a ON a.user_id=u.id
        WHERE (u.id=? OR s.user_id IS NOT NULL) AND u.blocked=0 AND u.must_change=0
        ORDER BY u.username""", (category, uid)).fetchall()
    # Read only the chosen record type for the viewer and consenting participants.
    by_user = defaultdict(list)
    dates = set()
    for person in active:
        for row in db.execute("SELECT body FROM entries WHERE user_id=? AND kind=?", (person["id"], kind)):
            item = json.loads(row[0])
            if kind != "task" and not start <= item["date"] <= today.isoformat():
                continue
            if kind == "attendance":
                if semester.holiday(item["date"]) or (days and item["date"] < semester.lower_bound(today)):
                    continue
                dates.add(item["date"])
            by_user[person["id"]].append(item)
    slots = {}
    if dates:
        overrides = {d: json.loads(raw) for d, raw in db.execute(
            "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?", (min(dates), max(dates))) if d in dates}
        for d in dates:
            raw = overrides.get(d)
            day = base_day(date.fromisoformat(d)) if raw is None else raw
            slots[d] = {(a, b, slot["subjectId"]) for a, b, slot in intervals(day)}
    result = dict(shared=False, own={}, players=[])
    for p in active:
        stats = totals(category, by_user[p["id"]], slots)
        if p["id"] == uid:
            result.update(shared=bool(p["shared"]), own=stats)
        if p["shared"]:
            result["players"].append(dict(username=p["username"], nickname=p["nickname"] or "",
                                          avatar=p["token"], **stats))
    return result


@router.get("/study")
def study(category: Category, days: Literal["7", "28", "90", "0"] = Query("28"), user=Depends(current)):
    with transaction() as db:
        return dict(username=user["username"], **board(db, user["id"], category, int(days), school_now().date()))
