import unittest
import os
import time
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import main

from services.seat_lighting import SeatLighting


class SeatLightingTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.lighting = SeatLighting(absence_seconds=5)
        self.stop = AsyncMock()
        self.patcher = patch("services.seat_lighting.set_actuator", self.stop)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def report(self, occupied, now):
        self.lighting.receive("SEAT_TELEMETRY", "SEAT_01",
                              {"is_occupied": occupied}, now)

    async def test_continuous_absence_turns_off_once_after_threshold(self):
        for second in range(5):
            self.report(False, second)
            await self.lighting.tick(second)
        self.stop.assert_not_awaited()
        self.report(False, 5)
        await self.lighting.tick(5)
        self.stop.assert_awaited_once_with("actuator_01", "off", operator="system")
        self.report(False, 6)
        await self.lighting.tick(6)
        self.stop.assert_awaited_once()

    async def test_return_cancels_and_next_absence_starts_new_timer(self):
        self.report(False, 0)
        self.report(False, 2)
        self.report(True, 4)
        await self.lighting.tick(5)
        self.stop.assert_not_awaited()
        for second in range(5, 11):
            self.report(False, second)
            await self.lighting.tick(second)
        self.stop.assert_awaited_once()

    async def test_connection_loss_is_not_absence(self):
        self.report(False, 0)
        await self.lighting.tick(6)
        self.stop.assert_not_awaited()
        self.report(False, 7)
        self.report(False, 9)
        await self.lighting.tick(9)
        self.stop.assert_not_awaited()

    async def test_gap_without_tick_also_restarts_timer(self):
        self.report(False, 0)
        self.report(False, 10)
        await self.lighting.tick(10)
        self.stop.assert_not_awaited()

    async def test_other_seats_and_invalid_occupancy_are_ignored(self):
        for event, label, extra in [
            ("OTHER", "SEAT_01", {"is_occupied": False}),
            ("SEAT_TELEMETRY", "SEAT_02", {"is_occupied": False}),
            ("SEAT_TELEMETRY", "SEAT_01", {"is_occupied": "false"}),
        ]:
            self.lighting.receive(event, label, extra, 0)
        await self.lighting.tick(10)
        self.stop.assert_not_awaited()

    async def test_failed_stop_is_retried(self):
        self.report(False, 0)
        self.report(False, 2)
        self.report(False, 4)
        self.stop.side_effect = [RuntimeError("offline"), None]
        with self.assertRaises(RuntimeError):
            await self.lighting.tick(5)
        await self.lighting.tick(6)
        self.assertEqual(self.stop.await_count, 2)


class SeatLightingConnectionTests(unittest.TestCase):
    def test_http_telemetry_turns_off_light_without_browser(self):
        with patch.object(main, "init_db"), \
                patch.object(main.rule_engine, "run_scheduler", new_callable=AsyncMock), \
                patch.object(main.rule_engine, "on_vision_event", new_callable=AsyncMock), \
                patch.object(main.seat_lighting, "absence_seconds", 0.03), \
                patch("routers.vision.log_vision_event", return_value=1), \
                patch("services.seat_lighting.set_actuator", new_callable=AsyncMock) as stop, \
                TestClient(main.app) as client:
            response = client.post("/api/v1/vision/events", headers={
                "X-Device-Api-Key": os.getenv("DEVICE_API_KEY", ""),
            }, json={"event_type": "SEAT_TELEMETRY", "label": "SEAT_01",
                     "detected": False, "extra": {"seat_id": "SEAT_01", "is_occupied": False}})
            self.assertEqual(response.status_code, 200, response.text)
            time.sleep(0.7)
            stop.assert_awaited_once_with("actuator_01", "off", operator="system")


if __name__ == "__main__":
    unittest.main()
