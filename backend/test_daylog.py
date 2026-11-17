"""오늘로그 API와 실제 저장소 SQL/트랜잭션 검증.

기본 실행은 SQLite 어댑터를 사용하므로 운영 DB에 접근하지 않는다.
DAYLOG_TEST_MYSQL=1이면 .env의 MySQL 서버에 임시 DB를 생성해 동일 테스트를
실행하고 종료 시 해당 임시 DB만 삭제한다 (CREATE/DROP DATABASE 권한 필요).
"""
import copy
import os
import re
import sqlite3
import threading
import unittest
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import jwt
import pymysql
from fastapi.testclient import TestClient

import main
from db import daylog as repository
from db.database import _get_connection_params
from db.daylog_schema import DAYLOG_TABLES
from services.daylog_auth import (
    ACCESS_TOKEN_SECONDS, TOKEN_ISSUER, hash_password, issue_access_token, verify_password,
)

QR = {
    "type": "smart_seat_study_result", "version": 1, "study_date": "2026-10-20",
    "start_time": "2026-10-20T07:11:30.000Z", "end_time": "2026-10-20T07:11:38.000Z",
    "total_study_seconds": 8, "drowsiness_count": 12, "posture_warning_count": 13,
    "detection_logs": [
        {"time": "2026-10-20T07:11:35.047Z", "type": "drowsiness"},
        {"time": "2026-10-20T07:11:35.405Z", "type": "posture"},
    ],
}
TEST_SECRET = "daylog-test-only-secret-with-more-than-32-bytes"


class SQLiteCursor:
    def __init__(self, connection):
        self.connection = connection
        self.cursor = connection.cursor()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.cursor.close()

    def execute(self, sql, params=()):
        sql = sql.replace(" FOR UPDATE", "")
        try:
            return self.cursor.execute(sql.replace("%s", "?"), params)
        except sqlite3.IntegrityError as exc:
            code = 1062 if "UNIQUE" in str(exc) else 1452
            raise pymysql.IntegrityError(code, str(exc)) from exc

    def executemany(self, sql, params):
        return self.cursor.executemany(sql.replace("%s", "?"), params)

    def fetchone(self):
        row = self.cursor.fetchone()
        return dict(row) if row else None

    def fetchall(self):
        return [dict(row) for row in self.cursor.fetchall()]


class SQLiteConnection:
    def __init__(self, connection):
        self.connection = connection

    def cursor(self):
        return SQLiteCursor(self.connection)


class DaylogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mysql = os.getenv("DAYLOG_TEST_MYSQL") == "1"
        cls.lock = threading.RLock()
        cls.env = patch.dict(os.environ, {"DAYLOG_JWT_SECRET": TEST_SECRET})
        cls.env.start()
        if cls.mysql:
            cls.database_name = f"daylog_test_{uuid4().hex}"
            cls.admin = pymysql.connect(**_get_connection_params(include_db=False))
            with cls.admin.cursor() as cursor:
                cursor.execute(f"CREATE DATABASE `{cls.database_name}` CHARACTER SET utf8mb4")
            cls.connection = pymysql.connect(
                **{**_get_connection_params(include_db=False), "database": cls.database_name},
            )
            with cls.connection.cursor() as cursor:
                for ddl in DAYLOG_TABLES:
                    cursor.execute(ddl)
            cls.connection.commit()
        else:
            sqlite3.register_adapter(date, lambda value: value.isoformat())
            sqlite3.register_adapter(datetime, lambda value: value.isoformat(" "))
            sqlite3.register_converter("DATE", lambda value: date.fromisoformat(value.decode()))
            sqlite3.register_converter("DATETIME", lambda value: datetime.fromisoformat(value.decode()))
            cls.connection = sqlite3.connect(
                ":memory:", check_same_thread=False, detect_types=sqlite3.PARSE_DECLTYPES,
            )
            cls.connection.row_factory = sqlite3.Row
            cls.connection.execute("PRAGMA foreign_keys = ON")
            for ddl in DAYLOG_TABLES:
                ddl = re.sub(r",\s*INDEX[^\n]+", "", ddl)
                ddl = ddl.replace("BIGINT AUTO_INCREMENT PRIMARY KEY", "INTEGER PRIMARY KEY AUTOINCREMENT")
                ddl = ddl.replace("CURRENT_TIMESTAMP(6)", "CURRENT_TIMESTAMP")
                ddl = ddl.replace(" CHARACTER SET ascii COLLATE ascii_bin", "")
                cls.connection.execute(ddl.replace("ENGINE=InnoDB", ""))
        cls.repository_patch = patch.object(repository, "get_db_connection", cls.transaction)
        cls.repository_patch.start()
        # 미들웨어/라우팅은 실제 앱을 사용하되 IoT 스케줄러와 DB 초기화는 시작하지 않는다.
        cls.client = TestClient(main.app)
        cls.password_hash = hash_password("example-password")

    @classmethod
    @contextmanager
    def transaction(cls):
        with cls.lock:
            try:
                yield cls.connection if cls.mysql else SQLiteConnection(cls.connection)
                cls.connection.commit()
            except Exception:
                cls.connection.rollback()
                raise

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.repository_patch.stop()
        cls.connection.close()
        if cls.mysql:
            assert re.fullmatch(r"daylog_test_[a-f0-9]{32}", cls.database_name)
            with cls.admin.cursor() as cursor:
                cursor.execute(f"DROP DATABASE `{cls.database_name}`")
            cls.admin.close()
        cls.env.stop()

    def setUp(self):
        with self.transaction() as conn:
            with conn.cursor() as cursor:
                for table in ("pending_study_results", "detection_logs", "study_sessions", "users"):
                    cursor.execute(f"DELETE FROM {table}")
        self.user = repository.create_user("student@example.com", self.password_hash, "홍길동")
        self.other = repository.create_user("other@example.com", self.password_hash, "다른 사용자")
        self.headers = {"Authorization": f"Bearer {issue_access_token(self.user['user_id'])}"}
        self.other_headers = {"Authorization": f"Bearer {issue_access_token(self.other['user_id'])}"}

    def save(self, payload=None, headers=None):
        return self.client.post("/api/v1/me/sessions", json=payload or QR, headers=headers or self.headers)

    def daily(self, day="2026-10-20", headers=None):
        return self.client.get(
            "/api/v1/me/statistics/daily", params={"date": day}, headers=headers or self.headers,
        )

    def test_register_hash_and_duplicate_email(self):
        body = {"email": "NEW@example.com", "password": "new-password", "name": " 새 사용자 "}
        response = self.client.post("/api/v1/auth/register", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["data"]["name"], "새 사용자")
        row = repository.get_user_by_email("new@example.com")
        self.assertNotEqual(row["password_hash"], body["password"])
        self.assertTrue(verify_password(body["password"], row["password_hash"]))
        self.assertNotIn("password", response.text)
        response = self.client.post("/api/v1/auth/register", json=body)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "CONFLICT")

    def test_login_30_day_token_and_failures(self):
        response = self.client.post("/api/v1/auth/login", json={
            "email": "STUDENT@example.com", "password": "example-password",
        })
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()["data"]
        self.assertEqual(data["expires_in"], ACCESS_TOKEN_SECONDS)
        self.assertEqual(data["token_type"], "Bearer")
        claims = jwt.decode(data["access_token"], TEST_SECRET, algorithms=["HS256"], issuer=TOKEN_ISSUER)
        self.assertEqual(claims["exp"] - claims["iat"], ACCESS_TOKEN_SECONDS)
        self.assertEqual(claims["sub"], self.user["user_id"])
        self.assertNotIn("refresh_token", data)
        response = self.daily(headers={"Authorization": f"Bearer {data['access_token']}"})
        self.assertEqual(response.status_code, 200)
        for email, password in [("student@example.com", "wrong"), ("missing@example.com", "wrong")]:
            response = self.client.post("/api/v1/auth/login", json={"email": email, "password": password})
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.json()["error"]["code"], "UNAUTHORIZED")

    def test_protected_routes_reject_missing_and_invalid_credentials(self):
        endpoints = [
            ("post", "/api/v1/me/sessions", {"json": QR}),
            ("get", "/api/v1/me/statistics/daily?date=2026-10-20", {}),
            ("get", "/api/v1/me/statistics/monthly?month=2026-10", {}),
            ("get", "/api/v1/me/statistics/weekly?start_date=2026-10-19&end_date=2026-10-25", {}),
        ]
        for method, url, kwargs in endpoints:
            for headers in [{}, {"Authorization": "Bearer invalid"}, {"X-Device-Api-Key": "device-key"}]:
                response = getattr(self.client, method)(url, headers=headers, **kwargs)
                self.assertEqual(response.status_code, 401, response.text)
                self.assertEqual(response.headers.get("www-authenticate"), "Bearer")

    def test_expired_forged_and_unknown_user_tokens(self):
        now = datetime.now(timezone.utc)
        claims = {"sub": self.user["user_id"], "iat": now - timedelta(days=31),
                  "exp": now - timedelta(days=1), "iss": TOKEN_ISSUER}
        tokens = [
            jwt.encode(claims, TEST_SECRET, algorithm="HS256"),
            jwt.encode({**claims, "exp": now + timedelta(days=1)}, "forged-" + TEST_SECRET, algorithm="HS256"),
            issue_access_token("user_does_not_exist"),
            jwt.encode({"sub": self.user["user_id"]}, TEST_SECRET, algorithm="HS256"),
        ]
        for token in tokens:
            response = self.daily(headers={"Authorization": f"Bearer {token}"})
            self.assertEqual(response.status_code, 401, response.text)

    def test_missing_secret_does_not_bypass_auth(self):
        with patch.dict(os.environ, {"DAYLOG_JWT_SECRET": ""}):
            response = self.daily()
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["error"]["code"], "SERVICE_UNAVAILABLE")

    def test_qr_roundtrip_duplicate_and_user_ownership(self):
        payload = {**QR, "user_id": self.other["user_id"]}
        first = self.save(payload)
        self.assertEqual(first.status_code, 201, first.text)
        data = first.json()["data"]
        self.assertEqual(data["drowsiness_count"], 12)  # 로그 개수와 달라도 그대로 저장
        self.assertEqual(data["posture_warning_count"], 13)
        self.assertEqual(data["detection_logs"][0]["time"], "2026-10-20T07:11:35.047000Z")
        second = self.save()
        self.assertEqual(second.status_code, 201)
        self.assertNotEqual(data["session_id"], second.json()["data"]["session_id"])
        day = self.daily().json()["data"]
        self.assertEqual(day["session_count"], 2)
        self.assertEqual(day["total_study_seconds"], 16)
        self.assertEqual(day["sessions"][0]["detection_logs"], data["detection_logs"])
        other_day = self.daily(headers=self.other_headers).json()["data"]
        self.assertEqual(other_day["sessions"], [])
        self.assertEqual(other_day["total_study_seconds"], 0)

    def test_statistics_aggregate_net_study_time_and_isolate_users(self):
        for seconds, day in [(3600, "2026-10-20"), (3600, "2026-10-20"), (5400, "2026-10-21"), (99, "2026-11-01")]:
            self.assertEqual(self.save({**QR, "study_date": day, "total_study_seconds": seconds}).status_code, 201)
        self.save({**QR, "total_study_seconds": 999}, headers=self.other_headers)
        month = self.client.get("/api/v1/me/statistics/monthly?month=2026-10", headers=self.headers).json()["data"]
        self.assertEqual(month["total_study_seconds"], 12600)
        self.assertEqual(month["study_day_count"], 2)
        self.assertEqual(month["days"], [
            {"date": "2026-10-20", "total_study_seconds": 7200, "session_count": 2},
            {"date": "2026-10-21", "total_study_seconds": 5400, "session_count": 1},
        ])
        week = self.client.get(
            "/api/v1/me/statistics/weekly?start_date=2026-10-19&end_date=2026-10-25", headers=self.headers,
        ).json()["data"]
        self.assertEqual(week["total_study_seconds"], 12600)
        self.assertEqual([d["total_study_seconds"] for d in week["days"]], [0, 7200, 5400, 0, 0, 0, 0])
        self.assertEqual(self.daily().json()["data"]["session_count"], 2)
        for endpoint in ["monthly?month=2026-10", "weekly?start_date=2026-10-19&end_date=2026-10-25"]:
            other = self.client.get(f"/api/v1/me/statistics/{endpoint}", headers=self.other_headers).json()["data"]
            self.assertEqual(other["total_study_seconds"], 999)

    def test_utc_microseconds_and_qr_date_are_preserved(self):
        payload = {**QR, "study_date": "2026-10-21", "start_time": "2026-10-21T00:11:30.123456+09:00"}
        self.assertEqual(self.save(payload).status_code, 201)
        self.assertEqual(self.daily().json()["data"]["session_count"], 0)
        session = self.daily("2026-10-21").json()["data"]["sessions"][0]
        self.assertEqual(session["start_time"], "2026-10-20T15:11:30.123456Z")

    def test_empty_statistics_and_leap_month(self):
        month = self.client.get("/api/v1/me/statistics/monthly?month=2028-02", headers=self.headers).json()["data"]
        self.assertEqual(month, {"month": "2028-02", "total_study_seconds": 0, "study_day_count": 0, "days": []})
        self.assertEqual(self.daily().json()["data"], {
            "date": "2026-10-20", "total_study_seconds": 0, "session_count": 0, "sessions": [],
        })

    def test_invalid_qr_fields(self):
        for key, value in [
            ("type", "unknown"), ("version", 2), ("version", True),
            ("total_study_seconds", -1), ("total_study_seconds", "8"),
            ("drowsiness_count", True), ("posture_warning_count", 1.5),
            ("start_time", "2026-10-20T07:11:30"), ("end_time", 12345),
            ("study_date", "2026-10-20T00:00:00"),
            ("detection_logs", [{"time": "2026-10-20T07:11:35Z", "type": "other"}]),
        ]:
            response = self.save({**QR, key: value})
            self.assertEqual(response.status_code, 422, f"{key}={value}: {response.text}")
            self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        for key in QR:
            payload = copy.deepcopy(QR)
            del payload[key]
            self.assertEqual(self.save(payload).status_code, 422, key)
        self.assertEqual(self.daily().json()["data"]["session_count"], 0)

    def test_invalid_account_and_date_queries(self):
        for body in [
            {"email": "not-an-email", "password": "12345678", "name": "학생"},
            {"email": "new@example.com", "password": "short", "name": "학생"},
            {"email": "new@example.com", "password": "12345678", "name": " "},
        ]:
            self.assertEqual(self.client.post("/api/v1/auth/register", json=body).status_code, 422)
        for query in [
            "monthly?month=2026-13", "monthly?month=0000-01", "monthly?month=2026-1",
            "daily?date=2026-02-30", "weekly?start_date=2026-10-25&end_date=2026-10-19",
            "weekly?start_date=2026-10-19&end_date=2026-11-25",
        ]:
            self.assertEqual(self.client.get(f"/api/v1/me/statistics/{query}", headers=self.headers).status_code, 422)

    def test_failed_log_write_rolls_back_session(self):
        with self.transaction() as conn:
            with conn.cursor() as cursor:
                if self.mysql:
                    cursor.execute("CREATE TRIGGER fail_log BEFORE INSERT ON detection_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test failure'")
                else:
                    cursor.execute("CREATE TRIGGER fail_log BEFORE INSERT ON detection_logs BEGIN SELECT RAISE(ABORT, 'test failure'); END")
        try:
            if self.mysql:
                response = self.save()
                self.assertEqual(response.status_code, 503)
            else:
                with self.assertRaises(sqlite3.IntegrityError):
                    self.save()
            self.assertEqual(self.daily().json()["data"]["session_count"], 0)
        finally:
            with self.transaction() as conn:
                with conn.cursor() as cursor:
                    cursor.execute("DROP TRIGGER fail_log")

    def test_database_failure_is_not_reported_as_success(self):
        with patch.object(repository, "create_session", side_effect=pymysql.OperationalError(2003, "private db address")):
            response = self.save()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private db address", response.text)
        self.assertEqual(response.json()["error"]["code"], "SERVICE_UNAVAILABLE")

    def test_schema_bootstrap_matches_manual_sql(self):
        sql = (Path(__file__).parent / "db" / "init.sql").read_text(encoding="utf-8")
        normalize = lambda value: " ".join(value.split()).rstrip(";")
        for ddl in DAYLOG_TABLES:
            self.assertIn(normalize(ddl), normalize(sql))

    def pending(self, creation_id=None, result=None):
        payload = {**QR, "drowsiness_count": 1, "posture_warning_count": 1}
        return self.client.post("/api/v1/study-results", headers=self.headers, json={
            "creation_id": creation_id or str(uuid4()), "result": result or payload,
        })

    def claim(self, result_id, headers=None):
        return self.client.post(f"/api/v1/me/study-results/{result_id}/claim",
                                headers=self.headers if headers is None else headers)

    def test_pending_public_preview_claim_and_immediate_result(self):
        response = self.pending()
        self.assertEqual(response.status_code, 201, response.text)
        reference = response.json()["data"]
        result_id = reference["result_id"]
        self.assertRegex(result_id, r"^[A-Za-z0-9_-]{43}$")
        self.assertNotIn("detection_logs", reference)
        self.assertEqual(self.daily().json()["data"]["session_count"], 0)
        preview = self.client.get(f"/api/v1/study-results/{result_id}")
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.headers["cache-control"], "no-store")
        self.assertEqual(preview.json()["data"]["result"]["total_study_seconds"], 8)
        self.assertEqual(self.claim(result_id, {}).status_code, 401)
        claimed = self.claim(result_id)
        self.assertEqual(claimed.status_code, 200, claimed.text)
        saved = claimed.json()["data"]
        self.assertEqual(len(saved["detection_logs"]), 2)
        again = self.claim(result_id)
        self.assertEqual(again.json()["data"], saved)
        self.assertEqual(self.daily().json()["data"]["session_count"], 1)
        self.assertEqual(self.claim(result_id, self.other_headers).status_code, 409)
        self.assertEqual(self.client.get(f"/api/v1/study-results/{result_id}").status_code, 410)
        session_path = f"/api/v1/me/sessions/{saved['session_id']}"
        self.assertEqual(self.client.get(session_path, headers=self.headers).json()["data"], saved)
        self.assertEqual(self.client.get(session_path, headers=self.other_headers).status_code, 404)
        with self.transaction() as conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT payload_json FROM pending_study_results WHERE result_id=%s", (result_id,))
                self.assertIsNone(cursor.fetchone()["payload_json"])

    def test_pending_creation_retry_is_idempotent(self):
        creation_id = str(uuid4())
        first = self.pending(creation_id).json()["data"]
        self.assertEqual(self.pending(creation_id).json()["data"], first)
        other = {**QR, "total_study_seconds": 7, "drowsiness_count": 1, "posture_warning_count": 1}
        self.assertEqual(self.pending(creation_id, other).status_code, 409)

    def test_pending_expiry_and_cleanup_do_not_delete_saved_sessions(self):
        result_id = self.pending().json()["data"]["result_id"]
        saved = self.claim(result_id).json()["data"]
        with self.transaction() as conn:
            with conn.cursor() as cursor:
                cursor.execute("UPDATE pending_study_results SET expires_at=%s WHERE result_id=%s",
                               (datetime(2000, 1, 1), result_id))
        self.assertEqual(self.client.get(f"/api/v1/study-results/{result_id}").status_code, 410)
        self.assertEqual(self.claim(result_id).status_code, 410)
        self.assertEqual(self.pending().status_code, 201)
        self.assertEqual(self.client.get(f"/api/v1/study-results/{result_id}").status_code, 404)
        self.assertEqual(self.daily().json()["data"]["sessions"][0]["session_id"], saved["session_id"])

    def test_pending_claim_failure_rolls_back_and_can_retry(self):
        result_id = self.pending().json()["data"]["result_id"]
        original = repository._insert_session
        def fail_after_insert(cursor, session_id, user_id, data):
            original(cursor, session_id, user_id, data)
            raise pymysql.OperationalError(2003, "simulated failure")
        with patch.object(repository, "_insert_session", side_effect=fail_after_insert):
            self.assertEqual(self.claim(result_id).status_code, 503)
        self.assertEqual(self.daily().json()["data"]["session_count"], 0)
        self.assertEqual(self.client.get(f"/api/v1/study-results/{result_id}").status_code, 200)
        self.assertEqual(self.claim(result_id).status_code, 200)

    def test_pending_validation_and_database_errors(self):
        self.assertEqual(self.pending(result=QR).status_code, 422)  # counts do not match logs
        payload = {**QR, "drowsiness_count": 1, "posture_warning_count": 1}
        for changed in ({"end_time": "2026-10-20T07:00:00Z"}, {"total_study_seconds": 100},
                        {"start_time": "2026-10-20T07:11:36Z", "total_study_seconds": 0}):
            self.assertEqual(self.pending(result={**payload, **changed}).status_code, 422)
        self.assertEqual(self.claim("bad").status_code, 422)
        self.assertEqual(self.claim("a" * 43).status_code, 404)
        with patch.object(repository, "create_pending_result", side_effect=pymysql.OperationalError(2003, "secret")):
            self.assertEqual(self.pending().status_code, 503)

    def test_pending_kiosk_auth_is_enforced_when_configured(self):
        with patch.dict(os.environ, {"SUPABASE_JWT_SECRET": "configured"}):
            response = self.client.post("/api/v1/study-results", json={
                "creation_id": str(uuid4()), "result": {**QR, "drowsiness_count": 1, "posture_warning_count": 1},
            })
        self.assertEqual(response.status_code, 401)

    def test_pending_concurrent_claims_keep_one_owner(self):
        result_id = self.pending().json()["data"]["result_id"]
        @contextmanager
        def independent_transaction():
            conn = pymysql.connect(**{
                **_get_connection_params(include_db=False), "database": self.database_name,
            })
            try:
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()
        barrier = threading.Barrier(2)
        def claim(headers):
            barrier.wait(timeout=5)
            response = self.claim(result_id, headers)
            return response.status_code
        # MySQL uses separate connections so FOR UPDATE is exercised, not a Python mutex.
        factory = independent_transaction if self.mysql else self.transaction
        with patch.object(repository, "get_db_connection", factory):
            with ThreadPoolExecutor(max_workers=2) as pool:
                outcomes = list(pool.map(claim, [self.headers, self.other_headers]))
        self.assertEqual(sorted(outcomes), [200, 409])
        with self.transaction() as conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT COUNT(*) AS n FROM study_sessions")
                self.assertEqual(cursor.fetchone()["n"], 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
