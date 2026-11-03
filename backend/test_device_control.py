"""DB/GPIO 없이 자동 종료와 명령 교체를 실제 asyncio 타이머로 검증한다."""
import asyncio
import unittest
import os
import time
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import main

from services import device_control as control


class TimedControlTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.provider = AsyncMock()
        self.provider.set_actuator_state.return_value = {"id": "actuator_02"}
        self.factory = patch.object(control, "get_device_provider", return_value=self.provider)
        self.broadcast = patch.object(control, "broadcast_device_state", new_callable=AsyncMock)
        self.factory.start()
        self.broadcast.start()

    async def asyncTearDown(self):
        await control.shutdown_device_controls()
        self.broadcast.stop()
        self.factory.stop()

    async def test_turns_off_without_browser_request(self):
        await control.set_actuator("actuator_02", "on", {"duty": 70, "duration": 20})
        await asyncio.sleep(0.06)
        self.assertEqual(self.provider.set_actuator_state.await_count, 2)
        self.assertEqual(self.provider.set_actuator_state.await_args.kwargs["desired_state"], "off")
        self.assertEqual(self.provider.set_actuator_state.await_args.kwargs["operator"], "system")
        self.assertNotIn("actuator_02", control._auto_off_tasks)

    async def test_new_pulse_replaces_old_deadline(self):
        await control.set_actuator("actuator_02", "on", {"duration": 30})
        await control.set_actuator("actuator_02", "on", {"duration": 200})
        await asyncio.sleep(0.07)
        self.assertEqual(self.provider.set_actuator_state.await_count, 2)
        await asyncio.sleep(0.18)
        self.assertEqual(self.provider.set_actuator_state.await_count, 3)
        self.assertEqual(self.provider.set_actuator_state.await_args.kwargs["desired_state"], "off")

    async def test_manual_stop_cancels_timer(self):
        await control.set_actuator("actuator_02", "on", {"duration": 20})
        await control.set_actuator("actuator_02", "off")
        await asyncio.sleep(0.06)
        self.assertEqual(self.provider.set_actuator_state.await_count, 2)

    async def test_continuous_command_cancels_previous_pulse(self):
        await control.set_actuator("actuator_02", "on", {"duration": 20})
        await control.set_actuator("actuator_02", "on", {"duty": 50})
        await asyncio.sleep(0.06)
        self.assertEqual(self.provider.set_actuator_state.await_count, 2)

    async def test_slots_are_independent(self):
        await control.set_actuator("actuator_02", "on", {"duration": 20})
        await control.set_actuator("actuator_03", "on", {"duration": 200})
        await asyncio.sleep(0.06)
        self.assertEqual(self.provider.set_actuator_state.await_args.kwargs["device_id"], "actuator_02")
        self.assertIn("actuator_03", control._auto_off_tasks)

    async def test_invalid_durations_do_not_control_hardware(self):
        for duration in (0, -1, 60001, True, "1200", float("nan"), float("inf")):
            with self.subTest(duration=duration), self.assertRaises(ValueError):
                await control.set_actuator("actuator_02", "on", {"duration": duration})
        self.provider.set_actuator_state.assert_not_awaited()


class SeatConnectionTest(unittest.TestCase):
    def test_vision_contract_is_forwarded_to_websocket(self):
        extra = {"seat_id": "SEAT_01", "is_occupied": True,
                 "drowsiness_detected": True, "posture_status": "TURTLE_NECK",
                 "posture_reasons": ["HEAD_TILT"], "study_time_seconds": 12,
                 "feedback_targets": ["SEAT_CUSHION", "BACKREST"]}
        with patch.object(main, "init_db"), \
                patch.object(main.rule_engine, "run_scheduler", new_callable=AsyncMock), \
                patch("routers.vision.log_vision_event", return_value=1), \
                patch.object(main.rule_engine, "on_vision_event", new_callable=AsyncMock), \
                TestClient(main.app) as client, client.websocket_connect("/ws") as ws:
            response = client.post("/api/v1/vision/events", headers={
                "X-Device-Api-Key": os.getenv("DEVICE_API_KEY", ""),
            }, json={"event_type": "SEAT_TELEMETRY", "label": "SEAT_01",
                     "detected": True, "extra": extra})
            self.assertEqual(response.status_code, 200, response.text)
            message = ws.receive_json()
            self.assertEqual(message["type"], "vision_event")
            self.assertEqual(message["event_type"], "SEAT_TELEMETRY")
            self.assertEqual(message["extra"], extra)

    def test_http_control_turns_off_after_websocket_closes(self):
        provider = AsyncMock()
        async def update(**kwargs):
            return {"id": kwargs["device_id"], "desired_state": kwargs["desired_state"],
                    "desired_value": kwargs["value"]}
        provider.set_actuator_state.side_effect = update
        with patch.object(main, "init_db"), \
                patch.object(main.rule_engine, "run_scheduler", new_callable=AsyncMock), \
                patch.object(control, "get_device_provider", return_value=provider), \
                TestClient(main.app) as client:
            with client.websocket_connect("/ws") as ws:
                response = client.post("/api/devices/actuator_02/control", json={
                    "desired_state": "on", "value": {"duty": 70, "duration": 30},
                })
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(ws.receive_json()["desired_state"], "on")
            time.sleep(0.1)
            self.assertEqual(provider.set_actuator_state.await_args.kwargs["desired_state"], "off")
            count = provider.set_actuator_state.await_count
            response = client.post("/api/devices/actuator_02/control", json={
                "desired_state": "on", "value": {"duration": -1},
            })
            self.assertEqual(response.status_code, 400)
            self.assertEqual(provider.set_actuator_state.await_count, count)


if __name__ == "__main__":
    unittest.main(verbosity=2)
