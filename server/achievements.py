"""Private, permanent unlocks derived from the same records as the journal."""

import json
from collections import Counter, defaultdict
from datetime import date

from fastapi import HTTPException

from .calendar import base_day, intervals
from .db import ROOT, records, transaction

GOALS = {
    "first": 1, "marathon": 8, "collector": 5, "dawn": 5, "perfect": 3, "sport": 1,
    "five": 1, "stars": 5, "scholar": 3, "comeback": 1,
    "done": 1, "sprint": 10, "workshop": 3, "debt": 1,
    "ghost": 5, "cat": 5, "balance": 10, "return": 5, "iron": 5, "factory": 15,
    "answer": 42, "group": 218, "week": 5, "friday": 5,
}


def progress(db, rows, today, evidence=None):
    if evidence is None:
        evidence = {}
    series = defaultdict(list)
    marks = defaultdict(list)
    attended = []
    grades = defaultdict(list)
    tasks = Counter()
    for row in rows:
        item = row["data"]
        if row.get("schedule_conflict"):
            continue
        if row["kind"] == "task" and item["done"]:
            tasks[item["category"]] += 1
        if row["kind"] not in ("grade", "attendance") or item["date"] > str(today):
            continue
        if row["kind"] == "grade":
            grades[item["subject"]].append((item["date"], item["grade"]))
        if row["kind"] != "attendance" or item["status"] == "excused":
            continue
        if row.get("automatic") and item["status"] != "absent":
            continue
        series[item["subject"]].append((item["date"], item["start"], item["status"]))
        if item["status"] in ("present", "late", "partial"):
            marks[item["date"]].append(item)
            attended.append(item)

    overrides = {}
    if marks:
        overrides = {r["date"]: json.loads(r["body"]) for r in db.execute(
            "SELECT date,body FROM public_calendar WHERE date BETWEEN ? AND ?",
            (min(marks), max(marks)),
        ) if r["date"] in marks}
    perfect = dawn = marathon = friday = 0
    weeks = Counter()
    perfect_weeks = Counter()
    for stamp, day_marks in marks.items():
        day = date.fromisoformat(stamp)
        override = overrides.get(stamp)
        slots = list(intervals(base_day(day) if override is None else override))
        full = {m["start"] for m in day_marks if m["status"] == "present"}
        if not slots:
            continue
        dawn += min(a for a, _, _ in slots) in full
        perfect += len(full) == len(slots)
        marathon = max(marathon, len(full))
        if day.weekday() < 5:
            weeks[day.isocalendar()[:2]] += 1
            perfect_weeks[day.isocalendar()[:2]] += len(full) == len(slots)
        friday += day.weekday() == 4

    fives = Counter()
    comeback = False
    for subject, values in grades.items():
        failed = None
        for stamp, grade in sorted(values):
            if grade == 2:
                failed = stamp
            if grade == 5:
                fives[subject] += 1
                if failed and stamp > failed:
                    comeback = True

    best = Counter()

    def record(key, value, subject):
        if value > best[key]:
            best[key] = value
            evidence[key] = subject

    for subject, entries in sorted(series.items()):
        missed = sum(status == "absent" for _, _, status in entries)
        if missed == len(entries):
            record("ghost", missed, subject)
            if fives[subject]:
                record("cat", missed, subject)
        # Five of each is required for 50% over at least ten lessons.
        if 2 * missed == len(entries):
            record("balance", len(entries), subject)
        run = losses = 0
        recovering = False
        for _, _, status in sorted(entries):
            if status == "absent":
                losses += 1
                run = 0
                recovering = losses >= 3
            elif status == "present":
                run += 1
                losses = 0
                record("factory", run, subject)
                if recovering:
                    record("return", run, subject)
            else:
                losses = run = 0
                recovering = False

    return dict(
        **{key: best[key] for key in ("ghost", "cat", "balance", "return", "factory")},
        iron=max(perfect_weeks.values(), default=0),
        first=len(attended), marathon=marathon,
        collector=len({m["subject"] for m in attended}), dawn=dawn, perfect=perfect,
        sport=sum(m["subject"] == "pe" for m in attended),
        five=sum(fives.values()), stars=sum(fives.values()), scholar=len(fives),
        comeback=int(comeback), done=sum(tasks.values()), sprint=sum(tasks.values()),
        workshop=tasks["practice"], debt=tasks["debt"], answer=len(attended),
        group=len(attended), week=max(weeks.values(), default=0), friday=friday,
    )


def collection(db, uid, rows, today):
    evidence = {}
    values = progress(db, rows, today, evidence)
    earned = {r["badge"]: r for r in db.execute(
        "SELECT badge,earned,subject FROM achievements WHERE user_id=?", (uid,))}
    return {key: dict(goal=goal, value=min(goal, values[key]),
                      earned=earned[key]["earned"] if key in earned else None,
                      subject=earned[key]["subject"] if key in earned else evidence.get(key))
            for key, goal in GOALS.items()}


def unlock(user, today):
    # Only an eligible account needs a writer lock. Recheck its current records
    # inside that lock so simultaneous refreshes cannot grant a badge twice.
    with transaction(True) as db:
        uid = user["id"]
        if not db.execute("SELECT 1 FROM users WHERE id=? AND username=? AND epoch=? AND blocked=0",
                          (uid, user["username"], user["epoch"])).fetchone():
            raise HTTPException(401, "Войди в аккаунт ещё раз")
        result = collection(db, uid, records(db, uid), today)
        for key, badge in result.items():
            if not badge["earned"] and badge["value"] >= badge["goal"]:
                db.execute("INSERT INTO achievements(user_id,badge,earned,subject) VALUES(?,?,?,?)",
                           (uid, key, str(today), badge["subject"]))
                badge["earned"] = str(today)
        return result

SCORING = json.loads((ROOT / "data/awards.json").read_text(encoding="utf-8"))


def leaderboard(db, today):
    """Only public identity and totals for active players with unlocked awards."""
    start = today.replace(day=1).isoformat()
    scores = {}
    for uid, badge, earned in db.execute(
        """SELECT a.user_id, a.badge, a.earned FROM achievements a
           JOIN users u ON a.user_id=u.id
           WHERE u.blocked=0 AND u.must_change=0 AND a.earned <= ?""", (today.isoformat(),)
    ):
        tier = SCORING["badges"].get(badge)
        if not tier:
            continue
        xp = SCORING["points"][tier]
        score = scores.setdefault(uid, dict(xp=0, count=0, legends=0, month=0))
        score["xp"] += xp
        score["count"] += 1
        score["legends"] += int(tier == "Легендарное")
        if earned >= start:
            score["month"] += xp
    players = []
    for uid, username, nickname, token in db.execute(
        """SELECT u.id, u.username, p.nickname, a.token FROM users u
           LEFT JOIN profiles p ON p.user_id=u.id
           LEFT JOIN profile_photos a ON a.user_id=u.id
           WHERE u.blocked=0 AND u.must_change=0 ORDER BY u.username"""
    ):
        if uid in scores:
            players.append(dict(username=username, nickname=nickname or "", avatar=token, **scores[uid]))
    return dict(period=start[:7], players=players)
