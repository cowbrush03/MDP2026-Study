"""Temporal state decisions for the AI smart-study seat."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Deque, Optional, Tuple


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
                 head_down_ratio: float = 0.12,
                 look_down_ear_scale: float = 0.75,
                 look_down_drowsy_scale: float = 2.0,
                 down_blink_threshold: float = 0.6,
                 extreme_drop_ratio: Optional[float] = None,
                 down_adaptive: bool = False, down_open_ratio: float = 0.6,
                 down_learn_samples: int = 600, down_min_samples: int = 30,
                 nod_detection: bool = False, nod_drop_ratio: float = 0.15,
                 nod_fall_seconds: float = 1.0, nod_recover_seconds: float = 1.5,
                 nod_count: int = 2, nod_window_seconds: float = 60.0,
                 nod_alert_seconds: float = 3.0, still_drop_ratio: Optional[float] = None,
                 still_seconds: float = 10.0, still_motion_ratio: float = 0.03) -> None:
        self.ear_threshold = ear_threshold
        # 보정 때 잰 본인의 뜬 눈 EAR에 이 비율을 곱한 값이 고정 기준보다 낮으면 그 값을 쓴다.
        self.open_ear_ratio = open_ear_ratio
        # 보정 때보다 고개(코 위치)가 이만큼 내려가면 '고개를 숙인 중'으로 본다.
        # 시선 아래 점수(eyeLookDown)는 눈을 감기만 해도 함께 올라가서 판단에 쓰지 않는다.
        self.head_down_ratio = head_down_ratio
        # 고개를 숙이면 눈꺼풀이 덮여 EAR만으로는 감은 눈과 구분이 안 된다.
        # 더 작은 EAR, 감은 눈 점수(eyeBlink), 더 긴 시간을 모두 만족해야 졸음으로 본다.
        self.look_down_ear_scale = look_down_ear_scale
        self.look_down_drowsy_scale = look_down_drowsy_scale
        self.down_blink_threshold = down_blink_threshold
        # 고개 숙임만으로는 경고하지 않는다(책 보기). 이 정도로 깊이 숙였을 때만 단독 경고한다.
        self.extreme_drop_ratio = (extreme_drop_ratio if extreme_drop_ratio is not None
                                   else severe_drop_ratio * 1.6)
        # [방법 2] 고개를 숙인 상태에서 '본인이 눈을 뜨고 있을 때의 EAR'을 학습한다.
        # 최근 숙인 프레임 EAR의 상위 20%(80번째 백분위)를 뜬 눈 기준으로 보고,
        # 그 기준의 down_open_ratio배보다 작아지면 감은 눈으로 본다.
        self.down_adaptive = down_adaptive
        self.down_open_ratio = down_open_ratio
        self.down_min_samples = down_min_samples
        self._down_ears: Deque[float] = deque(maxlen=down_learn_samples)
        self.down_open_ear: Optional[float] = None
        # [방법 3] 고개를 숙였을 때는 눈 대신 고개 움직임으로 졸음을 본다.
        # - 꾸벅임: nod_fall_seconds 안에 nod_drop_ratio 이상 떨어졌다가 nod_recover_seconds 안에
        #   다시 들리는 동작이 nod_window_seconds 안에 nod_count번 이상
        # - 깊이 숙인 채 정지: still_drop_ratio 이상 숙인 채 still_seconds 동안 거의 움직이지 않음
        self.nod_detection = nod_detection
        self.nod_drop_ratio = nod_drop_ratio
        self.nod_fall_seconds = nod_fall_seconds
        self.nod_recover_seconds = nod_recover_seconds
        self.nod_count = nod_count
        self.nod_window_seconds = nod_window_seconds
        self.nod_alert_seconds = nod_alert_seconds
        self.still_drop_ratio = (still_drop_ratio if still_drop_ratio is not None
                                 else self.extreme_drop_ratio)
        self.still_seconds = still_seconds
        self.still_motion_ratio = still_motion_ratio
        self._drop_history: Deque[Tuple[float, float]] = deque()
        self._nod_peak: Optional[Tuple[float, float]] = None
        self._nod_times: Deque[float] = deque()
        self._nod_alert_until = 0.0
        self._still_since: Optional[float] = None
        self._still_range: Tuple[float, float] = (0.0, 0.0)
        self.drowsy_reason: Optional[str] = None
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
        self.drowsy_reason = None
        if not occupied:
            self._reset_head_motion()
            self._closed_since = None
            self._posture_bad_since = None
            self._face_missing_since = None
            return self._state(False, False, "UNKNOWN", (), 0.0, None)

        values = (ear, nose_y, nose_x, face_height, face_width, roll_degrees)
        if any(value is None for value in values) or face_height <= 0 or face_width <= 0:
            self._reset_head_motion()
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
            self._calibration_started = now
            self._calibration_samples = 1
        if (self._calibration_started is not None and
                now - self._calibration_started < self.calibration_seconds):
            self._calibration_samples += 1
            weight = 1.0 / self._calibration_samples
            self._adapt_baseline(nose_y, nose_x, face_height, roll_degrees, weight)
            assert self._baseline_ear is not None
            self._baseline_ear += weight * (ear - self._baseline_ear)
            self._closed_since = None
            return self._state(True, False, "UNKNOWN", ("CALIBRATING",),
                               0.0, nose_y)
        self._calibration_started = None
        assert self._baseline_y is not None and self._baseline_x is not None
        assert self._baseline_face_height is not None and self._baseline_roll is not None

        # 고개를 숙이면 화면 속 얼굴 높이가 줄어 비율이 부풀므로 보정 때 얼굴 높이로 나눈다.
        drop_ratio = (nose_y - self._baseline_y) / self._baseline_face_height
        self.drop_ratio = drop_ratio
        self.looking_down = drop_ratio >= self.head_down_ratio
        threshold = self.ear_threshold
        if self._baseline_ear is not None:
            threshold = min(threshold, self._baseline_ear * self.open_ear_ratio)
        required = self.drowsy_seconds
        if self.looking_down:
            threshold *= self.look_down_ear_scale
            required *= self.look_down_drowsy_scale
        fixed_down_closed = (ear < threshold and blink is not None
                             and blink >= self.down_blink_threshold)
        self.down_open_ear = self._learned_down_ear()
        if not self.looking_down:
            closed = ear < threshold
        elif self.down_adaptive:
            if self.down_open_ear is None:
                closed = fixed_down_closed  # 학습이 쌓이기 전에는 기존 기준을 쓴다
            else:
                closed = ear < self.down_open_ear * self.down_open_ratio
            # 감은 눈으로 보이는 프레임은 학습하지 않아 엎드려 졸 때 기준이 낮아지지 않게 한다.
            if not closed:
                self._down_ears.append(ear)
        elif self.nod_detection:
            closed = False  # 숙였을 때는 눈 대신 고개 움직임으로만 판단
        else:
            closed = fixed_down_closed
        if closed:
            if self._closed_since is None:
                self._closed_since = now
        else:
            self._closed_since = None
        closed_seconds = 0.0 if self._closed_since is None else max(0.0, now - self._closed_since)
        drowsy = closed_seconds >= required
        if drowsy:
            self.drowsy_reason = "EYES"
        if self.nod_detection:
            motion = self._head_motion_reason(now, drop_ratio)
            if motion and not drowsy:
                drowsy, self.drowsy_reason = True, motion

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

    def _learned_down_ear(self) -> Optional[float]:
        if not self.down_adaptive or len(self._down_ears) < self.down_min_samples:
            return None
        ordered = sorted(self._down_ears)
        return ordered[min(len(ordered) - 1, int(len(ordered) * 0.8))]

    @property
    def nod_count_in_window(self) -> int:
        return len(self._nod_times)

    def _head_motion_reason(self, now: float, drop: float) -> Optional[str]:
        # 꾸벅임: 짧은 시간에 크게 떨어졌다가 곧바로 다시 들리는 동작
        self._drop_history.append((now, drop))
        while self._drop_history and now - self._drop_history[0][0] > self.nod_fall_seconds:
            self._drop_history.popleft()
        if self._nod_peak is None:
            recent_min = min(value for _, value in self._drop_history)
            if drop - recent_min >= self.nod_drop_ratio:
                self._nod_peak = (now, drop)
        else:
            peak_at, peak = self._nod_peak
            if drop > peak:
                self._nod_peak = (now, drop)
            elif peak - drop >= self.nod_drop_ratio * 0.6:
                if now - peak_at <= self.nod_recover_seconds:
                    self._nod_times.append(now)
                self._nod_peak = None
                self._drop_history.clear()
                self._drop_history.append((now, drop))
            elif now - peak_at > self.nod_recover_seconds:
                self._nod_peak = None  # 숙인 채로 머무르면 책 읽기로 본다
        while self._nod_times and now - self._nod_times[0] > self.nod_window_seconds:
            self._nod_times.popleft()
        if len(self._nod_times) >= self.nod_count:
            self._nod_alert_until = now + self.nod_alert_seconds
            self._nod_times.clear()
        if now < self._nod_alert_until:
            return "NOD"

        # 깊이 숙인 채 거의 움직이지 않음 (책상에 엎드림)
        if drop >= self.still_drop_ratio:
            if self._still_since is None:
                self._still_since, self._still_range = now, (drop, drop)
            low, high = min(self._still_range[0], drop), max(self._still_range[1], drop)
            if high - low > self.still_motion_ratio:
                self._still_since, self._still_range = now, (drop, drop)
            else:
                self._still_range = (low, high)
            if now - self._still_since >= self.still_seconds:
                return "STILL"
        else:
            self._still_since = None
        return None

    def _reset_head_motion(self) -> None:
        self._drop_history.clear()
        self._nod_peak = None
        self._still_since = None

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
        self._calibration_started = None
        self._calibration_samples = 0
        self._smoothed = None
        self._down_ears.clear()
        self.down_open_ear = None
        self._reset_head_motion()
        self._nod_times.clear()
        self._nod_alert_until = 0.0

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
