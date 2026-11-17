# AI 스마트 학습 좌석 / 오늘로그 백엔드

QR 임시 저장·계정 연결·웹 조회의 신규 API와 앱 연결 예시는
[QR 결과 API 문서](../docs/qr-results-api.md)를 참고하세요.

FastAPI + MySQL/MariaDB 백엔드입니다. 오늘로그 앱 API는
[요구사항 문서](https://n.lrl.kr/Wdc3k6)를 기준으로 구현했습니다.
기존 Vision의 `SEAT_TELEMETRY`, Pi 장치 API, WebSocket 계약은 유지합니다.

## 실행

프로젝트 루트에서 PowerShell로 실행합니다.

```powershell
cd backend
.\venv\Scripts\python.exe -m pip install -r requirements.txt
# .env가 없을 때만 예시를 복사합니다. 기존 .env를 덮어쓰지 마세요.
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

생성한 값을 로컬 `.env`의 `DAYLOG_JWT_SECRET`에 설정합니다. 32바이트 이상인
고정 비밀값을 사용하며, 이 값을 변경하면 기존 로그인 토큰은 무효화됩니다.
`.env`는 커밋하지 않습니다. 미설정 또는 길이가 부족한 경우 앱 토큰 인증은
`503 SERVICE_UNAVAILABLE`로 실패합니다. 장치 API 키와는 별개입니다.

같은 `.env`에서 `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`을
설정하고 MySQL/MariaDB를 실행한 뒤 서버를 시작합니다.

```powershell
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

서버 시작 시 기존 테이블을 유지하면서 `users`, `study_sessions`, `detection_logs`를
추가합니다. 초기화 계정에는 DB/테이블 생성 권한이 필요합니다. 수동 초기화는
`db/init.sql`을 사용합니다. 이 파일의 DB 이름은 `smart_control`이므로 다른
`DB_NAME`을 사용하면 SQL의 `CREATE DATABASE`와 `USE`도 맞춰야 합니다.
API 명세와 요청/응답 스키마는 `http://127.0.0.1:8000/docs`에서 확인합니다.

## 앱 API

기본 경로는 `/api/v1`입니다. 성공은 `{"data": ...}`, 오류는
`{"error": {"code": "...", "message": "..."}}` 형태입니다.

| 메서드 | 경로 | 입력 | 성공 |
| --- | --- | --- | --- |
| POST | `/auth/register` | `email`, `password`, `name` | 201, 사용자 ID·이메일·이름 |
| POST | `/auth/login` | `email`, `password` | 200, 액세스 토큰·사용자 정보 |
| POST | `/me/sessions` | QR 결과 JSON 전체 | 201, 저장한 세션·감지 로그 |
| GET | `/me/statistics/monthly?month=2026-10` | `YYYY-MM` | 월 합계·학습일 수·날짜별 합계와 세션 수 |
| GET | `/me/statistics/weekly?start_date=2026-10-19&end_date=2026-10-25` | 시작일과 종료일 | 주 합계·7일의 날짜별 합계 |
| GET | `/me/statistics/daily?date=2026-10-20` | `YYYY-MM-DD` | 일 합계·세션 수·세션별 전체 감지 로그 |

가입 이메일은 소문자로 정규화하며 중복은 `409 CONFLICT`입니다. 이름은
공백을 제거한 1~100자, 가입 비밀번호는 8~128자입니다. 비밀번호는 임의 salt와
PBKDF2-HMAC-SHA256 600,000회 해시로 저장합니다.

로그인 응답은 다음 형태이며 `expires_in`은 30일(2,592,000초)입니다.
로그인 실패·토큰 누락·만료·변조는 `401 UNAUTHORIZED`입니다.

```json
{
  "data": {
    "access_token": "발급된 토큰",
    "token_type": "Bearer",
    "expires_in": 2592000,
    "user": {"user_id": "user_...", "name": "홍길동"}
  }
}
```

`/me/*` 요청에는 `Authorization: Bearer {access_token}` 헤더를 보냅니다.
사용자는 토큰으로 결정하며 QR에 `user_id`가 들어 있어도 사용하지 않습니다.
조회는 항상 로그인한 사용자의 데이터로 제한합니다.

## 기존 JSON QR 호환 계약과 시간

아래는 기존 `POST /me/sessions` 입력 형식입니다. 신규 좌석 화면은 결과를 임시 저장한 뒤
URL QR을 생성하며, 앱은 claim API를 사용합니다. 상세 계약은 상단 QR 결과 문서를 참고하세요.

현재 `frontend/app/page.tsx`가 생성하는 필드명을 그대로 사용합니다.

```json
{
  "type": "smart_seat_study_result",
  "version": 1,
  "study_date": "2026-10-20",
  "start_time": "2026-10-20T07:11:30.000Z",
  "end_time": "2026-10-20T07:11:38.000Z",
  "total_study_seconds": 8,
  "drowsiness_count": 12,
  "posture_warning_count": 13,
  "detection_logs": [
    {"time": "2026-10-20T07:11:35.047Z", "type": "drowsiness"},
    {"time": "2026-10-20T07:11:35.405Z", "type": "posture"}
  ]
}
```

- 위 필드는 모두 필수입니다. 빈 로그는 `[]`로 전달합니다. 숫자는 0 이상의
  정수이며 MySQL signed BIGINT 범위까지 허용합니다. 문자열 숫자와 boolean은 거부합니다.
- 시간은 시간대가 포함된 ISO 8601 문자열입니다. `Z`를 권장하며 오프셋 입력도
  UTC로 정규화합니다. UTC `DATETIME(6)`로 저장하여 마이크로초를 보존하고,
  응답은 UTC `Z` 형식입니다. 앱에서 KST로 표시합니다.
- 날짜별 집계는 QR의 `study_date`를 그대로 사용합니다. UTC 시작 시각으로
  다시 계산하지 않습니다. 앱/QR 생성기는 KST 학습 시작 날짜를 전달해야 합니다.
  현재 좌석 화면은 브라우저 시간대와 관계없이 KST 학습 시작 날짜를 전달합니다.
- 순공 시간·감지 횟수·감지 시각은 신뢰하고 저장합니다. 감지 횟수를 로그 개수로
  다시 계산하거나, 순공 시간을 시작/종료 시각의 차이로 바꾸지 않습니다.
- 기존 JSON 저장 API에 같은 결과를 다시 보내면 별도 세션으로 저장합니다. 신규 URL QR의
  claim API는 중복 저장을 방지합니다. 로그와 세션은 한 트랜잭션으로
  저장하며, 저장 실패는 성공으로 반환하지 않습니다. DB 장애는 `503`입니다.
- 월별 `days`는 세션이 있는 날짜만 오름차순으로 반환하고, `study_day_count`는
  순공 시간 합계가 0보다 큰 날짜 수입니다. 기록이 없으면 합계·학습일 수는 0,
  `days`는 `[]`입니다.
- 주별 조회는 양끝을 포함한 7일이며 공부하지 않은 날짜도 0으로 채웁니다.
  일별 세션은 시작 시각 순, 감지 로그는 발생 시각 순으로 반환합니다.
- 리프레시 토큰, 홈 전용 API, 알람, QR 진위/중복 검증, 앱의 하드웨어 제어 API는
  추가하지 않습니다.

## 검증

`backend`에서 실행합니다. 기본 테스트는 메모리 DB 어댑터로 실제 저장소 쿼리와
API를 함께 실행하며 기존 MySQL 데이터에 접근하지 않습니다.

```powershell
.\venv\Scripts\python.exe -m unittest test_daylog.py -v
.\venv\Scripts\python.exe smoke_test.py
```

실제 MySQL 검증은 다음과 같습니다. `.env`의 서버에 무작위 이름의 별도
`daylog_test_*` DB를 만들고 테스트가 끝나면 그 DB만 삭제합니다.
CREATE/DROP DATABASE 권한이 필요하며 기존 `DB_NAME`의 데이터는 수정하지 않습니다.

```powershell
$env:DAYLOG_TEST_MYSQL='1'
.\venv\Scripts\python.exe -m unittest test_daylog.py -v
Remove-Item Env:DAYLOG_TEST_MYSQL
```

인증·토큰 만료/변조·사용자 간 데이터 격리·QR 중복 저장·통계·UTC 정밀도·로그
실패 시 롤백을 검증합니다. `smoke_test.py`는 기존 IoT 장치 API의 mock 검증이며,
기존 개발 DB에 점검 데이터를 등록합니다. 실제 카메라, GPIO, LED, 진동 모터의
동작 검증은 별도로 수행해야 합니다.

## 좌석 화면과의 실시간 연결

웹 학습 화면은 `/ws`의 `vision_event` 중 `event_type=SEAT_TELEMETRY`,
`extra.seat_id=SEAT_01`을 사용합니다. `extra.is_occupied`,
`drowsiness_detected`, `posture_status`, `posture_reasons`가 판정 기준입니다.
동일한 경고의 주기적 재전송은 로그를 늘리지 않으며 정상 복귀 후 다시 감지될 때
새 이벤트로 기록합니다. 자세 경고는 등받이, 졸음은 방석 진동으로 연결합니다.

학습 시작 화면은 고정된 시간이 아니라 Vision의 실제 보정 완료
(`GOOD`, `CALIBRATING` 사유 없음)를 기다립니다. 이미 보정된 기준 자세는 재사용하며,
화면에서 보정 초기화 명령을 보내지는 않습니다. Vision의 기존 자동 재보정 또는
카메라 창의 `R` 키로 기준 자세를 다시 설정할 수 있습니다.
착석 중인 구간만 합산하고 자리 비움/웹소켓 단절 중에는 중단합니다. 감지가
3초간 수신되지 않으면 마지막 신호의 유효기간까지만 합산하고 대기 상태로 전환합니다.
화면의 순공 시간은 Vision 프로세스의 전체 가동 누계와 별도로 세션마다 초기화합니다.

기존 `POST /api/devices/{id}/control`에서 `value.duration`을 밀리초 단위로
보내면 백엔드가 자동 종료를 예약합니다. 예시는 다음과 같습니다.

```json
{"desired_state": "on", "value": {"duty": 70, "duration": 1200}}
```

`duration`은 0 초과 60,000 이하의 숫자입니다. 이후 동일 슬롯에 새 명령이 오면
기존 종료 예약을 취소합니다. 브라우저가 닫혀도 종료하지만 서버 프로세스가
재시작되면 메모리 타이머는 유지되지 않습니다. 실제 GPIO 반영 시점은 Pi의 폴링
주기에 따라 달라지므로 실제 진동 지속 시간은 실기기에서 확인해야 합니다.

연결 및 자동 종료 회귀 검사는 `backend`에서 실행합니다.

```powershell
.\venv\Scripts\python.exe -m unittest test_device_control.py test_daylog.py -v
```

프론트엔드에서는 `npm run test:study-seat`, `npm run lint`, `npm run build`를 실행합니다.
QR 필드 및 앱의 회원가입·결과 저장·통계 계약은 이 연결 수정에서 변경하지 않습니다.
