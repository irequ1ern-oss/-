"""Public scheduled times and operator bulletins, isolated from account records.

Only fixed public pages are requested. Never send a user, route plan or query
date to a provider. Nothing from a web page is executed, rendered or sent to AI.
"""
import asyncio
import calendar as months
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
import json
import logging
import os
import re

import httpx

from . import rail_calendar as rail
from .calendar import MSK, minute, school_now

LOG = logging.getLogger("uvicorn.error")
BASE = "https://suburban.biletyplus.ru/raspisanie/"
PAGES = {
    "in": BASE + "nevskaya-dubrovka/finlyandskij-vokzal",
    "out": BASE + "finlyandskij-vokzal/nevskaya-dubrovka",
}
BULLETIN = "https://t.me/s/szppk"
NEWS = "https://ppk-piter.ru/press_center/news/"
NUMBERS = {n for n, _, _ in rail.CITY + rail.HOME}
HOUR = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d:00")
MINUTES = timedelta(minutes=15)


@dataclass(frozen=True)
class Calendar:
    published: datetime
    runs: dict
    listed: set

    def times(self, day):
        # The leading and trailing zeros may just delimit the publisher's horizon.
        runs = self.runs.get(day, {})
        return runs if len(runs) >= 8 else {}


def decode_calendar(text, way, now):
    # Parse the public timetable as data only, including its own publication time.
    at = re.search(r"window\.scheduleUpdatedAt\s*=\s*(\d{13})\s*;", text)
    start = re.search(r"window\.schedule\s*=\s*\[", text)
    if not at or not start:
        raise ValueError("unrecognised timetable")
    published = datetime.fromtimestamp(int(at[1]) / 1000, MSK)
    if published > now + timedelta(minutes=5) or published < now - timedelta(days=35):
        raise ValueError("outdated publication")
    rows, _ = json.JSONDecoder().raw_decode(text, start.end()-1)
    if not 8 <= len(rows) <= 64:
        raise ValueError("incomplete board")
    stations = ("s9603881", "s9602497")
    if way == "out":
        stations = stations[::-1]
    listed, runs = set(), {}
    for item in rows:
        number = item["thread"]["number"]
        dep, arr = item["departure"], item["arrival"]
        if ((item["from"]["code"], item["to"]["code"]) != stations
                or item["thread"]["transport_type"] != "suburban"
                or not re.fullmatch(r"69[0-9]{2}", number)
                or not HOUR.fullmatch(dep) or not HOUR.fullmatch(arr)
                or not 60 <= (minute(arr[:5])-minute(dep[:5])) % 1440 <= 150):
            raise ValueError("unexpected route or time")
        if not 1 <= len(item["schedule"]) <= 15:
            raise ValueError("missing dates")
        listed.add(number)
        for block in item["schedule"]:
            y, m, flags = int(block["year"]), int(block["month"]), block["days"]
            if len(flags) != months.monthrange(y, m)[1]:
                raise ValueError("incomplete month")
            for i, flag in enumerate(flags, 1):
                if type(flag) is not int or flag not in (0, 1):
                    raise ValueError("unexpected operating day")
                day = date(y, m, i)
                if flag and now.date() <= day < now.date() + timedelta(days=90):
                    clock = dep[:5], arr[:5]
                    if runs.setdefault(day, {}).setdefault(number, clock) != clock:
                        raise ValueError("conflicting times")
    data = Calendar(published, runs, listed)
    reference = rail.CITY if way == "in" else rail.HOME
    if len(listed & {r[0] for r in reference}) < 8 or not data.times(now.date()):
        raise ValueError("no current coverage")
    return data


class Posts(HTMLParser):
    """Read only the official channel's public message text and posting time."""
    def __init__(self):
        super().__init__()
        self.posts = {}
        self.current = None
        self.reading = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "data-post" in attrs:
            match = re.fullmatch(r"szppk/([0-9]{1,12})", attrs["data-post"] or "")
            self.current = match[1] if match else None
            self.reading = False
            if self.current:
                self.posts[self.current] = ["", ""]
        if not self.current:
            return
        if tag == "time":
            self.posts[self.current][0] = attrs.get("datetime") or ""
        if tag == "div":
            self.reading = "tgme_widget_message_text" in (attrs.get("class") or "").split()

    def handle_endtag(self, tag):
        if tag == "div":
            self.reading = False

    def handle_data(self, data):
        if self.current and self.reading:
            self.posts[self.current][1] += " " + data


def classify(text, posted, url):
    body = " ".join(text.lower().replace("ё", "е").split())
    numbers = set(re.findall(r"(?<!\d)69\d\d(?!\d)", body)) & NUMBERS
    local = re.search(r"невск\w+ дубровк", body)
    if not (local or numbers or ("финляндск" in body and "направлен" in body)):
        return None
    if re.search(r"восстановлено|введены в график|движение возобновлено", body):
        kind = "restored"
    elif re.search(r"задерж|опоздани|приостанов|перерыв в движении", body):
        kind = "delay"
    elif "отмен" in body:
        kind = "possible"
    elif "измен" in body and ("расписани" in body or "график" in body):
        kind = "schedule"
    elif "отправится на" in body and "позже" in body:
        kind = "later"
    else:
        return None
    # Service decisions require a single, unqualified same-day statement.
    # An estimate, "up to N minutes" or a delay in transit is not a postponement.
    prefix = r"[\W_]*сегодня[ ,]+(?:пригородный )?(?:электро)?поезд\s*№\s*(69\d\d)\s+"
    cancelled = re.fullmatch(prefix + r"отменен[.! ]*", body)
    later = re.fullmatch(prefix + r"отправится на ([1-9]\d{0,2}) минут(?:у|ы)? позже[.! ]*", body)
    info = dict(kind=kind, at=posted.isoformat(timespec="minutes"),
                numbers=sorted(numbers), url=url)
    if cancelled and cancelled[1] in numbers:
        info["kind"] = "cancelled"
    elif later and later[1] in numbers and int(later[2]) <= 120:
        info.update(kind="delay", minutes=int(later[2]))
    elif kind == "later":
        return None
    return info


def channel(text, now):
    parser = Posts()
    parser.feed(text)
    parser.close()
    if not parser.posts:
        raise ValueError("no public posts")
    messages = []
    newest = None
    for post, (stamp, body) in parser.posts.items():
        if not stamp or not body:
            continue
        posted = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if not posted.tzinfo:
            raise ValueError("missing offset")
        posted = posted.astimezone(MSK)
        if posted > now + timedelta(minutes=5):
            raise ValueError("future bulletin")
        newest = max(newest or posted, posted)
        if posted.date() == now.date():
            info = classify(body, posted, "https://t.me/szppk/" + post)
            if info:
                messages.append(info)
    if not newest or newest < now - timedelta(days=10):
        raise ValueError("stale channel")
    return tuple(sorted(messages, key=lambda a: a["at"], reverse=True))


def press(text, now):
    # Lower-frequency public press releases if the channel isn't available.
    items = re.findall(r'<article\b[^>]*class="news__card[^"]*"[^>]*>(.*?)</article>', text, re.S)
    newest = None
    messages = []
    for item in items[:15]:
        stamp = re.search(r'>(\d\d\.\d\d\.\d{4})</span>', item)
        link = re.search(r'href="/press_center/news/(\d{1,12})/"', item)
        if not stamp or not link:
            continue
        posted = datetime.strptime(stamp[1], "%d.%m.%Y").replace(tzinfo=MSK)
        newest = max(newest or posted, posted)
        if posted.date() == now.date():
            info = classify(re.sub("<[^>]+>", " ", item), posted, NEWS + link[1] + "/")
            if info:
                messages.append(info)
    if not newest or not now-timedelta(days=21) < newest <= now:
        raise ValueError("no current press page")
    return tuple(messages)


@dataclass(frozen=True)
class Snapshot:
    boards: dict = field(default_factory=dict)
    checked: datetime | None = None
    source: str = ""
    reports: tuple = ()
    fetched: datetime | None = None
    revision: str = ""

    def active(self, day):
        if not self.reports or (self.checked and day != self.checked.date()):
            return []
        return [r for r in self.reports if r["at"][:10] == str(day) and (
            r["kind"] in ("schedule", "cancelled") or r.get("minutes") or
            (self.checked and self.checked - datetime.fromisoformat(r["at"]) < timedelta(hours=4)))]

    def fresh(self, board):
        return (self.fetched and board.published.date() >= date.fromisoformat(rail.AS_OF)
                and board.published >= self.fetched - timedelta(days=7))

    def resolve(self, day, saved):
        rows = list(rail.baseline(day, saved))
        if not rail.START <= day < rail.LIMIT:
            return rows
        overridden = {rail.key(t) for t in saved if t["date"] == str(day)}
        for way, board in self.boards.items():
            runs = board.times(day)
            if not self.fresh(board) or not runs:
                continue
            existing = {t["number"]: t for t in rows if t["direction"] == way}
            for number, (dep, arr) in runs.items():
                if (way, number) in overridden:
                    continue
                prev = existing.get(number)
                if prev and (prev["departure"], prev["arrival"]) == (dep, arr):
                    continue
                if prev is None:
                    prev = dict(date=str(day), number=number, direction=way, cancelled=False, delay=0)
                    rows.append(prev)
                prev.update(departure=dep, arrival=arr, overnight=arr < dep, published=True)
            for number, t in existing.items():
                if number not in runs and number in board.listed:
                    # An isolated hole is not a confirmed cancellation.
                    t["verify"] = True
        # Reports are newest first. A specific suspension supersedes the
        # timetable. Never stack a delay on a rescheduled departure.
        seen = set()
        for report in self.active(day):
            for t in rows:
                n = t["number"]
                if n not in report["numbers"] or n in seen:
                    continue
                if report["kind"] == "cancelled":
                    t.update(cancelled=True, reported=True)
                elif report.get("minutes") and not t.get("published"):
                    t.update(delay=report["minutes"], reported=True)
                elif report["kind"] != "restored":
                    continue
                seen.add(n)
        return rows

    def status(self, day):
        def stamp(when):
            return when.isoformat(timespec="minutes") if when else None
        return dict(revision=self.revision, checked=stamp(self.checked), source=self.source,
                    reports=self.active(day)[:4], fetched=stamp(self.fetched),
                    calendars={way: dict(published=stamp(b.published), url=PAGES[way],
                                         usable=bool(self.fresh(b)), trips=len(b.times(day)))
                               for way, b in self.boards.items()})


snapshot = Snapshot()


async def download(client, url):
    async with client.stream("GET", url, headers={"Accept": "text/html"}) as response:
        response.raise_for_status()
        buf = bytearray()
        async for part in response.aiter_bytes():
            buf.extend(part)
            if len(buf) > 900000:
                raise ValueError("page too large")
        return buf.decode("utf-8")


async def update(now, before):
    async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
        async def read(url, parse, label):
            try:
                raw = await asyncio.wait_for(download(client, url), timeout=12)
                return parse(raw, now)
            except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, IndexError,
                    OverflowError, AttributeError, RecursionError, OSError) as exc:
                code = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else type(exc).__name__
                LOG.warning("NYX rail %s unavailable (%s)", label, code)
                return None

        async def notices():
            result = await read(BULLETIN, channel, "channel")
            if result is not None:
                return "channel", result
            result = await read(NEWS, press, "press")
            return ("press", result) if result is not None else ("", ())

        async def calendars():
            retry = timedelta(hours=6 if len(before.boards) == 2 else 1)
            if before.fetched and now < before.fetched + retry and before.fetched.date() == now.date():
                return before.boards, before.fetched
            async def load(way):
                return await read(PAGES[way], lambda raw, at: decode_calendar(raw, way, at), "calendar")
            found = await asyncio.gather(load("in"), load("out"))
            boards = {way: b for way, b in zip(("in", "out"), found) if b}
            return boards, now

        (source, reports), (boards, fetched) = await asyncio.gather(notices(), calendars())
    if source != "channel":
        # A failed poll or an empty press page cannot reinstate a confirmed
        # cancellation. Discard these carry-overs at midnight or upon a new
        # successful channel read. Never carry a delay into an outage.
        known = {r["url"] for r in reports}
        reports = tuple(r for r in before.active(now.date())
                        if r["kind"] == "cancelled" and r["url"] not in known) + reports
    LOG.info("NYX rail watch calendars=%d source=%s reports=%d", len(boards), source or "none", len(reports))
    return Snapshot(boards, now if source else None, source, reports, fetched, now.isoformat(timespec="seconds"))


def configured():
    from .db import transaction
    from .personal_rail import eligible
    with transaction() as db:
        return any(eligible(row) for row in db.execute(
            "SELECT username,owner,admin,blocked FROM users WHERE owner=1 AND admin=1 AND blocked=0"))


async def scheduler():
    global snapshot
    if not os.getenv("RAILWAY_SERVICE_ID") or not os.getenv("NYX_218_OWNER"):
        return
    while True:
        try:
            if await asyncio.to_thread(configured):
                snapshot = await update(school_now(), snapshot)
            else:
                snapshot = Snapshot()
        except Exception as exc:
            LOG.warning("NYX rail watch unavailable (%s)", type(exc).__name__)
        await asyncio.sleep(MINUTES.total_seconds())
