"""장치 API 키와 독립적인 오늘로그 사용자 인증."""
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from db import daylog as repository

ACCESS_TOKEN_SECONDS = 30 * 24 * 60 * 60
PASSWORD_ITERATIONS = 600_000
TOKEN_ISSUER = "daylog"
bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("ascii"), PASSWORD_ITERATIONS,
    ).hex()
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt}${digest}"


def verify_password(password: str, password_hash: str) -> bool:
    try:
        algorithm, iterations, salt, expected = password_hash.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("ascii"), int(iterations),
        ).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def token_secret() -> str:
    # 설정 누락 시 앱 인증을 우회하거나 임의의 기본 키를 사용하지 않는다.
    secret = os.getenv("DAYLOG_JWT_SECRET", "")
    if len(secret.encode("utf-8")) < 32:
        raise HTTPException(503, "DAYLOG_JWT_SECRET을 32바이트 이상으로 설정해 주세요.")
    return secret


def issue_access_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": user_id, "iat": now, "exp": now + timedelta(seconds=ACCESS_TOKEN_SECONDS),
         "iss": TOKEN_ISSUER},
        token_secret(), algorithm="HS256",
    )


def require_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    unauthorized = HTTPException(
        401, "로그인이 필요합니다.", headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized
    secret = token_secret()
    try:
        payload = jwt.decode(
            credentials.credentials, secret, algorithms=["HS256"], issuer=TOKEN_ISSUER,
            options={"require": ["sub", "iat", "exp", "iss"]},
        )
        user_id = payload["sub"]
        if not isinstance(user_id, str) or not user_id:
            raise unauthorized
    except jwt.InvalidTokenError:
        raise unauthorized from None
    user = repository.get_user_by_id(user_id)
    if user is None:
        raise unauthorized
    return user
