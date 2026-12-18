import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from .ai_config import check_quota_owner
from .ai_request import reserve
from .db import migrate, transaction


class QuotaTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, REQUIEM_DB=tmp.name + "/test.db",
                         SHAY_MONTHLY_TOKENS="200000", SHAY_MAX_QUOTA_OWNER="Primary")
        env.start()
        self.addCleanup(env.stop)
        migrate()
        with transaction(True) as db:
            db.executemany("INSERT INTO users(username,password,owner,admin,token_limit) VALUES(?,'x',?,?,?)",
                           [("primary", 1, 1, None), ("another", 1, 1, None),
                            ("member", 1, 0, 1000), ("staff", 0, 1, None)])

    def test_existing_usage_and_exact_maximum(self):
        with patch.dict(os.environ, SHAY_MAX_QUOTA_OWNER=""):
            reserve(1, "2026-12", 200000)
            with self.assertRaises(HTTPException):
                reserve(1, "2026-12", 1)
        with self.assertLogs("uvicorn.error", "INFO") as logs:
            check_quota_owner()
        self.assertIn("100000000", logs.output[0])
        reserve(1, "2026-12", 99800000)
        with self.assertRaises(HTTPException) as error:
            reserve(1, "2026-12", 1)
        self.assertEqual(error.exception.status_code, 429)
        reserve(1, "2027-01", 100000000)
        with transaction(True) as db:
            db.execute("UPDATE users SET blocked=1 WHERE id=1")
        with self.assertRaises(HTTPException) as error:
            reserve(1, "2027-02", 1)
        self.assertEqual(error.exception.status_code, 403)

    def test_other_accounts_keep_limits_even_if_misconfigured(self):
        for uid, name, cap in [(2, "Primary", 200000), (3, "member", 1000), (4, "staff", 200000)]:
            with patch.dict(os.environ, SHAY_MAX_QUOTA_OWNER=name):
                reserve(uid, "2026-12", cap)
                with self.assertRaises(HTTPException) as error:
                    reserve(uid, "2026-12", 1)
                self.assertEqual(error.exception.status_code, 429)

    @patch.dict(os.environ, SHAY_UNLIMITED="1")
    def test_all_roles_keep_usage_without_quota_and_respect_revocation(self):
        for uid in range(1, 5):
            reserve(uid, "2026-12", 100000001)
        with transaction(True) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM ai_usage WHERE tokens=100000001").fetchone()[0], 4)
            db.execute("UPDATE users SET ai_allowed=0 WHERE id=3")
            db.execute("UPDATE users SET blocked=1 WHERE id=1")
        for uid in (1, 3):
            with self.assertRaises(HTTPException) as error:
                reserve(uid, "2026-12", 1)
            self.assertEqual(error.exception.status_code, 403)
        with patch.dict(os.environ, SHAY_UNLIMITED="0"):
            with self.assertRaises(HTTPException) as error:
                reserve(2, "2026-12", 1)
            self.assertEqual(error.exception.status_code, 429)
