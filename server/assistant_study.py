"""Short private study requests. Resolve only unambiguous references to actual records."""
import re
from datetime import timedelta
from uuid import uuid4

from .assistant_actions import MarkAttendance, prepare_marks, propose, study_batch
from .calendar import BELLS, lessons, subjects
from .db import audit, records
from .engine import academic, grade_summary, term_grades, planning_group, recovery, strategy_for
from .models import Grade, Task
from .study_dates import DATE, mentioned_days
from .workspace import Change


def normalize(text):
    return " ".join(re.sub(r"[^\w./:]+", " ", text.casefold().replace("ё", "е")).strip(" .").split())


def compact(text):
    return re.sub(r"\W+", "", normalize(text))


ALIASES = {
    "mss": "метрология метрологии метрологию",
    "pfo": "формообразование формообразованию формообразования",
    "pe": "физкультура физкультуре физкультуру физре физру физра",
    "matved": "материаловедение материаловедению матведу материаловеденья",
    "history": "история истории историю",
    "lang": "англ английский английскому английского инглиш английском",
    "ig": "графика графике графику инжграфика инжграфике инженернойграфике",
    "bzh": "бжд безопасность",
}


def course(catalog, phrase, *, approximate=False):
    key = compact(phrase)
    names = {sid: {compact(sid), compact(item["short"]), compact(item.get("full", "")),
                   *ALIASES.get(sid, "").split()} for sid, item in catalog.items()}
    exact = [sid for sid, words in names.items() if key and key in words]
    if exact:
        return exact[0] if len(exact) == 1 else None
    # Never infer a different subject on a write or correct a number in a course code.
    if not approximate or len(key) < 5 or not key.isalpha():
        return None

    def close(word):
        if not word.isalpha() or abs(len(word) - len(key)) > 1:
            return False
        for i in range(len(key)):
            if (key[:i] + key[i+1:] == word or word[:i] + word[i+1:] == key
                    or key[:i] + key[i+1:] == word[:i] + word[i+1:]
                    or key[:i] + key[i:i+2][::-1] + key[i+2:] == word):
                return True
        return word[:-1] == key

    fuzzy = [sid for sid, words in names.items() if any(close(word) for word in words)]
    return fuzzy[0] if len(fuzzy) == 1 else None


ORDINALS = {word: n for forms in (
    "первую вторую третью четвертую пятую шестую седьмую восьмую девятую десятую одиннадцатую двенадцатую",
    "первой второй третьей четвертой пятой шестой седьмой восьмой девятой десятой",
    "первая вторая третья четвертая пятая",
    "один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать",
) for n, word in enumerate(forms.split(), 1)}


def ordinal(token):
    token = token.strip(" №")
    if match := re.fullmatch(r"(\d{1,3})(?:ю|й|я|ой|ей|ую|го)?", token):
        return int(match[1])
    return ORDINALS.get(token)


def last_card(turn, kind=None):
    if not turn:
        return {}
    return next((c["card"] for c in turn["tools"] if c.get("card")
                 and (kind is None or c["card"].get("kind") == kind)), {})


def tasks_card(items, *, subject="", title=""):
    return dict(kind="tasks", count=len(items), subject=subject, title=title,
                rows=[dict(title=t["title"], due=t["due"], blocked=t["blocked"],
                           minutes=t.get("minutes"), ref=t.get("_id"), subject=t.get("subject", ""))
                      for t in items[:5]])


def grades_card(g, subject, name, today):
    s = grade_summary(g, subject, today)
    return dict(kind="grades", subject=subject, title=name, mean=s["mean"], count=s["count"],
                target=s["target"], rows=[dict(title=row["title"], day=row["date"], score=row["grade"])
                                          for row in reversed(s["grades"][-5:])])


QUERY = re.compile(
    r"(?:а |ну |тогда )?(?:покажи |скажи |какие |сколько )?(?:у меня |мои |моя )?"
    r"(?P<topic>что (?:у меня )?(?:осталось(?: сдать)?|сдавать|сдать)|че (?:там )?(?:осталось|сдавать|сдать)|"
    r"задач[иа]|долги|оценк[иа]|средний балл|средняя оценка|посещаемость|пропуски)"
    r"(?: у меня)?(?: (?:по |для )?(.+))?"
)
MOVE = re.compile(r"(?:а |тогда )?(?:перенеси (?:задачу )?(\w+)|(\w+)(?: задачу)? перенеси) (?:на |к )?(.+)")
DONE = re.compile(r"(?:а |тогда )?(?:закрой|сдал[а]?|заверши|отметь выполненной) (?:задачу )?(\w+)(?: задачу)?")
CHANGE_DUE = re.compile(r"(?:(?:нет|лучше|тогда|а|ой) )?(?:(?:давай|сделай|перенеси ее|перенеси) )?на (.+)")


def listed_task(db, uid, lower, turn, today):
    card = last_card(turn, "tasks")
    move, finish, correct = MOVE.fullmatch(lower), DONE.fullmatch(lower), CHANGE_DUE.fullmatch(lower)
    action = next((c for c in (turn or {}).get("tools", []) if c.get("name") == "update_task"), {})
    if not (move or finish or correct and action):
        return
    if correct:
        if action.get("status") not in {"awaiting_confirmation", "applied"}:
            return "Предыдущий перенос закрыт. Открой список задач и выбери работу ещё раз.", []
        ref = action["change"]["id"]
        expected = action["change"]["data"]
        when = correct[1]
    else:
        token = (move[1] or move[2]) if move else finish[1]
        index = ordinal(token)
        if index is None or token in {"один", "два", "три", "четыре", "пять"}:
            return
        if not card:
            if move or "задачу" in lower:
                return "Из какого списка выбрать? Напиши «Мои задачи» или уточни ответ со списком.", []
            return
        if not 1 <= index <= len(card["rows"]):
            return "Такого номера в показанном списке нет. Уточни номер работы.", []
        expected = card["rows"][index - 1]
        ref, when = expected.get("ref"), move[3] if move else None

    item = next((r for r in records(db, uid) if r["kind"] == "task" and r["id"] == ref), None)
    if not item or item["data"]["done"]:
        return "Этой работы уже нет среди открытых. Запроси «Мои задачи» ещё раз.", []
    task = item["data"]
    if (task["title"] != expected["title"] or task.get("subject", "") != expected.get("subject", "")
            or (not correct and task["due"] != expected["due"])
            or (correct and item["version"] != action["change"]["version"] + int(action["status"] == "applied"))):
        return "Работа изменилась после моего ответа. Покажи список заново, чтобы сверить её.", []
    if when:
        days = mentioned_days(when, today)
        if not DATE.fullmatch(when) or not days or days[0] < today:
            return "На какую дату перенести работу? Подойдёт, например, «на пятницу».", []
        if task["due"] == str(days[0]):
            return "У этой работы уже такой срок.", []
        data = dict(task, due=str(days[0]))
    else:
        data = dict(task, done=True, stage="submitted")
    c = Change(kind="task", id=ref, version=item["version"], data=data)
    result = propose(db, uid, c, change=c.model_dump(), beforeDue=task["due"])
    if correct and action["status"] == "awaiting_confirmation":
        db.execute("DELETE FROM proposals WHERE user_id=? AND id=?", (uid, action["proposal"]))
        result["replaces"] = action["proposal"]
        audit(db, uid, "ai.replaced", dict(proposal=action["proposal"]))
    return ("Проверь новый срок." if when else "Закрыть эту работу?",
            [dict(name="update_task" if when else "complete_task", **result)])


def subject_query(db, uid, lower, turn, today):
    last = last_card(turn)
    match = QUERY.fullmatch(lower)
    if match:
        topic, name = match.groups()
        kind = ("grades" if "оценк" in topic or "балл" in topic else
                "stats" if topic in {"посещаемость", "пропуски"} else "tasks")
        debts = topic == "долги"
    elif last.get("kind") in {"tasks", "stats", "grades"} and (next_subject := re.fullmatch(r"(?:а |тогда )?по (.+)", lower)):
        name, kind = next_subject[1], last["kind"]
        debts = last.get("debts", False)
    else:
        return
    catalog = subjects(db)
    if name and name not in ("нему", "этому предмету", "ней"):
        sid = course(catalog, name, approximate=True)
        if not sid:
            return
    else:
        sid = last.get("subject") if lower.startswith(("а ", "тогда ")) or name else ""
    if not sid and kind != "tasks":
        if kind == "grades" and not name:
            data = term_grades(planning_group(db, uid), today)
            rows = sorted(data, key=lambda g: g["date"], reverse=True)
            return ("Последние оценки по всем предметам." if rows else "За этот семестр пока нет оценок.",
                    [dict(name="get_grades", card=dict(kind="grades", title="Все предметы", count=len(rows),
                        rows=[dict(day=g["date"], title=catalog.get(g["subject"], {}).get("short", g["title"]),
                                   score=g["grade"]) for g in rows[:5]]))])
        return
    title = catalog.get(sid, {}).get("short", "")
    g = planning_group(db, uid)
    if kind == "tasks":
        items = [t for t in recovery(g, today) if (not sid or t.get("subject") == sid)
                 and (not debts or t["category"] == "debt")]
        card = tasks_card(items, subject=sid, title=title)
        card["debts"] = debts
        first = next((t for t in items if not t["blocked"]), None)
        message = ("Открытых долгов нет." if debts else "Открытых задач нет.")
        if first:
            message = "Первой возьми **«" + first["title"] + "»**."
        elif items:
            message = "Сначала нужно закрыть связанные задачи."
        if len(items) > 5:
            message += " Показываю первые пять."
        return message, [dict(name="get_tasks", card=card)]
    if kind == "grades":
        card = grades_card(g, sid, title, today)
        return ("Вот последние оценки." if card["rows"] else f"По предмету «{title}» за этот семестр оценок пока нет.",
                [dict(name="get_grades", card=card)])
    strategy = strategy_for(g, (g["layout"] or [{}])[0].get("strategy", "Balance"))
    stat = academic(g, sid, today + timedelta(days=1), strategy)
    rows = [dict(title=title, percent=stat["percent"], unit=stat["unit"], target=stat["target"],
                 missed=stat["total"] - stat["attended"])] if stat["total"] else []
    return (("Цель достигнута." if 100 * stat["attended"] >= stat["target"] * stat["total"] else "Посещаемость ниже цели.")
            if rows else f"По предмету «{title}» пока нет отметок за семестр.",
            [dict(name="get_attendance", card=dict(kind="stats", subject=sid, rows=rows))])


SCORES = {"двойку": 2, "тройку": 3, "четверку": 4, "пятерку": 5,
          "два": 2, "три": 3, "четыре": 4, "пять": 5}
GRADE = re.compile(r"(?:получил[а]?|заработал[а]?|запиши|добавь|поставь|поставили|мне поставили) "
                   r"(?:оценку )?([2-5]|" + "|".join(SCORES) + r") по (.+)")
ARRIVE = re.compile(r"(?:пришел|пришла|приехал[а]?|был[а]?|присутствовал[а]?) (?:ко?|на|со?) (\w+) (?:пару|паре|пары)")
PASS = re.compile(r"(?:сдал[а]?|закрыл[а]?) (.+?)(?: по (.+))?")
WORK = re.compile(r"(?:(\w+) )?(практическ(?:ую|ая)|практику|практическую работу|пр|лаб(?:у|ораторную)?|лр)"
                  r"(?: работ[уа])? *(?:номер )?(\d{1,3})?")
PRACTICAL = re.compile(r"(?:\bпр\.?|\bпракт(?:ическ\w*)?\.?)\s*(?:работ\w* )?(?:номер )?(\d+)(?!\d)")
LAB = re.compile(r"(?:\bлр\.?|\bлаб(?:ораторн\w*|у)?\.?)\s*(?:работ\w* )?(?:номер )?(\d+)(?!\d)")


def grade_change(rows, subject, day, value, title, today):
    if day > today:
        raise ValueError("Оценка относится к будущей дате. Уточни день.")
    data = Grade(subject=subject, date=day, grade=value, title=title).model_dump(mode="json")
    if any(row["kind"] == "grade" and row["data"] == data for row in rows):
        raise ValueError("Такая оценка уже есть за этот день. Если это другая работа, укажи её название.")
    return Change(kind="grade", id=str(uuid4()), version=0, data=data)


def submitted(rows, sid, number, is_lab, day):
    pattern = LAB if is_lab else PRACTICAL
    found = [r for r in rows if r["kind"] == "task" and (not sid or r["data"].get("subject") == sid)
             and any(int(m[1]) == number for m in pattern.finditer(normalize(r["data"]["title"])))]
    active = [r for r in found if not r["data"]["done"]]
    if len(active) > 1:
        raise ValueError("Нашла несколько подходящих работ. Уточни предмет или выбери номер из «Моих задач».")
    if active:
        row = active[0]
        if row["data"].get("depends") and not any(
                r["kind"] == "task" and r["id"] == row["data"]["depends"] and r["data"]["done"] for r in rows):
            raise ValueError("Сначала нужно завершить связанную работу. Открой «Мои задачи».")
        return Change(kind="task", id=row["id"], version=row["version"],
                      data=dict(row["data"], done=True, stage="submitted"))
    if found:
        raise ValueError("Эта работа уже отмечена как сданная. Проверь список задач.")
    if not sid:
        raise ValueError("По какому предмету сдана работа? Добавь его к сообщению, например «сдал ПР 10 по ПФО».")
    label = "Лабораторная" if is_lab else "Практическая"
    data = Task(subject=sid, title=f"{label} № {number}", due=day, category="practice", done=True)
    return Change(kind="task", id=str(uuid4()), version=0, data=data.model_dump(mode="json"))


def report(db, uid, text, clock, turn):
    """Recognize a fully understood report only. No updates for questions or guesses."""
    if len(text) > 480 or "?" in text or re.search(r"\b(?:если|может|вдруг|например|допустим)\b", text, re.I):
        return
    today = clock.date()
    value = text.lower().replace("ё", "е")
    if not re.search(r"\b(?:пришел|пришла|приехал[а]?|сдал[а]?|закрыл[а]?|получил[а]?|заработал[а]?|поставил[аи]?|поставь|запиши|добавь|был[а]?)\b", value):
        return
    dates = mentioned_days(value, today)
    if dates is None or len(dates) > 1:
        return "Уточни одну дату для всех изменений.", []
    day = dates[0] if dates else today
    value = DATE.sub(lambda m: m[0] if re.search(r"\b(?:мдк|оп|пм)\.?\s*$", value[:m.start()]) else " ", value)
    cleaned = re.sub(r"(?<=\d)-(ю|ую|ой|ей|й)\b", r"\1", value)
    cleaned = normalize(re.sub(r"\.(?=\s+(?:получил|пришел|сдал|закрыл|поставили))", " ", cleaned))
    cleaned = re.sub(r"^(?:(?:отметь что|запиши что|отметь|я) )+", "", cleaned)
    # Dictation may contain no punctuation between verbs.
    pieces = re.split(r" (?:и )?(?:я )?(?=(?:получил[а]?|сдал[а]?|закрыл[а]?|пришел|пришла|мне поставили|поставили)\b)", cleaned)
    parts = {}
    for piece in pieces:
        for key, pattern in (("arrive", ARRIVE), ("grade", GRADE), ("pass", PASS)):
            if match := pattern.fullmatch(piece):
                if key in parts:
                    return
                parts[key] = match
                break
        else:
            return
    if not parts:
        return
    work, arrival, grade = (parts.get(k) for k in ("pass", "arrive", "grade"))
    if work:
        entry = WORK.fullmatch(work[1])
        if not entry or bool(entry[1]) == bool(entry[3]):
            return
        number = ordinal(entry[1] or entry[3])
        if not number:
            return
    if arrival:
        index = ordinal(arrival[1])
        if not index or index > len(BELLS):
            return
    if day > today:
        return "Этот день ещё не наступил. Могу показать расписание или рассчитать прогноз.", []
    catalog = subjects(db)
    if grade:
        sid = course(catalog, grade[2])
        if not sid:
            return
    else:
        sid = None
    work_sid = course(catalog, work[2]) if work and work[2] else sid or last_card(turn).get("subject")
    if work and work[2] and not work_sid:
        return
    rows = records(db, uid)
    changes, marks, info = [], [], []
    if arrival:
        bell = BELLS[index - 1]
        starts = [s["start"] for s in lessons(db, day) if s["start"] >= bell["start"] and s["end"] <= bell["end"]
                  and (day < today or s["start"] <= clock.strftime("%H:%M"))]
        if not starts:
            return "На это время нет начавшихся уроков. Проверь дату и номер пары. Ничего не записала.", []
        changes, marks = prepare_marks(db, uid, MarkAttendance(day=day, starts=starts, status="present"), clock, rows)
        if not changes:
            info.append("На этой паре уже отмечено присутствие.")
        elif index > 1:
            info.append("Более ранние пары оставлю без изменений.")
    if grade:
        score = SCORES.get(grade[1]) or int(grade[1])
        changes.append(grade_change(rows, sid, day, score, "Оценка с занятия", today))
    if work:
        action = submitted(rows, work_sid, number, entry[2].startswith("л"), day)
        if not action.version:
            info.append("Такой задачи ещё нет. Предлагаю добавить её сразу сданной.")
        changes.append(action)
    if not changes:
        return " ".join(info), []
    review = study_batch(db, uid, changes, marks)
    return " ".join(["Проверь перед сохранением.", *info]), [review]


def visible_context(db, uid, turn, question, explicit):
    """Allow only the last relevant, bounded card, never a full proposal or private note."""
    if not explicit and not re.search(
            r"\b(?:а|их|ему|по нему|она|ее|эту|какую|почему|объясни|сравни|разбер\w*|подробнее|"
            r"перв\w*|втор\w*|трет\w*|четверт\w*|пят\w*|последн\w*|тогда|если|какая|успею|эти|так)\b",
            normalize(question)):
        return None
    card = last_card(turn)
    if not card:
        return None
    if card["kind"] == "tasks":
        result = []
        for i, t in enumerate(card["rows"], 1):
            row = db.execute("""SELECT json_extract(body,'$.title'),json_extract(body,'$.due'),
                                    json_extract(body,'$.done') FROM entries
                                WHERE user_id=? AND kind='task' AND id=?""", (uid, t.get("ref"))).fetchone()
            if row:
                result.append([i, t["ref"], row[0][:110], row[1], "сдано" if row[2] else "открыто"])
        return {"задачи_по_номерам": result} if result else None
    if card["kind"] == "journey":
        return {k: card.get(k) for k in ("day", "pair", "end", "skipped", "saved", "impacts")}
    if card["kind"] == "schedule":
        return {"дата": card["day"], "уроки": [[s["start"], s["title"]] for s in card["slots"][:8]]}
    if card["kind"] in {"grades", "stats"}:
        return {"вид": card["kind"], "предмет": card.get("subject"), "строки": card["rows"][:5]}
