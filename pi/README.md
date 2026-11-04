# 학습 좌석 Pi 실행

2026-11-04 팀원이 정상 동작을 확인한 부품 테스트 코드의 배선을 반영했다.
번호는 물리 핀 번호가 아닌 BCM GPIO 번호다.

| 슬롯 | 부품 | GPIO | 제어 |
|---|---|---|---|
| actuator_01 | LED 조명 | 19 | active-high ON/OFF |
| actuator_02 | 진동 모터 1개 (설치 위치 미정) | 18 | PWM 1000Hz, 기본 40% |
| sensor_01 | 초음파 거리 센서 | Trigger 23 / Echo 24 | 최대 200cm, queue_len=1, partial=True |

LED는 `led_test.py`, `LED_test2.py`, 모터는 `motor_test.py`, `motor_weak.py`,
초음파는 `ultrasonic_test.py`, `ultrasonic_test2.py`를 기준으로 한다.
RGB 조명, 별도 릴레이, 터치 센서, 두 번째 모터는 현재 배선에 포함하지 않는다.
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
초음파 측정 간격은 0.5초로 설정했지만 데몬 주기가 기본 1초이므로 실제 보고는
약 1초마다 수행된다. 테스트처럼 0.5초마다 읽고 보고하려면 Pi `.env`에서
`POLL_INTERVAL_SECONDS=0.5`로 설정한다.

LED는 `on`/`off`만 지원하며 밝기 조절은 하지 않는다. 모터는 `on`에 값이 없으면
40%, `{"duty": 40}`이면 40%, `{"duty": 100}`이면 100%로 동작한다.
`off`와 정상 종료(Ctrl+C) 시 출력을 0으로 내리고 GPIO를 해제한다.
테스트 코드의 0.5초/1초 구동 반복은 자동 실행하지 않는다. 데몬에서는 백엔드의
목표 상태가 바뀔 때까지 켜짐을 유지하므로 끄려면 `off` 명령을 보내야 한다.

현재 프론트엔드는 등받이를 `actuator_02`, 방석을 `actuator_03`으로 제어한다.
이 배치에서는 `actuator_02`의 모터만 동작한다. 위치가 결정되면 배치표에서
등받이는 `actuator_02`, 방석은 `actuator_03`에 맞춘다. 현재 화면의 밝기 조절 값은
LED에 적용되지 않는다. 기본 `exclusive=true` 등록으로 배치표에 없는 슬롯은 비활성화된다.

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
