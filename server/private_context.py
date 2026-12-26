"""Small, read-only study brief for the signed-in student's private assistant."""
import re
from datetime import timedelta

from .calendar import day_events, lessons, subjects
from . import semester
from .db import records
from .engine import academic, group, strategy_for, simulate
from .substitutions import bulletin
from .study_dates import WEEKDAYS, mentioned_days

STUDY = re.compile(
    r"\b(?:важн\w*|поеду|ч[её] (?:там )?(?:у нас |у меня )?(?:на )?(?:сегодня|завтра|послезавтра)|приоритет\w*|завод\w*|смен\w*|каникул\w*|семестр\w*|расписух\w*|контрольн\w*|зач[её]т\w*|"
    r"скип\w*|проеб\w*|заби(?:ть|ва\w*)|прохлоп\w*|тащиться|пилить|обязательн\w*|"
    r"расписани\w*|пар(?:а|ы|у|е|ой|ам|ами|ах)?|урок\w*|экзамен\w*|практик\w*|"
    r"замен\w*|отмен\w*|кабинет\w*|колледж\w*|уч[её]б\w*|учимся|заняти\w*|звон[ко]\w*|"
    r"опозда\w*|посещаемост\w*|прогул(?:ы|ов|ять|ива\w*)?|пропу[сщ]\w*|долг(?:и|ов|ам|а)?|дедлайн\w*|"
    r"во сколько (?:начинаем|заканчиваем|освободимся|к первой)|когда (?:начинаем|заканчиваем|освободимся)|"
    r"не (?:приду|пойду|поеду)|ехать|едем|поехать|поед(?:у|ешь|ет|ем|ете|ут)|езжать|идти|пойти|вставать|выходить|"
    r"что (?:у (?:меня|нас) )?(?:на )?(?:сегодня|завтра|послезавтра)|ко? скольки)\b", re.I,
)
FOLLOW_UP = re.compile(r"\b(?:а|и что|а если|если|во сколько|со скольки|до скольки|уверена|там|тут|туда|сколько|забить|можно|что дальше|перв\w*|последн\w*|тогда|завтра|сегодня|потом|стоит|точно|почему|зачем|когда|где)\b", re.I)


def day_brief(db, day, uid):
    slots = lessons(db, day)
    term = semester.describe(db, uid, day, slots)
    changes = bulletin(db, day) or {}
    return {
        "дата": str(day),
        "день": WEEKDAYS[day.weekday()],
        "уроки": [[s["start"], s["end"], s["title"], s["room"], s["subject"]] for s in slots],
        "отменены_номера": [c["number"] for c in changes.get("changes", []) if not c["subject"]],
        "замены_номера": [c["number"] for c in changes.get("changes", []) if c["subject"]],
        "события": semester.personal_events(term, day_events(db, day)),
        "статус": ({"pending": "расписание не опубликовано", "break": "каникулы",
                    "practice": "практика", "off": "занятия отменены"}.get(term["status"], "по расписанию")
                   if term else "по расписанию"),
        "напоминание": changes.get("reminder"),
    }


def focus(question, today, history):
    """Return whether this is a study question, and its dates ([] implicit, None invalid)."""
    days = mentioned_days(question, today)
    direct = bool(STUDY.search(question))
    continuing = FOLLOW_UP.search(question) or re.search(
        r"\b(?:пропу[сщ]|прогул|скип|проеб|не приду)", question, re.I
    )
    if not continuing and (direct or days == []):
        return direct, days
    # History is newest first. Only follow a continuous thread of student questions.
    explicit = days
    for text, sent in history:
        if not 0 <= (today - sent).days <= 1:
            break
        earlier = mentioned_days(text, sent)
        if days == []:
            days = earlier
        if STUDY.search(text):
            return True, days
        if earlier == [] and not FOLLOW_UP.search(text):
            break
    return direct, explicit


def study_brief(db, uid, clock, question, history=()):
    today = clock.date()
    relevant, requested = focus(question, today, history)
    if not relevant:
        return None
    if requested is None:
        return {"уточнение": "Дата некорректна. Уточни её перед расчётом."}
    target = requested[0] if requested else today
    following = target + timedelta(days=1)
    dates = requested[:3] if len(requested) > 1 else [target, following]
    days = [day_brief(db, d, uid) for d in dates]
    brief = {"расписание": days}
    if len(requested) <= 1:
        brief["дата_вопроса"] = str(target)
    if semester.enabled():
        p = semester.placement(db, uid)
        brief["учебный_календарь"] = {
            "последний_день": semester.LAST, "новый_семестр_и_практика": semester.FIRST,
            "между_ними": "каникулы, явка не нужна", "личная_практика": p,
            "пояснение": "Пустые поля не подтверждены. Время и дни смен не угадывай.",
        }
    if len(requested) > 1:
        return brief
    # Keep grades, personal tasks and unrelated records out of the model input.
    if not re.search(r"\b(?:ехать|идти|пойти|едем|поед\w*|поехать|стоит|прогул\w*|пропу[сщ]\w*|"
                     r"не (?:приду|пойду)|проеб\w*|забить|скип\w*|важн\w*|посещаемост\w*|долг\w*|дедлайн\w*|риск\w*|обязательн\w*)\b", question, re.I):
        return brief
    data = group(records(db, uid))
    strategy = strategy_for(data, (data["layout"] or [{}])[0].get("strategy", "Balance"))
    stats = {}
    ids = {s[4] for day in days for s in day["уроки"]}
    if re.search(r"посещаемост|пропу[сщ]|прогул", question, re.I):
        ids.update(m["subject"] for m in data["attendance"])
    catalog = subjects(db)
    cutoff = min(today, target) + timedelta(days=1)
    for sid in sorted(ids):
        info = academic(data, sid, cutoff, strategy, as_of=target)
        if info["total"]:
            stats[sid] = {k: info[k] for k in ("percent", "target", "attended", "total", "unit")}
            stats[sid]["предмет"] = catalog.get(sid, {}).get("short", sid)
    brief["обязательные_работы"] = [[c["date"], c["start"], c["title"]] for c in data["critical"]
                                    if str(target) <= c["date"] <= str(following) and not semester.holiday(c["date"])][:8]
    due = sorted((t for t in data["task"] if not t["done"] and t["due"] <= str(following)
                  and t["category"] != "personal"), key=lambda t: t["due"])
    slots = lessons(db, target)
    before_start = slots and (target > today or (
        target == today and clock.strftime("%H:%M") < slots[0]["start"]
    ))
    if before_start and not any(m["date"] == str(target) for m in data["attendance"]):
        scenario = simulate(data, target, slots, [slot["start"] for slot in slots], strategy)
        brief["если_пропустить_весь_день"] = {k: scenario[k] for k in ("impacts", "blocked", "unknown")}
        brief["если_пропустить_весь_день"]["дата"] = str(target)
    brief["посещаемость"] = stats
    brief["ближайшие_задачи"] = [[t["due"], t["title"]] for t in due[:5]]
    return brief
