"""Small, read-only study brief for the signed-in student's private assistant."""
import re
from datetime import timedelta

from .calendar import day_events, lessons
from .db import records
from .engine import academic, group, strategy_for
from .substitutions import bulletin

WEEKDAYS = ("понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье")
STUDY = re.compile(
    r"\b(?:расписани\w*|пар(?:а|ы|у|е|ой|ам|ами|ах)?|урок\w*|экзамен\w*|практик\w*|"
    r"замен\w*|отмен\w*|кабинет\w*|колледж\w*|уч[её]б\w*|учимся|заняти\w*|звон[ко]\w*|"
    r"опозда\w*|посещаемост\w*|прогул\w*|пропус\w*|долг\w*|дедлайн\w*|"
    r"ехать|едем|еду|поехать|поед\w*|езжать|идти|пойти|вставать|выходить|"
    r"что (?:у (?:меня|нас) )?(?:на )?(?:сегодня|завтра)|ко? скольки)\b", re.I,
)
FOLLOW_UP = re.compile(r"\b(?:а если|тогда|завтра|сегодня|потом|стоит|точно|почему|зачем|когда|где)\b", re.I)


def day_brief(db, day):
    slots = lessons(db, day)
    changes = bulletin(db, day) or {}
    return {
        "дата": str(day),
        "день": WEEKDAYS[day.weekday()],
        "уроки": [[s["start"], s["end"], s["title"], s["room"], s["subject"]] for s in slots],
        "отменены_номера": [c["number"] for c in changes.get("changes", []) if not c["subject"]],
        "замены_номера": [c["number"] for c in changes.get("changes", []) if c["subject"]],
        "события": day_events(db, day),
        "напоминание": changes.get("reminder"),
    }


def study_brief(db, uid, clock, question, previous=""):
    if not (STUDY.search(question) or (STUDY.search(previous) and FOLLOW_UP.search(question))):
        return None
    today = clock.date()
    tomorrow = today + timedelta(days=1)
    days = [day_brief(db, d) for d in (today, tomorrow)]
    if "послезавтра" in question.casefold():
        days.append(day_brief(db, tomorrow + timedelta(days=1)))
    data = group(records(db, uid))
    strategy = strategy_for(data, (data["layout"] or [{}])[0].get("strategy", "Balance"))
    stats = {}
    for sid in sorted({s[4] for day in days for s in day["уроки"]}):
        info = academic(data, sid, tomorrow, strategy)
        if info["total"]:
            stats[sid] = {k: info[k] for k in ("percent", "target", "attended", "total", "unit")}
    due = sorted((t for t in data["task"] if not t["done"] and t["due"] <= str(tomorrow)
                  and t["category"] != "personal"), key=lambda t: t["due"])
    return {
        "расписание": days,
        "посещаемость": stats,
        "ближайшие_задачи": [[t["due"], t["title"]] for t in due[:5]],
    }
