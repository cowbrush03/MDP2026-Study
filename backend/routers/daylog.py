"""Flutter 오늘로그 앱의 최소 REST API."""
import calendar
from datetime import date, timedelta

import pymysql
from fastapi import APIRouter, Depends, HTTPException, Query

from db import daylog as repository
from schemas.daylog import (
    DailyStatistics, DataResponse, LoginRequest, LoginResponse, MonthlyStatistics,
    RegisteredUser, RegisterRequest, SessionCreate, SessionResponse, WeeklyStatistics,
)
from services.daylog_auth import (
    hash_password, issue_access_token, require_user, token_secret, verify_password,
)

router = APIRouter(prefix="/api/v1", tags=["daylog"])
# 미등록 이메일도 같은 비밀번호 계산 비용을 사용한다.
_DUMMY_PASSWORD_HASH = hash_password("unregistered-user")


@router.post("/auth/register", status_code=201, response_model=DataResponse[RegisteredUser])
def register(data: RegisterRequest):
    try:
        user = repository.create_user(
            str(data.email), hash_password(data.password.get_secret_value()), data.name,
        )
    except pymysql.IntegrityError as exc:
        if exc.args[0] == 1062:
            raise HTTPException(409, "이미 사용 중인 이메일입니다.") from None
        raise
    return {"data": user}


@router.post("/auth/login", response_model=DataResponse[LoginResponse])
def login(data: LoginRequest):
    token_secret()
    user = repository.get_user_by_email(str(data.email))
    valid = verify_password(
        data.password.get_secret_value(), user["password_hash"] if user else _DUMMY_PASSWORD_HASH,
    )
    if not user or not valid:
        raise HTTPException(401, "이메일 또는 비밀번호가 올바르지 않습니다.")
    return {"data": {
        "access_token": issue_access_token(user["id"]),
        "user": {"user_id": user["id"], "name": user["name"]},
    }}


@router.post("/me/sessions", status_code=201, response_model=DataResponse[SessionResponse])
def create_session(data: SessionCreate, user: dict = Depends(require_user)):
    return {"data": repository.create_session(user["id"], data)}


@router.get("/me/statistics/monthly", response_model=DataResponse[MonthlyStatistics])
def monthly(
    month: str = Query(pattern=r"^[0-9]{4}-[0-9]{2}$"),
    user: dict = Depends(require_user),
):
    try:
        start = date.fromisoformat(f"{month}-01")
    except ValueError:
        raise HTTPException(422, "month는 유효한 YYYY-MM 형식이어야 합니다.") from None
    end = start.replace(day=calendar.monthrange(start.year, start.month)[1])
    days = repository.get_day_totals(user["id"], start, end)
    return {"data": {
        "month": month, "total_study_seconds": sum(d["total_study_seconds"] for d in days),
        "study_day_count": sum(d["total_study_seconds"] > 0 for d in days), "days": days,
    }}


@router.get("/me/statistics/weekly", response_model=DataResponse[WeeklyStatistics])
def weekly(start_date: date, end_date: date, user: dict = Depends(require_user)):
    if (end_date - start_date).days != 6:
        raise HTTPException(422, "주별 조회는 시작일과 종료일을 포함해 7일이어야 합니다.")
    totals = {row["date"]: row["total_study_seconds"] for row in
              repository.get_day_totals(user["id"], start_date, end_date)}
    days = [
        {"date": start_date + timedelta(days=i),
         "total_study_seconds": totals.get(start_date + timedelta(days=i), 0)}
        for i in range(7)
    ]
    return {"data": {
        "start_date": start_date, "end_date": end_date,
        "total_study_seconds": sum(d["total_study_seconds"] for d in days), "days": days,
    }}


@router.get("/me/statistics/daily", response_model=DataResponse[DailyStatistics])
def daily(date: date, user: dict = Depends(require_user)):
    sessions = repository.get_daily_sessions(user["id"], date)
    return {"data": {
        "date": date, "total_study_seconds": sum(s["total_study_seconds"] for s in sessions),
        "session_count": len(sessions), "sessions": sessions,
    }}
