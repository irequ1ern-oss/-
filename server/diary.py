"""Private shift diary. Photo bytes are never part of workspace, group or assistant data."""
from base64 import b64decode, b64encode
from binascii import Error
from html import escape
import json

from fastapi import HTTPException


def photo(db, uid, day, value):
    if value == "":
        db.execute("DELETE FROM shift_photos WHERE user_id=? AND day=?", (uid, day))
        return
    try:
        raw = b64decode(value, validate=True)
    except (ValueError, Error):
        raw = b""
    if not (raw.startswith(b"\xff\xd8\xff") and raw.endswith(b"\xff\xd9") and len(raw) >= 32):
        raise HTTPException(422, "Не удалось прочитать JPEG. Попробуй другое фото.")
    used = db.execute("SELECT coalesce(sum(length(jpeg)),0) FROM shift_photos WHERE user_id=? AND day<>?",
                      (uid, day)).fetchone()[0]
    if used + len(raw) > 24 * 1024 * 1024:
        raise HTTPException(413, "Фото в дневнике занимают 24 МБ. Удали лишние снимки.")
    db.execute("""INSERT INTO shift_photos(user_id,day,jpeg) VALUES(?,?,?)
                  ON CONFLICT(user_id,day) DO UPDATE SET jpeg=excluded.jpeg""", (uid, day, raw))


def duration(value):
    return "—" if value is None else f"{value // 60} ч {value % 60:02} мин"


def document(db, uid, username):
    labels = {"present": "Присутствовал", "absent": "Пропуск", "excused": "Уважительная причина"}
    cards = []
    total = known = 0
    for date, data, image in db.execute(
        """SELECT e.id,e.body,p.jpeg FROM entries e LEFT JOIN shift_photos p
           ON e.user_id=p.user_id AND e.id=p.day
           WHERE e.user_id=? AND e.kind='shift_log' ORDER BY e.id""", (uid,)
    ):
        entry = json.loads(data)
        value = entry.get("worked_minutes")
        total += value or 0
        known += value is not None
        day = ".".join(reversed(date.split("-")))
        fragment = f"""<article><h2>{day} · {labels[entry["status"]]}</h2>
            <div>Отработано <b>{duration(value)}</b> · В дороге <b>{duration(entry.get("commute_minutes"))}</b></div>
            <p>{escape(entry.get("work") or "")}</p>"""
        if image:
            fragment += '<img alt="Фото за ' + day + '" src="data:image/jpeg;base64,' + b64encode(image).decode() + '">'
        cards.append(fragment + "</article>")
    if not cards:
        raise HTTPException(404, "В дневнике пока нет записей.")
    head = f"""<!doctype html><html lang="ru"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <title>NYX · Дневник практики</title>
    <style>@page{{size:A4;margin:16mm}}body{{max-width:740px;margin:auto;padding:5%;font:16px/1.5 system-ui;color:#261621}}
    h1,h2{{font-family:Georgia,serif;font-weight:500;line-height:1.2}}h1{{font-size:2.4em;margin:.4em 0}}
    header{{border-bottom:2px solid #6e2b46;padding:0 0 1.5em}}header b{{color:#812449;letter-spacing:.25em}}
    article{{break-inside:avoid;border-bottom:1px solid #d5c6cf;padding:8px 0 20px}}
    div{{color:#644756;font-size:14px}}p{{white-space:pre-wrap;overflow-wrap:anywhere}}img{{max-width:100%;max-height:85mm;border-radius:10px}}
    @media print{{body{{padding:0;font-size:11pt}}}}</style>
    <header><b>NYX</b>　{escape(username)}<h1>Дневник практики</h1>
    Всего записей · {len(cards)}　 Отработано · {duration(total if known else None)}
    <div>Смен с указанным временем · {known}. Прочерк означает, что время не указано.</div></header>"""
    return head + "".join(cards) + "</html>"
