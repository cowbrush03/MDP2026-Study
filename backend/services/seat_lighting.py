"""연속적인 빈자리 텔레메트리로 조명을 끈다. 화면 연결과 독립적으로 실행한다.

비전은 얼굴이 3초 넘게 안 보이면 is_occupied=false를 보낸다. 이때 초음파 거리 센서(sensor_01)가
가깝게(100cm 이하) 잡히면 엎드린 것으로 보고 자리 비움으로 세지 않는다. 다만 센서 앞에 물건이
있어 사람이 떠나도 가깝게 잡히는 경우를 막으려고, 엎드림은 최대 5분까지만 착석으로 본다.
화면(frontend/scenarios/studySeatEngine.ts)의 판단과 같은 기준이다.
"""
import asyncio
import logging
import math
import os
import time

from services.device_control import set_actuator

logger = logging.getLogger(__name__)


DISTANCE_SLOT = "sensor_01"


class SeatLighting:
    def __init__(self, absence_seconds: float = 15, freshness_seconds: float = 3,
                 near_cm: float = 100, distance_freshness_seconds: float = 3,
                 slump_max_seconds: float = 300):
        if not math.isfinite(absence_seconds) or absence_seconds <= 0:
            raise ValueError("SEAT_LIGHT_OFF_AFTER_SECONDS must be positive and finite")
        self.absence_seconds = absence_seconds
        self.freshness_seconds = freshness_seconds
        self.near_cm = near_cm
        self.distance_freshness_seconds = distance_freshness_seconds
        self.slump_max_seconds = slump_max_seconds
        self.absent_since = None
        self.last_seen = None
        self.turned_off = False
        self.occupied = False
        self.face_visible = False
        self.slump_since = None
        self.distance_cm = None
        self.distance_at = None

    def receive_distance(self, slot_id, value, now=None):
        """Pi의 거리 센서 보고({"value": cm})를 기억한다."""
        if slot_id != DISTANCE_SLOT:
            return
        raw = value.get("value") if isinstance(value, dict) else value
        if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw):
            return
        now = time.monotonic() if now is None else now
        self.distance_cm = float(raw)
        self.distance_at = now
        if self.last_seen is not None:
            self._update_absence(now)

    def _near(self, now):
        return (self.distance_cm is not None and 0 < self.distance_cm <= self.near_cm
                and self.distance_at is not None
                and now - self.distance_at < self.distance_freshness_seconds)

    def _present(self, now):
        if self.occupied:
            return True
        if self.face_visible or not self._near(now):
            return False
        return self.slump_since is None or now - self.slump_since < self.slump_max_seconds

    def _update_absence(self, now):
        if self.occupied:
            self.slump_since = None
        elif not self.face_visible and self._near(now) and self.slump_since is None:
            self.slump_since = now
        if self._present(now):
            self.absent_since = None
            self.turned_off = False
        elif self.absent_since is None:
            self.absent_since = now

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
        self.occupied = extra["is_occupied"]
        self.face_visible = extra.get("face_visible") is True
        self._update_absence(now)

    async def tick(self, now=None):
        now = time.monotonic() if now is None else now
        if self.last_seen is None or now - self.last_seen > self.freshness_seconds:
            self.absent_since = None
            self.turned_off = False
            return
        # 거리 센서가 끊기거나 엎드림 상한이 지나면 텔레메트리가 바뀌지 않아도 자리 비움이 시작된다.
        self._update_absence(now)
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
            self.absent_since = self.last_seen = self.slump_since = None
            self.turned_off = False


seat_lighting = SeatLighting(float(os.getenv("SEAT_LIGHT_OFF_AFTER_SECONDS", "15")))
