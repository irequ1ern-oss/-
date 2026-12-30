"""Exact private commands and snapshots for interactive clients. Never execute arbitrary model markup."""
import re
from collections import Counter
from datetime import date, timedelta

from . import semester
from .assistant_actions import selected_history
from .assistant_study import (tasks_card as task_card, listed_task, subject_query, report,
                              normalize, course, grades_card)
from .assistant_journey import journey
from .calendar import BELLS, subjects, minute
from .engine import planning_group, academic, recovery, strategy_for, train_after
from .private_context import day_brief
from .study_dates import DATE, MONTHS, mentioned_days, message_day


def calendar_card(db, uid, day):
    data = day_brief(db, day, uid)
    slots = [dict(start=start, end=end, title=title, room=room)
             for start, end, title, room, _ in data["уроки"]]
    return dict(kind="schedule", day=str(day), status=data["статус"], slots=slots,
                events=data["события"], reminder=data["напоминание"],
                changed=data["замены_номера"], cancelled=data["отменены_номера"])


def stats_card(db, stats):
    catalog = subjects(db)
    return dict(kind="stats", rows=[
        dict(title=catalog.get(s["subject"], {}).get("short", s["subject"]),
             percent=s["percent"], target=s["target"], unit=s["unit"],
             missed=s["total"] - s["attended"])
        for s in stats[:5] if s["total"]
    ])


def tool_card(db, uid, name, raw, result, today):
    if name in {"get_schedule", "get_schedule_changes"}:
        return calendar_card(db, uid, date.fromisoformat(raw["day"]))
    if name == "get_grades":
        catalog = subjects(db)
        sid = course(catalog, raw["subject"])
        if sid:
            return grades_card(planning_group(db, uid), sid, catalog[sid]["short"], today)
    if name in {"get_tasks", "get_academic_debts"}:
        return task_card(result)
    if name in {"get_attendance", "get_subject_details", "forecast_attendance"}:
        return stats_card(db, [result])
    return None


def next_step(data, day, clock, slots, task):
    title = f'«{task["title"]}»'
    now = minute(clock.strftime("%H:%M")) if day == clock.date() else 0
    release = minute(slots[-1]["end"]) if slots else None
    home = None
    if release is not None and day >= clock.date() and now <= release:
        route = next((p for p in data["commute"] if p["mode"] == "duration"), None)
        if route:
            home = release + route["outbound_minutes"]
        else:
            trip = train_after(data, day, release)
            if trip:
                home = trip["home"]
                if task.get("portable") and 0 < task.get("minutes", 0) <= trip["arr"] - trip["dep"]:
                    time = f'{trip["dep"] // 60:02d}:{trip["dep"] % 60:02d}'
                    return f'На рейсе в **{time}** хватит времени на задачу {title}.'
    if home is not None and home + task.get("minutes", 0) < 1440:
        return f'Дома будешь около **{home // 60:02d}:{home % 60:02d}**. Начни с задачи {title}.'
    return f'Первым делом — {title}.'


def schedule_reply(db, uid, day, clock, plan):
    card = calendar_card(db, uid, day)
    slots = card["slots"]
    status = card["status"]
    if plan and day == clock.date() and slots:
        card["slots"] = [s for s in slots if s["end"] > clock.strftime("%H:%M")]
        summary = (f'Занятия до **{slots[-1]["end"]}**.' if card["slots"] else "Занятия уже закончились.")
        if not card["slots"]:
            card["status"] = "занятия завершены"
    elif slots:
        summary = f'Занятия с **{slots[0]["start"]}** до **{slots[-1]["end"]}**.'
    elif card["events"]:
        event = card["events"][0]
        when = event.get("when") or event.get("start")
        summary = event["title"] + (" · " + when if when else "") + "."
    elif status == "каникулы":
        first = date.fromisoformat(semester.FIRST)
        summary = f"Каникулы. Практика начнётся {first.day} {MONTHS[first.month - 1]}."
    elif status == "расписание не опубликовано":
        summary = "Расписание ещё не опубликовано. Считать этот день выходным пока рано."
    else:
        summary = "В расписании на этот день занятий нет."
    calls = [dict(name="get_schedule", card=card, plan=plan)]
    if plan:
        data = planning_group(db, uid)
        tasks = [t for t in recovery(data, day) if t["due"] <= str(day)]
        first = next((t for t in tasks if not t["blocked"]), None)
        if first:
            summary += "\n" + next_step(data, day, clock, slots, first)
        elif tasks:
            summary += "\nСначала закрой задачи, от которых зависят эти работы."
        else:
            summary += "\nВ списке нет открытых задач со сроком до конца дня."
        if tasks:
            calls.append(dict(name="get_tasks", card=task_card(tasks)))
    return summary, calls


def attendance_stats(db, uid, day, lower):
    g = planning_group(db, uid)
    strategy = strategy_for(g, (g["layout"] or [{}])[0].get("strategy", "Balance"))
    catalog = subjects(db)
    stats = [academic(g, key, day + timedelta(days=1), strategy) for key in catalog]
    known = sorted((s for s in stats if s["total"]), key=lambda s: s["percent"])
    if not known:
        return "В журнале за этот семестр пока нет отметок для расчёта.", []
    def deficit(s):
        return s["target"] - s["attended"] * 100 / s["total"]

    below = sorted((s for s in known if deficit(s) > 0), key=deficit, reverse=True)
    if "больше пропусков" in lower:
        counts = Counter(m["subject"] for m in g["attendance"]
                         if m["status"] == "absent" and semester.lower_bound(day) <= m["date"] <= str(day))
        known.sort(key=lambda s: -counts[s["subject"]])
        highest = counts[known[0]["subject"]]
        names = [catalog[s["subject"]]["short"] for s in known if counts[s["subject"]] == highest]
        text = ("Больше всего отметок «Пропуск» — **" + str(highest) + "** (" + ", ".join(names) + ")."
                if highest else "В этом семестре в журнале нет отметок «Пропуск».")
    elif not below:
        text = "По всем предметам с отметками цель достигнута."
    else:
        key = below[0]["subject"]
        gap = format(deficit(below[0]), ".1f").replace(".", ",") if deficit(below[0]) >= 0.1 else "менее 0,1"
        text = (f'Предметов ниже цели — **{len(below)}**. Самый большой разрыв по предмету '
                f'«{catalog[key]["short"]}» — **{gap} п. п.**')
    risks = "ниже цели" in lower or "риски" in lower
    return text, [dict(name="get_attendance", card=stats_card(db, below if risks and below else known))]


SCHEDULE = re.compile(r"(?:покажи )?(?:что (?:у меня |у нас )?|ч[её] (?:там )?|расписание |пары |какие пары |план )(?:на )?(.+)")
REMEMBER = re.compile(r"запомни(?:,? пожалуйста)?(?:,? что)?[,: ]+(.+)", re.I)
CREATE = re.compile(r"(?:создай|добавь|запиши) (задачу|напоминание)[ :]+(.+)", re.I)
MARK = re.compile(r"отметь[ ,:]+(.+)")
STATES = {"был": "present", "была": "present", "присутствие": "present",
          "присутствовал": "present", "присутствовала": "present", "пропуск": "absent",
          "отсутствие": "absent", "не был": "absent", "не была": "absent",
          "пропустил": "absent", "пропустила": "absent", "опоздание": "late",
          "опоздал": "late", "опоздала": "late", "уважительная": "excused"}
ORDERS = {word: n for forms in ("первую вторую третью четвертую", "первой второй третьей четвертой",
                                "первый второй третий четвертый пятый шестой седьмой восьмой")
          for n, word in enumerate(forms.split(), 1)}


def mark_command(text, today):
    days = mentioned_days(text, today)
    if not days or len(days) != 1:
        return None
    rest = DATE.sub(" ", text).replace("ё", "е")
    rest = " ".join(re.sub(r"[,—]|:(?!\d)", " ", rest).split())
    match = re.fullmatch(r"(?:что )?(?:я )?(" + "|".join(STATES) + r") (?:на |в )?(.+)", rest)
    if not match:
        return None
    status, at = match.groups()
    if re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d", at):
        starts = [at.zfill(5)]
    else:
        order, _, unit = at.partition(" ")
        n = int(order) if re.fullmatch("[1-8]", order) else ORDERS.get(order)
        if not n or unit not in ("пару", "паре", "урок", "уроке"):
            return None
        if unit in ("пару", "паре"):
            if n > len(BELLS):
                return None
            starts = [BELLS[n - 1]["start"], BELLS[n - 1]["resume"]]
        else:
            starts = [b[k] for b in BELLS for k in ("start", "resume")][n - 1:n]
    return dict(day=str(days[0]), status=STATES[status], starts=starts)


def shortcut(db, uid, form, clock, tool):
    today = clock.date()
    text = form.text.strip().rstrip(".!?").strip()
    lower = text.lower()

    def draft(name, raw, answer):
        try:
            result = tool(db, uid, name, raw)
        except ValueError as exc:
            return str(exc), []
        return answer, [dict(name=name, **result)]

    if match := MARK.fullmatch(lower):
        args = mark_command(match[1], today)
        if args:
            return draft("mark_attendance", args, "Проверь время и отметку перед записью в журнал.")
    if match := REMEMBER.fullmatch(text):
        if not form.include_memory:
            return "Память отключена в параметрах чата. Включи её, чтобы сохранить запись.", []
        fact = match[1].strip()
        if 1 <= len(fact) <= 1500:
            return draft("save_memory", dict(title=fact[:64], text=fact),
                         "Буду учитывать это в личном чате, если подтвердишь запись.")
    if match := CREATE.fullmatch(text):
        phrase = re.sub(r"^(?:на|до|к)\s+", "", match[2].strip(), flags=re.I)
        days = mentioned_days(phrase, today)
        if days is None:
            return "Проверь дату. Такого дня в календаре нет.", []
        if len(days) == 1 and not re.search(r"\d:\d\d|\b(?:час\w*|утром|вечером)\b", phrase, re.I):
            edge = [m for m in DATE.finditer(phrase) if (m.start() == 0 or m.end() == len(phrase))
                    and not re.search(r"\b(?:мдк|оп|пм)\.?\s*$", phrase[:m.start()], re.I)]
            if len(edge) == 1:
                d = edge[0]
                title = (phrase[d.end():] if not d.start() else
                         re.sub(r"\s+(?:на|до|к)$", "", phrase[:d.start()].strip(), flags=re.I))
                title = title.strip(" ,:—«»")
                if 1 <= len(title) <= 180:
                    name = "create_task" if match[1].lower() == "задачу" else "create_reminder"
                    return draft(name, dict(title=title, due=str(days[0])), "Проверь название и срок.")
    if lower in ("мои задачи", "покажи задачи", "что сдавать первым", "список задач"):
        tasks = recovery(planning_group(db, uid), today)
        first = next((t for t in tasks if not t["blocked"]), None)
        answer = (f'Начни с задачи «{first["title"]}». У неё ближайший срок.' if first else
                  "Сначала проверь зависимости задач." if tasks else "Открытых задач пока нет.")
        return answer, [dict(name="get_tasks", card=task_card(tasks))]
    if lower in ("моя посещаемость", "где больше пропусков", "где я ниже цели", "покажи посещаемость",
                 "где посещаемость ниже цели", "риски по посещаемости"):
        return attendance_stats(db, uid, today, lower)
    match = SCHEDULE.fullmatch(lower)
    if match and DATE.fullmatch(match[1]):
        dates = mentioned_days(match[1], today)
        if not dates:
            return "Не нашла такой даты в календаре. Проверь число и месяц.", []
        return schedule_reply(db, uid, dates[0], clock, "план " in lower)
    previous = selected_history(db, uid, form)
    turn = previous[0] if previous and (form.reply_to or
                0 <= (today - message_day(previous[0]["at"], today)).days <= 1) else None
    if turn and DATE.fullmatch(lower.removeprefix("а ")):
        calls = turn["tools"]
        dates = mentioned_days(lower, today)
        if calls and calls[0].get("card", {}).get("kind") == "schedule" and dates:
            return schedule_reply(db, uid, dates[0], clock, calls[0].get("plan", False))
    if form.dialogue:
        query = normalize(text)
        try:
            return (journey(db, uid, query, clock, turn)
                    or listed_task(db, uid, query, turn, today)
                    or subject_query(db, uid, query, turn, today)
                    or report(db, uid, form.text, clock, turn))
        except ValueError as exc:
            return str(exc)[:180], []
    return None
