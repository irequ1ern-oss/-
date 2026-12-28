"""Members-only conversation details, kept separate from personal attachments."""
import base64
import binascii
import json
from datetime import date
from urllib.parse import quote

from fastapi import HTTPException, Response
from pydantic import Field

from .calendar import lessons
from .models import Clock, Model, Title

FILE_LIMIT = 3 * 1024 * 1024
MIMES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
         "webp": "image/webp", "pdf": "application/pdf", "txt": "text/plain"}


class Origin(Model):
    day: date
    start: Clock
    subject: Title | None = None
    title: Title | None = None


class Upload(Model):
    name: str = Field(min_length=1, max_length=140, pattern=r"^[^/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$")
    content: str = Field(min_length=4, max_length=4 * FILE_LIMIT // 3)


def save_file(db, mid, uid, upload):
    ext = upload.name.rsplit(".", 1)[-1].lower()
    try:
        raw = base64.b64decode(upload.content, validate=True)
        if ext == "txt":
            raw.decode("utf-8")
    except (ValueError, binascii.Error):
        raise HTTPException(422, "Не удалось прочитать файл")
    valid = {
        "jpg": raw.startswith(b"\xff\xd8\xff"),
        "jpeg": raw.startswith(b"\xff\xd8\xff"),
        "png": raw.startswith(b"\x89PNG\r\n\x1a\n"),
        "webp": raw[:4] == b"RIFF" and raw[8:12] == b"WEBP",
        "pdf": raw.startswith(b"%PDF-"),
        "txt": b"\x00" not in raw,
    }
    if "." not in upload.name or not raw or len(raw)>FILE_LIMIT or not valid.get(ext):
        raise HTTPException(422, "Прикрепи фото, PDF или TXT до 3 МБ")
    total, mine = db.execute("""SELECT coalesce(sum(f.bytes),0),
        coalesce(sum(CASE WHEN m.user_id=? THEN f.bytes ELSE 0 END),0)
        FROM room_files f JOIN room_messages m ON m.id=f.message_id""", (uid,)).fetchone()
    if total+len(raw) > 160*1024**2 or mine+len(raw) > 32*1024**2:
        raise HTTPException(413, "В чате закончилось место. Освободи его, удалив свои старые вложения.")
    db.execute("INSERT INTO room_files VALUES(?,?,?,?,?)",
               (mid, upload.name, MIMES[ext], len(raw), raw))


def file_response(db, mid, preview):
    row = db.execute("SELECT * FROM room_files WHERE message_id=?", (mid,)).fetchone()
    if not row:
        raise HTTPException(404, "Вложение удалено")
    inline = preview and row["mime"].startswith("image/")
    disposition = "inline" if inline else "attachment"
    return Response(content=row["content"], media_type=row["mime"] if inline else "application/octet-stream",
                    headers={"Content-Disposition": disposition+"; filename*=UTF-8''"+quote(row["name"],safe=""),
                             "Content-Security-Policy": "default-src 'none'; sandbox",
                             "Cross-Origin-Resource-Policy": "same-origin"})


def slot_for(db, origin):
    if not date(2000,1,1)<=origin.day<=date(2100,12,31):
        raise HTTPException(422, "Проверь учебную дату")
    slot = next((s for s in lessons(db, origin.day) if s["start"]==origin.start),None)
    if not slot or (origin.subject and origin.subject!=slot["subject"]) or (
        origin.title and origin.title!=slot["title"] and not origin.subject
    ):
        raise HTTPException(409, "Расписание изменилось. Открой пару заново.")
    return (str(origin.day),origin.start,slot["title"],slot["subject"])


def add_details(db, mid, uid, form):
    origin = form.origin
    if form.card and form.card.topic=="lesson":
        if origin and (form.card.day!=origin.day or form.card.start!=origin.start):
            raise HTTPException(422,"В сообщении выбраны разные пары")
        origin = origin or Origin(day=form.card.day,start=form.card.start)
    slot = slot_for(db,origin) if origin else None
    if form.reply:
        parent = db.execute("""SELECT lesson_day,lesson_start,lesson_title,subject
                  FROM room_details WHERE message_id=? AND lesson_day IS NOT NULL""",
                  (form.reply,)).fetchone()
        if parent:
            if slot and (slot[:2]!=tuple(parent)[:2] or (slot[3]!=parent[3] if parent[3] else slot[2]!=parent[2])):
                raise HTTPException(409, "Ответ относится к другой паре")
            slot = slot or tuple(parent)
    if form.options:
        if len(set(v.casefold() for v in form.options))!=len(form.options) or any(
                "\x00" in v for v in form.options):
            raise HTTPException(422,"Укажи разные варианты до 80 символов")
    db.execute("""INSERT INTO room_details(message_id,announcement,options,lesson_day,lesson_start,lesson_title,subject)
              VALUES(?,?,?,?,?,?,?)""",
              (mid,int(form.announcement),json.dumps(form.options) if form.options else None,
               *(slot or (None,)*4)))
    if form.file:
        save_file(db,mid,uid,form.file)


def extend_page(db, messages, uid):
    by_id = {m["id"]:m for m in messages}
    if not by_id:
        return
    ids = ",".join("?" for _ in by_id)
    for r in db.execute(f"""SELECT x.*,f.name,f.mime,f.bytes FROM room_details x
              LEFT JOIN room_files f ON f.message_id=x.message_id
              WHERE x.message_id IN ({ids})""",tuple(by_id)):
        m = by_id[r["message_id"]]
        if r["edited"]:
            m["edited"] = r["edited"]
        if r["announcement"]:
            m["announcement"] = True
        if r["options"]:
            options = json.loads(r["options"])
            m["poll"] = dict(options=options,counts=[0]*len(options),choice=None)
        if r["name"]:
            m["file"] = dict(name=r["name"],mime=r["mime"],size=r["bytes"])
        if r["lesson_day"]:
            m["origin"] = dict(day=r["lesson_day"],start=r["lesson_start"],title=r["lesson_title"],
                               subject=r["subject"])
    for r in db.execute(f"""SELECT message_id,choice,count(*),max(user_id=?)
                 FROM room_votes WHERE message_id IN ({ids}) GROUP BY message_id,choice""",
                 (uid,*by_id)):
        poll = by_id[r[0]]["poll"]
        poll["counts"][r[1]] = r[2]
        if r[3]:
            poll["choice"] = r[1]


def highlights(db, uid, last):
    # Rank by explicit tags only. No chat data is sent to external models.
    rows = db.execute("""SELECT m.id, substr(m.body,1,120) AS text, c.day, c.topic,
            x.announcement, x.options IS NOT NULL AS poll, f.name AS filename
            FROM room_messages m
            LEFT JOIN room_details x ON x.message_id=m.id
            LEFT JOIN room_cards c ON c.message_id=m.id
            LEFT JOIN room_files f ON f.message_id=m.id
            WHERE m.id>? AND (m.user_id!=? OR m.bot_for IS NOT NULL)
            ORDER BY coalesce(x.announcement,0) DESC, coalesce(c.topic='assignment',0) DESC,
              (x.options IS NOT NULL OR c.topic IS NOT NULL OR f.name IS NOT NULL) DESC, m.id DESC
            LIMIT 8""",(last,uid))
    return [dict(row) for row in rows]
