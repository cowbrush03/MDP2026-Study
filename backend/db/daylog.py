"""오늘로그의 MySQL 저장소. 저장 실패를 성공이나 빈 통계로 감추지 않는다."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import secrets
import pymysql
from fastapi import HTTPException
from uuid import uuid4

from db.database import get_db_connection
from schemas.daylog import SessionCreate


def create_user(email: str, password_hash: str, name: str) -> dict:
    user_id = f"user_{uuid4().hex}"
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                "INSERT INTO users (id, email, password_hash, name) VALUES (%s, %s, %s, %s)",
                (user_id, email, password_hash, name),
            )
    return {"user_id": user_id, "email": email, "name": name}


def get_user_by_email(email: str) -> dict | None:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE email = %s", (email,))
            return cursor.fetchone()


def get_user_by_id(user_id: str) -> dict | None:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute("SELECT id, email, name FROM users WHERE id = %s", (user_id,))
            return cursor.fetchone()


def _mysql_time(value: datetime) -> datetime:
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _utc_time(value: datetime) -> datetime:
    # MySQL DATETIME(6)는 시간대를 저장하지 않는다. 이 테이블은 UTC 전용이다.
    return value.replace(tzinfo=timezone.utc)


def _insert_session(cursor, session_id: str, user_id: str, data: SessionCreate) -> None:
    cursor.execute(
        "INSERT INTO study_sessions "
        "(id, user_id, study_date, start_time, end_time, total_study_seconds, "
        "drowsiness_count, posture_warning_count) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        (session_id, user_id, data.study_date, _mysql_time(data.start_time),
         _mysql_time(data.end_time), data.total_study_seconds,
         data.drowsiness_count, data.posture_warning_count),
    )
    if data.detection_logs:
        cursor.executemany(
            "INSERT INTO detection_logs (session_id, time, type) VALUES (%s, %s, %s)",
            [(session_id, _mysql_time(log.time), log.type) for log in data.detection_logs],
        )


def create_session(user_id: str, data: SessionCreate) -> dict:
    session_id = f"session_{uuid4().hex}"
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            _insert_session(cursor, session_id, user_id, data)
    # 세션과 로그가 모두 커밋된 뒤에만 성공 응답을 반환한다.
    return {"session_id": session_id, **data.model_dump(exclude={"type", "version"})}


def get_day_totals(user_id: str, start_date, end_date) -> list[dict]:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT study_date AS date, SUM(total_study_seconds) AS total_study_seconds, "
                "COUNT(*) AS session_count FROM study_sessions "
                "WHERE user_id = %s AND study_date >= %s AND study_date <= %s "
                "GROUP BY study_date ORDER BY study_date",
                (user_id, start_date, end_date),
            )
            return [
                {**row, "total_study_seconds": int(row["total_study_seconds"]),
                 "session_count": int(row["session_count"])}
                for row in cursor.fetchall()
            ]


def get_daily_sessions(user_id: str, study_date) -> list[dict]:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT id AS session_id, study_date, start_time, end_time, "
                "total_study_seconds, drowsiness_count, posture_warning_count "
                "FROM study_sessions WHERE user_id = %s AND study_date = %s "
                "ORDER BY start_time, id",
                (user_id, study_date),
            )
            sessions = list(cursor.fetchall())
            if not sessions:
                return []
            by_id = {session["session_id"]: session for session in sessions}
            for session in sessions:
                session["start_time"] = _utc_time(session["start_time"])
                session["end_time"] = _utc_time(session["end_time"])
                session["detection_logs"] = []
            cursor.execute(
                "SELECT l.session_id, l.time, l.type FROM detection_logs l "
                "JOIN study_sessions s ON s.id = l.session_id "
                "WHERE s.user_id = %s AND s.study_date = %s ORDER BY l.time, l.id",
                (user_id, study_date),
            )
            for log in cursor.fetchall():
                by_id[log["session_id"]]["detection_logs"].append(
                    {"time": _utc_time(log["time"]), "type": log["type"]},
                )
            return sessions


def _read_session(cursor, user_id: str, session_id: str) -> dict:
    cursor.execute(
        "SELECT id AS session_id, study_date, start_time, end_time, total_study_seconds, "
        "drowsiness_count, posture_warning_count FROM study_sessions WHERE id=%s AND user_id=%s",
        (session_id, user_id),
    )
    row = cursor.fetchone()
    if not row:
        raise HTTPException(404, "학습 기록을 찾을 수 없습니다.")
    row["start_time"] = _utc_time(row["start_time"])
    row["end_time"] = _utc_time(row["end_time"])
    cursor.execute("SELECT time, type FROM detection_logs WHERE session_id=%s ORDER BY time, id", (session_id,))
    row["detection_logs"] = [{**log, "time": _utc_time(log["time"])} for log in cursor.fetchall()]
    return row


def get_session(user_id: str, session_id: str) -> dict:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            return _read_session(cursor, user_id, session_id)


def _reference(row: dict) -> dict:
    return {"result_id": row["result_id"], "expires_at": _utc_time(row["expires_at"])}


def create_pending_result(creation_id: str, data: SessionCreate) -> dict:
    payload = json.dumps(data.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
    payload_hash = hashlib.sha256(payload.encode()).hexdigest()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    # Retries share creation_id, including a lost HTTP response after a successful commit.
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM pending_study_results WHERE creation_id=%s", (creation_id,))
            existing = cursor.fetchone()
            if existing:
                return _existing_reference(existing, payload_hash, now)
    row = {"result_id": secrets.token_urlsafe(32), "expires_at": now + timedelta(hours=24)}
    try:
        with get_db_connection() as conn:
            with conn.cursor() as cursor:
                # Lazy cleanup: expired temporary payloads are removed on the next creation.
                cursor.execute("DELETE FROM pending_study_results WHERE expires_at < %s", (now,))
                cursor.execute(
                    "INSERT INTO pending_study_results "
                    "(result_id, creation_id, payload_json, payload_hash, expires_at) VALUES (%s,%s,%s,%s,%s)",
                    (row["result_id"], creation_id, payload, payload_hash, row["expires_at"]),
                )
    except pymysql.IntegrityError as exc:
        if exc.args[0] != 1062:
            raise
        with get_db_connection() as conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT * FROM pending_study_results WHERE creation_id=%s", (creation_id,))
                existing = cursor.fetchone()
                if not existing:
                    raise
                return _existing_reference(existing, payload_hash, now)
    return _reference(row)


def _existing_reference(row: dict, payload_hash: str, now: datetime) -> dict:
    if row["payload_hash"] != payload_hash:
        raise HTTPException(409, "같은 요청 ID에 다른 학습 결과를 저장할 수 없습니다.")
    _check_expiry(row, now)
    return _reference(row)


def _check_expiry(row: dict | None, now: datetime) -> None:
    if not row:
        raise HTTPException(404, "학습 결과를 찾을 수 없습니다.")
    if row["expires_at"] <= now:
        raise HTTPException(410, "QR 결과의 조회 기간이 만료되었습니다.")


def get_pending_result(result_id: str) -> dict:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM pending_study_results WHERE result_id=%s", (result_id,))
            row = cursor.fetchone()
    _check_expiry(row, datetime.now(timezone.utc).replace(tzinfo=None))
    if row["claimed_at"] is not None:
        raise HTTPException(410, "이미 계정에 저장된 결과입니다. 앱에서 확인해 주세요.")
    payload = row["payload_json"]
    return {**_reference(row), "result": json.loads(payload) if isinstance(payload, str) else payload}


def claim_pending_result(result_id: str, user_id: str) -> dict:
    with get_db_connection() as conn:
        with conn.cursor() as cursor:
            # A row lock makes account ownership + session/log insertion one transaction.
            cursor.execute("SELECT * FROM pending_study_results WHERE result_id=%s FOR UPDATE", (result_id,))
            row = cursor.fetchone()
            now = datetime.now(timezone.utc).replace(tzinfo=None)
            _check_expiry(row, now)
            if row["claimed_at"] is not None:
                if row["claimed_user_id"] != user_id:
                    raise HTTPException(409, "이미 다른 계정에 저장된 결과입니다.")
                return _read_session(cursor, user_id, row["session_id"])
            payload = row["payload_json"]
            data = SessionCreate.model_validate(json.loads(payload) if isinstance(payload, str) else payload)
            session_id = f"session_{uuid4().hex}"
            _insert_session(cursor, session_id, user_id, data)
            cursor.execute(
                "UPDATE pending_study_results SET claimed_at=%s, claimed_user_id=%s, "
                "session_id=%s, payload_json=NULL WHERE result_id=%s",
                (now, user_id, session_id, result_id),
            )
    return {"session_id": session_id, **data.model_dump(exclude={"type", "version"})}
