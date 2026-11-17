# 학습 좌석 Pi 실행

2026-11-04 팀원이 정상 동작을 확인한 부품 테스트 코드의 배선을 반영했다.
번호는 물리 핀 번호가 아닌 BCM GPIO 번호다.

| 슬롯 | 부품 | GPIO | 제어 |
|---|---|---|---|
| actuator_01 | LED 조명 | 19 | PWM 1000Hz, 기본 밝기 80% |
| actuator_02 | 등받이 진동 모터 | 18 | PWM 1000Hz, 기본 40% |
| actuator_03 | 방석 진동 모터 | 17 | PWM 1000Hz, 기본 40% |
| sensor_01 | 초음파 거리 센서 | Trigger 23 / Echo 24 | 최대 200cm, queue_len=1, partial=True |

LED는 `led_test.py`, `LED_test2.py`, 모터는 `motor_test.py`, `motor_weak.py`,
초음파는 `ultrasonic_test.py`, `ultrasonic_test2.py`를 기준으로 한다.
두 번째 모터는 전달받은 GPIO 17 배선을 반영했으며 실제 동작은 추가 검증이 필요하다.
RGB 조명, 별도 릴레이, 터치 센서는 현재 배선에 포함하지 않는다.
초음파 값은 cm 단위 거리이며 착석 여부로 자동 변환하지 않는다.

## 실행

`requirements.txt` 안내대로 GPIO 패키지와 가상환경을 준비한 후 Pi에서 실행한다.

```bash
cd pi
cp .env.example .env
# .env의 BACKEND_URL을 실제 백엔드 주소로, DEVICE_API_KEY를 백엔드와 같은 값으로 변경
# 실제 GPIO 제어를 확인하려면 DEVICE_MODE=hardware 설정
source venv/bin/activate
pip install -r requirements.txt
python daemon.py --check
python daemon.py
```

백엔드도 `DEVICE_MODE=hardware`로 실행한다. Pi는 부품 목록을 등록하고,
기본 1초마다 목표 상태를 일괄 조회한 뒤 GPIO 반영 결과와 센서값을 보고한다.
기존 `.env`는 pull로 갱신되지 않으므로 `POLL_INTERVAL_SECONDS=1.0`으로 직접 변경한다.
네트워크·DB 응답이나 센서 측정이 오래 걸리면 실제 주기는 더 길어진다.
초음파 측정 간격은 0.5초지만 기본 데몬 주기가 1초여서 실제 보고도 약 1초마다 수행된다.

LED는 `on`과 `{"brightness": 25}` 또는 `{"duty": 25}`로 밝기 25%를 적용한다.
화면은 미전송 밝기 명령 중 최신 값만 남기고 최소 100ms 간격으로 순차 전송한다.
LED는 새 밝기에 0.15초 동안 점진적으로 도달한다. 이 전환 동안 해당 데몬 회차의
다음 처리는 잠시 기다린다. `off`는 전환 없이 즉시 끄며 모터에는 전환을 적용하지 않는다.
명령 확인 주기는 1초이므로 슬라이더 조작 후 반영까지 지연은 남지만 밝기 자체는 점진적으로 바뀐다.
밝기 0은 출력 0이며 `off`도 출력을 0으로 내린다. 기존 ON/OFF 테스트에서 PWM으로
확장한 것이므로 실제 LED 구동 회로의 밝기 조절은 Pi에서 추가 검증해야 한다.
모터는 `on`에 값이 없으면
40%, `{"duty": 40}`이면 40%, `{"duty": 100}`이면 100%로 동작한다.
`off`와 정상 종료(Ctrl+C) 시 출력을 0으로 내리고 GPIO를 해제한다.
테스트 코드의 0.5초/1초 구동 반복은 자동 실행하지 않는다. 데몬에서는 백엔드의
목표 상태가 바뀔 때까지 켜짐을 유지하므로 끄려면 `off` 명령을 보내야 한다.

학습 화면을 열고 학습 시작·자세 보정을 완료하면, 비전의 `SEAT_TELEMETRY`를
백엔드가 WebSocket으로 화면에 중계한다. 화면은 새 경고가 시작될 때 자세 이상
(`BACKREST`)은 `actuator_02`(GPIO 18, 등받이), 졸음(`SEAT_CUSHION`)은
`actuator_03`(GPIO 17, 방석)을 각각 40%로 1.2초간 제어하도록 백엔드에 요청한다.
동시 감지는 두 모터를 모두 제어하며, 같은 경고가 계속되는 동안에는 반복 요청하지 않는다.
종료 타이머는 백엔드가 슬롯별로 처리하며, 학습 종료·취소 시 두 모터 모두 끈다.
화면이 닫혀 있으면 새 경고의 진동 요청은 발생하지 않는다.
등받이와 방석의 실제 배선을 위 매핑에 맞춰 연결해야 한다.
기본 `exclusive=true` 등록으로 배치표에 없는 슬롯은 비활성화된다.

백엔드는 `SEAT_01`의 `SEAT_TELEMETRY`가 연속적으로 빈자리를 보고하면 기본 15초 후
조명을 끈다. `backend/.env`의 `SEAT_LIGHT_OFF_AFTER_SECONDS`로 시간을 변경할 수 있다.
기존 `backend/.env`에 60이 설정되어 있으면 15로 직접 바꾼 뒤 백엔드를 재시작한다.
복귀하면 소등 대기는 취소되며, 화면에서 학습 재개를 누르면 일시정지 직전의 조명
ON/OFF와 밝기를 복원한다. 원래 수동으로 꺼뒀다면 켜지 않는다. 복원 상태는 현재
화면 메모리에 보관하므로 페이지를 새로고침하면 초기화된다.
카메라 이벤트가 3초 넘게 끊기면 빈자리 타이머를 초기화한다. 화면을 닫아도 자동 소등은
동작하지만 백엔드 재시작 시 타이머는 초기화된다. 초음파는 아직 자동 소등 판정에 쓰지 않는다.

실제 실행 로그에 '흉내내기' 또는 `simulated`가 표시되면 GPIO 동작 확인으로
판단하지 않는다. 현재 GPIO 계층은 초기화 실패 시 hardware 설정에서도 모의 부품으로
대체될 수 있으므로 원인을 확인해야 한다.

## 검증

```bash
python -m unittest test_verified_hardware.py -v
python test_slot_daemon.py
python test_team_examples.py
```

새 배치표의 등록→명령 반영→보고와 GPIO 생성 인자를 모의 환경에서 검사한다.
통합 데몬으로 실제 Pi, 백엔드, LED, 모터, 초음파를 함께 실행하는 검증은 별도로 필요하다.
