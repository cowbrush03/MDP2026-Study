# AI 스마트 학습 좌석 Vision

이 폴더에는 우리 팀의 단일 좌석 검출 코드만 있습니다.

- `study_seats.py`: Face Landmarker와 사람 탐지를 결합해 텔레메트리를 생성합니다.
- `_person_detector.py`: 착석 확인용 YOLO 사람 전용 검출기입니다.
- `_smart_seat_state.py`: 졸음과 자세의 시간 조건 및 기준 자세를 관리합니다.
- `base.py`: 검출 결과 데이터 구조입니다.

## 자세 판정

첫 정상 얼굴을 기준으로 다음 변화를 감지합니다.

- `HEAD_DROPPED`: 얼굴 중심이 매우 크게 아래로 내려감
- `LEANED_FORWARD`: 얼굴 크기가 커져 상체가 카메라 쪽으로 접근함
- `LEANED_SIDEWAYS`: 얼굴 중심이 좌우로 크게 이동함
- `HEAD_TILTED`: 눈 선이 좌우로 기울어짐

하나 이상의 상태가 설정된 유지시간보다 오래 지속되면 PRD 호환 상태인
`TURTLE_NECK`으로 전송하고, 실제 원인은 `posture_reasons`에 함께 보냅니다.

책을 읽기 위한 일반적인 아래 보기 동작은 단독 경고로 처리하지 않습니다. 하강량이
매우 크거나 전방 쏠림·좌우 이동·기울어짐이 함께 있을 때만 경고합니다. 기준 자세가
잡힌 뒤 얼굴이 사라지고 사람은 계속 감지되면 `FACE_NOT_VISIBLE`로 처리합니다.

빈자리가 기본 3초 이어지면 다음 방문자를 위해 기준이 자동 초기화됩니다. 사람이 바로
교대하거나 수동 재보정이 필요하면 실행 화면에서 `R` 키를 누릅니다.

`.env`의 `SMART_SEAT_SENSITIVITY`는 전체 판정을 한 번에 조절합니다.

- `relaxed`: 시연 중 오경고를 줄이는 느슨한 판정
- `normal`: 기본값
- `sensitive`: 작은 변화도 빠르게 경고

## 실행

```powershell
python main.py
```

영상 창에서 `Q`를 누르면 종료합니다. 임계값은 `.env.example`을 참고해 보정합니다.
