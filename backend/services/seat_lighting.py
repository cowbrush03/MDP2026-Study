"""연속적인 빈자리 텔레메트리로 조명을 끈다. 화면 연결과 독립적으로 실행한다."""
import asyncio
import logging
import math
import os
import time

from services.device_control import set_actuator

logger = logging.getLogger(__name__)


class SeatLighting:
    def __init__(self, absence_seconds: float = 60, freshness_seconds: float = 3):
        if not math.isfinite(absence_seconds) or absence_seconds <= 0:
            raise ValueError("SEAT_LIGHT_OFF_AFTER_SECONDS must be positive and finite")
        self.absence_seconds = absence_seconds
        self.freshness_seconds = freshness_seconds
        self.absent_since = None
        self.last_seen = None
        self.turned_off = False

    def receive(self, event_type, label, extra, now=None):
        if (event_type != "SEAT_TELEMETRY" or not isinstance(extra, dict)
                or extra.get("seat_id", label) != "SEAT_01"
                or not isinstance(extra.get("is_occupied"), bool)):
            return
        now = time.monotonic() if now is None else now
        if self.last_seen is None or now - self.last_seen > self.freshness_seconds:
            self.absent_since = None
            self.turned_off = False
        self.last_seen = now
        if extra["is_occupied"]:
            self.absent_since = None
            self.turned_off = False
        elif self.absent_since is None:
            self.absent_since = now

    async def tick(self, now=None):
        now = time.monotonic() if now is None else now
        if self.last_seen is None or now - self.last_seen > self.freshness_seconds:
            self.absent_since = None
            self.turned_off = False
            return
        if (self.absent_since is not None and not self.turned_off
                and now - self.absent_since >= self.absence_seconds):
            await set_actuator("actuator_01", "off", operator="system")
            self.turned_off = True

    async def run(self):
        try:
            while True:
                try:
                    await self.tick()
                except Exception:
                    logger.exception("자리 비움 자동 소등 실패; 다음 주기에 재시도합니다")
                await asyncio.sleep(0.5)
        finally:
            self.absent_since = self.last_seen = None
            self.turned_off = False


seat_lighting = SeatLighting(float(os.getenv("SEAT_LIGHT_OFF_AFTER_SECONDS", "60")))
