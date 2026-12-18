from contextlib import nullcontext
import hashlib
import hmac
import os
import secrets
import time
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .calendar import school_now
from .db import audit, transaction

router = APIRouter(prefix="/api")
TTL = 7 * 86400


def origin():
    value = os.environ.get("REQUIEM_ORIGIN", "").rstrip("/")
    parsed = urlsplit(value)
    local = parsed.hostname in {"127.0.0.1", "localhost", "::1"}
    if (
        not parsed.hostname
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
        or not (parsed.scheme == "https" or local and parsed.scheme == "http")
    ):
        raise RuntimeError(
            "Set REQUIEM_ORIGIN to the external HTTPS origin (or HTTP on loopback)."
        )
    return value


def cookie_name():
    return "__Host-requiem" if origin().startswith("https:") else "requiem-local"


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def derive(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 << 20
    ).hex()


def hash_password(password):
    if not 12 <= len(password) <= 128:
        raise ValueError("Пароль должен содержать от 12 до 128 символов")
    salt = secrets.token_bytes(16)
    return salt.hex() + "." + derive(password, salt)


def matches(password, encoded):
    salt, expected = encoded.split(".")
    return hmac.compare_digest(derive(password, bytes.fromhex(salt)), expected)


def throttle(key, maximum, period, *, connection=None):
    ts = int(time.time())
    with (transaction(True) if connection is None else nullcontext(connection)) as db:
        db.execute("DELETE FROM limits WHERE until<=?", (ts,))
        db.execute(
            "INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1",
            (key, ts + period),
        )
        count, until = db.execute(
            "SELECT count, until FROM limits WHERE bucket=?", (key,)
        ).fetchone()
    if count > maximum:
        remaining = max(1, until - ts)
        raise HTTPException(
            429,
            f"Слишком много попыток. Лимит обновится через {(remaining + 59) // 60} мин.",
            headers={"Retry-After": str(remaining)},
        )


def current(request: Request):
    token = request.cookies.get(cookie_name(), "")
    with transaction() as db:
        row = db.execute(
            """SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
                            WHERE s.token=? AND s.expires>? AND u.blocked=0""",
            (digest(token), int(time.time())),
        ).fetchone()
    if not row:
        raise HTTPException(401, "Нужен вход в аккаунт")
    if row["must_change"] and request.url.path not in {"/api/session", "/api/password"}:
        raise HTTPException(403, "Сначала смени временный пароль")
    return dict(row)


def role(user):
    if user["admin"]:
        return "Owner" if user["owner"] else "Admin"
    return "Member"


def permissions(user):
    privileged = role(user) == "Owner"
    staff = role(user) == "Admin"
    return {
        "accounts": privileged,
        "schedule": privileged or staff and user["schedule_grant"] != 0,
        "catalog": privileged or staff and user["catalog_grant"] != 0,
        "ai": privileged or bool(user["ai_allowed"]),
    }


def require(permission):
    def check(user=Depends(current)):
        if not permissions(user)[permission]:
            raise HTTPException(403, "Недостаточно прав")
        return user
    return check


account_manager = require("accounts")
schedule_editor = require("schedule")
catalog_editor = require("catalog")
ai_user = require("ai")


def identity(user):
    return {"username": user["username"], "role": role(user), "must_change": bool(user["must_change"]), "permissions": permissions(user)}


def new_session(db, user, response):
    token = secrets.token_urlsafe(32)
    ts = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires<=?", (ts,))
    db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), user, ts + TTL))
    response.set_cookie(
        cookie_name(),
        token,
        httponly=True,
        secure=origin().startswith("https:"),
        samesite="strict",
        path="/",
        max_age=TTL,
    )


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)


class WorkspaceAccount(Credentials):
    temporary: bool = False
    password: str = Field(min_length=12, max_length=128)


@router.post("/admin/accounts", status_code=201)
def create_workspace_account(form: WorkspaceAccount, actor=Depends(account_manager)):
    username = form.username.strip()
    if not username:
        raise HTTPException(422, "Укажи логин")
    throttle("accounts:" + str(actor["id"]), 12, 300)
    encoded = hash_password(form.password)
    with transaction(True) as db:
        row = db.execute(
            "INSERT INTO users(username,password,owner,admin,must_change,attendance_from) VALUES(?,?,1,0,?,?) "
            "ON CONFLICT(username) DO NOTHING RETURNING id",
            (username, encoded, form.temporary, str(school_now().date())),
        ).fetchone()
        if row is None:
            raise HTTPException(409, "Логин уже занят")
        audit(db, actor["id"], "account.created", {"account_id": row["id"]})
    return {"username": username, "admin": False}


class Password(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current: str = Field(min_length=1, max_length=128)
    replacement: str = Field(min_length=12, max_length=128)


@router.post("/login")
def login(form: Credentials, request: Request, response: Response):
    host_bucket = "auth-host-v2:" + digest(request.client.host if request.client else "")
    user_bucket = "auth-user-v2:" + digest(form.username.strip().casefold())
    with transaction() as db:
        user = db.execute(
            "SELECT * FROM users WHERE username=?", (form.username.strip(),)
        ).fetchone()
    encoded = user["password"] if user else "00" * 16 + "." + "00" * 64
    if not matches(form.password, encoded) or not user or user["blocked"]:
        # Count failed authentication only. Successful logins must never lock
        # out a legitimate user, even when several people share one IP.
        throttle(host_bucket, 30, 900)
        throttle(user_bucket, 12, 900)
        raise HTTPException(401, "Проверь логин и пароль")
    with transaction(True) as db:
        live = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        if not live or live["blocked"] or live["epoch"] != user["epoch"]:
            raise HTTPException(401, "Повтори вход")
        new_session(db, user["id"], response)
        audit(db, user["id"], "login", {})
    return identity(live)


@router.get("/session")
def session(user=Depends(current)):
    return identity(user)


@router.post("/logout")
def logout(request: Request, response: Response):
    with transaction(True) as db:
        db.execute(
            "DELETE FROM sessions WHERE token=?",
            (digest(request.cookies.get(cookie_name(), "")),),
        )
    response.delete_cookie(
        cookie_name(),
        path="/",
        secure=origin().startswith("https:"),
        httponly=True,
        samesite="strict",
    )
    return {"ok": True}


@router.post("/password")
def password(form: Password, response: Response, user=Depends(current)):
    if not matches(form.current, user["password"]):
        # Only incorrect current-password attempts consume the limit.
        throttle("password-v2:" + str(user["id"]), 8, 900)
        raise HTTPException(400, "Проверь текущий пароль")
    if user["must_change"] and form.current == form.replacement:
        raise HTTPException(422, "Выбери пароль, отличный от временного")
    encoded = hash_password(form.replacement)
    with transaction(True) as db:
        if not db.execute(
            "UPDATE users SET password=?,must_change=0,epoch=epoch+1 WHERE id=? AND epoch=?",
            (encoded, user["id"], user["epoch"]),
        ).rowcount:
            raise HTTPException(409, "Сессия изменилась. Повтори вход")
        db.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
        new_session(db, user["id"], response)
        audit(db, user["id"], "password.changed", {})
    return {"ok": True}
