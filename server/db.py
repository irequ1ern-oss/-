import json
import os
import sqlite3
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect():
    path = Path(os.environ.get("REQUIEM_DB", "var/requiem.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


@contextmanager
def transaction(write=False):
    db = connect()
    try:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def migration_backup(db, version, target):
    database = Path(os.environ.get("REQUIEM_DB", "var/requiem.sqlite3"))
    backup = database.with_name(f"{database.name}.before-v{target}.sqlite3")
    if backup.exists():
        with sqlite3.connect(backup) as check:
            if check.execute("PRAGMA quick_check").fetchone()[0] != "ok" or check.execute("PRAGMA user_version").fetchone()[0] != version:
                raise RuntimeError("Existing migration backup is invalid")
        return
    fd, temp = tempfile.mkstemp(dir=database.parent, prefix=".requiem-backup-")
    os.close(fd)
    try:
        with sqlite3.connect(temp) as copy:
            db.backup(copy)
            if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("Migration backup failed verification")
        os.replace(temp, backup)
    finally:
        Path(temp).unlink(missing_ok=True)


def migrate():
    db = connect()
    try:
        db.execute("PRAGMA journal_mode=WAL")
        paths = sorted((ROOT / "server/migrations").glob("*.sql"))
        version = db.execute("PRAGMA user_version").fetchone()[0]
        target = int(paths[-1].stem)
        if 0 < version < target:
            migration_backup(db, version, target)
            import logging
            logging.getLogger("uvicorn.error").info("NYX SQLite snapshot verified before v%d", target)
        db.execute("BEGIN IMMEDIATE")
        for path in paths:
            version = int(path.stem)
            if db.execute("PRAGMA user_version").fetchone()[0] < version:
                for statement in path.read_text().split(";"):
                    if statement.strip():
                        db.execute(statement)
                db.execute(f"PRAGMA user_version={version}")
        db.commit()
    finally:
        db.close()


def audit(db, user, action, detail):
    db.execute(
        "INSERT INTO audit(user_id,at,action,detail) VALUES(?,?,?,?)",
        (user, now(), action, json.dumps(detail, ensure_ascii=False)),
    )


def records(db, user):
    from .calendar import flag_conflicts
    rows = [
        dict(
            kind=r["kind"],
            id=r["id"],
            version=r["version"],
            updated=r["updated"],
            data=json.loads(r["body"]),
            **({"automatic": True} if r["automatic"] else {}),
        )
        for r in db.execute(
            "SELECT * FROM entries WHERE user_id=? ORDER BY updated DESC,id", (user,)
        )
    ]
    return flag_conflicts(db, rows)
