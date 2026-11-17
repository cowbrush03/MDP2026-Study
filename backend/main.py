import asyncio
import logging
import os
import re
import sys

# ==============================================================================
# sys.path 자동 경로 주입 (어느 디렉토리에서 실행하든 절대/상대 경로 임포트 오류 방지)
# ==============================================================================
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(CURRENT_DIR)
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)
if PARENT_DIR not in sys.path:
    sys.path.insert(0, PARENT_DIR)

from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

import pymysql
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from db.database import get_db_status, init_db
from routers.devices import router as devices_router
from routers.logs import router as logs_router
from routers.slots import router as slots_router
from routers.vision import router as vision_router
from routers.daylog import router as daylog_router
from routers.study_result import router as study_result_router
from services.rule_engine import rule_engine
from services.device_control import shutdown_device_controls
from services.seat_lighting import seat_lighting
from websocket_manager import ws_manager


logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
logger = logging.getLogger("backend.main")

# CORS 허용 출처 — 코드에 하드코딩하지 않고 .env로 관리한다 (deploy-rules.md).
# 쉼표로 구분해서 여러 개를 넣을 수 있다.
DEFAULT_ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def get_allowed_origins() -> List[str]:
    """.env의 CORS_ALLOW_ORIGINS를 파싱해 허용 출처 목록을 반환합니다."""
    raw = os.getenv("CORS_ALLOW_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def get_allowed_origin_regex() -> Optional[str]:
    """CORS_ALLOW_ORIGIN_REGEX가 있으면 출처 전체와 일치하는지 정규식으로도 허용합니다.

    공유기가 다시 연결될 때마다 서버 IP가 바뀌는 시연 환경에서 사설 대역을 한 번에 허용할 때 씁니다.
    """
    pattern = os.getenv("CORS_ALLOW_ORIGIN_REGEX", "").strip()
    if not pattern:
        return None
    try:
        re.compile(pattern)
    except re.error as exc:
        raise RuntimeError(f"CORS_ALLOW_ORIGIN_REGEX가 올바른 정규식이 아닙니다: {exc}") from exc
    return pattern


@asynccontextmanager
async def lifespan(app: FastAPI):
    """서버 시작 시 DB 연결 및 테이블/시드 데이터 존재를 보장합니다."""
    try:
        init_db()
        logger.info("Database initialized successfully at server startup.")
    except Exception as exc:
        logger.warning(
            "DB 초기화에 실패했습니다. 실시간 감지와 장치 제어는 계속 동작하지만 "
            f"기록(제어 이력/센서 이력/비전 이벤트)은 저장되지 않습니다: {exc}"
        )
        logger.warning(
            "해결 방법: XAMPP 등에서 MySQL/MariaDB를 켠 뒤 서버를 재시작하세요. "
            "현재 DB 상태는 GET /health 로 확인할 수 있습니다."
        )

    # 학습 좌석 자동화 규칙의 스케줄 트리거 점검 루프
    rule_task = asyncio.create_task(
        rule_engine.run_scheduler(float(os.getenv("RULE_TICK_SECONDS", "20")))
    )

    lighting_task = asyncio.create_task(seat_lighting.run())
    try:
        yield
    finally:
        rule_task.cancel()
        lighting_task.cancel()
        await asyncio.gather(rule_task, lighting_task, return_exceptions=True)
        await shutdown_device_controls()


app = FastAPI(
    title="AI 스마트 학습 좌석 API",
    version="2.0.0",
    description=(
        "착석·졸음·자세 이벤트를 저장하고 학습 좌석의 조명과 진동 장치를 중계합니다. "
        "센서·액추에이터 상태와 자동화 규칙도 함께 관리합니다. "
        "오늘로그 앱에 이메일 인증, QR 학습 결과 저장, 월별·주별·일별 통계를 제공합니다."
    ),
    lifespan=lifespan,
)

# CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_origin_regex=get_allowed_origin_regex(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==============================================================================
# 공통 에러 응답 형식 (api-rules.md: 실패는 항상 {"error": {"code", "message"}})
# ==============================================================================

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    """HTTPException을 api-rules.md의 에러 껍데기로 변환합니다."""
    detail = exc.detail
    if isinstance(detail, dict) and "error" in detail:
        payload = detail
    else:
        payload = {
            "error": {
                "code": _default_error_code(exc.status_code),
                "message": detail if isinstance(detail, str) else str(detail),
            }
        }
    return JSONResponse(status_code=exc.status_code, content=payload, headers=exc.headers)


@app.exception_handler(pymysql.Error)
async def database_exception_handler(request: Request, exc: pymysql.Error):
    logger.error("Database request failed: %s", type(exc).__name__)
    return JSONResponse(
        status_code=503,
        content={"error": {"code": "SERVICE_UNAVAILABLE", "message": "데이터베이스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요."}},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """입력값 검증 실패(422)도 동일한 에러 껍데기로 반환합니다."""
    first = exc.errors()[0] if exc.errors() else {}
    location = ".".join(str(part) for part in first.get("loc", []) if part != "body")
    message = first.get("msg", "입력값이 올바르지 않습니다.")
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": f"{location}: {message}" if location else message,
            }
        },
    )


def _default_error_code(status_code: int) -> str:
    return {
        400: "BAD_REQUEST",
        401: "UNAUTHORIZED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        409: "CONFLICT",
        410: "GONE",
        422: "VALIDATION_ERROR",
        503: "SERVICE_UNAVAILABLE",
    }.get(status_code, "INTERNAL_ERROR")


# 라우터 등록
app.include_router(devices_router)
app.include_router(vision_router)
app.include_router(logs_router)
app.include_router(slots_router)   # 학습 좌석 슬롯·배치 통신·규칙
app.include_router(daylog_router)  # 오늘로그 사용자 인증·QR 저장·통계
app.include_router(study_result_router)


@app.get("/health")
async def health_check() -> Dict[str, Any]:
    """백엔드 서버 헬스체크 엔드포인트 (DB 연결 상태 포함)"""
    db_status = get_db_status()
    return {
        "status": "ok",
        "message": "Backend server is running healthy.",
        "database": db_status,
        "device_mode": os.getenv("DEVICE_MODE", "mock"),
    }


@app.get("/")
async def root() -> Dict[str, Any]:
    """루트 안내 엔드포인트"""
    return {
        "message": "AI Smart Study Seat backend is active.",
        "docs_url": "/docs",
        "health_url": "/health",
    }


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """실시간 디바이스 상태 스트리밍용 WebSocket 엔드포인트"""
    await ws_manager.connect(websocket)
    try:
        while True:
            # 대시보드는 주로 수신만 하지만, 연결 유지를 위해 수신 대기한다.
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception as exc:
        logger.warning(f"WebSocket connection closed with error: {exc}")
        ws_manager.disconnect(websocket)
