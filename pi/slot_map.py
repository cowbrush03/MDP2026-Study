"""실기기 테스트에서 확인한 학습 좌석 배치표 (BCM GPIO 번호).

LED_test2.py / led_test.py: GPIO 19 (밝기 조절을 위해 PWM으로 확장)
motor_test.py / motor_weak.py: GPIO 18, PWM 1000Hz, 기본 세기 40%
ultrasonic_test2.py: Trigger 23 / Echo 24, 최대 2m

두 번째 진동 모터는 배선 확인 후 별도 슬롯으로 추가합니다.
정면 USB 웹캠은 vision/ 클라이언트가 담당합니다.
"""

SLOTS = {
    "actuator_01": {
        "label": "학습 조명",
        "kind": "led",
        "driver": "pwm_out",
        "pin": 19,
        "frequency": 1000,
        "default_duty": 80,
        "transition_seconds": 0.15,
        "control_type": "pwm",
    },
    "actuator_02": {
        "label": "진동 모터 (설치 위치 미정)",
        "kind": "vibrator",
        "driver": "pwm_out",
        "pin": 18,
        "frequency": 1000,
        "default_duty": 40,
        "control_type": "pwm",
    },
    "sensor_01": {
        "label": "좌석 거리 센서",
        "kind": "distance",
        "unit": "cm",
        "driver": "distance_in",
        "trigger_pin": 23,
        "echo_pin": 24,
        "max_distance_cm": 200,
        "queue_len": 1,
        "partial": True,
        "interval": 0.5,
        "deadband": 0,
    },
}
