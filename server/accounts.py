"""Owner operations expose account metadata only. No personal records are returned."""
import os
import tempfile
from pathlib import Path
import sqlite3
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from .auth import account_manager, permissions, role, hash_password, throttle
from .db import audit, connect, transaction
from .models import Model
from .ai_config import MAX_MONTHLY_TOKENS, ai_unlimited, maximum_owner

router = APIRouter(prefix="/api/admin/accounts")


@router.get("")
def list_accounts(actor=Depends(account_manager)):
    with transaction() as db:
        users = db.execute("""
            SELECT u.*, (SELECT MAX(at) FROM audit WHERE user_id=u.id AND action='login') AS last_login,
            (SELECT COUNT(*) FROM sessions WHERE user_id=u.id AND expires>unixepoch()) AS sessions
            FROM users u ORDER BY username COLLATE NOCASE""")
        return [dict(id=u["id"], username=u["username"], role=role(u), blocked=bool(u["blocked"]),
                     permissions=permissions(u), revision=u["epoch"],
                     ai_unlimited=ai_unlimited(),
                     token_limit=None if ai_unlimited() else (MAX_MONTHLY_TOKENS if maximum_owner(u) else u["token_limit"]),
                     last_login=u["last_login"], sessions=u["sessions"]) for u in users]


class Revision(Model):
    revision: int = Field(ge=0)


class Policy(Revision):
    role: Literal["Admin", "Member"]
    blocked: bool
    ai: bool
    schedule: bool
    catalog: bool
    token_limit: int | None = Field(default=None, ge=0, le=MAX_MONTHLY_TOKENS)


class Reset(Revision):
    password: str = Field(min_length=12, max_length=128)


def target(db, uid, revision):
    user = db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not user:
        raise HTTPException(404, "Аккаунт не найден")
    if role(user) == "Owner":
        raise HTTPException(403, "Аккаунт владельца защищён")
    if user["epoch"] != revision:
        raise HTTPException(409, "Настройки уже изменились. Обнови список")
    return user


def revoke(db, uid):
    db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    db.execute("UPDATE users SET epoch=epoch+1 WHERE id=?", (uid,))


@router.post("/{uid}/policy")
def policy(uid: int, form: Policy, actor=Depends(account_manager)):
    with transaction(True) as db:
        target(db, uid, form.revision)
        staff = form.role == "Admin"
        db.execute("""UPDATE users SET owner=?,admin=?,blocked=?,ai_allowed=?,schedule_grant=?,
                      catalog_grant=?,token_limit=CASE WHEN ? THEN token_limit ELSE ? END WHERE id=?""",
                   (not staff, staff, form.blocked, form.ai, staff and form.schedule,
                    staff and form.catalog, ai_unlimited(), form.token_limit, uid))
        revoke(db, uid)
        if form.blocked:
            db.execute("DELETE FROM push_devices WHERE user_id=?", (uid,))
        audit(db, actor["id"], "account.policy", {"account_id": uid, **form.model_dump(exclude={"revision", "token_limit"} if ai_unlimited() else {"revision"})})
    return {"ok": True}


@router.post("/{uid}/revoke")
def revoke_sessions(uid: int, form: Revision, actor=Depends(account_manager)):
    with transaction(True) as db:
        target(db, uid, form.revision)
        revoke(db, uid)
        audit(db, actor["id"], "account.revoked", {"account_id": uid})
    return {"ok": True}


@router.post("/{uid}/password")
def reset_password(uid: int, form: Reset, actor=Depends(account_manager)):
    throttle("admin-reset:" + str(actor["id"]), 12, 300)
    encoded = hash_password(form.password)
    with transaction(True) as db:
        target(db, uid, form.revision)
        db.execute("UPDATE users SET password=?,must_change=1 WHERE id=?", (encoded, uid))
        revoke(db, uid)
        audit(db, actor["id"], "account.password_reset", {"account_id": uid})
    return {"ok": True}


class Removal(Revision):
    confirm_username: str = Field(min_length=1, max_length=80)


@router.post("/{uid}/remove")
def remove(uid: int, form: Removal, actor=Depends(account_manager)):
    with transaction(True) as db:
        user = target(db, uid, form.revision)
        if user["username"] != form.confirm_username:
            raise HTTPException(422, "Введи точный логин для подтверждения")
        # This writer lock keeps the snapshot consistent with the deletion. The
        # separate read connection sees the committed state immediately before it.
        folder = Path(os.getenv("REQUIEM_DB", "var/requiem.sqlite3")).parent
        fd, path = tempfile.mkstemp(dir=folder, prefix="before-account-removal-", suffix=".sqlite3")
        os.close(fd)
        source, backup = connect(), sqlite3.connect(path)
        try:
            source.backup(backup)
            if backup.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("Backup verification failed")
        finally:
            backup.close()
            source.close()
        db.execute("DELETE FROM push_queue WHERE notice IN (SELECT id FROM notices WHERE user_id=?)",(uid,))
        for table in ("push_devices","notices","entries","sessions","attachments","chat","ai_usage","proposals","audit"):
            db.execute(f"DELETE FROM {table} WHERE user_id=?", (uid,))
        db.execute("UPDATE room_revision SET version=version+1")
        db.execute("DELETE FROM room_memory")
        db.execute("DELETE FROM users WHERE id=?", (uid,))
        audit(db, actor["id"], "account.removed", {"account_id": uid})
    return {"ok": True}
