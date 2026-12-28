"""Public profile fields, distinct from private settings and AI preferences."""
import base64
import binascii
import secrets
import struct
import unicodedata
import zlib
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field

from .auth import current, throttle
from .db import transaction
from .room import Actor, guard

router = APIRouter(prefix="/api/profile")
SIDE = 256


class ProfileEdit(Actor):
    version: int = Field(ge=0)
    nickname: str = Field(max_length=32)
    bio: str = Field(max_length=160)
    cover: Literal["twilight", "aurora", "dawn"] | None = None
    # null keeps the picture, an empty string removes it.
    pixels: str | None = Field(default=None, max_length=350000)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def encode_photo(data):
    # Only accept a fixed RGBA pixel grid. The original file, metadata and
    # container never reach the server. PNG scanlines use filter type 0.
    try:
        rgba = base64.b64decode(data, validate=True)
    except (ValueError, binascii.Error):
        rgba = b""
    stride = SIDE * 4
    if len(rgba) != SIDE * stride:
        raise HTTPException(422, "Не удалось прочитать фото. Выбери другое.")
    rows = b"".join(b"\x00" + rgba[i:i+stride] for i in range(0, len(rgba), stride))
    header = struct.pack(">IIBBBBB", SIDE, SIDE, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(rows, 3)) + chunk(b"IEND", b""))


def profile(db, user):
    row = db.execute("""SELECT p.nickname,p.bio,p.version,a.token,c.cover FROM profiles p
                        LEFT JOIN profile_covers c ON c.user_id=p.user_id
                        LEFT JOIN profile_photos a ON a.user_id=p.user_id WHERE p.user_id=?""",
                     (user["id"],)).fetchone()
    return dict(username=user["username"], nickname=row["nickname"] if row else "",
                bio=row["bio"] if row else "", avatar=row["token"] if row else None,
                cover=(row["cover"] if row else None) or "twilight",
                version=row["version"] if row else 0)


@router.get("")
def own(user=Depends(current)):
    with transaction() as db:
        return profile(db, user)


@router.get("/avatar/{token}")
def avatar(token: str, user=Depends(current)):
    with transaction() as db:
        row = db.execute("SELECT png FROM profile_photos WHERE token=?", (token,)).fetchone()
        if not row:
            raise HTTPException(404, "Фото удалено")
        return Response(row[0], media_type="image/png")


@router.post("")
def update(form: ProfileEdit, user=Depends(current)):
    uid = user["id"]
    throttle(f"profile:{uid}", 20, 60)
    nick = " ".join(form.nickname.split())
    if (unicodedata.normalize("NFKC", nick).casefold().lstrip("@") == "nyx"
            or any(unicodedata.category(c) in {"Cc", "Cf"} for c in nick)):
        raise HTTPException(422, "Выбери другой ник. Имя NYX зарезервировано для ассистента.")
    photo = encode_photo(form.pixels) if form.pixels else None
    with transaction(True) as db:
        guard(db, form, user)
        if profile(db, user)["version"] != form.version:
            raise HTTPException(409, "Профиль изменён на другом устройстве. Обнови страницу.")
        db.execute("""INSERT INTO profiles VALUES(?,?,?,1)
                      ON CONFLICT(user_id) DO UPDATE SET nickname=excluded.nickname,
                      bio=excluded.bio,version=profiles.version+1""", (uid, nick, form.bio.strip()))
        if form.cover is not None:
            db.execute("""INSERT INTO profile_covers(user_id,cover) VALUES(?,?)
                          ON CONFLICT(user_id) DO UPDATE SET cover=excluded.cover""", (uid, form.cover))
        if form.pixels is not None:
            db.execute("DELETE FROM profile_photos WHERE user_id=?", (uid,))
            if photo:
                db.execute("INSERT INTO profile_photos VALUES(?,?,?)", (uid, secrets.token_hex(16), photo))
        db.execute("UPDATE room_revision SET version=version+1")
        return profile(db, user)
