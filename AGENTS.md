# AI 스마트 학습 좌석 프로젝트 지침

## 프로젝트 목표

정면 카메라와 라즈베리파이 기반 하드웨어를 이용해 착석 시간, 졸음, 자세 불균형을 감지하고 즉각적인 조명 및 진동 피드백을 제공한다. 세션 종료 후에는 백엔드에 저장된 데이터를 모바일 학습 리포트로 제공한다.

## 현재 담당 범위

- `vision/`: 우리 팀이 구현하고 유지하는 카메라 분석 코드
- `backend/`: 플랫폼 키트의 FastAPI 코드를 우리 팀 요구사항에 맞게 수정해 사용
- `pi/`: 라즈베리파이 GPIO, LED, 방석 및 등받이 진동 모터 제어
- `frontend/`: 팀원이 새로 구현할 화면
- `docs/`: 프로젝트 규격과 팀 문서

이 저장소는 범용 플랫폼 키트에서 출발했다. 다른 팀 예제나 과거 스마트 기상 시스템의 코드와 설명을 우리 팀 요구사항으로 오인하지 않는다. 새 변경은 AI 스마트 학습 좌석 요구사항만 기준으로 한다.

## 핵심 vision 계약

vision 클라이언트는 `SEAT_TELEMETRY` 이벤트를 백엔드로 전송한다.

```json
{
  "event_type": "SEAT_TELEMETRY",
  "label": "SEAT_01",
  "detected": true,
  "extra": {
    "seat_id": "SEAT_01",
    "is_occupied": true,
    "drowsiness_detected": false,
    "posture_status": "GOOD",
    "posture_reasons": [],
    "study_time_seconds": 120,
    "feedback_targets": []
  }
}
```

`posture_status`는 백엔드 호환을 위해 `GOOD`, `TURTLE_NECK`, `UNKNOWN`을 사용한다. 세부 원인은 `posture_reasons`에 담는다. 졸음과 자세는 독립 상태로 취급한다.

## 개발 원칙

- 요청 범위를 벗어난 디렉터리와 다른 팀 예제를 임의로 수정하지 않는다.
- 공통 API 계약이 바뀌면 vision, backend, pi, frontend 소비 위치를 함께 확인한다.
- 실제 비밀번호, API 키, DB 접속 정보가 있는 `.env`는 절대 커밋하지 않는다.
- `.env.example`에는 비밀값이 아닌 변수명과 안전한 예시만 둔다.
- 가상환경, `node_modules`, 빌드 결과, 촬영 영상과 로그는 커밋하지 않는다.
- 모델 파일은 실행에 필수인 `vision/yolov8n.onnx`와 `vision/face_landmarker.task`만 저장한다.
- 기존 기능을 삭제하거나 API 형식을 바꾸기 전에 사용 위치를 검색한다.
- 변경 후 관련 테스트를 실행하고 실제 하드웨어가 필요한 검증은 미검증 사실을 명시한다.
- 프론트엔드와 백엔드가 아직 완성되지 않았다는 이유로 임시 API 형식을 새로 만들지 않는다.

## 작업 및 브랜치 규칙

- `main`: 전체 시연이 가능한 안정 버전
- `integration`: 팀 변경사항을 모아 통합 검증하는 브랜치
- `feature/<작업명>`: 새로운 기능
- `fix/<문제명>`: 버그 수정
- `docs/<문서명>`: 문서 전용 변경

모든 기능 브랜치는 `integration`을 기준으로 만들고 Pull Request로 병합한다. 통합 테스트가 끝난 변경만 `integration`에서 `main`으로 병합한다. 사람 이름이나 도구 이름을 장기 브랜치 이름으로 사용하지 않는다.

## 검증 명령

vision 단위 테스트:

```powershell
cd vision
.\venv\Scripts\python.exe -m unittest test_smart_seat.py -v
```

프론트엔드 검사:

```powershell
cd frontend
npm run lint
npm run build
```

백엔드와 Pi는 각 디렉터리의 requirements 및 환경설정을 확인하고 실행한다. 실제 카메라, GPIO, LED, 진동 모터 검증 여부는 Pull Request에 기록한다.
