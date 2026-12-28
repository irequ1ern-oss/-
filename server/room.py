"""A single members-only conversation. Deliberately separate from AI and private records."""

import re
import json
import time
from datetime import date

from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .ai_config import ai_unlimited
from .auth import current, permissions, role, throttle
from .room_ai import answer, FAILURES, TIMEOUT
from .db import now, transaction
from .calendar import lessons
from .models import Clock
from .room_extras import Origin, Upload, extend_page, slot_for, add_details, highlights, file_response

router = APIRouter(prefix="/api/room")
PAGE = 50
MAX_ID = 2**63 - 1


class Actor(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=80)


class Card(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: Literal["lesson", "assignment", "question"]
    day: date | None = None
    start: Clock | None = None


def public_slots(db, day):
    if not date(2000, 1, 1) <= day <= date(2100, 12, 31):
        raise HTTPException(422, "Проверь учебную дату")
    # No personal subject overrides, attendance, commute or teacher profiles.
    return [{key: slot.get(key) for key in ("start", "end", "title", "room")}
            for slot in lessons(db, day)]


@router.get("/lessons")
def shared_day(day: date, user=Depends(current)):
    with transaction() as db:
        return dict(username=user["username"], slots=public_slots(db, day))


def attach(db, mid, card):
    slot = {}
    if card.topic == "lesson" and card.day and card.start:
        slot = next((s for s in public_slots(db, card.day) if s["start"] == card.start), None)
        if not slot:
            raise HTTPException(409, "Урока уже нет. Выбери пару ещё раз.")
    elif card.topic == "assignment" and card.day and not card.start:
        if not date(2000, 1, 1) <= card.day <= date(2100, 12, 31):
            raise HTTPException(422, "Проверь срок")
    elif card.topic != "question" or card.day or card.start:
        raise HTTPException(422, "Проверь дату и тип сообщения")
    db.execute("""INSERT INTO room_cards(message_id,topic,day,start,title,room)
                  VALUES(?,?,?,?,?,?)""",
               (mid, card.topic, str(card.day) if card.day else None, card.start,
                slot.get("title"), slot.get("room")))


Option = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class Post(Actor):
    card: Card | None = None
    origin: Origin | None = None
    file: Upload | None = None
    announcement: bool = False
    options: list[Option] | None = Field(default=None, min_length=2, max_length=6)
    nonce: str = Field(pattern=r"^[a-zA-Z0-9_-]{16,64}$")
    text: str = Field(min_length=1, max_length=2000)
    reply: int | None = Field(default=None, gt=0, le=MAX_ID)


class Target(Actor):
    id: int = Field(gt=0, le=MAX_ID)


def guard(db, actor, user):
    # A different account might have signed in from another tab.
    if actor.username != user["username"] or not db.execute(
        "SELECT 1 FROM users WHERE id=? AND username=? AND epoch=? AND blocked=0",
        (user["id"], actor.username, user["epoch"]),
    ).fetchone():
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")


def unread(db, uid):
    row = db.execute("SELECT last_id FROM room_reads WHERE user_id=?", (uid,)).fetchone()
    last = row[0] if row else 0
    count = db.execute(
        "SELECT COUNT(*) FROM (SELECT id FROM room_messages WHERE id>? AND (user_id<>? OR bot_for IS NOT NULL) LIMIT 100)",
        (last, uid),
    ).fetchone()[0]
    return dict(last=last, unread=count)


@router.get("/status")
def status(user=Depends(current)):
    with transaction() as db:
        return dict(username=user["username"], **unread(db, user["id"]))


@router.get("")
def history(before: int = Query(default=MAX_ID, gt=0, le=MAX_ID),
            known: str = Query(default="", max_length=180), user=Depends(current),
            since: int | None = Query(default=None,ge=0,le=MAX_ID),
            day: date | None = None, start: Clock | None = None,
            subject: str | None = Query(default=None,max_length=180),
            title: str | None = Query(default=None,max_length=180)):
    with transaction() as db:
        # Edits and reactions bump revision. A new message changes the
        # high-water mark, any removal without a new message changes the count.
        scope, params = "", ()
        if day or start:
            if not (day and start):
                raise HTTPException(422, "Выбери дату и урок")
            d, at, name, code = slot_for(db, Origin(day=day,start=start,subject=subject or None,title=title or None))
            scope = """ AND m.id IN (SELECT message_id FROM room_details WHERE
                     lesson_day=? AND lesson_start=? AND
                     (subject=? OR (subject IS NULL AND lesson_title=?))) """
            params = (d, at, code, name)
        size = db.execute("SELECT COUNT(*) FROM room_messages").fetchone()[0]
        top = db.execute("SELECT COALESCE(MAX(id),0) FROM room_messages").fetchone()[0]
        cutoff = int(time.time()) - TIMEOUT - 5
        pending = db.execute("SELECT COUNT(*) FROM room_messages WHERE ai_state>0 AND ai_state>?", (cutoff,)).fetchone()[0]
        revision = db.execute("SELECT version FROM room_revision").fetchone()[0]
        ns, last_save = db.execute("SELECT COUNT(*),COALESCE(MAX(seq),0) FROM room_saves WHERE user_id=?",
                                   (user["id"],)).fetchone()
        version = f"{before}.{top}.{size}.{pending}.{revision}.{ns}.{last_save}"
        result = dict(username=user["username"], version=version, **unread(db, user["id"]))
        if known == version:
            return result
        if not scope and before == MAX_ID:
            # Keep the initial unread window fresh after edits or removals.
            after = result["last"] if since is None else since
            result["highlights"] = highlights(db, user["id"], after) if after < top else []
        pin = db.execute("""SELECT m.id, substr(m.body,1,160) AS text FROM room_pin r
                            JOIN room_messages m ON m.id=r.message_id""").fetchone()
        result["pin"] = dict(pin) if pin else None
        rows = db.execute(
            """SELECT c.topic, c.day, c.start, c.title, c.room, c.solved, sv.seq AS saved,
                      (SELECT COUNT(*) FROM room_messages ans WHERE ans.reply=m.id) AS replies,
                      m.id, m.posted, m.body, m.user_id, m.bot_for, m.ai_state, u.username,
                      pr.nickname, pr.bio, ph.token, pc.cover,
                      p.id AS reply, CASE WHEN p.bot_for IS NULL THEN COALESCE(NULLIF(ap.nickname,''),a.username) ELSE 'NYX' END AS author, substr(p.body,1,120) AS quote
               FROM room_messages m JOIN users u ON u.id=m.user_id
               LEFT JOIN room_messages p ON p.id=m.reply LEFT JOIN users a ON a.id=p.user_id
               LEFT JOIN profiles pr ON pr.user_id=m.user_id
               LEFT JOIN profiles ap ON ap.user_id=p.user_id
               LEFT JOIN profile_covers pc ON pc.user_id=m.user_id
               LEFT JOIN profile_photos ph ON ph.user_id=m.user_id
               LEFT JOIN room_cards c ON c.message_id=m.id
               LEFT JOIN room_saves sv ON sv.message_id=m.id AND sv.user_id=?
               WHERE m.id<? """+scope+" ORDER BY m.id DESC LIMIT ?", (user["id"], before, *params, PAGE + 1)
        ).fetchall()
        result["older"] = len(rows) > PAGE
        reactions = {}
        if rows:
            for item in db.execute(
                """SELECT message_id,emoji,COUNT(*) AS total,MAX(user_id=?) AS mine
                   FROM room_reactions WHERE message_id BETWEEN ? AND ?
                   GROUP BY message_id,emoji ORDER BY total DESC,emoji""",
                (user["id"], rows[-1]["id"], rows[0]["id"]),
            ):
                reactions.setdefault(item["message_id"], []).append(
                    dict(emoji=item["emoji"], count=item["total"], mine=bool(item["mine"])))
        result["messages"] = [
            dict(id=r["id"], posted=r["posted"], text=r["body"], author="NYX" if r["bot_for"] else r["username"],
                 person=None if r["bot_for"] else dict(username=r["username"], nickname=r["nickname"] or "",
                                                       bio=r["bio"] or "", avatar=r["token"],
                                                       cover=r["cover"] or "twilight"),
                 reactions=reactions.get(r["id"], []), saved=bool(r["saved"]), replies=r["replies"],
                 card=dict(topic=r["topic"],day=r["day"],start=r["start"],title=r["title"],
                           room=r["room"],solved=bool(r["solved"])) if r["topic"] else None,
                 bot=bool(r["bot_for"]), mine=not r["bot_for"] and r["user_id"] == user["id"],
                 waiting=r["ai_state"] > cutoff,
                 failed=bool(r["ai_state"] and r["ai_state"] <= cutoff and r["user_id"] == user["id"]),
                 failure=FAILURES.get(r["ai_state"], FAILURES[-1])
                 if r["ai_state"] and r["ai_state"] <= cutoff and r["user_id"] == user["id"] else None,
                 reply=dict(id=r["reply"], author=r["author"], text=r["quote"]) if r["reply"] else None)
            for r in reversed(rows[:PAGE])
        ]
        extend_page(db, result["messages"], user["id"])
        return result


@router.post("")
def send(form: Post, jobs: BackgroundTasks, user=Depends(current)):
    text = form.text.strip()
    if not text or "\x00" in text:
        raise HTTPException(422, "Введи текст сообщения.")
    uid = user["id"]
    with transaction(True) as db:
        guard(db, form, user)
        old = db.execute("SELECT id,body FROM room_messages WHERE user_id=? AND nonce=?",
                         (uid, form.nonce)).fetchone()
        if old:
            if old["body"] != text:
                raise HTTPException(409, "Это сообщение уже отправлено.")
            return {"id": old["id"]}
        if form.announcement and role(user) not in {"Admin","Owner"}:
            raise HTTPException(403,"Объявления публикует администратор")
        if form.file:
            throttle(f"room-file:{uid}",12,60,connection=db)
        mention = bool(re.search(r"(?<![\w@])@nyx(?!\w)", text, re.IGNORECASE))
        if form.reply:
            parent = db.execute("SELECT bot_for FROM room_messages WHERE id=?", (form.reply,)).fetchone()
            if not parent:
                raise HTTPException(409, "Сообщение удалено. Убери цитату и отправь ещё раз.")
            mention = mention or bool(parent["bot_for"])
        if not mention or not ai_unlimited():
            throttle(f"room:{uid}", 40, 60, connection=db)
        if mention and not permissions(user)["ai"]:
            raise HTTPException(403, "Вызов NYX для этого аккаунта отключён.")
        message = db.execute(
            "INSERT INTO room_messages(user_id,nonce,posted,body,reply,ai_state) VALUES(?,?,?,?,?,?)",
            (uid, form.nonce, now(), text, form.reply, int(time.time()) if mention else 0),
        )
        if form.card:
            attach(db, message.lastrowid, form.card)
        add_details(db, message.lastrowid, uid, form)
        if mention:
            jobs.add_task(answer, uid, message.lastrowid)
        return {"id": message.lastrowid}


@router.post("/retry")
def retry(form: Target, jobs: BackgroundTasks, user=Depends(current)):
    uid = user["id"]
    if not ai_unlimited():
        throttle(f"room:{uid}", 40, 60)
    if not permissions(user)["ai"]:
        raise HTTPException(403, "Вызов NYX для этого аккаунта отключён.")
    with transaction(True) as db:
        guard(db, form, user)
        stamp = int(time.time())
        changed = db.execute(
            """UPDATE room_messages SET ai_state=?
               WHERE id=? AND user_id=? AND bot_for IS NULL AND ai_state!=0 AND ai_state<=?
               AND NOT EXISTS (SELECT 1 FROM room_messages WHERE bot_for=?)""",
            (stamp, form.id, uid, stamp - TIMEOUT - 5, form.id),
        ).rowcount
        if not changed:
            raise HTTPException(409, "Повторный запрос недоступен. Обнови чат.")
        db.execute("UPDATE room_revision SET version=version+1")
    jobs.add_task(answer, uid, form.id)
    return {"id": form.id}


@router.post("/read")
def read(form: Target, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        db.execute(
            """INSERT INTO room_reads(user_id,last_id)
               SELECT ?, id FROM room_messages WHERE id=?
               ON CONFLICT(user_id) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)""",
            (user["id"], form.id),
        )
        return unread(db, user["id"])


@router.post("/remove")
def remove(form: Target, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        message = db.execute("SELECT user_id,bot_for FROM room_messages WHERE id=?", (form.id,)).fetchone()
        if message:
            if (message[0] != user["id"] or message["bot_for"]) and role(user) not in {"Admin", "Owner"}:
                raise HTTPException(403, "Можно удалять только свои сообщения.")
            db.execute("DELETE FROM room_memory")
            db.execute("DELETE FROM room_messages WHERE id=?", (form.id,))
        return {"removed": True}


class React(Target):
    emoji: Literal["❤️", "👍", "😂", "🔥", "💀", "👀"] | None


@router.post("/reaction")
def react(form: React, user=Depends(current)):
    throttle(f"reaction:{user['id']}", 60, 60)
    with transaction(True) as db:
        guard(db, form, user)
        if not db.execute("SELECT 1 FROM room_messages WHERE id=?", (form.id,)).fetchone():
            raise HTTPException(404, "Сообщение уже удалено.")
        if form.emoji:
            db.execute("""INSERT INTO room_reactions VALUES(?,?,?)
                          ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji""",
                       (form.id, user["id"], form.emoji))
        else:
            db.execute("DELETE FROM room_reactions WHERE message_id=? AND user_id=?", (form.id, user["id"]))
        db.execute("UPDATE room_revision SET version=version+1")
    return {"ok": True}


class Toggle(Target):
    active: bool


@router.post("/save")
def bookmark(form: Toggle, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        if form.active:
            if not db.execute("SELECT id FROM room_messages WHERE id=?", (form.id,)).fetchone():
                raise HTTPException(404, "Сообщение удалено")
            db.execute("INSERT OR IGNORE INTO room_saves(user_id,message_id) VALUES(?,?)", (user["id"], form.id))
        else:
            db.execute("DELETE FROM room_saves WHERE user_id=? AND message_id=?", (user["id"], form.id))
    return {"ok": True}


@router.post("/pin")
def pin_message(form: Toggle, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        if role(user) not in {"Admin", "Owner"}:
            raise HTTPException(403, "Закрепить сообщение может администратор")
        if form.active:
            if not db.execute("SELECT id FROM room_messages WHERE id=?", (form.id,)).fetchone():
                raise HTTPException(404, "Сообщение удалено")
            db.execute("""INSERT INTO room_pin(single,message_id) VALUES(1,?)
                          ON CONFLICT(single) DO UPDATE SET message_id=excluded.message_id""", (form.id,))
        else:
            db.execute("DELETE FROM room_pin WHERE message_id=?", (form.id,))
        db.execute("UPDATE room_revision SET version=version+1")
    return {"ok": True}


@router.post("/solve")
def solve(form: Toggle, user=Depends(current)):
    with transaction(True) as db:
        guard(db, form, user)
        changed = db.execute("""UPDATE room_cards SET solved=? WHERE topic='question' AND message_id=?
                            AND message_id IN (SELECT id FROM room_messages WHERE user_id=?)""",
                             (int(form.active), form.id, user["id"])).rowcount
        if not changed:
            raise HTTPException(403, "Закрыть вопрос может только автор")
        db.execute("UPDATE room_revision SET version=version+1")
    return {"ok": True}


class Find(Actor):
    section: Literal["all", "question", "assignment", "lesson", "saved", "answers","announcement","poll","file"] = "all"
    text: str = Field(default="", max_length=120)
    before: int = Field(default=MAX_ID, gt=0, le=MAX_ID)
    parent: int | None = Field(default=None, gt=0, le=MAX_ID)
    open_only: bool = False


def fold(text):
    return (text or "").casefold().replace("ё", "е")


@router.post("/find")
def find_messages(form: Find, user=Depends(current)):
    # Only public messages and the caller's own saved flags. POST keeps queries out of URLs.
    where = ["m.id < ?"]
    args = [user["id"], form.before]
    if form.section == "saved":
        where.append("sv.seq IS NOT NULL")
    elif form.section in {"announcement", "poll", "file"}:
        where.append({
            "announcement": "m.id IN (SELECT message_id FROM room_details WHERE announcement=1)",
            "poll": "m.id IN (SELECT message_id FROM room_details WHERE options IS NOT NULL)",
            "file": "m.id IN (SELECT message_id FROM room_files)",
        }[form.section])
    elif form.section == "answers":
        if not form.parent:
            raise HTTPException(422, "Выбери вопрос")
        where.append("m.reply=?")
        args.append(form.parent)
    elif form.section != "all":
        where.append("c.topic=?")
        args.append(form.section)
    if form.open_only and form.section == "question":
        where.append("c.solved=0")
    if term := fold(form.text.strip()):
        where.append("""instr(fold(m.body || ' ' || coalesce(c.title,'') || ' ' || coalesce((SELECT name FROM room_files WHERE message_id=m.id),'') || ' ' ||
                        (CASE WHEN m.bot_for IS NULL THEN u.username || ' ' || coalesce(pr.nickname,'')
                         ELSE 'NYX' END)), ?) > 0""")
        args.append(term)
    with transaction() as db:
        guard(db, form, user)
        db.create_function("fold", 1, fold)
        rows = db.execute("""SELECT m.id, m.posted, m.body AS text,
                        CASE WHEN m.bot_for IS NULL THEN coalesce(nullif(pr.nickname,''),u.username)
                        ELSE 'NYX' END AS author, c.topic, c.day, c.start, c.title, c.room,
                        c.solved, sv.seq IS NOT NULL AS saved,
                        (SELECT COUNT(*) FROM room_messages a WHERE a.reply=m.id) AS replies
                        FROM room_messages m JOIN users u ON u.id=m.user_id
                        LEFT JOIN profiles pr ON pr.user_id=m.user_id
                        LEFT JOIN room_cards c ON c.message_id=m.id
                        LEFT JOIN room_saves sv ON sv.message_id=m.id AND sv.user_id=?
                        WHERE """ + " AND ".join(where) + " ORDER BY m.id DESC LIMIT 31", args).fetchall()
        items = [dict(r) for r in rows[:30]]
        extend_page(db, items, user["id"])
        return dict(username=user["username"], items=items, more=len(rows)>30)


@router.get("/file/{mid}")
def download(mid:int, preview:bool=False, user=Depends(current)):
    if not 0 < mid <= MAX_ID:
        raise HTTPException(404, "Файл не найден")
    with transaction() as db:
        return file_response(db, mid, preview)


class Vote(Target):
    choice: int | None = Field(ge=0, le=5)


@router.post("/vote")
def vote(form:Vote, user=Depends(current)):
    with transaction(True) as db:
        guard(db,form,user)
        throttle(f"room-vote:{user['id']}",60,60,connection=db)
        row = db.execute("SELECT options FROM room_details WHERE message_id=?",(form.id,)).fetchone()
        if not row or not row[0]:
            raise HTTPException(404,"Опрос не найден")
        if form.choice is None:
            db.execute("DELETE FROM room_votes WHERE message_id=? AND user_id=?",(form.id,user["id"]))
        elif form.choice >= len(json.loads(row[0])):
            raise HTTPException(422,"Нет такого варианта")
        else:
            db.execute("""INSERT INTO room_votes VALUES(?,?,?)
                ON CONFLICT(message_id,user_id) DO UPDATE SET choice=excluded.choice""",
                (form.id,user["id"],form.choice))
        db.execute("UPDATE room_revision SET version=version+1")
    return {"ok": True}


class EditPost(Target):
    text: str = Field(min_length=1,max_length=2000)
    previous: str = Field(min_length=1,max_length=2000)


@router.post("/edit")
def edit_post(form:EditPost,user=Depends(current)):
    text=form.text.strip()
    if not text or "\x00" in text:
        raise HTTPException(422, "Введи текст")
    with transaction(True) as db:
        guard(db,form,user)
        throttle(f"room-edit:{user['id']}",40,60,connection=db)
        row=db.execute("""SELECT m.user_id,m.body,m.bot_for,m.ai_state,d.options FROM room_messages m
                   LEFT JOIN room_details d ON d.message_id=m.id WHERE m.id=?""",(form.id,)).fetchone()
        if not row or row[0]!=user["id"] or row[2]:
            raise HTTPException(403,"Изменять можно только свои сообщения")
        if row[1]!=form.previous:
            raise HTTPException(409,"Сообщение изменилось. Открой его заново.")
        if row[3]>int(time.time())-TIMEOUT-5:
            raise HTTPException(409,"Дождись ответа NYX")
        if row[4] and db.execute("SELECT 1 FROM room_votes WHERE message_id=?",(form.id,)).fetchone():
            raise HTTPException(409,"В опросе уже есть голоса. Изменить вопрос нельзя.")
        db.execute("UPDATE room_messages SET body=? WHERE id=?",(text,form.id))
        db.execute("""INSERT INTO room_details(message_id,edited) VALUES(?,?)
                      ON CONFLICT(message_id) DO UPDATE SET edited=excluded.edited""",(form.id,now()))
        db.execute("DELETE FROM room_memory")
        db.execute("UPDATE room_edit_clock SET version=version+1")
        db.execute("UPDATE room_revision SET version=version+1")
    return {"ok":True}
