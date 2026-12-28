"""Public PTK substitution sheet. Only group 218, never import past dates."""
from . import semester
from .calendar import day_key, weekly_template
import asyncio
import json
import logging
import os
import re
from datetime import date, timedelta
from html.parser import HTMLParser

import httpx

from .calendar import (BELLS, SPECIAL_DAYS, base_day, day_events, day_range, intervals,
                       lessons, school_now, special_events, subjects, teacher_defaults)
from .db import transaction
from .schedule_edits import save, snapshot, validate

DOCUMENT = "https://docs.google.com/document/d/11vAqEhBSDcISBMptaWrREZM2PTlsk8uXJ3uafPx4TEs"
GROUP = "218"
POLL_SECONDS = 3 * 60 * 60
SOURCE = "ptk-" + GROUP
NOTICE = SOURCE + "-notice"
TIMES = [(a, b) for bell in BELLS for a, b in (
    (bell["start"], bell["pause"]), (bell["resume"], bell["end"]))]
LOG = logging.getLogger("uvicorn.error")


class Sheet(HTMLParser):
    """Keep empty cells. Each table belongs to the date directly above it."""

    def __init__(self):
        super().__init__()
        self.tables = []
        self.rows = None
        self.text = []
        self.row = None

    def handle_data(self, data):
        self.text.append(data)

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            heading = "".join(self.text)
            match = re.search(r"Дата\s*[:–-]?\s*(\d{1,2})\.(\d{1,2})\.(\d{4})[^\d]*$", heading, re.I)
            self.day = None
            if match:
                try:
                    self.day = date(*map(int, reversed(match.groups())))
                except ValueError:
                    pass
            self.rows = []
        elif tag == "tr":
            self.row = []
        elif tag in ("td", "th"):
            self.text.clear()

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.row is not None:
            self.row.append(" ".join("".join(self.text).split()))
        elif tag == "tr" and self.rows is not None and self.row is not None:
            self.rows.append(self.row)
            self.row = None
        elif tag == "table":
            if self.day and self.rows:
                self.tables.append((self.day, self.rows))
            self.rows = None
            self.text.clear()
        elif tag in ("p", "br"):
            self.text.append(" ")


def key(value):
    return re.sub(r"[\W_]", "", value.casefold().replace("ё", "е"))


def identify(value, catalog):
    name = key(value)
    code = re.match(r"мдк(\d{4})(?!\d)", name)
    if code and "mdk" + code[1] in catalog:
        return "mdk" + code[1]
    matches = {sid for sid, item in catalog.items()
               if name and name in (key(item["short"]), key(item["full"]))}
    if name in ("иностранныйязык", "английскийязык"):
        matches.add("lang")
    if len(matches) != 1:
        raise ValueError("unrecognized subject")
    return matches.pop()


def numbers(value):
    result = []
    for part in re.split(r"[,;]", value):
        span = re.fullmatch(r"\s*([1-8])(?:\s*[-–—]\s*([1-8]))?\s*", part)
        if not span or (span[2] and span[2] < span[1]):
            raise ValueError("invalid lesson number")
        result.extend(range(int(span[1]), int(span[2] or span[1]) + 1))
    return result


def location(value):
    names, rooms = [], []
    value = re.sub(r"\bс\s*/\s*з\b", "Спортзал", value, flags=re.I)
    for part in re.split(r"\s*/\s*", value):
        room = re.search(r"(?:каб\.?\s*)?(\d{1,3}[а-яА-Я]?|Спортзал)$", part, re.I)
        name = part[:room.start()].strip() if room else part
        if name:
            names.append(name)
        if room:
            rooms.append(room[1])
    teacher = " / ".join(names)
    if len(teacher) > 120 or len(rooms) > 8:
        raise ValueError("invalid teacher or room")
    return teacher, rooms


def build(day, rows, catalog):
    slots = {start: dict(item, start=start, end=end) for start, end, item in intervals(base_day(day))}
    changes = {}
    for _, numbers_text, before, replacement, staff in rows:
        cancelled = key(replacement) in {"нет", "отмена", "отменен", "отменено"}
        subject = None if cancelled else identify(replacement, catalog)
        teacher, rooms = location(staff)
        for number in numbers(numbers_text):
            start, end = TIMES[number - 1]
            if number in changes:
                raise ValueError("duplicate slot")
            old = slots.pop(start, None)
            old_id = old["subjectId"] if old else None
            if key(before) not in ("", "нет") and identify(before, catalog) != old_id:
                raise ValueError("base mismatch")
            if not old and cancelled:
                continue
            changes[number] = dict(number=number, start=start, end=end, previous=old_id, subject=subject)
            if subject:
                item = dict(start=start, end=end, subjectId=subject)
                if teacher:
                    item["teacher"] = teacher
                if rooms:
                    item["rooms"] = rooms
                elif subject == old_id and not teacher:
                    for field in ("room", "rooms"):
                        if field in old:
                            item[field] = old[field]
                slots[start] = item
    result = [slots[s] for s in sorted(slots)] if changes else None
    validate(result, catalog)
    return result, [changes[n] for n in sorted(changes)]


def notices():
    if os.getenv("NYX_PTK_GROUP") != GROUP:
        return {}
    try:
        config = json.loads(os.getenv("NYX_PTK_BULLETINS", "{}"))
    except ValueError:
        LOG.warning("NYX PTK 218 invalid bulletin configuration")
        return {}
    return config if isinstance(config, dict) else {}


def apply_notices(today):
    """Seed confirmed group notices when the online sheet hasn't arrived yet."""
    for key_date, notice in notices().items():
        try:
            day = date.fromisoformat(key_date)
            if semester.holiday(day) or special_events(day) or not today <= day <= today + timedelta(days=14):
                continue
            group = [[GROUP, nums, "", subject, staff] for nums, subject, staff in notice["rows"]]
            with transaction(True) as db:
                raw, version = snapshot(db, day)
                # Never override a correction or reinstate a withdrawn sheet.
                if not version:
                    new, changes = build(day, group, subjects(db))
                    if not changes:
                        continue
                    save(db, None, day, version, raw, new, "Замены от куратора · 218",
                         source=NOTICE, changes=changes)
                data = bulletin(db, day)
                if data:
                    slots = lessons(db, day)
                    configured = teacher_defaults(os.getenv("NYX_PTK_218_TEACHERS", "{}"))
                    catalog = subjects(db)
                    matched = sum(catalog.get(sid, {}).get("teacher") == teacher
                                  for sid, teacher in configured.items())
                    LOG.info("NYX PTK 218 %s subjects=%s end=%s cancelled=%s reminder=%s teachers=%d/%d",
                             day, ",".join(s["subject"] for s in slots), slots[-1]["end"] if slots else "-",
                             sum(not c["subject"] for c in data["changes"]), bool(data.get("reminder")),
                             matched, len(configured))
        except (ValueError, KeyError, TypeError, AttributeError):
            LOG.warning("NYX PTK 218 invalid group notice")


def latest(db, day, version):
    row = db.execute("SELECT at,detail FROM schedule_history WHERE day=? ORDER BY id DESC LIMIT 1",
                     (str(day),)).fetchone()
    if row:
        item = json.loads(row["detail"])
        if item.get("source") in (SOURCE, NOTICE) and item["version"] == version:
            return dict(updated=row["at"], changes=item["changes"],
                        url=DOCUMENT + "/edit" if item["source"] == SOURCE else None)


def bulletin(db, day):
    if semester.holiday(day):
        return None
    raw, version = snapshot(db, day)
    data = latest(db, day, version) if version and raw is not None else None
    notice = notices().get(str(day))
    if data and isinstance(notice, dict) and isinstance(notice.get("reminder"), str):
        data["reminder"] = notice["reminder"]
    return data


def changed_week(db, day):
    start = day - timedelta(days=day.weekday())
    changed = {row[0] for row in db.execute(
        """SELECT date FROM public_calendar WHERE date BETWEEN ? AND ? AND body != 'null'
           ORDER BY date""", (str(start), str(start + timedelta(days=6))))}
    return sorted(changed | {
        str(d) for d in day_range(start, 7)
        if any(event["kind"] != "practice" for event in special_events(d))
    })


def sync(html, today=None, pending=None):
    sheet = Sheet()
    sheet.feed(html)
    sheet.close()
    if not sheet.tables:
        raise ValueError("no dated tables")
    today = today or school_now().date()
    report = []
    withdrawals = set()
    for day, rows in sheet.tables:
        if semester.holiday(day) or special_events(day):
            continue
        if semester.new_term(day) and day_key(day) not in weekly_template(day):
            # A partial substitutions sheet is not a full timetable.
            # Resume normal syncing per weekday once the new template exists.
            continue
        if not today <= day <= today + timedelta(days=14):
            continue
        if (sum(d == day for d, _ in sheet.tables) != 1 or
                list(map(key, rows[0][:5])) != ["гр", "урок", "порасписанию", "замена", "преподаватель"]):
            report.append(f"{day} invalid header or duplicate date")
            continue
        group = [r for r in rows[1:] if r and r[0] == GROUP]
        with transaction(True) as db:
            raw, version = snapshot(db, day)
            previous = latest(db, day, version)
            if raw is not None and not previous:
                report.append(f"{day} manual")
                continue
            if not group:
                # Require two complete polls of the same dated sheet before reverting
                # a day. Missing documents or removed historical tables never revert it.
                if not previous or not previous["url"] or pending is None or not any(
                    len(r) == 5 and r[0].isdigit() for r in rows[1:]
                ) or any(GROUP in cell for r in rows[1:] for cell in r):
                    continue
                if (day, version) not in pending:
                    withdrawals.add((day, version))
                    continue
                save(db, None, day, version, raw, None, "Замены сняты · 218", source=SOURCE, changes=[])
                report.append(f"{day} withdrawn")
                continue
            try:
                new, changes = build(day, group, subjects(db))
            except ValueError:
                report.append(f"{day} ambiguous rows")
                continue
            if not changes or (previous and previous["url"] and raw == new and previous["changes"] == changes):
                continue
            save(db, None, day, version, raw, new, "Лист замен · 218", source=SOURCE, changes=changes)
            cancelled = sum(c["subject"] is None for c in changes)
            report.append(f"{day} changed={len(changes)-cancelled} cancelled={cancelled}")
    if pending is not None:
        pending.clear()
        pending.update(withdrawals)
    return "; ".join(report) or "no updates"


async def fetch():
    async with asyncio.timeout(35), httpx.AsyncClient(follow_redirects=True, timeout=20) as client:
        async with client.stream("GET", DOCUMENT + "/export?format=html") as response:
            response.raise_for_status()
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > 8_000_000:
                    raise ValueError("oversized sheet")
    return body.decode("utf-8-sig")


async def scheduler():
    if os.getenv("NYX_PTK_GROUP") != GROUP:
        return
    with transaction() as db:
        active = [d for d in SPECIAL_DAYS if day_events(db, d)]
        LOG.info("NYX PTK 218 special days: %s", ", ".join(active))
    pending = set()
    LOG.info("NYX PTK 218 polling interval: %d seconds", POLL_SECONDS)
    while True:
        try:
            await asyncio.to_thread(apply_notices, school_now().date())
        except Exception as exc:
            LOG.warning("NYX PTK 218 notice failed: %s", type(exc).__name__)
        try:
            status = await asyncio.to_thread(sync, await fetch(), pending=pending)
            LOG.info("NYX PTK 218: %s", status)
        except Exception as exc:
            pending.clear()
            code = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else ""
            LOG.warning("NYX PTK 218 sync failed: %s %s", type(exc).__name__, code)
        await asyncio.sleep(POLL_SECONDS)
