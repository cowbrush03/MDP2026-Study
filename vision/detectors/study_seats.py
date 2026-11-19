"""PRD vision detector for the team's single AI smart-study seat."""

from __future__ import annotations

import logging
import math
import os
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

from ._smart_seat_state import SeatStateTracker, SeatVisionState
from .base import DetectionEvent, FrameDetector
from ._person_detector import PersonDetector

logger = logging.getLogger("vision.detectors.study_seats")

SEAT_ID = os.getenv("SMART_SEAT_ID", "SEAT_01")
MIN_PERSON_CONFIDENCE = float(os.getenv("SMART_SEAT_PERSON_CONFIDENCE", "0.50"))
LEFT_EYE = (33, 160, 158, 133, 153, 144)
RIGHT_EYE = (362, 385, 387, 263, 373, 380)
NOSE_TIP, FACE_TOP, FACE_BOTTOM = 1, 10, 152
FACE_LEFT, FACE_RIGHT = 234, 454
LEFT_EYE_CENTER, RIGHT_EYE_CENTER = 33, 263
# 화면 오버레이 배치 (480px 높이 기준, 화면 크기에 비례해 확대). 얼굴이 주로 위쪽에 있어
# 상태 패널은 아래쪽 하단 안내줄(FOOTER) 바로 위에 둔다.
OVERLAY_BASE_HEIGHT = 480
FOOTER_HEIGHT = 30
PANEL_HEIGHT = 78

SENSITIVITY_PROFILES = {
    # 기본값. 책을 보며 고개를 숙이는 동작이 잦아서 아래로 내려가는 기준을 특히 넉넉하게 둔다.
    "relaxed": {
        "ear": 0.18, "drowsy": 2.5, "drop": 0.22, "severe_drop": 0.42,
        "forward": 1.32, "lateral": 0.34, "tilt": 20.0,
        "hold": 2.0,
    },
    "normal": {
        "ear": 0.21, "drowsy": 2.0, "drop": 0.16, "severe_drop": 0.32,
        "forward": 1.22, "lateral": 0.25, "tilt": 14.0,
        "hold": 1.2,
    },
    "sensitive": {
        "ear": 0.23, "drowsy": 1.5, "drop": 0.09, "severe_drop": 0.20,
        "forward": 1.12, "lateral": 0.16, "tilt": 8.0,
        "hold": 0.5,
    },
}


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        logger.warning("%s must be numeric; using %s", name, default)
        return default


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        logger.warning("%s must be an integer; using %s", name, default)
        return default


def _distance(a: Any, b: Any) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def eye_aspect_ratio(landmarks: Sequence[Any], indexes: Sequence[int]) -> float:
    """Calculate the standard six-point eye aspect ratio."""
    p1, p2, p3, p4, p5, p6 = (landmarks[index] for index in indexes)
    horizontal = 2.0 * _distance(p1, p4)
    if horizontal <= 1e-9:
        return 0.0
    return (_distance(p2, p6) + _distance(p3, p5)) / horizontal


class Detector(FrameDetector):
    name = "study_seats"
    labels = (SEAT_ID,)
    description = "스마트 학습 좌석 착석·졸음·자세 감지"

    def __init__(self) -> None:
        super().__init__()
        self._face_landmarker = None
        self._mp = None
        self._person_detector = None
        self._last_state: Optional[SeatVisionState] = None
        self._last_face_points: List[Tuple[int, int]] = []
        self._last_person_seen_at: Optional[float] = None
        self._occupancy_grace_seconds = _env_float("SMART_SEAT_OCCUPANCY_GRACE_SECONDS", 1.5)
        self.sensitivity = os.getenv("SMART_SEAT_SENSITIVITY", "relaxed").strip().lower()
        if self.sensitivity not in SENSITIVITY_PROFILES:
            logger.warning("알 수 없는 민감도 '%s'; normal을 사용합니다.", self.sensitivity)
            self.sensitivity = "normal"
        profile = SENSITIVITY_PROFILES[self.sensitivity]
        self._tracker = SeatStateTracker(
            ear_threshold=_env_float("SMART_SEAT_EAR_THRESHOLD", profile["ear"]),
            drowsy_seconds=_env_float("SMART_SEAT_DROWSY_SECONDS", profile["drowsy"]),
            posture_drop_ratio=_env_float("SMART_SEAT_POSTURE_DROP_RATIO", profile["drop"]),
            severe_drop_ratio=_env_float("SMART_SEAT_SEVERE_DROP_RATIO", profile["severe_drop"]),
            forward_scale_ratio=_env_float("SMART_SEAT_FORWARD_SCALE_RATIO", profile["forward"]),
            lateral_shift_ratio=_env_float("SMART_SEAT_LATERAL_SHIFT_RATIO", profile["lateral"]),
            head_tilt_degrees=_env_float("SMART_SEAT_HEAD_TILT_DEGREES", profile["tilt"]),
            posture_hold_seconds=_env_float("SMART_SEAT_POSTURE_HOLD_SECONDS", profile["hold"]),
            face_missing_seconds=_env_float("SMART_SEAT_FACE_MISSING_SECONDS", 3.0),
            calibration_seconds=_env_float("SMART_SEAT_CALIBRATION_SECONDS", 1.2),
            measurement_alpha=_env_float("SMART_SEAT_SMOOTHING_ALPHA", 0.25),
            head_down_ratio=_env_float("SMART_SEAT_HEAD_DOWN_RATIO", 0.12),
            down_blink_threshold=_env_float("SMART_SEAT_DOWN_BLINK_THRESHOLD", 0.6),
            extreme_drop_ratio=_env_float("SMART_SEAT_EXTREME_DROP_RATIO", profile["severe_drop"] * 1.6),
            # 방법 2: 숙였을 때 본인 뜬 눈 EAR 자동 학습
            down_adaptive=_env_bool("SMART_SEAT_DOWN_ADAPTIVE", True),
            down_open_ratio=_env_float("SMART_SEAT_DOWN_OPEN_RATIO", 0.6),
            # 방법 3: 숙였을 때 고개 움직임(꾸벅임·깊이 숙인 채 정지)으로 졸음 판단
            nod_detection=_env_bool("SMART_SEAT_NOD_DETECTION", True),
            nod_drop_ratio=_env_float("SMART_SEAT_NOD_DROP_RATIO", 0.15),
            nod_count=_env_int("SMART_SEAT_NOD_COUNT", 2),
            nod_window_seconds=_env_float("SMART_SEAT_NOD_WINDOW_SECONDS", 60.0),
            still_seconds=_env_float("SMART_SEAT_STILL_SECONDS", 10.0),
        )
        logger.info("고개 숙임 졸음 판단: 자동 학습 %s, 고개 움직임 %s",
                    "ON" if self._tracker.down_adaptive else "OFF",
                    "ON" if self._tracker.nod_detection else "OFF")
        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            model_path = os.path.join(os.path.dirname(__file__), "..", "face_landmarker.task")
            options = vision.FaceLandmarkerOptions(
                base_options=mp_python.BaseOptions(model_asset_path=os.path.abspath(model_path)),
                running_mode=vision.RunningMode.VIDEO,
                num_faces=1,
                min_face_detection_confidence=0.5,
                min_face_presence_confidence=0.5,
                min_tracking_confidence=0.5,
                # 눈을 감은 것과 아래를 보는 것을 구분하려고 시선(eyeLookDown) 점수를 함께 받는다.
                output_face_blendshapes=True,
            )
            self._face_landmarker = vision.FaceLandmarker.create_from_options(options)
            self._mp = mp
            self._person_detector = PersonDetector(MIN_PERSON_CONFIDENCE)
        except Exception as exc:
            self.disable(f"MediaPipe Face Landmarker 초기화 실패: {exc}")

    def detect(self, frame_bgr, config: Dict[str, Any]) -> List[DetectionEvent]:
        if frame_bgr is None or self._face_landmarker is None or self._mp is None:
            return []

        import cv2

        height, width = frame_bgr.shape[:2]
        people = self._person_detector.detect(frame_bgr) if self._person_detector else []
        person_confidence = max((float(p["confidence"]) for p in people), default=None)
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        mp_image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb)
        result = self._face_landmarker.detect_for_video(
            mp_image, int(time.monotonic() * 1000)
        )
        face = result.face_landmarks[0] if result.face_landmarks else None
        now = time.monotonic()
        if people or face is not None:
            self._last_person_seen_at = now
        occupied = bool(people) or face is not None or (
            self._last_person_seen_at is not None
            and now - self._last_person_seen_at <= self._occupancy_grace_seconds
        )

        ear: Optional[float] = None
        nose_y: Optional[float] = None
        nose_x: Optional[float] = None
        face_height: Optional[float] = None
        face_width: Optional[float] = None
        roll_degrees: Optional[float] = None
        gaze_down: Optional[float] = None
        blink: Optional[float] = None
        self._last_face_points = []
        if face is not None and result.face_blendshapes:
            scores = {c.category_name: float(c.score) for c in result.face_blendshapes[0]}
            looks = [scores[name] for name in ("eyeLookDownLeft", "eyeLookDownRight") if name in scores]
            gaze_down = sum(looks) / len(looks) if looks else None
            blinks = [scores[name] for name in ("eyeBlinkLeft", "eyeBlinkRight") if name in scores]
            blink = sum(blinks) / len(blinks) if blinks else None
        if face is not None:
            landmarks = face
            ear = (
                eye_aspect_ratio(landmarks, LEFT_EYE)
                + eye_aspect_ratio(landmarks, RIGHT_EYE)
            ) / 2.0
            nose_y = float(landmarks[NOSE_TIP].y)
            nose_x = float(landmarks[NOSE_TIP].x)
            face_height = abs(float(landmarks[FACE_BOTTOM].y - landmarks[FACE_TOP].y))
            face_width = abs(float(landmarks[FACE_RIGHT].x - landmarks[FACE_LEFT].x))
            left_eye = landmarks[LEFT_EYE_CENTER]
            right_eye = landmarks[RIGHT_EYE_CENTER]
            roll_degrees = math.degrees(math.atan2(
                right_eye.y - left_eye.y, right_eye.x - left_eye.x
            ))
            indexes = set(LEFT_EYE + RIGHT_EYE + (
                NOSE_TIP, FACE_TOP, FACE_BOTTOM, FACE_LEFT, FACE_RIGHT,
            ))
            # 화면 표시 크기가 감지 프레임과 달라도 맞도록 0~1 좌표로 저장한다.
            self._last_face_points = [
                (float(landmarks[i].x), float(landmarks[i].y)) for i in indexes
            ]

        state = self._tracker.update(
            now=now,
            occupied=occupied,
            ear=ear,
            nose_y=nose_y,
            nose_x=nose_x,
            face_height=face_height,
            face_width=face_width,
            roll_degrees=roll_degrees,
            gaze_down=gaze_down,
            blink=blink,
        )
        self._last_state = state

        feedback_targets: List[str] = []
        if state.drowsiness_detected:
            feedback_targets.append("SEAT_CUSHION")
        if state.posture_status == "TURTLE_NECK":
            feedback_targets.append("BACKREST")

        extra: Dict[str, Any] = {
            "seat_id": SEAT_ID,
            "is_occupied": state.occupied,
            "face_visible": face is not None and face_height is not None
                and face_height > 0 and face_width is not None and face_width > 0,
            "drowsiness_detected": state.drowsiness_detected,
            "posture_status": state.posture_status,
            "posture_reasons": list(state.posture_reasons),
            "eyes_closed_seconds": round(state.eyes_closed_seconds, 2),
            "feedback_targets": feedback_targets,
            "sensitivity": self.sensitivity,
        }
        # 판정에 쓴 측정값은 화면 확인·튜닝용이라 한 키로 묶는다.
        # 백엔드는 extra 키를 20개(MAX_EXTRA_KEYS)까지만 받는다.
        metrics = {
            "ear": ear, "blink": blink, "gaze_down": gaze_down,
            "head_drop_ratio": self._tracker.drop_ratio, "nose_y": state.nose_y,
            "baseline_y": state.baseline_y, "face_height": face_height,
            "head_roll_degrees": roll_degrees,
            "down_open_ear": self._tracker.down_open_ear,
        }
        digits = {"nose_y": 4, "baseline_y": 4, "face_height": 4, "head_roll_degrees": 1, "ear": 3,
                  "head_drop_ratio": 3}
        extra["metrics"] = {name: round(value, digits.get(name, 2))
                            for name, value in metrics.items() if value is not None}
        extra["metrics"]["looking_down"] = self._tracker.looking_down
        if self._tracker.drowsy_reason:
            extra["metrics"]["drowsy_reason"] = self._tracker.drowsy_reason
        if self._tracker.nod_detection:
            extra["metrics"]["nods"] = self._tracker.nod_count_in_window
        if state.drowsiness_detected and state.posture_status == "TURTLE_NECK":
            extra["warning"] = "COMBINED"
        elif state.drowsiness_detected:
            extra["warning"] = "DROWSINESS"
        elif state.posture_status == "TURTLE_NECK":
            extra["warning"] = "POSTURE"
        else:
            extra["warning"] = "NONE"

        return [DetectionEvent(
            label=SEAT_ID,
            detected=state.occupied,
            confidence=person_confidence,
            count=1 if state.occupied else 0,
            event_type="SEAT_TELEMETRY",
            extra=extra,
        )]

    def draw(self, frame_bgr, events: Sequence[DetectionEvent]) -> None:
        if frame_bgr is None or not events:
            return
        import cv2

        extra = events[0].extra
        posture = extra.get("posture_status", "UNKNOWN")
        reasons = extra.get("posture_reasons", [])
        drowsy = bool(extra.get("drowsiness_detected"))
        occupied = bool(extra.get("is_occupied"))
        calibrating = "CALIBRATING" in reasons
        face_missing = "FACE_NOT_VISIBLE" in reasons

        posture_status = "EMPTY"
        posture_detail = "Waiting for visitor"
        posture_color = (130, 130, 130)
        if occupied and calibrating:
            posture_status, posture_detail = "CALIBRATING", "Look forward briefly"
            posture_color = (0, 200, 255)
        elif occupied and posture == "TURTLE_NECK":
            posture_status = "WARNING"
            posture_detail = " / ".join(reasons) or "BAD POSTURE"
            posture_color = (0, 80, 255)
        elif occupied and posture == "GOOD":
            posture_status = "GOOD"
            drop = extra.get("metrics", {}).get("head_drop_ratio")
            posture_detail = "Posture is stable" if drop is None else f"Drop {drop:+.2f}"
            posture_color = (0, 190, 0)
        elif occupied and face_missing:
            posture_status, posture_detail = "NO FACE", "Waiting before pausing"
            posture_color = (0, 170, 255)
        elif occupied:
            posture_status, posture_detail = "NO FACE", "Face landmarks unavailable"
            posture_color = (0, 170, 255)

        drowsy_status = "EMPTY"
        drowsy_detail = "Waiting for visitor"
        drowsy_color = (130, 130, 130)
        if occupied and calibrating:
            drowsy_status, drowsy_detail = "CALIBRATING", "Eye baseline in progress"
            drowsy_color = (0, 200, 255)
        elif occupied and drowsy:
            drowsy_status = "DROWSY"
            reason = extra.get("metrics", {}).get("drowsy_reason")
            drowsy_detail = ("Head nodding" if reason == "NOD"
                             else "Head down, not moving" if reason == "STILL"
                             else f"Eyes closed {extra['eyes_closed_seconds']:.1f}s")
            drowsy_color = (0, 0, 255)
        elif occupied and face_missing:
            drowsy_status, drowsy_detail = "NO FACE", "Drowsiness unavailable"
            drowsy_color = (0, 170, 255)
        elif occupied:
            drowsy_status = "AWAKE"
            m = extra.get("metrics", {})
            closing = extra.get("eyes_closed_seconds") or 0
            # DOWN/0.16 = 고개 숙임 중, 학습된 숙였을 때 뜬 눈 EAR / N nod = 최근 꾸벅임 횟수
            drowsy_detail = (f"EAR {m.get('ear', '-')} B {m.get('blink', '-')}"
                             + ((" DOWN" + (f"/{m['down_open_ear']}" if "down_open_ear" in m else ""))
                                if m.get("looking_down") else "")
                             + (f" nod{m['nods']}" if m.get("nods") else "")
                             + (f" {closing:.1f}s" if closing else ""))
            drowsy_color = (0, 190, 0)

        frame_height, frame_width = frame_bgr.shape[:2]
        unit = frame_height / OVERLAY_BASE_HEIGHT
        landmark_color = (0, 0, 255) if drowsy or posture == "TURTLE_NECK" else (0, 200, 0)
        for x, y in self._last_face_points:
            cv2.circle(frame_bgr, (int(x * frame_width), int(y * frame_height)),
                       max(2, round(2 * unit)), landmark_color, -1)

        margin, gap = round(10 * unit), round(10 * unit)
        panel_height = round(PANEL_HEIGHT * unit)
        top = frame_height - round(FOOTER_HEIGHT * unit) - margin - panel_height
        panel_width = max(140, (frame_width - margin * 2 - gap) // 2)
        self._draw_status_panel(frame_bgr, (margin, top), panel_width, panel_height, unit,
                                "POSTURE", posture_status, posture_detail, posture_color)
        self._draw_status_panel(frame_bgr, (margin + panel_width + gap, top),
                                panel_width, panel_height, unit, "DROWSINESS",
                                drowsy_status, drowsy_detail, drowsy_color)

    @staticmethod
    def _draw_status_panel(frame_bgr, origin: Tuple[int, int], width: int, height: int,
                           unit: float, title: str, status: str, detail: str,
                           color: Tuple[int, int, int]) -> None:
        import cv2

        x, y = origin
        pad = round(10 * unit)
        thin, bold = max(1, round(unit)), max(2, round(2 * unit))
        overlay = frame_bgr[y:y + height, x:x + width].copy()
        overlay[:] = (20, 20, 20)
        cv2.addWeighted(overlay, 0.72, frame_bgr[y:y + height, x:x + width], 0.28, 0,
                        frame_bgr[y:y + height, x:x + width])
        cv2.rectangle(frame_bgr, (x, y), (x + width, y + height), color, bold)
        # 왼쪽: 제목과 상태, 아래 줄: 세부 값
        cv2.putText(frame_bgr, title, (x + pad, y + round(22 * unit)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.48 * unit, (210, 210, 210), thin, cv2.LINE_AA)
        cv2.putText(frame_bgr, status, (x + pad, y + round(48 * unit)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.78 * unit, color, bold, cv2.LINE_AA)
        max_chars = max(12, int(width / (8.0 * unit)))
        cv2.putText(frame_bgr, detail[:max_chars], (x + pad, y + round(68 * unit)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.42 * unit, (235, 235, 235), thin, cv2.LINE_AA)

    def status_text(self) -> str:
        if self._last_state is None:
            return "스마트 좌석: 얼굴/착석 대기"
        if not self._last_state.occupied:
            return "스마트 좌석: 비어 있음"
        return (
            f"스마트 좌석: 자세 {self._last_state.posture_status}, "
            f"졸음 {'감지' if self._last_state.drowsiness_detected else '정상'}"
        )

    @property
    def calibration_ready(self) -> bool:
        return self._tracker.calibration_ready

    def reset_baseline(self) -> None:
        self._tracker.reset()
        self._last_state = None
        logger.info("방문자 기준 자세를 초기화했습니다. 다음 얼굴에서 다시 보정합니다.")

    def close(self) -> None:
        if self._face_landmarker is not None:
            self._face_landmarker.close()
