"""실기기 테스트에서 확인한 학습 좌석 배치표 (BCM GPIO 번호).

LED_test2.py / led_test.py: GPIO 19 (밝기 조절을 위해 PWM으로 확장)
motor_test.py / motor_weak.py: GPIO 18, PWM 1000Hz, 기본 세기 40%
추가 진동 모터: GPIO 17, PWM 1000Hz, 기본 세기 85% (졸음 깨우기용으로 더 세게)
진동 세기는 각 모터의 default_duty로 정합니다 (화면은 진동 길이만 보냅니다).
ultrasonic_test2.py: Trigger 23 / Echo 24, 최대 2m

등받이 모터는 GPIO 18, 방석 모터는 GPIO 17로 연결합니다.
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
        "label": "등받이 진동 모터 (GPIO 18)",
        "kind": "vibrator",
        "driver": "pwm_out",
        "pin": 18,
        "frequency": 1000,
        "default_duty": 40,
        "control_type": "pwm",
    },
    "actuator_03": {
        "label": "방석 진동 모터 (GPIO 17)",
        "kind": "vibrator",
        "driver": "pwm_out",
        "pin": 17,
        "frequency": 1000,
        "default_duty": 85,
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
