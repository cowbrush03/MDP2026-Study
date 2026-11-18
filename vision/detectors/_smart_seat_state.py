"""Temporal state decisions for the AI smart-study seat."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Tuple


@dataclass(frozen=True)
class SeatVisionState:
    occupied: bool
    drowsiness_detected: bool
    posture_status: str
    posture_reasons: Tuple[str, ...]
    eyes_closed_seconds: float
    nose_y: Optional[float]
    baseline_y: Optional[float]


class SeatStateTracker:
    """Keep the initial posture baseline until an explicit reset."""

    def __init__(self, *, ear_threshold: float = 0.21, drowsy_seconds: float = 2.0,
                 posture_drop_ratio: float = 0.12, forward_scale_ratio: float = 1.18,
                 lateral_shift_ratio: float = 0.22, head_tilt_degrees: float = 12.0,
                 severe_drop_ratio: float = 0.25, face_missing_seconds: float = 3.0,
                 posture_hold_seconds: float = 0.8, calibration_seconds: float = 1.2,
                 measurement_alpha: float = 0.25, open_ear_ratio: float = 0.75,
                 head_down_ratio: float = 0.12, gaze_down_delta: float = 0.25,
                 look_down_ear_scale: float = 0.75,
                 look_down_drowsy_scale: float = 2.0,
                 down_blink_threshold: float = 0.85,
                 extreme_drop_ratio: Optional[float] = None) -> None:
        self.ear_threshold = ear_threshold
        # 보정 때 잰 본인의 뜬 눈 EAR에 이 비율을 곱한 값이 고정 기준보다 낮으면 그 값을 쓴다.
        self.open_ear_ratio = open_ear_ratio
        # 보정 때보다 고개(코 위치)가 이만큼 내려가거나, 시선 아래 점수가 보정 때보다
        # 이만큼 커지면 '아래를 보는 중'으로 본다. 카메라 위치마다 평소 점수가 달라 보정값과 비교한다.
        self.head_down_ratio = head_down_ratio
        self.gaze_down_delta = gaze_down_delta
        # 아래를 볼 때는 눈꺼풀이 덮여 EAR만으로는 감은 눈과 구분이 안 된다.
        # 더 작은 EAR, 감은 눈 점수(eyeBlink), 더 긴 시간을 모두 만족해야 졸음으로 본다.
        self.look_down_ear_scale = look_down_ear_scale
        self.look_down_drowsy_scale = look_down_drowsy_scale
        self.down_blink_threshold = down_blink_threshold
        # 고개 숙임만으로는 경고하지 않는다(책 보기). 이 정도로 깊이 숙였을 때만 단독 경고한다.
        self.extreme_drop_ratio = (extreme_drop_ratio if extreme_drop_ratio is not None
                                   else severe_drop_ratio * 1.6)
        self.drowsy_seconds = drowsy_seconds
        self.posture_drop_ratio = posture_drop_ratio
        self.forward_scale_ratio = forward_scale_ratio
        self.lateral_shift_ratio = lateral_shift_ratio
        self.head_tilt_degrees = head_tilt_degrees
        self.severe_drop_ratio = severe_drop_ratio
        self.face_missing_seconds = face_missing_seconds
        self.posture_hold_seconds = posture_hold_seconds
        self.calibration_seconds = calibration_seconds
        self.measurement_alpha = measurement_alpha
        self._closed_since: Optional[float] = None
        self._posture_bad_since: Optional[float] = None
        self._face_missing_since: Optional[float] = None
        self._baseline_y: Optional[float] = None
        self._baseline_x: Optional[float] = None
        self._baseline_face_height: Optional[float] = None
        self._baseline_roll: Optional[float] = None
        self._calibration_started: Optional[float] = None
        self._calibration_samples = 0
        self._baseline_ear: Optional[float] = None
        self._baseline_gaze: Optional[float] = None
        self._smoothed: Optional[Tuple[float, float, float, float, float, float]] = None
        self.looking_down = False
        self.drop_ratio: Optional[float] = None

    def update(self, *, now: float, occupied: bool, ear: Optional[float],
               nose_y: Optional[float], nose_x: Optional[float],
               face_height: Optional[float], face_width: Optional[float],
               roll_degrees: Optional[float],
               gaze_down: Optional[float] = None,
               blink: Optional[float] = None) -> SeatVisionState:
        self.looking_down = False
        self.drop_ratio = None
        if not occupied:
            self._closed_since = None
            self._posture_bad_since = None
            self._face_missing_since = None
            return self._state(False, False, "UNKNOWN", (), 0.0, None)

        values = (ear, nose_y, nose_x, face_height, face_width, roll_degrees)
        if any(value is None for value in values) or face_height <= 0 or face_width <= 0:
            self._closed_since = None
            self._posture_bad_since = None
            if self._face_missing_since is None:
                self._face_missing_since = now
            face_lost = now - self._face_missing_since >= self.face_missing_seconds
            return self._state(not face_lost, False, "UNKNOWN",
                               ("FACE_NOT_VISIBLE",), 0.0, nose_y)

        assert ear is not None and nose_y is not None and nose_x is not None
        assert face_height is not None and face_width is not None and roll_degrees is not None
        self._face_missing_since = None
        ear, nose_y, nose_x, face_height, face_width, roll_degrees = self._smooth(
            ear, nose_y, nose_x, face_height, face_width, roll_degrees
        )
        if self._baseline_y is None:
            self._set_baseline(nose_y, nose_x, face_height, roll_degrees)
            self._baseline_ear = ear
            self._baseline_gaze = gaze_down
            self._calibration_started = now
            self._calibration_samples = 1
        if (self._calibration_started is not None and
                now - self._calibration_started < self.calibration_seconds):
            self._calibration_samples += 1
            weight = 1.0 / self._calibration_samples
            self._adapt_baseline(nose_y, nose_x, face_height, roll_degrees, weight)
            assert self._baseline_ear is not None
            self._baseline_ear += weight * (ear - self._baseline_ear)
            if gaze_down is not None:
                self._baseline_gaze = (gaze_down if self._baseline_gaze is None else
                                       self._baseline_gaze + weight * (gaze_down - self._baseline_gaze))
            self._closed_since = None
            return self._state(True, False, "UNKNOWN", ("CALIBRATING",),
                               0.0, nose_y)
        self._calibration_started = None
        assert self._baseline_y is not None and self._baseline_x is not None
        assert self._baseline_face_height is not None and self._baseline_roll is not None

        # 고개를 숙이면 화면 속 얼굴 높이가 줄어 비율이 부풀므로 보정 때 얼굴 높이로 나눈다.
        drop_ratio = (nose_y - self._baseline_y) / self._baseline_face_height
        self.drop_ratio = drop_ratio
        gaze_delta = (None if gaze_down is None
                      else gaze_down - (self._baseline_gaze or 0.0))
        self.looking_down = (drop_ratio >= self.head_down_ratio or
                             (gaze_delta is not None and gaze_delta >= self.gaze_down_delta))
        threshold = self.ear_threshold
        if self._baseline_ear is not None:
            threshold = min(threshold, self._baseline_ear * self.open_ear_ratio)
        required = self.drowsy_seconds
        if self.looking_down:
            threshold *= self.look_down_ear_scale
            required *= self.look_down_drowsy_scale
        closed = ear < threshold
        if self.looking_down:
            closed = closed and blink is not None and blink >= self.down_blink_threshold
        if closed:
            if self._closed_since is None:
                self._closed_since = now
        else:
            self._closed_since = None
        closed_seconds = 0.0 if self._closed_since is None else max(0.0, now - self._closed_since)
        drowsy = closed_seconds >= required

        reasons = []
        score = 0
        # 책을 내려다보는 자연스러운 동작은 허용한다. 얼굴이 매우 크게 내려가거나
        # 다른 불균형이 함께 있을 때만 자세 경고로 사용한다.
        looking_down = drop_ratio >= self.posture_drop_ratio
        if drop_ratio >= self.severe_drop_ratio:
            reasons.append("HEAD_DROPPED")
            score += 2 if drop_ratio >= self.extreme_drop_ratio else 1
        forward_ratio = face_height / self._baseline_face_height
        if forward_ratio >= self.forward_scale_ratio:
            reasons.append("LEANED_FORWARD")
            score += 2 if forward_ratio >= self.forward_scale_ratio + 0.12 else 1
        lateral_ratio = abs(nose_x - self._baseline_x) / face_width
        if lateral_ratio >= self.lateral_shift_ratio:
            reasons.append("LEANED_SIDEWAYS")
            score += 2 if lateral_ratio >= self.lateral_shift_ratio * 1.5 else 1
        tilt_delta = abs(roll_degrees - self._baseline_roll)
        if tilt_delta >= self.head_tilt_degrees:
            reasons.append("HEAD_TILTED")
            score += 2 if tilt_delta >= self.head_tilt_degrees * 1.5 else 1
        if looking_down and reasons and "HEAD_DROPPED" not in reasons:
            reasons.append("LOOKING_DOWN_WITH_IMBALANCE")

        warning_candidate = score >= 2
        if warning_candidate:
            if self._posture_bad_since is None:
                self._posture_bad_since = now
        else:
            self._posture_bad_since = None

        posture_bad = (self._posture_bad_since is not None and
                       now - self._posture_bad_since >= self.posture_hold_seconds)
        posture_reasons = tuple(reasons) if posture_bad else ()
        return self._state(True, drowsy, "TURTLE_NECK" if posture_bad else "GOOD",
                           posture_reasons, closed_seconds, nose_y)

    def _set_baseline(self, y: float, x: float, height: float, roll: float) -> None:
        self._baseline_y, self._baseline_x = y, x
        self._baseline_face_height, self._baseline_roll = height, roll

    def _adapt_baseline(self, y: float, x: float, height: float, roll: float,
                        a: float) -> None:
        self._baseline_y += a * (y - self._baseline_y)
        self._baseline_x += a * (x - self._baseline_x)
        self._baseline_face_height += a * (height - self._baseline_face_height)
        self._baseline_roll += a * (roll - self._baseline_roll)

    def _reset_baseline(self) -> None:
        self._baseline_y = self._baseline_x = None
        self._baseline_face_height = self._baseline_roll = None
        self._baseline_ear = None
        self._baseline_gaze = None
        self._calibration_started = None
        self._calibration_samples = 0
        self._smoothed = None

    def _smooth(self, ear: float, y: float, x: float, height: float,
                width: float, roll: float) -> Tuple[float, float, float, float, float, float]:
        current = (ear, y, x, height, width, roll)
        if self._smoothed is None:
            self._smoothed = current
        else:
            a = self.measurement_alpha
            self._smoothed = tuple(old + a * (new - old)
                                   for old, new in zip(self._smoothed, current))
        return self._smoothed

    @property
    def calibration_ready(self) -> bool:
        return self._baseline_y is not None and self._calibration_started is None

    def reset(self) -> None:
        """Forget the current visitor and calibrate again on the next valid face."""
        self._reset_baseline()
        self._closed_since = None
        self._posture_bad_since = None
        self._face_missing_since = None

    def _state(self, occupied: bool, drowsy: bool, posture: str,
               reasons: Tuple[str, ...], closed_seconds: float,
               nose_y: Optional[float]) -> SeatVisionState:
        return SeatVisionState(occupied, drowsy, posture, reasons, closed_seconds,
                               nose_y, self._baseline_y)
