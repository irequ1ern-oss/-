"""A single members-only conversation. Deliberately separate from AI and private records."""

import re
import time

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from .ai_config import ai_unlimited
from .auth import current, permissions, role, throttle
from .room_ai import answer, FAILURES, TIMEOUT
from .db import now, transaction

router = APIRouter(prefix="/api/room")
PAGE = 50
MAX_ID = 2**63 - 1


class Actor(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=80)


class Post(Actor):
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
            known: str = Query(default="", max_length=100), user=Depends(current)):
    with transaction() as db:
        # Immutable messages and non-recycled ids: a new message changes the
        # high-water mark, any removal without a new message changes the count.
        size = db.execute("SELECT COUNT(*) FROM room_messages").fetchone()[0]
        top = db.execute("SELECT COALESCE(MAX(id),0) FROM room_messages").fetchone()[0]
        cutoff = int(time.time()) - TIMEOUT - 5
        pending = db.execute("SELECT COUNT(*) FROM room_messages WHERE ai_state>0 AND ai_state>?", (cutoff,)).fetchone()[0]
        revision = db.execute("SELECT version FROM room_revision").fetchone()[0]
        version = f"{before}.{top}.{size}.{pending}.{revision}"
        result = dict(username=user["username"], version=version, **unread(db, user["id"]))
        if known == version:
            return result
        rows = db.execute(
            """SELECT m.id, m.posted, m.body, m.user_id, m.bot_for, m.ai_state, u.username,
                      pr.nickname, pr.bio, ph.token,
                      p.id AS reply, CASE WHEN p.bot_for IS NULL THEN COALESCE(NULLIF(ap.nickname,''),a.username) ELSE 'NYX' END AS author, substr(p.body,1,120) AS quote
               FROM room_messages m JOIN users u ON u.id=m.user_id
               LEFT JOIN room_messages p ON p.id=m.reply LEFT JOIN users a ON a.id=p.user_id
               LEFT JOIN profiles pr ON pr.user_id=m.user_id
               LEFT JOIN profiles ap ON ap.user_id=p.user_id
               LEFT JOIN profile_photos ph ON ph.user_id=m.user_id
               WHERE m.id<? ORDER BY m.id DESC LIMIT ?""", (before, PAGE + 1)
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
                                                       bio=r["bio"] or "", avatar=r["token"]),
                 reactions=reactions.get(r["id"], []),
                 bot=bool(r["bot_for"]), mine=not r["bot_for"] and r["user_id"] == user["id"],
                 waiting=r["ai_state"] > cutoff,
                 failed=bool(r["ai_state"] and r["ai_state"] <= cutoff and r["user_id"] == user["id"]),
                 failure=FAILURES.get(r["ai_state"], FAILURES[-1])
                 if r["ai_state"] and r["ai_state"] <= cutoff and r["user_id"] == user["id"] else None,
                 reply=dict(id=r["reply"], author=r["author"], text=r["quote"]) if r["reply"] else None)
            for r in reversed(rows[:PAGE])
        ]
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
