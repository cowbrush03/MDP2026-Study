# QR 학습 결과 저장·조회·계정 연결

## 전체 흐름

1. 좌석에서 학습 종료 시 프론트엔드가 백엔드에 결과를 임시 저장합니다.
2. 성공하면 `https://학습웹주소/results#결과ID`를 QR로 표시합니다. QR에는 학습 데이터 전체나 로그인 토큰이 없습니다.
3. 일반 카메라로 스캔하면 로그인 없이 웹에서 결과를 봅니다. 웹 조회는 계정에 저장하지 않습니다.
4. 앱에서 스캔하면 결과 ID를 추출하고, 로그인한 사용자의 Bearer 토큰으로 claim API를 호출합니다.
5. claim 응답의 전체 결과를 바로 표시합니다. 월별·주별·일별 통계에도 반영됩니다.

앱 스캔 화면은 이 저장소에 없습니다. 앱 담당자는 아래 API로 구현합니다. 일반 카메라로 스캔했을 때 앱을 자동 실행하는 App Links / Universal Links 설정은 이번 변경에 포함하지 않습니다.

## 보관 및 중복 처리

- 임시 결과는 생성 후 **24시간** 동안 조회·계정 연결이 가능합니다. 시간은 UTC ISO 8601, `study_date`는 시작 시점의 한국 날짜입니다.
- ID는 32바이트 난수를 URL-safe 문자열로 표현한 **43글자 토큰**입니다. QR을 가진 사람은 조회하거나 자기 계정에 저장할 수 있으므로 공개 게시하지 않습니다.
- 최초 claim한 한 계정에만 귀속됩니다. 같은 계정의 반복 claim은 같은 `session_id`와 결과를 반환하며 중복 저장하지 않습니다. 다른 계정은 `409`입니다. 소유자는 검증한 로그인 토큰에서 결정합니다.
- 행 잠금, 세션·감지 로그 삽입, 귀속 표시를 한 트랜잭션으로 처리합니다. 중간 실패 시 모두 롤백됩니다.
- claim 직후 임시 payload를 지우고 공개 조회는 `410`으로 닫습니다. 소유자는 로그인 후 저장된 세션 API로 조회합니다.
- 24시간이 지나면 claim도 `410`입니다. 이미 계정에 저장된 세션은 만료되지 않습니다.
- 만료된 임시 행은 다음 결과 생성 시 정리합니다. 정리 후에는 `404`입니다. 추가 생성이 없으면 만료된 행이 물리적으로 남아 있어도 조회는 차단됩니다.
- 좌석의 저장 재시도는 같은 `creation_id`를 사용합니다. 동일 ID에 다른 내용을 보내면 `409`입니다. 실패 시 새로고침하거나 브라우저를 닫기 전에 재시도를 완료해야 합니다.

## API

성공 응답은 `{"data": ...}`, 실패는 `{"error":{"code":"...","message":"..."}}`입니다.

| 동작 | 요청 | 인증 | 성공 |
|---|---|---|---|
| 좌석 임시 저장 | `POST /api/v1/study-results` | 기존 대시보드 사용자 인증 | 201 |
| 웹·앱 미리보기 | `GET /api/v1/study-results/{result_id}` | 불필요, QR ID 필요 | 200 |
| 내 계정 저장·결과 받기 | `POST /api/v1/me/study-results/{result_id}/claim` | 오늘로그 로그인 Bearer | 200 |
| 저장된 결과 조회 | `GET /api/v1/me/sessions/{session_id}` | 오늘로그 로그인 Bearer | 200 |

조회 응답은 `Cache-Control: no-store`입니다. 공개 미리보기는 회원 이름·이메일을 반환하지 않습니다.

### 좌석 임시 저장

```json
{
  "creation_id": "aaf62174-bb51-42d2-a991-15af25bab485",
  "result": {
    "type": "smart_seat_study_result",
    "version": 1,
    "study_date": "2026-11-10",
    "start_time": "2026-11-10T05:00:00Z",
    "end_time": "2026-11-10T05:10:00Z",
    "total_study_seconds": 540,
    "drowsiness_count": 1,
    "posture_warning_count": 0,
    "detection_logs": [{"time": "2026-11-10T05:05:00Z", "type": "drowsiness"}]
  }
}
```

`creation_id`는 저장 작업마다 한 번 만드는 UUID입니다. 네트워크 오류로 재시도할 때 유지합니다. 감지 횟수는 상세 로그와 일치해야 하며, 로그 시각은 시작·종료 사이여야 합니다. 순수 학습 시간은 전체 경과 시간 이하여야 합니다.

생성 응답 예시:

```json
{
  "data": {
    "result_id": "0123456789abcdefghijklmnopqrstuvwxyzABCDEFG",
    "expires_at": "2026-11-11T05:10:00Z"
  }
}
```

이때 QR 문자열은 `https://학습웹주소/results#0123456789abcdefghijklmnopqrstuvwxyzABCDEFG`입니다. `#` 뒤 fragment는 웹 페이지 요청 URL에 전송되지 않으며, 웹에서 읽어 API로 조회합니다. QR 이미지는 브라우저의 qrcode 라이브러리로 생성합니다.

### 공개 미리보기

`GET /api/v1/study-results/{result_id}`는 생성 응답 필드와 함께 `result`를 반환합니다. `result`는 임시 저장 요청의 학습 결과와 같습니다. 계정 저장은 수행하지 않습니다.

### 앱에서 저장하고 즉시 표시

로그인은 기존 `POST /api/v1/auth/login`을 사용합니다. 이메일·비밀번호는 로그인 때만 보내며 QR 저장 요청에 다시 보내지 않습니다.

```http
POST /api/v1/me/study-results/0123456789abcdefghijklmnopqrstuvwxyzABCDEFG/claim
Authorization: Bearer <로그인 응답의 access_token>
```

본문은 없습니다. 응답 예시:

```json
{
  "data": {
    "session_id": "session_0123456789abcdef0123456789abcdef",
    "study_date": "2026-11-10",
    "start_time": "2026-11-10T05:00:00Z",
    "end_time": "2026-11-10T05:10:00Z",
    "total_study_seconds": 540,
    "drowsiness_count": 1,
    "posture_warning_count": 0,
    "detection_logs": [{"time": "2026-11-10T05:05:00Z", "type": "drowsiness"}]
  }
}
```

앱은 `data`를 결과 모델로 변환해 화면에 표시합니다. **claim 후 기존 `POST /me/sessions`를 호출하지 않습니다.** 이미 저장이 끝났으므로 다시 호출하면 별도의 중복 기록이 만들어집니다. 기존 JSON QR용 `/me/sessions`는 호환성을 위해 유지합니다.

비로그인 상태에서 스캔했다면 결과 ID를 보관하고 로그인 화면으로 이동한 뒤 claim을 이어갑니다. 로그인을 취소하면 저장하지 않습니다. 로그인 중 QR이 만료되면 만료 오류를 안내합니다.

Flutter 연결 예시 (`http` 패키지 사용):

```dart
import 'dart:convert';
import 'package:http/http.dart' as http;

String parseResultId(String raw, Uri trustedWebOrigin) {
  final uri = Uri.tryParse(raw.trim());
  if (uri == null || !['https', 'http'].contains(uri.scheme) ||
      uri.origin != trustedWebOrigin.origin || uri.path != '/results' ||
      uri.userInfo.isNotEmpty || uri.query.isNotEmpty ||
      !RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(uri.fragment)) {
    throw FormatException('스마트 좌석 결과 QR이 아닙니다.');
  }
  return uri.fragment;
}

Future<Map<String, dynamic>> claimStudyResult({
  required Uri apiOrigin,
  required String resultId,
  required String accessToken,
}) async {
  if (!RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(resultId)) {
    throw FormatException('결과 ID를 확인해주세요.');
  }
  // API 주소는 앱 설정에서 가져옵니다. 스캔한 URL로 토큰을 전송하지 않습니다.
  final response = await http.post(
    apiOrigin.resolve('/api/v1/me/study-results/$resultId/claim'),
    headers: {'Authorization': 'Bearer $accessToken'},
  ).timeout(const Duration(seconds: 15));
  final body = jsonDecode(response.body) as Map<String, dynamic>;
  if (response.statusCode != 200) {
    throw Exception(body['error']?['message'] ?? '기록을 저장하지 못했습니다.');
  }
  return body['data'] as Map<String, dynamic>;
}
```

| 실패 | 앱 처리 |
|---|---|
| 401 | 로그인 후 같은 ID로 재시도 |
| 404 | 존재하지 않거나 정리된 결과 안내 |
| 409 | 이미 다른 계정에 저장된 결과 안내 |
| 410 | 만료·사용된 결과 안내. 저장했다면 앱의 기존 기록에서 조회 |
| 422 | 잘못된 QR·요청 안내 |
| 503 / 네트워크 오류 | 같은 ID로 재시도, 별도 세션 생성 금지 |

## 실행 설정과 시연

백엔드 재시작 시 기존 DB에 `pending_study_results` 테이블을 추가합니다. `backend/db/init.sql`에도 같은 정의가 있습니다. MySQL과 `DAYLOG_JWT_SECRET`이 필요합니다.

휴대폰에서는 PC의 `localhost`에 접근할 수 없습니다. PC LAN IP가 `192.168.0.10`인 예:

```dotenv
# frontend/.env.local — 실제 네트워크 주소에 맞게 설정
NEXT_PUBLIC_API_BASE_URL=http://192.168.0.10:8000
NEXT_PUBLIC_WS_URL=ws://192.168.0.10:8000/ws
NEXT_PUBLIC_RESULT_WEB_URL=http://192.168.0.10:3000
```

백엔드 `CORS_ALLOW_ORIGINS`에도 `http://192.168.0.10:3000`을 추가합니다. 백엔드는 `uvicorn main:app --host 0.0.0.0 --port 8000`, 프론트엔드는 `npm run dev -- --hostname 0.0.0.0`으로 실행합니다. 같은 네트워크에서 테스트하고 환경변수 변경 뒤 프론트엔드를 재시작하거나 다시 빌드합니다. 외부 인터넷 접속에는 접근 가능한 웹·API 도메인과 HTTPS 배포가 별도로 필요합니다.

확인 순서: 학습 종료 → 저장 성공 후 QR 표시 → 일반 카메라로 웹 조회 → 앱 로그인 토큰으로 claim → 응답 표시·통계 확인 → 같은 계정 재시도 시 중복 없음 → 다른 계정 claim 409 → 공개 조회 410.

저장 중 네트워크 오류가 나면 QR이 표시되지 않고 재시도 버튼이 나와야 합니다.

검증: 백엔드 `venv/Scripts/python.exe -m unittest test_daylog.py -v`, 프론트엔드 `npm run test:study-seat`, `npm run lint`, `npm run build -- --webpack`. 실제 MySQL 검증은 `DAYLOG_TEST_MYSQL=1`로 동일 테스트를 실행합니다 (격리된 임시 DB 생성·정리).
