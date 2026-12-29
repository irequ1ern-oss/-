"""Direct suburban trains. Moscow wall time, keyed by the date of departure.

Snapshot checked 29 Dec 2026 against the station boards at
https://elektrichki24.ru/sankt-peterburg-finlyandskiy-vokzal/ and
https://suburban.biletyplus.ru/raspisanie/finlyandskij-vokzal/nevskaya-dubrovka
This is a planning baseline. Dated records, including cancellations, take priority.
"""
from datetime import date

AS_OF = "2026-12-29"
# Bound extrapolation to one timetable year. Recheck at seasonal changes.
START = date(2026, 12, 13)
LIMIT = date(2027, 12, 12)

CITY = (
    ("6904", "05:25", "06:53"),
    ("6906", "06:24", "07:56"),
    ("6910", "07:39", "09:11"),
    ("6914", "08:40", "10:08"),
    ("6918", "10:43", "12:14"),
    ("6922", "13:13", "14:52"),  # weekend service
    ("6924", "14:08", "15:36"),  # weekday service
    ("6928", "15:16", "16:45"),
    ("6932", "17:29", "19:00"),
    ("6936", "18:58", "20:31"),
    ("6940", "21:03", "22:31"),
    ("6942", "22:02", "23:29"),
)
HOME = (
    ("6903", "06:45", "08:20"),
    ("6909", "08:56", "10:24"),
    ("6911", "09:55", "11:24"),
    ("6913", "11:00", "12:27"),
    ("6921", "14:25", "15:58"),
    ("6925", "16:40", "18:09"),
    ("6929", "18:10", "19:41"),
    ("6933", "19:10", "20:42"),
    ("6935", "20:16", "21:45"),
    ("6937", "21:12", "22:42"),
    ("6941", "23:48", "01:12"),
)


def weekend(day):
    # SZPPK announced Friday service Dec 30, Saturday Dec 31 – Jan 9,
    # Sunday Jan 10. Later holidays are calendar estimates (RF order 1187).
    if date(2026, 12, 31) <= day <= date(2027, 1, 10):
        return True
    if day == date(2027, 2, 20):
        return False
    return day.weekday() >= 5 or str(day) in {
        "2027-02-22", "2027-02-23", "2027-03-08", "2027-05-03",
        "2027-05-10", "2027-06-14", "2027-11-04", "2027-11-05",
    }


def key(trip):
    return trip["direction"], trip["number"].strip().removeprefix("№").strip()


def base_id(trip):
    return "base.{}.{}.{}".format(trip["date"], *key(trip))


def baseline(day, saved):
    if not START <= day < LIMIT:
        return
    overridden = {key(t) for t in saved if t["date"] == str(day)}
    skip = "6924" if weekend(day) else "6922"
    for way, rows in (("in", CITY), ("out", HOME)):
        for number, dep, arr in rows:
            if number == skip or (way, number) in overridden:
                continue
            yield dict(date=str(day), direction=way, number=number, departure=dep,
                       arrival=arr, overnight=arr < dep, cancelled=False, delay=0)


def for_day(g, day):
    """Expand only the requested date. No shared cache, persisted rows or export entries."""
    saved = [t for t in g["trip"] if t["date"] == str(day)]
    yield from saved
    if g.get("_personal_calendar"):
        for t in g["_personal_calendar"].resolve(day, saved):
            yield dict(t, _id=base_id(t))
