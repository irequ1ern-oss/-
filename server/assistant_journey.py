"""Read-only timetable scenarios in private chat. A reminder needs a separate request."""
import re
from datetime import date, timedelta

from . import semester, shift_routes
from .assistant_actions import propose
from .assistant_study import last_card, ordinal
from .calendar import BELLS, lessons, minute, subjects
from .engine import academic, planning_group, services, strategy_for, train_after
from .personal_rail import lookup
from .study_dates import DATE, mentioned_days
from .models import Model
from .workspace import Change


class RideReview(Model):
    ride: Change
    end: int
    leave: int
    dep: int


AFTER = re.compile(
    r"(?:(?:а|и|ну|тогда|что будет|что|че|сколько (?:выиграю|сэкономлю)) )*"
    r"(?:если )?(?:я )?(?:(уйду|уйти|свалю|свалить|поеду|уеду|выйду|выйти|ехать|пойду)(?: домой)? )?"
    r"после (?:пары )?(\w+)(?: пары)?(?: домой)?")
HOME = re.compile(r"(?:а )?(?:когда (?:я )?(?:буду дома|домой|уеду|уеду домой)|во сколько (?:я )?(?:буду дома|домой|уеду|выходить домой)|"
                  r"(?:какая |когда |во сколько |покажи )?(?:ближайшая |ближайшую |следующая )?(?:электричк[ау]|рейс)(?: домой)?|дорога домой)")
ALARM = re.compile(r"(?:напомни (?:мне )?(?:выйти|о выходе|когда выходить)|(?:поставь|включи|создай) напоминание (?:на выход|о выходе))")


def hm(value):
    return f"{(value // 60) % 24:02d}:{value % 60:02d}" + (" (+1)" if value >= 1440 else "")


def forecast(g, slots, skipped, day, catalog):
    """Use actual recorded marks first, then project only unmarked lessons both ways."""
    plan = strategy_for(g, (g["layout"] or [{}])[0].get("strategy", "Balance"))
    cutoff = day + timedelta(days=1)
    marked = {m["start"] for m in g["attendance"] if m["date"] == str(day)}
    result, alerts = [], []
    missing = [s for s in slots if s["start"] not in marked]
    proposed = [dict(s, status="absent" if s["start"] in skipped else "present") for s in missing]
    full = g | {"attendance": g["attendance"] + [dict(s, status="present") for s in missing]}
    early = g | {"attendance": g["attendance"] + proposed}
    if marked.intersection(skipped):
        alerts.append("Уже выставленные отметки сохранены в обоих вариантах.")
    for sid in dict.fromkeys(s["subject"] for s in missing if s["start"] in skipped):
        complete = academic(full, sid, cutoff, plan, as_of=day)
        change = academic(early, sid, cutoff, plan, as_of=day)
        name = catalog[sid]["short"]
        result.append(dict(title=name, full=complete["percent"], after=change["percent"], target=change["target"],
                           below=change["attended"] * 100 < change["total"] * change["target"]))
        if change["profile"].get("required"):
            alerts.append(f"{name} · обязательное присутствие")
        if any(t.get("subject") == sid and not t["done"] and t["category"] == "debt" for t in g["task"]):
            alerts.append(f"{name} · есть долг")
        if not academic(g, sid, cutoff, plan, as_of=day)["total"]:
            alerts.append(f"{name} · в журнале пока нет отметок")
    for item in g["critical"]:
        if item["date"] == str(day) and item["start"] in skipped:
            alerts.append("Обязательная работа · " + item["title"])
    return result, alerts


def alarm(db, uid, card, clock):
    from .alerts import read_settings
    trip = card.get("trip")
    g = planning_group(db, uid)
    if not g.get("_personal_calendar") or not trip or card.get("practice"):
        return "Выбери рейс в разделе с маршрутом и проверь время выхода.", []
    if not read_settings(db, lookup(db, uid))["options"]["departures"]:
        return "Сначала включи «Напоминания о выходе» в уведомлениях. Затем выбери рейс заново.", []
    day = date.fromisoformat(card["day"])
    now = clock.hour * 60 + clock.minute
    current = train_after(g, day, card["end"])
    if (not current or any(current[k] != trip[k] for k in ("dep", "number", "leave"))
            or (day, current["leave"]) <= (clock.date(), now) or current["leave"] < card["end"]):
        return "Время выхода прошло или план изменился. Запроси ближайшую электричку ещё раз.", []
    prior = next((r for r in g["ride_alarm"] if r["date"] == str(day) and r["direction"] == "out"), None)
    if prior and prior["number"] == trip["number"]:
        return "На этот рейс уже стоит напоминание.", []
    key = str(day) + ".out"
    row = db.execute("SELECT version FROM entries WHERE user_id=? AND kind='ride_alarm' AND id=?", (uid, key)).fetchone()
    change = Change(kind="ride_alarm", id=key, version=row[0] if row else 0,
                    data=dict(date=str(day), direction="out", number=trip["number"]))
    review = RideReview(ride=change, end=card["end"], leave=trip["leave"], dep=trip["dep"])
    result = propose(db, uid, review, change=change.model_dump(), title=f'Рейс № {trip["number"]} · {hm(trip["dep"])}',
                     leave=hm(trip["leave"]))
    return ("Заменить напоминание для предыдущего рейса?" if prior else "Поставить напоминание на выход?",
            [dict(name="ride_alarm", **result)])


def journey(db, uid, lower, clock, turn):
    previous = last_card(turn)
    past = previous if previous.get("kind") == "journey" else {}
    if ALARM.fullmatch(lower):
        if not past:
            return "Для какого рейса? Сначала спроси «Когда ближайшая электричка домой?».", []
        return alarm(db, uid, past, clock)
    today = clock.date()
    dates = mentioned_days(lower, today)
    rest = " ".join(DATE.sub("", lower).split())
    rest = re.sub(r"\b(\d) (й|ой|ей)\b", r"\1", rest)
    rest = re.sub(r"^(?:(?:во сколько (?:я )?буду дома|сколько (?:времени )?(?:выиграю|сэкономлю)|"
                  r"на какую электричку (?:я )?успею|что будет с посещаемостью) )(?=если )", "", rest)
    rest = re.sub(r"(?<=пары) (?:и )?(?:во сколько (?:я )?буду дома|сколько (?:времени )?(?:выиграю|сэкономлю)|"
                  r"на какую электричку (?:я )?успею|что (?:будет )?с посещаемостью)$", "", rest)
    after = AFTER.fullmatch(rest)
    home = HOME.fullmatch(rest)
    if after and not after[1] and not past and "пары" not in rest:
        return
    if not (after or home or past and dates and rest in ("а", "", "тогда")):
        return
    if dates is None or len(dates) > 1:
        return "Уточни одну дату для сравнения.", []
    n = ordinal(after[2]) if after else past.get("pair") if not home or rest.startswith("а ") else None
    if after and (not n or n > len(BELLS)):
        return "Укажи номер пары от 1 до 4.", []
    anchor = previous.get("day") if previous.get("kind") in {"schedule", "journey"} else None
    continue_day = rest.startswith(("а ", "тогда ")) or (past and after and not after[1])
    day = dates[0] if dates else date.fromisoformat(anchor) if anchor and continue_day else today
    if day < today:
        return "На прошедшую дату рейс не подбираю. Укажи сегодня или будущую дату.", []
    slots = sorted(lessons(db, day), key=lambda s: s["start"])
    term = semester.describe(db, uid, day, slots)
    status = term["status"] if term else None
    now = clock.hour * 60 + clock.minute if day == today else 0
    g = planning_group(db, uid)
    rail = bool(g.get("_personal_calendar"))
    practice = status == "practice"
    direct = next((p for p in g["commute"] if p["mode"] == "duration"), None)
    all_end = minute(slots[-1]["end"]) if slots else None
    explicit = bool(re.search(r"ближайш|следующая|электричк|рейс", rest))
    end, skipped, trip, home_at = None, set(), None, None
    if not slots and (n or not practice and not explicit):
        from .assistant_shortcuts import schedule_reply
        answer, calls = schedule_reply(db, uid, day, clock, False)
        return answer + (" Пары для сравнения нет." if n else " Для расчёта нужен час выхода."), calls
    if n:
        bell = BELLS[n - 1]
        block = [s for s in slots if bell["start"] <= s["start"] and s["end"] <= bell["end"]]
        if not block:
            return f"На эту дату в расписании нет пары № {n}. Сверь изменения в расписании.", []
        end = minute(block[-1]["end"])
        if end < now:
            return ("Эта пара уже закончилась. Спроси «Когда ближайшая электричка домой?»." if rail else "Эта пара уже закончилась. Выбери следующую или другую дату."), []
        skipped = {s["start"] for s in slots if minute(s["start"]) >= end}
    elif practice:
        p = semester.placement(db, uid, with_route=True)
        if not p.get("end"):
            return "Пока нет времени конца смены. Укажи его в личном графике практики.", []
        end = max(now, minute(p["end"]))
        if rail:
            trip = next((t for t in shift_routes.routes(g, day, p)["out"] if t["latest"] >= end), None)
        home_at = trip["finish"] if trip else end + p["from_site"] if p.get("from_site") is not None else None
    elif explicit:
        if not rail:
            return "Для этого аккаунта нет личного расписания электричек.", []
        end = now
    elif slots:
        end = max(now, all_end)
    else:
        return

    if not practice:
        if rail and not direct:
            trip = train_after(g, day, end)
            home_at = trip["home"] if trip else None
        elif direct:
            home_at = end + direct["outbound_minutes"]
    impacts, notes = forecast(g, slots, skipped, day, subjects(db)) if skipped else ([], [])
    entry = {}
    if trip:
        if not practice:
            entry = next((t for t in services(g, day, "out") if t["number"] == trip["number"]), {})
            if entry.get("verify"):
                notes.append("Рейс требует сверки с табло.")
            if entry.get("delay"):
                notes.append(f'Учтена задержка {entry["delay"]} мин.')
        if trip["leave"] < end:
            notes.append("Запас до посадки меньше обычного.")
        trip = {k: trip[k] for k in ("number", "leave", "dep", "arr", "latest")}
    elif not home_at and rail:
        notes.append("В расписании на эту дату нет подходящего рейса.")
    saved = None
    if skipped:
        if trip:
            base = train_after(g, day, all_end)
            if base:
                saved = base["arr"] - trip["arr"]
        elif direct:
            saved = all_end - end
    card = dict(kind="journey", day=str(day), pair=n, end=end, fullEnd=all_end, rail=rail, practice=practice,
                trip=trip, home=home_at, skipped=len(skipped), impacts=impacts, alerts=notes, saved=saved,
                now=bool(explicit and not practice), alarm=bool(trip and not practice and trip["leave"] >= end
                           and trip["leave"] > now and not entry.get("verify")))
    if n and not skipped:
        reply = "Это последняя пара. После неё пропусков не будет."
    elif skipped:
        if saved is not None and saved > 0:
            gain = f"{saved // 60} ч {saved % 60} мин" if saved >= 60 else f"{saved} мин"
            reply = f'{"Дома будешь" if home_at is not None else "Приедешь на станцию"} на **{gain}** раньше.'
        elif saved == 0:
            reply = "Уедешь тем же рейсом. По времени выигрыша нет."
        elif saved is not None:
            reply = f"По этому маршруту приедешь на **{-saved} мин** позже."
        else:
            reply = f"Освободишься на **{all_end - end} мин** раньше."
        if any(s["below"] for s in impacts):
            reply += " По прогнозу есть предметы ниже цели."
    elif trip:
        reply = f'Ближайшая подходящая электричка по расписанию — **{hm(trip["dep"])}**.'
    elif home_at is not None:
        reply = f"По твоему маршруту будешь дома около **{hm(home_at)}**."
    else:
        reply = "Пока не могу рассчитать время дома."
    return reply, [dict(name="simulate_decision" if n else "calculate_departure_time", card=card)]
