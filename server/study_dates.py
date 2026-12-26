"""Resolve a day in a private study conversation without trusting dates in model replies."""
import re
from datetime import date, datetime, timedelta

from .calendar import MSK

MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()
WEEKDAYS = ("понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье")
RELATIVE = {"вчера": -1, "сегодня": 0, "завтра": 1, "послезавтра": 2}
DATE = re.compile(
    r"\b(?:(?P<iso>\d{4}-\d\d-\d\d)|(?P<relative>вчера|сегодня|завтра|послезавтра)"
    r"|(?P<num>\d{1,2})[./](?P<month>\d{2})(?:[./](?P<year>\d{2,4}))?"
    r"|(?P<day>\d{1,2})(?:-го)?\s+(?P<name>" + "|".join(MONTHS) + r")(?:\s+(?P<longyear>\d{4}))?"
    r"|(?P<weekday>понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье))\b",
    re.I,
)


def _resolve(match, base):
    if match["relative"]:
        return base + timedelta(days=RELATIVE[match["relative"]])
    if match["iso"]:
        return date.fromisoformat(match["iso"])
    if match["weekday"]:
        weekday = match["weekday"]
        index = WEEKDAYS.index(weekday[:-1] + "а" if weekday.endswith("у") else weekday)
        return base + timedelta(days=(index - base.weekday()) % 7)
    day = int(match["day"] or match["num"])
    month = int(match["month"]) if match["month"] else MONTHS.index(match["name"]) + 1
    year = match["year"] or match["longyear"]
    # Nearest school-year date across December/January, including recent past dates.
    if not year:
        year = base.year + int(base.month - month > 6) - int(month - base.month > 6)
    return date(int(year) + (2000 if int(year) < 100 else 0), month, day)


def mentioned_days(text, base):
    days = []
    # Subject identifiers such as МДК 06.01 are not January dates.
    text = re.sub(r"\b(?:мдк|оп|пм)\.?\s*\d{1,2}\.\d{2}\b", "", text.lower())
    for match in DATE.finditer(text):
        try:
            day = _resolve(match, base)
            if not 2000 <= day.year <= 2100:
                return None
        except (ValueError, OverflowError):
            return None
        if day not in days:
            days.append(day)
    return days


def message_day(timestamp, fallback):
    try:
        sent = datetime.fromisoformat(timestamp)
        return sent.astimezone(MSK).date() if sent.tzinfo else sent.date()
    except (ValueError, TypeError):
        return fallback
