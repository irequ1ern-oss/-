"""Local operator commands. Privileged roles can be assigned here."""

import argparse
import getpass
import sqlite3
from pathlib import Path

from .auth import hash_password
from .calendar import school_now
from .db import connect, migrate, transaction


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user")
    create.add_argument("username")
    create.add_argument("--owner", action="store_true")
    create.add_argument("--admin", action="store_true")
    create.add_argument("--role", choices=("Owner","Admin","Member"))
    back = commands.add_parser("backup")
    back.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.command == "backup":
        with args.destination.open("xb"):
            pass
        args.destination.chmod(0o600)
        src, dst = connect(), sqlite3.connect(args.destination)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        return
    if args.role and (args.admin or args.owner):
        parser.error("Choose --role or the legacy flags")
    if args.role:
        args.owner, args.admin = {"Owner": (1,1), "Admin": (0,1), "Member": (1,0)}[args.role]
    if not (args.owner or args.admin) or not 1 <= len(args.username.strip()) <= 80:
        parser.error("Supply a username and role")
    migrate()
    first = getpass.getpass("Пароль: ")
    if first != getpass.getpass("Повтори пароль: "):
        parser.error("Пароли различаются")
    with transaction(True) as db:
        db.execute(
            "INSERT INTO users(username,password,owner,admin,schedule_grant,catalog_grant,ai_allowed,attendance_from) VALUES(?,?,?,?,?,?,?,?)",
            (args.username.strip(), hash_password(first), args.owner, args.admin,
             0 if args.role == "Admin" else None, 0 if args.role == "Admin" else None, int(bool(args.owner)), str(school_now().date())),
        )


if __name__ == "__main__":
    main()
