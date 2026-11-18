"""AI 스마트 학습 좌석 전용 vision client."""

from __future__ import annotations

import logging
import os
import queue
import threading
import time
from typing import Any, Dict, Optional

import cv2
import requests
from dotenv import load_dotenv

load_dotenv()

from camera import open_camera
from detectors.study_seats import FOOTER_HEIGHT, OVERLAY_BASE_HEIGHT, Detector

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s")
logger = logging.getLogger("smart_seat.vision")

BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8000").rstrip("/")
DEVICE_API_KEY = os.getenv("DEVICE_API_KEY", "")
CAMERA_INDEX = int(os.getenv("CAMERA_INDEX", "0"))
CAMERA_SOURCE = os.getenv("CAMERA_SOURCE", "auto")
TELEMETRY_INTERVAL = float(os.getenv("SMART_SEAT_TELEMETRY_SECONDS", "1.0"))
WINDOW_NAME = "AI Smart Study Seat Vision"
# 1이면 전체화면으로 시작한다. 실행 중에는 F 키로 전환, Esc로 창 모드.
START_FULLSCREEN = os.getenv("SMART_SEAT_FULLSCREEN", "0").strip().lower() in ("1", "true", "yes")
# 카메라 영상이 이보다 작으면 이 너비로 키워서 그린다. 전체화면에서 글자가 흐려지지 않게 한다.
DISPLAY_WIDTH = int(os.getenv("SMART_SEAT_DISPLAY_WIDTH", "1280"))


class BackendClient:
    """Non-blocking sender so a slow backend never freezes the camera."""

    def __init__(self) -> None:
        self.url = f"{BACKEND_URL}/api/v1/vision/events"
        self.headers = {"X-Device-Api-Key": DEVICE_API_KEY,
                        "Content-Type": "application/json"}
        self.queue: "queue.Queue[Dict[str, Any]]" = queue.Queue(maxsize=8)
        self.calibrations: "queue.Queue[str]" = queue.Queue()
        self._last_calibration_id = None
        self.running = True
        self.last_send_ok: Optional[bool] = None
        self.session = requests.Session()
        threading.Thread(target=self._run, daemon=True).start()

    def send(self, payload: Dict[str, Any]) -> None:
        while self.queue.full():
            try:
                self.queue.get_nowait()
            except queue.Empty:
                break
        try:
            self.queue.put_nowait(payload)
        except queue.Full:
            pass

    def report_detector(self, detector: Detector) -> None:
        try:
            self.session.post(
                f"{BACKEND_URL}/api/v1/vision/detectors",
                json={"detectors": [detector.describe()]}, headers=self.headers, timeout=2.5,
            )
        except requests.RequestException:
            logger.info("백엔드가 꺼져 있어 검출기 등록은 건너뜁니다.")

    def _run(self) -> None:
        while self.running:
            try:
                response = self.session.get(
                    f"{BACKEND_URL}/api/v1/vision/seats/{Detector.labels[0]}/calibration",
                    headers=self.headers, timeout=1.0)
                response.raise_for_status()
                command = response.json().get("data")
                request_id = command.get("request_id") if isinstance(command, dict) else None
                if request_id and request_id != self._last_calibration_id:
                    self._last_calibration_id = request_id
                    self.calibrations.put(request_id)
            except (requests.RequestException, ValueError):
                pass
            try:
                payload = self.queue.get(timeout=0.5)
            except queue.Empty:
                continue
            try:
                response = self.session.post(self.url, json=payload,
                                             headers=self.headers, timeout=2.5)
                self.last_send_ok = response.status_code == 200
                if not self.last_send_ok:
                    logger.warning("텔레메트리 응답 오류 %s: %s",
                                   response.status_code, response.text[:300])
            except requests.RequestException as exc:
                self.last_send_ok = False
                logger.warning("백엔드 연결 실패: %s", exc)

    def close(self) -> None:
        self.running = False
        self.session.close()


def set_fullscreen(enabled: bool) -> None:
    cv2.setWindowProperty(WINDOW_NAME, cv2.WND_PROP_FULLSCREEN,
                          cv2.WINDOW_FULLSCREEN if enabled else cv2.WINDOW_NORMAL)


def to_display(frame):
    """감지는 원본으로 하고, 화면 표시용 프레임만 키운다."""
    height, width = frame.shape[:2]
    if DISPLAY_WIDTH <= width:
        return frame
    scale = DISPLAY_WIDTH / width
    return cv2.resize(frame, (DISPLAY_WIDTH, round(height * scale)),
                      interpolation=cv2.INTER_LINEAR)


def draw_footer(frame, backend_ok: Optional[bool], fullscreen: bool) -> None:
    height, width = frame.shape[:2]
    unit = height / OVERLAY_BASE_HEIGHT
    top = height - round(FOOTER_HEIGHT * unit)
    cv2.rectangle(frame, (0, top), (width, height), (20, 20, 20), -1)
    baseline = height - round(10 * unit)
    thin, bold = max(1, round(unit)), max(2, round(2 * unit))
    connection = "BACKEND OK" if backend_ok else "BACKEND OFFLINE"
    cv2.putText(frame, connection, (round(12 * unit), baseline), cv2.FONT_HERSHEY_SIMPLEX,
                0.5 * unit, (0, 200, 0) if backend_ok else (0, 180, 255), bold, cv2.LINE_AA)
    hint = f"R: recalibrate   F: {'window' if fullscreen else 'fullscreen'}   Q: quit"
    (text_width, _), _ = cv2.getTextSize(hint, cv2.FONT_HERSHEY_SIMPLEX, 0.45 * unit, thin)
    cv2.putText(frame, hint, (width - text_width - round(12 * unit), baseline),
                cv2.FONT_HERSHEY_SIMPLEX, 0.45 * unit, (255, 255, 255), thin, cv2.LINE_AA)


class StudyClock:
    def __init__(self) -> None:
        self.seconds = 0.0
        self._last_time: Optional[float] = None

    def update(self, now: float, occupied: bool) -> int:
        if occupied and self._last_time is not None:
            self.seconds += max(0.0, now - self._last_time)
        self._last_time = now
        return int(self.seconds)


def main() -> int:
    if not DEVICE_API_KEY:
        logger.warning("vision/.env의 DEVICE_API_KEY가 비어 있습니다.")
    detector = Detector()
    if not detector.available:
        logger.error(detector.unavailable_reason)
        return 1
    camera = open_camera(index=CAMERA_INDEX, source=CAMERA_SOURCE)
    if camera is None:
        detector.close()
        return 1

    backend = BackendClient()
    backend.report_detector(detector)
    clock = StudyClock()
    last_sent_at = 0.0
    last_signature = None
    calibration_id = None
    logger.info("스마트 학습 좌석 vision 시작: %s", camera.description)
    logger.info("Q: 종료 / R: 새 방문자 기준 자세 재보정 / F: 전체화면 전환")
    cv2.namedWindow(WINDOW_NAME, cv2.WINDOW_NORMAL | cv2.WINDOW_KEEPRATIO)
    fullscreen = START_FULLSCREEN
    set_fullscreen(fullscreen)

    try:
        while True:
            ok, frame = camera.read()
            if not ok or frame is None:
                time.sleep(0.2)
                continue
            frame = cv2.flip(frame, 1)
            try:
                requested = backend.calibrations.get_nowait()
            except queue.Empty:
                requested = None
            if requested:
                calibration_id = requested
                detector.reset_baseline()
                last_signature = None
            events = detector.detect(frame, {})
            display = to_display(frame)
            detector.draw(display, events)
            now = time.monotonic()
            if events:
                event = events[0]
                event.extra["calibration_id"] = calibration_id
                event.extra["calibration_ready"] = detector.calibration_ready
                study_seconds = clock.update(now, event.detected)
                event.extra["study_time_seconds"] = study_seconds
                signature = (
                    event.detected,
                    event.extra.get("drowsiness_detected"),
                    event.extra.get("posture_status"),
                    tuple(event.extra.get("posture_reasons", [])),
                )
                if signature != last_signature or now - last_sent_at >= TELEMETRY_INTERVAL:
                    backend.send({
                        "event_type": event.event_type,
                        "detected": event.detected,
                        "label": event.label,
                        "count": event.count,
                        "confidence": (round(event.confidence, 2)
                                       if event.confidence is not None else None),
                        "extra": event.extra,
                    })
                    last_signature, last_sent_at = signature, now

            draw_footer(display, backend.last_send_ok, fullscreen)
            cv2.imshow(WINDOW_NAME, display)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("f"), ord("F")) or (key == 27 and fullscreen):
                fullscreen = not fullscreen
                set_fullscreen(fullscreen)
            elif key in (ord("r"), ord("R")):
                detector.reset_baseline()
                calibration_id = None
                last_signature = None
            elif key in (ord("q"), ord("Q")):
                break
    finally:
        camera.release()
        detector.close()
        backend.close()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
