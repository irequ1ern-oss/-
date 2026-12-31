from . import semester, diary, shift_routes, personal_rail
import hashlib
import json
from collections import Counter
from datetime import date, timedelta
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import Field, ValidationError

from .substitutions import bulletin, changed_week
from .achievements import collection, unlock, leaderboard
from .auth import current, catalog_editor, role, permissions
from .auto_attendance import catch_up
from .ai_config import available_models
from .calendar import calendar_revision, day_events, subjects, lessons, minute, school_now, day_range
from .db import transaction, records, now, audit
from .engine import (
    planning_group,
    grade_summary,
    academic,
    attendance_units,
    optimize,
    simulate,
    strategy_for,
    PRESETS,
    recovery,
    time_report,
    train_after,
    VERSION,
)
from .models import MODELS, Model, Clock
from .departure import connections, last_pair_options

# Static form definitions are identical for every account and date.
FORM_SCHEMAS = {k: v.model_json_schema() for k, v in MODELS.items() if k != "ride_alarm"}
SCHEMA_REVISION = hashlib.sha256(json.dumps(FORM_SCHEMAS, sort_keys=True).encode()).hexdigest()[:16]
router = APIRouter(prefix="/api")
KEY = r"^[A-Za-z0-9_.:-]{1,100}$"


class Change(Model):
    kind: str = Field(max_length=32)
    id: str = Field(pattern=KEY)
    version: int = Field(ge=0)
    data: dict[str, Any] | None
    restore_auto: bool = False
    photo: str | None = Field(default=None, max_length=640000)


class Batch(Model):
    # Old installed clients may omit the expected account.
    username: str | None = Field(default=None, min_length=1, max_length=80)
    calendar_revision: str | None = Field(default=None, max_length=128)
    changes: list[Change] = Field(min_length=1, max_length=500)


def reject(msg):
    raise HTTPException(422, msg)


def assessment_for(db, uid, work):
    return db.execute(
        """SELECT id, body FROM entries WHERE user_id=? AND kind='grade'
           AND json_extract(body, '$.work')=?""", (uid, work)
    ).fetchone()


def prepare_assessment(db, uid, key, data, raw, old, importing):
    # A linked assessment is a single ordinary grade. Earlier attempts never
    # become separate rows in semester statistics, forecasts or exports.
    prior = json.loads(old["body"]) if old else {}
    if "work" not in raw and prior.get("work"):
        data["work"] = prior["work"]
    work = data["work"]
    if work:
        task = db.execute(
            "SELECT body FROM entries WHERE user_id=? AND kind='task' AND id=?",
            (uid, work),
        ).fetchone()
        if not task or json.loads(task["body"]).get("subject") != data["subject"]:
            reject("Выбери работу по этому предмету")
        linked = assessment_for(db, uid, work)
        if linked and linked["id"] != key:
            raise HTTPException(409, "У работы уже есть оценка. Открой её для исправления.")
        if prior.get("work") and prior["work"] != work:
            reject("Сначала отвяжи оценку от предыдущей работы")
    if not importing:
        # Keep history under server control, including for older installed clients.
        history = prior.get("previous", [])
        if prior and (work or prior.get("work") or history) and prior["grade"] != data["grade"]:
            if len(history) >= 500:
                reject("Достигнут лимит истории исправлений")
            history.append(dict(date=prior["date"], grade=prior["grade"]))
        data["previous"] = history
    if not data["previous"]:
        data.pop("previous")
    if not work:
        data.pop("work")


def save_change(db, uid, change, *, restore_history=False):
    kind, key, version = change.kind, change.id, change.version
    if change.photo is not None and (kind != "shift_log" or not change.data):
        reject("Фото доступно только внутри дневника")
    cls = MODELS.get(kind)
    if kind == "ride_alarm":
        alarm_user = personal_rail.lookup(db, uid)
        if not personal_rail.eligible(alarm_user):
            raise HTTPException(403, "Этот маршрут недоступен")
    if not cls:
        reject("Неизвестный тип записи")
    old = db.execute(
        "SELECT version,body FROM entries WHERE user_id=? AND kind=? AND id=?",
        (uid, kind, key),
    ).fetchone()
    if (old["version"] if old else 0) != version:
        raise HTTPException(409, "Запись уже изменилась. Обнови данные перед повтором.")
    if change.data is None:
        if not old:
            raise HTTPException(404, "Запись уже удалена")
        if (
            kind == "task"
            and db.execute(
                """SELECT 1 FROM entries WHERE user_id=? AND kind='task'
                                           AND json_extract(body,'$.depends')=?""",
                (uid, key),
            ).fetchone()
        ):
            reject("У этой задачи есть зависимые задачи")
        if kind == "task":
            # Keep the grade and its attempts. A later task with the same id
            # (for example a re-imported chat assignment) must not inherit it.
            linked = assessment_for(db, uid, key)
            if linked:
                db.execute(
                    """UPDATE entries SET body=json_remove(body, '$.work'),
                       version=version+1, updated=? WHERE user_id=? AND kind='grade' AND id=?""",
                    (now(), uid, linked["id"]),
                )
            db.execute("DELETE FROM attachments WHERE user_id=? AND task=?", (uid, key))
        db.execute(
            "DELETE FROM entries WHERE user_id=? AND kind=? AND id=?", (uid, kind, key)
        )
        detail = dict(kind=kind, id=key, version=version)
        if kind == "attendance":
            detail["before"] = json.loads(old["body"])["status"]
        audit(db, uid, "delete", detail)
        return
    try:
        data = cls.model_validate(change.data).model_dump(mode="json")
    except ValidationError as e:
        reject(
            "Проверь поле "
            + ".".join(map(str, e.errors()[0]["loc"]))
            + " · "
            + e.errors()[0]["msg"]
        )
    if kind in {"layout", "commute", "travel", "chat_settings", "assistant_profile", "workshop", "placement", "honors"} and key != "default":
        reject("Используй основную запись профиля")
    if "subject" in data and data["subject"] and data["subject"] not in subjects(db):
        reject("Неизвестный предмет")
    if kind == "grade":
        prepare_assessment(db, uid, key, data, change.data, old, restore_history)
    if kind == "task" and old:
        prior_task = json.loads(old["body"])
        if "note" not in change.data:
            data["note"] = prior_task.get("note", "")
        if data["subject"] != prior_task.get("subject") and assessment_for(db, uid, key):
            reject("Перед сменой предмета отвяжи оценку в карточке работы")
    if kind == "note" and data["lesson"] and not restore_history:
        # Keep an original note editable if its timetable slot was replaced later.
        prior = json.loads(old["body"]) if old else {}
        if (data["lesson"], data["subject"]) != (prior.get("lesson"), prior.get("subject")):
            when, start = data["lesson"].split(".")
            if not any(slot["start"] == start and slot["subject"] == data["subject"]
                       for slot in lessons(db, date.fromisoformat(when))):
                reject("Урок изменился. Обнови расписание или сохрани заметку без привязки.")
    if kind == "subject" and data["subject"] != key:
        reject("Предмету соответствует одна карточка")
    if kind == "ride_alarm":
        if key != data["date"] + "." + data["direction"]:
            reject("Проверь дату поездки")
        if not restore_history:
            from .alerts import read_settings
            if not read_settings(db, alarm_user)["options"]["departures"]:
                reject("Сначала включи напоминания о выходе")
            day = date.fromisoformat(data["date"])
            g = planning_group(db, uid)
            g["ride_alarm"] = [data]
            planned = personal_rail.saved_alarm(g, day, data["direction"])
            now_msk = school_now()
            when = (day - now_msk.date()).days * 1440 - now_msk.hour * 60 - now_msk.minute
            if not planned or planned[0] + when <= 0:
                reject("Время выхода прошло или рейс изменился. Обнови расписание.")
            if semester.describe(db, uid, day, lessons(db, day))["status"] == "practice":
                reject("Выбери рейс в графике практики")
    if kind == "shift_ride":
        if key != data["date"] + "." + data["direction"]:
            reject("Проверь дату поездки")
        if not restore_history:
            day = date.fromisoformat(data["date"])
            plan = semester.placement(db, uid, with_route=True)
            choices = shift_routes.routes(planning_group(db, uid), day, plan)[data["direction"]]
            if not any(t["id"] == data["trip"] and (data["after"] is None or t["latest"] >= data["after"])
                       for t in choices):
                raise HTTPException(409, "Рейс изменился. Обнови расписание.")
    if kind == "shift_log":
        shift_day = date.fromisoformat(data["date"])
        instant = school_now()
        if key != str(shift_day) or shift_day > instant.date():
            reject("Отметить можно только текущую или прошедшую смену")
        # A later edit to a plan must not erase or reassign a historical visit.
        if not old and not restore_history:
            term = semester.describe(db, uid, shift_day, lessons(db, shift_day))
            if not term or term["status"] != "practice":
                reject("На эту дату нет смены. Проверь личный график.")
            if shift_day == instant.date() and (term["plan"].get("start") or "") > instant.strftime("%H:%M"):
                reject("Смена ещё не началась")
    if kind == "attendance":
        if key != data["date"] + "." + data["start"]:
            reject("Неверный идентификатор урока")
        today = school_now()
        if (data["date"], data["start"]) > (
            today.date().isoformat(),
            today.strftime("%H:%M"),
        ):
            reject("Будущий урок доступен в симуляторе")
        match = next(
            (
                l
                for l in lessons(db, date.fromisoformat(data["date"]), profile_user_id=uid)
                if l["start"] == data["start"]
            ),
            None,
        )
        prior = json.loads(old["body"]) if old else None
        if not match and not prior and not restore_history:
            reject("На это время нет урока")
        source = data if restore_history and not old else prior or match
        data.update(subject=source["subject"], end=source["end"])
        if prior:
            # Older records may predate the teacher field. Never attach a
            # current substitute to a historical mark when editing its status.
            data["teacher"] = prior.get("teacher") or ""
        elif not restore_history:
            data["teacher"] = match.get("teacher", "")
        duration = minute(data["end"]) - minute(data["start"])
        if duration <= 0:
            reject("Окончание урока должно быть позже начала")
        elapsed = minute(today.strftime("%H:%M")) - minute(data["start"]) if data["date"] == today.date().isoformat() else duration
        if data["status"] == "partial":
            if data["minutes_present"] is None or not 0 < data["minutes_present"] <= min(duration - 1, elapsed):
                reject("Укажи фактически посещённые минуты в пределах урока")
        elif data.pop("minutes_present", None) is not None:
            reject("Минуты присутствия указываются для частичной отметки")
    if kind == "makeup":
        lesson_day = date.fromisoformat(data["lesson_date"])
        today = school_now()
        if key != data["lesson_date"] + "." + data["start"]:
            reject("Проверь ссылку на исходный урок")
        if not lesson_day <= date.fromisoformat(data["date"]) <= today.date():
            reject("Дата отработки должна быть между датой урока и сегодняшним днём")
        if lesson_day == today.date() and data["start"] > today.strftime("%H:%M"):
            reject("Урок ещё не начался")
        existing_mark = db.execute(
            "SELECT body FROM entries WHERE user_id=? AND kind='attendance' AND id=?",
            (uid, key),
        ).fetchone()
        if existing_mark:
            reference = json.loads(existing_mark["body"])
        elif old:
            reference = json.loads(old["body"])
        else:
            reference = next((l for l in lessons(db, lesson_day) if l["start"] == data["start"]), None)
        if not restore_history and (not reference or reference["subject"] != data["subject"]):
            reject("Исходный урок не найден")
    if (
        kind == "ledger"
        and db.execute(
            """SELECT 1 FROM entries WHERE user_id=? AND kind='ledger' AND id!=?
          AND json_extract(body,'$.date')=? AND json_extract(body,'$.start')<? AND json_extract(body,'$.end')>?""",
            (uid, key, data["date"], data["end"], data["start"]),
        ).fetchone()
    ):
        reject("Время уже занято другой записью")
    if kind == "task" and data["depends"]:
        dep = data["depends"]
        seen = {key}
        while dep:
            if dep in seen:
                reject("Обнаружена круговая зависимость")
            seen.add(dep)
            row = db.execute(
                "SELECT body FROM entries WHERE user_id=? AND kind='task' AND id=?",
                (uid, dep),
            ).fetchone()
            if not row:
                reject("Предыдущая задача не найдена")
            parent = json.loads(row[0])
            if data["done"] and not parent["done"]:
                reject("Сначала заверши предыдущую задачу")
            dep = parent["depends"]
    db.execute(
        """INSERT INTO entries(user_id,kind,id,version,body,updated) VALUES(?,?,?,?,?,?)
           ON CONFLICT(user_id,kind,id) DO UPDATE SET
               version=excluded.version,body=excluded.body,updated=excluded.updated,
               previous_automatic=entries.automatic,
               automatic=CASE WHEN ? THEN entries.previous_automatic ELSE 0 END""",
        (uid, kind, key, version + 1, json.dumps(data, ensure_ascii=False), now(),
         kind == "attendance" and change.restore_auto and data["status"] == "absent"),
    )
    if change.photo is not None:
        diary.photo(db, uid, key, change.photo)
    detail = dict(kind=kind, id=key, version=version + 1)
    if kind == "attendance":
        detail.update(before=prior["status"] if prior else None, after=data["status"])
    audit(db, uid, "save", detail)
    if (
        kind == "task"
        and data["done"]
        and data["repeat_days"]
        and old
        and not json.loads(old["body"])["done"]
    ):
        from hashlib import sha256

        due = str(date.fromisoformat(data["due"]) + timedelta(days=data["repeat_days"]))
        next_key = "repeat-" + sha256((key + due).encode()).hexdigest()[:32]
        if not db.execute(
            "SELECT 1 FROM entries WHERE user_id=? AND kind='task' AND id=?",
            (uid, next_key),
        ).fetchone():
            save_change(
                db,
                uid,
                Change(
                    kind="task",
                    id=next_key,
                    version=0,
                    data=dict(data, due=due, spent=0, done=False, stage="todo", lesson="", depends=""),
                ),
            )


@router.post("/changes")
def changes(form: Batch, user=Depends(current)):
    if form.username is not None and form.username != user["username"]:
        raise HTTPException(409, "Аккаунт изменился. Вернись в исходный аккаунт.")
    with transaction(True) as db:
        if form.calendar_revision is not None and form.calendar_revision != calendar_revision(db):
            raise HTTPException(409, "Расписание изменилось. Обнови журнал перед повтором.")
        for change in form.changes:
            save_change(db, user["id"], change)
    return {"saved": len(form.changes)}


@router.get("/leaderboard")
def standings(user=Depends(current)):
    with transaction() as db:
        return dict(username=user["username"], **leaderboard(db, school_now().date()))


def lesson_details(db, grouped, slots, stats, day, today):
    """Keep account-specific numbers out of shared schedule rows and calendar edits."""
    if not slots:
        return {}
    counts = db.execute("""SELECT lesson_start,subject,lesson_title,count(*) FROM room_details
                        WHERE lesson_day=? GROUP BY lesson_start,subject,lesson_title""",
                        (str(day),)).fetchall()
    result = {}
    lower = semester.lower_bound(today)
    same_term = lower <= str(day) and semester.lower_bound(day) == lower
    by_subject = {x["subject"]: x for x in stats}
    profiles = {x["subject"]: x for x in grouped["subject"]}
    previous = {(x["subject"], x["start"]): x for x in grouped["attendance"]
                if x["date"] == str(day) and day <= today}
    for slot in slots:
        code = slot["subject"]
        start = slot["start"]
        messages = sum(n for at, key, name, n in counts if at == start
                       and (code == key if key else slot["title"] == name))
        result[start] = dict(subject=code, messages=messages)
        if not same_term or code not in by_subject:
            continue
        # Both outcomes replace this lesson's existing mark (including partial
        # and omitted marks), without touching any other attendance credits.
        stat = by_subject[code]
        prior = previous.get((code, start))
        profile = profiles.get(code, {})
        earned, possible = attendance_units(prior, profile) if prior else (0, 0)
        units = attendance_units(dict(slot, status="absent"), profile)[1]
        total = stat["total"] - possible + units
        credit = stat["attended"] - earned
        if total > 0:
            result[start]["impact"] = dict(visit=(credit + units) * 100 / total,
                                          miss=credit * 100 / total)
    return result


def next_exam(db, today):
    # Today's event already has its own live cover. Respect calendar overrides.
    return next((
        dict(event, date=str(day))
        for day in day_range(today + timedelta(days=1), 3)
        for event in day_events(db, day) if event["kind"] == "exam"
    ), None)


@router.get("/workspace")
def workspace(day: date | None = None, user=Depends(current), schema_revision: str | None = None,
              x_nyx_records: str | None = Header(default=None)):
    today = school_now().date()
    catch_up(user, today)
    day = day or today
    with transaction() as db:
        rows = records(db, user["id"])
        g = planning_group(db, user["id"], rows)
        ls = lessons(db, day)
        term = semester.describe(db, user["id"], day, ls, schedule_from=today)
        if term:
            plan = term["plan"]
            term["planned"] = semester.planned_days(db, plan)
            term["routes"] = {}
            dates = set(term["upcoming"][:1])
            if term["status"] == "practice":
                dates.add(str(day))
            for when in dates:
                choices = shift_routes.routes(g, date.fromisoformat(when), plan)
                leave, back = shift_routes.timing(plan, choices)
                term["routes"][when] = dict(choices, leave=leave, back=back)
        selected = (g["layout"] or [{}])[0].get("strategy", "Balance")
        strategy = strategy_for(g, selected)
        catalog = subjects(db)
        stats = [
            dict(
                academic(g, s, today + timedelta(days=1), strategy),
                grades=grade_summary(g, s, today),
            )
            for s in catalog
        ]
        # Keep raw status and the official credit separate. This is derived
        # response metadata, never part of a persisted journal entry.
        rules = {s["subject"]: s for s in g["subject"]}
        for row in rows:
            if row["kind"] == "attendance" and not row.get("schedule_conflict"):
                mark = row["data"]
                row["credit"] = attendance_units(mark, rules.get(mark["subject"], {}))
            elif term and row["kind"] == "grade":
                original = semester.grade_day(row["data"])
                if original != row["data"]["date"]:
                    row["semester_date"] = original
        # Signify exact row equality, including deletions, automatic marks, calendar
        # conflicts and recalculated credit. Never reuse another account's snapshot.
        records_revision = hashlib.sha256(json.dumps(
            [user["id"], user["username"], rows], ensure_ascii=False, separators=(",", ":")
        ).encode()).hexdigest()
        info = lesson_details(db, g, ls, stats, day, today)
        tasks = recovery(g, today)
        plans = optimize(g, day, ls, strategy)
        result = dict(
            username=user["username"],
            achievements=collection(db, user["id"], rows, today),
            ai_models=available_models() if permissions(user)["ai"] else [],
            calendar_revision=calendar_revision(db),
            date=str(day),
            today=str(today),
            records_revision=records_revision,
            records=None if x_nyx_records == records_revision else rows,
            transit_feed=bool(personal_rail.feed_url(user)),
            photo_days=[r[0] for r in db.execute("SELECT day FROM shift_photos WHERE user_id=?", (user["id"],))],
            subjects=catalog,
            lessons=ls,
            semester=term,
            model_hints_default=semester.is_personal_owner(user),
            events=semester.personal_events(term, day_events(db, day)),
            lesson_info=info,
            next_exam=next_exam(db, today) if day == today else None,
            substitutions=bulletin(db, day),
            changed_days=changed_week(db, day),
            tomorrow=lessons(db, day + timedelta(days=1)),
            stats=stats,
            tasks=tasks,
            scenario=plans[0],
            strategies=list(PRESETS),
            schema_revision=SCHEMA_REVISION,
            schemas=None if schema_revision == SCHEMA_REVISION else FORM_SCHEMAS,
            algorithm=VERSION,
        )
        profile = personal_rail.profile(user, day, g)
        if profile:
            from .alerts import read_settings
            settings = read_settings(db, user)
            profile["reminders"] = {k: settings["options"][k] for k in ("departures", "lead", "quiet", "start", "end")}
            profile["reminders"]["version"] = settings["version"]
            result["personal_rail"] = profile
    if any(not a["earned"] and a["value"] >= a["goal"] for a in result["achievements"].values()):
        result["achievements"] = unlock(user, today)
    return result


class Simulation(Model):
    day: date
    skip: list[Clock] = Field(default_factory=list, max_length=32)
    strategy: str = Field(default="Balance", max_length=100)


def analyze(db, uid, form):
    g = planning_group(db, uid)
    ls = lessons(db, form.day)
    try:
        return simulate(g, form.day, ls, form.skip, strategy_for(g, form.strategy))
    except ValueError as e:
        reject(str(e))


@router.post("/simulate")
def scenario(form: Simulation, user=Depends(current)):
    with transaction() as db:
        return analyze(db, user["id"], form)


@router.post("/decide")
def decide(form: Simulation, user=Depends(current)):
    with transaction(True) as db:
        plan = analyze(db, user["id"], form)
        if plan["blocked"]:
            reject("Сценарий нарушает ограничения выбранной стратегии")
        key = str(form.day)
        if db.execute(
            "SELECT 1 FROM entries WHERE user_id=? AND kind='decision' AND id=?",
            (user["id"], key),
        ).fetchone():
            raise HTTPException(409, "На этот день уже сохранено решение")
        save_change(
            db,
            user["id"],
            Change(
                kind="decision",
                id=key,
                version=0,
                data=dict(
                    date=str(form.day),
                    starts=form.skip,
                    algorithm=VERSION,
                    estimate=plan["net"],
                ),
            ),
        )
        audit(
            db,
            user["id"],
            "decision",
            dict(day=str(form.day), plan=plan, strategy=form.strategy),
        )
    return {"id": key}


@router.get("/horizon")
def horizon(start: date, days: int = 7, user=Depends(current)):
    if not 1 <= days <= 366:
        reject("Период от 1 до 366 дней")
    with transaction() as db:
        g = planning_group(db, user["id"])
        result = []
        for d in day_range(start, days):
            ls = lessons(db, d)
            result.append(
                dict(
                    date=str(d),
                    lessons=len(ls),
                    class_minutes=sum(
                        minute(l["end"]) - minute(l["start"]) for l in ls
                    ),
                    deadlines=[
                        t["title"]
                        for t in g["task"]
                        if not t["done"] and t["due"] == str(d)
                    ],
                    train=train_after(g, d, minute(ls[-1]["end"])) if ls else None,
                )
            )
        return result


@router.get("/report")
def report(start: date, end: date, user=Depends(current)):
    if end < start or (end - start).days > 730:
        reject("Проверь границы периода")
    with transaction() as db:
        g = planning_group(db, user["id"])
        rows = [a for a in g["attendance"] if str(start) <= a["date"] <= str(end)]
        return dict(
            time=time_report(g, start, end),
            attendance=Counter(a["status"] for a in rows),
            weekdays=[
                dict(
                    total=len(day),
                    absent=sum(a["status"] == "absent" for a in day),
                    late=sum(a["status"] == "late" for a in day),
                )
                for i in range(7)
                for day in [
                    [a for a in rows if date.fromisoformat(a["date"]).weekday() == i]
                ]
            ],
        )


@router.get("/attendance/history")
def mark_history(day: date, user=Depends(current)):
    """Keep earlier revisions readable without guessing missing statuses."""
    with transaction() as db:
        rows = db.execute(
            """SELECT id,at,action,detail FROM audit WHERE user_id=? AND (
                 (action IN ('save','delete') AND json_extract(detail,'$.kind')='attendance'
                  AND json_extract(detail,'$.id') LIKE ?)
                 OR (action='attendance.auto' AND json_extract(detail,'$.date')=?)
               ) ORDER BY id DESC LIMIT 100""",
            (user["id"], f"{day}.%", str(day)),
        )
        entries = []
        for r in rows:
            data = json.loads(r["detail"])
            entries.append(dict(
                id=r["id"], at=r["at"], action=r["action"],
                start=data.get("id", "")[11:16],
                before=data.get("before"), after=data.get("after"),
                lessons=data.get("lessons"),
            ))
        return dict(username=user["username"], entries=entries)


@router.get("/audit")
def history(user=Depends(current)):
    with transaction() as db:
        return [
            dict(r, detail=json.loads(r["detail"]))
            for r in db.execute(
                "SELECT id,at,action,detail FROM audit WHERE user_id=? ORDER BY id DESC LIMIT 500",
                (user["id"],),
            )
        ]


from .models import Trip, Travel


@router.get("/transit")
def transit(day: date, release: Clock, user=Depends(current)):
    with transaction() as db:
        g = planning_group(db, user["id"])
        slots = lessons(db, day)
        exams = [e for e in day_events(db, day) if e["kind"] == "exam" and e.get("start")]
        first = sorted(slots[:1] + exams, key=lambda e: e["start"])
        return connections(g, day, minute(release), first)


@router.get("/last-pair")
def compare_departure(day: date, strategy: str = "Balance", user=Depends(current)):
    with transaction() as db:
        g = planning_group(db, user["id"])
        return last_pair_options(g, day, lessons(db, day), strategy_for(g, strategy))


class ImportTrips(Model):
    username: str | None = Field(default=None, min_length=1, max_length=80)
    route: Travel | None = None
    trips: list[Trip] = Field(min_length=1, max_length=500)


@router.post("/trips/import")
def import_trips(form: ImportTrips, user=Depends(current)):
    return store_trips(form, user)


def store_trips(form, user, *, from_source=False):
    if form.username is not None and form.username != user["username"]:
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")
    with transaction(True) as db:
        uid = user["id"]
        if from_source:
            current_user = personal_rail.lookup(db, uid)
            if (not current_user or current_user["blocked"] or current_user["username"] != user["username"]
                    or not personal_rail.feed_url(current_user)):
                raise HTTPException(403, "Источник недоступен")
        all_rows = records(db, uid)
        if form.route:
            saved = next(
                (r for r in all_rows if r["kind"] == "travel" and r["id"] == "default"),
                None,
            )
            if not saved:
                save_change(
                    db,
                    user["id"],
                    Change(
                        kind="travel",
                        id="default",
                        version=0,
                        data=form.route.model_dump(mode="json"),
                    ),
                )
        rows = [r for r in all_rows if r["kind"] == "trip"]
        index = {
            (r["data"]["date"], r["data"]["direction"], r["data"]["number"]): r
            for r in rows
        }
        saved_count = 0
        private_sync = from_source and personal_rail.eligible(user)
        for trip in form.trips:
            t = trip.model_dump(mode="json")
            key = (t["date"], t["direction"], t["number"])
            r = index.get(key)
            # Do not silently overwrite a manual entry, including a manual cancellation.
            if r and private_sync and (not r.get("automatic") or r["data"] == t):
                continue
            if not r:
                r = {"id": ("feed." if private_sync else "") + str(uuid4()), "version": 0}
            save_change(
                db,
                user["id"],
                Change(kind="trip", id=r["id"], version=r["version"], data=t),
            )
            if private_sync:
                db.execute("UPDATE entries SET automatic=1 WHERE user_id=? AND kind='trip' AND id=?", (uid, r["id"]))
            index[key] = dict(id=r["id"], version=r["version"] + 1, data=t, automatic=private_sync)
            saved_count += 1
        result = {"saved": saved_count}
        if from_source:
            audit(db, uid, "transit.refresh", result)
    return result


@router.get("/optimize")
def period_plan(start: date, days: int = 7, user=Depends(current)):
    from .engine import optimize_period

    if not 1 <= days <= 366:
        reject("Период 1–366 дней")
    with transaction() as db:
        g = planning_group(db, user["id"])
        strategy = strategy_for(g, (g["layout"] or [{}])[0].get("strategy", "Balance"))
        return optimize_period(db, g, start, days, strategy)


@router.post("/offline/sync")
def sync(form: Batch, user=Depends(current)):
    if form.username is not None and form.username != user["username"]:
        raise HTTPException(409, "Офлайн-копия принадлежит другому аккаунту")
    # Drafts are immutable inserts. Retrying after losing the response is safe.
    with transaction(True) as db:
        for c in form.changes:
            if c.kind != "task" or c.version != 0 or not c.data:
                reject("Неверный черновик")
            old = db.execute(
                "SELECT body FROM entries WHERE user_id=? AND kind=? AND id=?",
                (user["id"], c.kind, c.id),
            ).fetchone()
            if old:
                if MODELS["task"].model_validate_json(old[0]) != MODELS["task"].model_validate(
                    c.data
                ):
                    raise HTTPException(409, "Черновик отличается от записи на сервере")
            else:
                save_change(db, user["id"], c)
    return {"saved": len(form.changes)}


class Restore(Model):
    format: Literal[1]
    records: list[dict] = Field(max_length=2500)


@router.post("/restore")
def restore(form: Restore, user=Depends(current)):
    # Merge missing records. A differing existing record blocks the whole import.
    with transaction(True) as db:
        existing = {(r["kind"], r["id"]): r for r in records(db, user["id"])}
        batch = {}
        for row in form.records:
            try:
                c = Change(kind=row["kind"], id=row["id"], version=0, data=row["data"])
            except (KeyError, ValidationError):
                reject("Некорректная запись в архиве")
            if not c.data or c.kind not in MODELS:
                reject("Неверный формат данных")
            key = (c.kind, c.id)
            try:
                body = MODELS[c.kind].model_validate(c.data).model_dump(mode="json")
            except ValidationError:
                reject("Неверные поля архивной записи")
            if key in existing and MODELS[c.kind].model_validate(existing[key]["data"]).model_dump(mode="json") != body:
                raise HTTPException(
                    409, "В архиве и базе есть разные версии одной записи"
                )
            if key in batch:
                reject("Дублирующийся идентификатор в архиве")
            if key not in existing:
                batch[key] = c
        saved = 0
        ordered = sorted(batch, key=lambda key: (key[0] != "subject", key[0] == "makeup"))
        while ordered:
            pending = []
            for key in ordered:
                c = batch[key]
                dep = (c.data.get("depends") if c.kind == "task"
                       else c.data.get("work") if c.kind == "grade" else None)
                if dep and ("task", dep) not in existing:
                    pending.append(key)
                    continue
                save_change(db, user["id"], c, restore_history=True)
                existing[key] = {"data": c.data}
                saved += 1
            if len(pending) == len(ordered):
                reject("Проверь зависимости импортируемых задач")
            ordered = pending
        audit(db, user["id"], "import", {"count": saved})
    return {"saved": saved}


class PublicSubject(Model):
    id: str = Field(pattern=r"^[a-z0-9_]{1,40}$")
    short: str = Field(min_length=1, max_length=40)
    full: str = Field(min_length=1, max_length=220)
    teacher: str = Field(default="", max_length=120)
    version: int = Field(ge=0)


@router.get("/catalog")
def public_catalog(user=Depends(current)):
    with transaction() as db:
        return list(subjects(db).values())


@router.post("/catalog")
def update_subject(form: PublicSubject, user=Depends(catalog_editor)):
    with transaction(True) as db:
        before = subjects(db).get(form.id)
        if (before or {}).get("version", 0) != form.version:
            raise HTTPException(409, "Карточка уже изменилась")
        previous_teacher = (before or {}).get("teacher", "")
        if role(user) != "Owner" and form.teacher != previous_teacher:
            raise HTTPException(403, "Только владелец может менять преподавателя группы")
        data = dict(before or {}, **form.model_dump(exclude={"version"}))
        data.pop("version", None)
        db.execute(
            "INSERT OR REPLACE INTO catalog VALUES(?,?,?)",
            (form.id, form.version + 1, json.dumps(data, ensure_ascii=False)),
        )
        audit(db, user["id"], "catalog", dict(id=form.id, previous=before))
    return {"saved": True}


@router.get("/diary/photo/{day}")
def diary_photo(day: date, username: str, user=Depends(current)):
    with transaction() as db:
        row = db.execute("SELECT jpeg FROM shift_photos WHERE user_id=? AND day=?",
                         (user["id"], str(day))).fetchone()
        if not row or user["username"] != username:
            raise HTTPException(404, "Фото не найдено.")
        return Response(content=row[0], media_type="image/jpeg",
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


class DiaryExport(Model):
    username: str


@router.post("/diary/export")
def diary_export(form: DiaryExport, user=Depends(current)):
    if form.username != user["username"]:
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")
    with transaction() as db:
        content = diary.document(db, user["id"], user["username"])
    return Response(content, media_type="application/octet-stream", headers={
        "Content-Disposition": 'attachment; filename="NYX-Practice.html"', "Cache-Control": "private, no-store"})
