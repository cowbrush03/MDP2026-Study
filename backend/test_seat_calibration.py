"""Calibration command persistence, authentication and expiration without a DB."""
import os
import time
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import main


class CalibrationTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.env = patch.dict(os.environ, {"DEVICE_API_KEY": "test-key", "SUPABASE_JWT_SECRET": ""})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_request_persists_and_device_reads_same_id(self):
        request_id = "12345678-1234-4234-8234-123456789abc"
        with patch("routers.vision.set_app_setting", return_value=True) as save:
            response = self.client.post("/api/vision/seats/SEAT_01/calibration", json={"request_id": request_id})
        self.assertEqual(response.status_code, 202)
        command = save.call_args.args[1]
        self.assertEqual(command["request_id"], request_id)
        with patch("routers.vision.get_app_setting", return_value=command):
            response = self.client.get("/api/v1/vision/seats/SEAT_01/calibration", headers={"X-Device-Api-Key": "test-key"})
        self.assertEqual(response.json()["data"]["request_id"], request_id)

    def test_expired_and_missing_commands_are_not_returned(self):
        for command in (None, {"request_id": "old", "expires_at": time.time() - 1}):
            with patch("routers.vision.get_app_setting", return_value=command):
                response = self.client.get("/api/v1/vision/seats/SEAT_01/calibration", headers={"X-Device-Api-Key": "test-key"})
            self.assertIsNone(response.json()["data"])

    def test_device_auth_and_invalid_request(self):
        self.assertEqual(self.client.get("/api/v1/vision/seats/SEAT_01/calibration").status_code, 401)
        self.assertEqual(self.client.post("/api/vision/seats/SEAT_01/calibration", json={"request_id": "bad"}).status_code, 422)

    def test_db_failure_is_reported(self):
        with patch("routers.vision.set_app_setting", return_value=False):
            response = self.client.post("/api/vision/seats/SEAT_01/calibration", json={"request_id": "12345678-1234-4234-8234-123456789abc"})
        self.assertEqual(response.status_code, 503)
