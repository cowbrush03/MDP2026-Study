"""확인된 배선의 GPIO 생성 인자 및 등록→제어→보고 회귀 테스트.

실행: python -m unittest test_verified_hardware.py -v (GPIO/서버 불필요)
"""
import os
import unittest
from unittest.mock import MagicMock, patch

os.environ["DEVICE_MODE"] = "mock"

from daemon import SlotDaemon
from drivers import create_driver
from slot_config import validate_slots
from slot_map import SLOTS
from test_slot_daemon import FakeBackend


class VerifiedHardwareTests(unittest.TestCase):
    def test_led_pwm_brightness_changes_while_on(self):
        device = MagicMock(value=0)
        with patch("drivers.pwm_out.make_device", return_value=(device, False)) as make:
            driver = create_driver("actuator_01", SLOTS["actuator_01"])
        make.assert_called_once_with("PWMOutputDevice", 19, frequency=1000, initial_value=0)
        self.assertEqual(driver.apply("on"), "on")
        self.assertEqual(device.value, 0.8)
        driver.apply("on", {"brightness": 25})
        self.assertEqual(device.value, 0.25)
        driver.apply("on", {"brightness": 0})
        self.assertEqual(device.value, 0)
        driver.apply("on", {"duty": 60})
        self.assertEqual(device.value, 0.6)
        self.assertEqual(driver.apply("off"), "off")
        driver.close()
        device.close.assert_called_once()

    def test_led_transitions_monotonically_and_off_is_immediate(self):
        driver = create_driver("actuator_01", SLOTS["actuator_01"])
        self.addCleanup(driver.close)
        samples = []
        with patch("drivers.pwm_out.time.sleep", side_effect=lambda _: samples.append(driver.device.value)):
            driver.apply("on", {"brightness": 80})
            self.assertGreater(len(samples), 1)
            self.assertEqual(samples, sorted(samples))
            self.assertEqual(driver.device.value, 0.8)
            samples.clear()
            driver.apply("on", {"brightness": 20})
            self.assertEqual(samples, sorted(samples, reverse=True))
            self.assertEqual(driver.device.value, 0.2)
            samples.clear()
            driver.apply("off")
            self.assertEqual(samples, [])
            self.assertEqual(driver.device.value, 0)

    def test_motor_pwm_matches_weak_and_full_power_tests(self):
        # 세기는 slot_map.py의 default_duty로 정한다. 화면은 진동 길이(duration)만 보낸다.
        for slot_id, pin in (("actuator_02", 18), ("actuator_03", 17)):
            default = SLOTS[slot_id]["default_duty"] / 100
            with self.subTest(slot_id=slot_id):
                device = MagicMock()
                with patch("drivers.pwm_out.make_device", return_value=(device, False)) as make:
                    driver = create_driver(slot_id, SLOTS[slot_id])
                make.assert_called_once_with("PWMOutputDevice", pin, frequency=1000, initial_value=0)
                driver.apply("on")
                self.assertEqual(device.value, default)
                driver.apply("off")
                driver.apply("on", {"duration": 1500})
                self.assertEqual(device.value, default)
                driver.apply("on", {"duty": 100})
                self.assertEqual(device.value, 1)
                driver.apply("off")
                self.assertEqual(device.value, 0)
                driver.close()
                device.close.assert_called_once()

    def test_ultrasonic_options_units_and_unchanged_readings(self):
        device = MagicMock(distance=0.427)
        with patch("drivers.distance_in.make_device", return_value=(device, False)) as make:
            driver = create_driver("sensor_01", SLOTS["sensor_01"])
        make.assert_called_once_with(
            "DistanceSensor", echo=24, trigger=23, max_distance=2.0,
            queue_len=1, partial=True,
        )
        self.assertEqual(driver.read(), {"value": 42.7})
        self.assertEqual(driver.read(), {"value": 42.7})
        self.assertEqual(driver.interval, 0.5)
        driver.close()
        device.close.assert_called_once()

    def test_registered_hardware_handles_backend_commands_and_reports(self):
        slots, problems = validate_slots(SLOTS)
        self.assertEqual(problems, [])
        backend = FakeBackend()
        daemon = SlotDaemon(backend, slots)
        self.assertEqual(daemon.build_drivers(), [])
        self.addCleanup(daemon.close)
        daemon.tick(1000)
        self.assertEqual(set(backend.enabled), {"actuator_01", "actuator_02", "actuator_03", "sensor_01"})
        backend.command("actuator_01", "on")
        backend.command("actuator_02", "on", {"duty": 40})
        backend.command("actuator_03", "on", {"duty": 60})
        daemon.tick(1001)
        self.assertEqual(daemon.drivers["actuator_01"].device.value, 0.8)
        self.assertEqual(daemon.drivers["actuator_02"].device.value, 0.4)
        self.assertEqual(daemon.drivers["actuator_03"].device.value, 0.6)
        self.assertEqual(backend.reported("actuator_02")[-1]["state"], "on")
        self.assertEqual(backend.reported("actuator_03")[-1]["state"], "on")
        self.assertEqual(backend.reported("sensor_01")[-1]["unit"], "cm")
        backend.command("actuator_03", "off")
        daemon.tick(1001.5)
        self.assertEqual(daemon.drivers["actuator_02"].device.value, 0.4)
        self.assertEqual(daemon.drivers["actuator_03"].device.value, 0)
        self.assertEqual(backend.reported("actuator_03")[-1]["state"], "off")
        backend.command("actuator_01", "off")
        backend.command("actuator_02", "off")
        daemon.tick(1002)
        self.assertEqual(daemon.drivers["actuator_01"].device.value, 0)
        self.assertEqual(daemon.drivers["actuator_02"].device.value, 0)


if __name__ == "__main__":
    unittest.main()
