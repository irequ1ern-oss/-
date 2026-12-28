import asyncio
import base64
import json
import logging
from datetime import datetime
from pathlib import Path
import tempfile
import os
import time
from urllib.parse import urlsplit
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, model_validator
from .auth import current, cookie_name, digest, origin, throttle
from .db import transaction
from .models import Model, Title
from .alerts import Options, silent, reminder_text, routes_for, moments
from .calendar import MSK

router = APIRouter(prefix="/api/push")


class Keys(Model):
    auth: str = Field(pattern=r"^[A-Za-z0-9_-]{22}={0,2}$")
    p256dh: str = Field(pattern=r"^[A-Za-z0-9_-]{87}=?$")


class Endpoint(Model):
    endpoint: str = Field(max_length=3000)

    @model_validator(mode="after")
    def check_host(self):
        u = urlsplit(self.endpoint)
        allowed = {
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com",
            "push.apple.com",
        }
        allowed.update(
            h.strip()
            for h in os.environ.get("PUSH_ALLOWED_HOSTS", "").split(",")
            if h.strip()
        )
        if (
            u.scheme != "https"
            or u.hostname not in allowed
            or u.username
            or u.password
            or u.port not in (None, 443)
            or not u.path
            or u.fragment
        ):
            raise ValueError("Неизвестный сервер push")
        return self


class Subscription(Endpoint):
    keys: Keys


log = logging.getLogger("uvicorn.error")
_local = None


def prepare():
    """Use operator-managed keys first. The hosted SQLite volume survives code releases."""
    global _local
    _local = None
    if any(os.getenv(v) for v in ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_CONTACT")):
        return
    if not os.getenv("RAILWAY_SERVICE_ID") or not origin().startswith("https://"):
        return
    try:
        from py_vapid import Vapid
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        directory = Path(os.environ["REQUIEM_DB"]).resolve().parent
        key = directory / ".nyx-push.pem"
        if not key.exists():
            vapid = Vapid()
            vapid.generate_keys()
            # Publish the completed file atomically and never replace an existing key.
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as f:
                tmp = Path(f.name)
                f.write(vapid.private_pem())
            try:
                os.link(tmp, key)
            except FileExistsError:
                pass
            finally:
                tmp.unlink(missing_ok=True)
        vapid = Vapid.from_pem(key.read_bytes())
        raw = vapid.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        public = base64.urlsafe_b64encode(raw).decode().rstrip("=")
        _local = (public, vapid, origin())
        log.info("NYX device alerts ready")
    except Exception as exc:
        # A storage fault must never prevent access to the journal.
        log.warning("NYX device alerts unavailable (%s)", type(exc).__name__)


def credentials():
    return _local or tuple(os.getenv(v) for v in ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_CONTACT"))


def configured():
    return all(credentials())


def session_id(request):
    return digest(request.cookies.get(cookie_name(), ""))


@router.get("/config")
def config(request: Request, user=Depends(current)):
    with transaction() as db:
        bound = db.execute("SELECT 1 FROM push_devices WHERE user_id=? AND session_token=?",
                           (user["id"], session_id(request))).fetchone()
    return {"public_key": credentials()[0] if configured() else None,
            "username": user["username"], "bound": bool(bound)}


class Link(Subscription):
    username: Title | None = None


@router.post("/subscribe")
def subscribe(s: Link, request: Request, user=Depends(current)):
    if not configured():
        raise HTTPException(503, "Доставка на устройство пока недоступна")
    if s.username is not None and s.username != user["username"]:
        raise HTTPException(409, "Аккаунт изменился. Обнови страницу.")
    token = session_id(request)
    with transaction(True) as db:
        db.execute("DELETE FROM sessions WHERE expires<=?", (int(time.time()),))
        previous = db.execute("SELECT user_id FROM push_devices WHERE endpoint=?", (s.endpoint,)).fetchone()
        if previous and previous[0] != user["id"]:
            raise HTTPException(409, "Сначала отключи уведомления в прежнем аккаунте.")
        db.execute("DELETE FROM push_devices WHERE session_token=? AND endpoint<>?", (token, s.endpoint))
        db.execute("""INSERT INTO push_devices(endpoint,user_id,subscription,session_token) VALUES(?,?,?,?)
                      ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,
                       session_token=excluded.session_token""",
                   (s.endpoint, user["id"], s.model_dump_json(exclude={"username"}), token))
    return {"ok": True}


@router.post("/unsubscribe")
def unsubscribe(s: Endpoint, request: Request, user=Depends(current)):
    with transaction(True) as db:
        db.execute("DELETE FROM push_devices WHERE endpoint=? AND user_id=? AND session_token=?",
                   (s.endpoint, user["id"], session_id(request)))
    return {"ok": True}


class TryPush(Endpoint):
    username: Title


@router.post("/test")
def test_delivery(form: TryPush, request: Request, user=Depends(current)):
    if form.username != user["username"] or not configured():
        raise HTTPException(409, "Обнови настройки уведомлений.")
    throttle("push-test:" + str(user["id"]), 3, 300)
    from .db import now
    from uuid import uuid4
    with transaction(True) as db:
        if not db.execute("SELECT 1 FROM push_devices WHERE endpoint=? AND session_token=? AND user_id=?",
                          (form.endpoint, session_id(request), user["id"])).fetchone():
            raise HTTPException(409, "Включи уведомления на этом устройстве.")
        row = db.execute("INSERT INTO notices(user_id,event,at,title,valid_until) VALUES(?,?,?,?,?)",
                         (user["id"], "nyx:test:" + str(uuid4()), now(), "Проверка уведомлений", int(time.time()) + 120))
        db.execute("INSERT INTO push_queue(notice,endpoint,available) VALUES(?,?,0)", (row.lastrowid, form.endpoint))
    return {"queued": True}


def payload(row):
    # No names, subjects, schedules or task text on a locked screen.
    labels = {"changes": "Изменения в расписании", "classes": "Скоро занятие",
              "departures": "Скоро выходить", "test": "Проверка уведомлений"}
    parts = row["event"].split(":")
    label = labels.get(parts[1]) if len(parts) > 1 and parts[0] == "nyx" else None
    if len(parts) == 5 and parts[:2] == ["nyx", "departures"]:
        label = reminder_text(parts[1], parts[3])
    return json.dumps({"id": row["notice"], "title": "NYX", "body": label or "Новое напоминание",
                       "expires": row["deadline"]})


def claim():
    ts = int(time.time())
    with transaction() as db:
        if not db.execute("SELECT 1 FROM push_queue WHERE available<=? LIMIT 1", (ts,)).fetchone():
            return
    with transaction(True) as db:
        db.execute("""DELETE FROM push_devices WHERE session_token IS NOT NULL AND NOT EXISTS
                      (SELECT 1 FROM sessions WHERE token=session_token AND expires>? AND user_id=push_devices.user_id)""", (ts,))
        db.execute("""DELETE FROM push_queue WHERE notice IN
                      (SELECT id FROM notices WHERE seen=1 OR coalesce(valid_until,unixepoch(at)+600)<=?)""", (ts,))
        at = datetime.fromtimestamp(ts, MSK)
        # A retry may fall inside a newly started quiet period.
        rows = db.execute("""SELECT q.*,p.subscription,n.event,n.user_id,n.target_day,s.body AS prefs,
                     coalesce(n.valid_until,unixepoch(n.at)+600) AS deadline
                     FROM push_queue q JOIN push_devices p USING(endpoint)
                     JOIN notices n ON n.id=q.notice AND p.user_id=n.user_id JOIN users u ON n.user_id=u.id
                     LEFT JOIN notice_settings s ON s.user_id=n.user_id
                     WHERE available<=? AND u.blocked=0 AND u.must_change=0
                     ORDER BY deadline,available,q.notice LIMIT 32""", (ts,)).fetchall()
        for row in rows:
            if (row["prefs"] and row["event"].startswith(("nyx:classes:", "nyx:departures:", "nyx:changes:"))
                    and silent(Options.model_validate_json(row["prefs"]), at.hour * 60 + at.minute)):
                db.execute("DELETE FROM push_queue WHERE notice=? AND endpoint=?", (row["notice"], row["endpoint"]))
                continue
            if row["event"].startswith("nyx:departures:") and row["target_day"]:
                # Revalidate a queued retry after cancellations or a changed train selection.
                uid = row["user_id"]
                day = datetime.fromisoformat(row["target_day"]).date()
                prefs = Options.model_validate_json(row["prefs"]) if row["prefs"] else Options()
                active = moments(db, uid, day, prefs, routes_for(db, uid, day, 1))
                if not any(row["event"] == f"nyx:{kind}:{day}:{slot}:{minute}"
                           for kind, minute, _, slot in active):
                    db.execute("DELETE FROM push_queue WHERE notice=?", (row["notice"],))
                    continue
            db.execute("UPDATE push_queue SET attempts=attempts+1,available=? WHERE notice=? AND endpoint=?",
                       (ts + min(600, 30 * 2 ** row["attempts"]), row["notice"], row["endpoint"]))
            return row


def deliver():
    if not configured():
        return False
    row = claim()
    if not row:
        return False
    from pywebpush import webpush, WebPushException
    import requests

    class Direct(requests.Session):
        def request(self, *args, **kwargs):
            kwargs["allow_redirects"] = False
            return super().request(*args, **kwargs)

    _, private, contact = credentials()
    ttl = min(120, row["deadline"] - int(time.time()))
    remove, gone = ttl <= 0, False
    if ttl > 0:
        try:
            with Direct() as session:
                response = webpush(json.loads(row["subscription"]), data=payload(row),
                                   vapid_private_key=private, vapid_claims={"sub": contact},
                                   ttl=ttl, timeout=7, requests_session=session)
                remove = 200 <= response.status_code < 300
        except WebPushException as exc:
            gone = exc.response is not None and exc.response.status_code in {404, 410}
        except Exception as exc:
            log.warning("NYX push failed (%s)", type(exc).__name__)
    with transaction(True) as db:
        if gone:
            db.execute("DELETE FROM push_devices WHERE endpoint=? AND subscription=?",
                       (row["endpoint"], row["subscription"]))
        elif remove or row["attempts"] >= 4:
            db.execute("DELETE FROM push_queue WHERE notice=? AND endpoint=?", (row["notice"], row["endpoint"]))
    return True


async def scheduler():
    # Bound parallel requests. Sending cannot hold a database lock or stall the school clock.
    while True:
        try:
            if configured():
                async def drain():
                    for _ in range(10):
                        if not await asyncio.to_thread(deliver):
                            break
                await asyncio.gather(drain(), drain(), drain())
        except Exception as exc:
            log.warning("NYX push worker paused (%s)", type(exc).__name__)
        await asyncio.sleep(5)
