"""Deterministic tests for the smart-seat temporal decisions."""

import unittest

from detectors._smart_seat_state import SeatStateTracker
from detectors.study_seats import SENSITIVITY_PROFILES


class SeatStateTrackerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tracker = SeatStateTracker(calibration_seconds=0.0,
                                        measurement_alpha=1.0)
        self.normal = dict(occupied=True, ear=0.30, nose_y=0.40, nose_x=0.50,
                           face_height=0.30, face_width=0.24, roll_degrees=0.0)

    def update(self, now: float, **changes):
        values = dict(self.normal)
        values.update(changes)
        return self.tracker.update(now=now, **values)

    def test_eye_closure_requires_two_seconds_and_resets(self) -> None:
        self.update(0.0)
        self.assertFalse(self.update(1.0, ear=0.15).drowsiness_detected)
        self.assertTrue(self.update(3.01, ear=0.15).drowsiness_detected)
        self.assertFalse(self.update(3.1, ear=0.30).drowsiness_detected)

    def test_normal_looking_down_is_allowed(self) -> None:
        self.update(0.0)
        self.update(1.0, nose_y=0.45)
        state = self.update(1.9, nose_y=0.45)
        self.assertEqual("GOOD", state.posture_status)

    def test_head_drop_alone_is_allowed_for_reading(self) -> None:
        self.update(0.0)
        self.update(1.0, nose_y=0.49)
        self.assertEqual("GOOD", self.update(5.0, nose_y=0.49).posture_status)

    def test_head_drop_with_forward_lean_is_reported(self) -> None:
        self.update(0.0)
        self.update(1.0, nose_y=0.49, face_height=0.36)
        state = self.update(1.9, nose_y=0.49, face_height=0.36)
        self.assertEqual("TURTLE_NECK", state.posture_status)
        self.assertIn("HEAD_DROPPED", state.posture_reasons)
        self.assertIn("LEANED_FORWARD", state.posture_reasons)

    def test_extreme_head_drop_is_reported_after_hold_time(self) -> None:
        self.update(0.0)
        extreme = 0.40 + 0.30 * 0.42
        self.update(1.0, nose_y=extreme)
        state = self.update(1.9, nose_y=extreme)
        self.assertEqual("TURTLE_NECK", state.posture_status)
        self.assertIn("HEAD_DROPPED", state.posture_reasons)

    def test_drop_ratio_uses_calibrated_face_height(self) -> None:
        self.update(0.0)
        # 고개를 숙이면 화면 속 얼굴 높이가 줄어도 비율이 부풀지 않는다.
        self.update(1.0, nose_y=0.43, face_height=0.20)
        self.assertAlmostEqual(0.10, self.tracker.drop_ratio)

    def test_forward_lean_is_detected_by_face_scale(self) -> None:
        self.update(0.0)
        self.update(1.0, face_height=0.40)
        state = self.update(1.9, face_height=0.40)
        self.assertIn("LEANED_FORWARD", state.posture_reasons)

    def test_side_lean_and_head_tilt_are_detected(self) -> None:
        self.update(0.0)
        self.update(1.0, nose_x=0.56, roll_degrees=15.0)
        state = self.update(1.9, nose_x=0.56, roll_degrees=15.0)
        self.assertIn("LEANED_SIDEWAYS", state.posture_reasons)
        self.assertIn("HEAD_TILTED", state.posture_reasons)

    def test_missing_face_is_unknown_not_drowsy(self) -> None:
        state = self.tracker.update(now=1.0, occupied=True, ear=None, nose_y=None,
                                    nose_x=None, face_height=None, face_width=None,
                                    roll_degrees=None)
        self.assertEqual("UNKNOWN", state.posture_status)
        self.assertFalse(state.drowsiness_detected)

    def test_missing_face_pauses_without_warning_and_preserves_baseline(self) -> None:
        self.update(0.0)
        missing = dict(occupied=True, ear=None, nose_y=None, nose_x=None,
                       face_height=None, face_width=None, roll_degrees=None)
        self.tracker.update(now=1.0, **missing)
        state = self.tracker.update(now=4.1, **missing)
        self.assertEqual("UNKNOWN", state.posture_status)
        self.assertFalse(state.occupied)
        self.assertFalse(state.drowsiness_detected)
        self.assertAlmostEqual(0.40, state.baseline_y)
        self.assertEqual(("FACE_NOT_VISIBLE",), state.posture_reasons)

    def test_manual_reset_for_new_visitor(self) -> None:
        self.update(0.0)
        self.tracker.reset()
        state = self.update(1.0, nose_y=0.55)
        self.assertEqual("GOOD", state.posture_status)
        self.assertAlmostEqual(0.55, state.baseline_y)

    def test_calibration_ready_resets_for_each_request(self) -> None:
        tracker = SeatStateTracker(calibration_seconds=1.2)
        self.assertFalse(tracker.calibration_ready)
        tracker.update(now=0.0, **self.normal)
        self.assertFalse(tracker.calibration_ready)
        tracker.update(now=1.3, **self.normal)
        self.assertTrue(tracker.calibration_ready)
        tracker.reset()
        self.assertFalse(tracker.calibration_ready)
        tracker.update(now=2.0, **{**self.normal, "nose_y": 0.55})
        tracker.update(now=3.3, **{**self.normal, "nose_y": 0.55})
        self.assertTrue(tracker.calibration_ready)

    def test_long_absence_preserves_baseline(self) -> None:
        self.update(0.0)
        absent = dict(occupied=False, ear=None, nose_y=None, nose_x=None,
                      face_height=None, face_width=None, roll_degrees=None)
        self.tracker.update(now=1.0, **absent)
        state = self.tracker.update(now=31.1, **absent)
        self.assertAlmostEqual(0.40, state.baseline_y)
        returned = self.update(32.0)
        self.assertEqual("GOOD", returned.posture_status)

    def test_slow_drift_does_not_move_initial_baseline(self) -> None:
        self.update(0.0)
        for frame in range(1, 901):
            self.update(frame / 30, nose_y=0.40 + 0.02 * frame / 900)
        self.assertAlmostEqual(0.40, self.update(31.0).baseline_y)

    def test_short_face_loss_recovers_without_empty(self) -> None:
        self.update(0.0)
        state = self.update(1.0, ear=None)
        self.assertTrue(state.occupied)
        self.assertEqual("UNKNOWN", state.posture_status)
        self.assertEqual("GOOD", self.update(2.0).posture_status)

    def test_relaxed_profile_is_globally_looser(self) -> None:
        relaxed = SENSITIVITY_PROFILES["relaxed"]
        normal = SENSITIVITY_PROFILES["normal"]
        self.assertGreater(relaxed["drowsy"], normal["drowsy"])
        self.assertGreater(relaxed["severe_drop"], normal["severe_drop"])
        self.assertGreater(relaxed["forward"], normal["forward"])
        self.assertGreater(relaxed["hold"], normal["hold"])

    def test_looking_down_needs_lower_ear_and_longer_closure(self) -> None:
        self.update(0.0)
        # 고개를 숙여 눈꺼풀이 덮여 보이는 정도(EAR 0.17)는 졸음이 아니다.
        down = {"nose_y": 0.40 + 0.30 * 0.15, "ear": 0.17}
        self.update(1.0, **down)
        self.assertFalse(self.update(10.0, **down).drowsiness_detected)
        # 시선만 아래로 내려도(gaze_down) 같은 기준을 쓴다.
        self.update(11.0)
        self.update(12.0, ear=0.17, gaze_down=0.7)
        self.assertFalse(self.update(20.0, ear=0.17, gaze_down=0.7).drowsiness_detected)
        # 아래를 볼 때는 EAR이 아주 낮아도 감은 눈 점수(blink)가 없으면 졸음이 아니다.
        hooded = {"nose_y": 0.40 + 0.30 * 0.15, "ear": 0.08, "blink": 0.5}
        self.update(21.0, **hooded)
        self.assertFalse(self.update(30.0, **hooded).drowsiness_detected)
        # 감은 눈 점수까지 높으면 기본 시간의 2배가 지난 뒤 졸음으로 본다.
        closed = {"nose_y": 0.40 + 0.30 * 0.15, "ear": 0.08, "blink": 0.95}
        self.update(31.0, **closed)
        self.assertFalse(self.update(34.5, **closed).drowsiness_detected)
        self.assertTrue(self.update(35.1, **closed).drowsiness_detected)

    def test_gaze_down_is_relative_to_calibrated_gaze(self) -> None:
        tracker = SeatStateTracker(calibration_seconds=0.5, measurement_alpha=1.0)
        # 카메라 위치 때문에 정면에서도 시선 아래 점수가 0.5로 나오는 사람
        tracker.update(now=0.0, **self.normal, gaze_down=0.5)
        tracker.update(now=0.6, **self.normal, gaze_down=0.5)
        tracker.update(now=1.0, **self.normal, gaze_down=0.6)
        self.assertFalse(tracker.looking_down)
        tracker.update(now=1.5, **self.normal, gaze_down=0.8)
        self.assertTrue(tracker.looking_down)

    def test_front_facing_eye_closure_keeps_original_timing(self) -> None:
        self.update(0.0)
        self.update(1.0, ear=0.17, gaze_down=0.1)
        self.assertTrue(self.update(3.1, ear=0.17, gaze_down=0.1).drowsiness_detected)

    def test_personal_open_eye_baseline_lowers_threshold_for_narrow_eyes(self) -> None:
        tracker = SeatStateTracker(calibration_seconds=0.5, measurement_alpha=1.0)
        narrow = {**self.normal, "ear": 0.22}
        tracker.update(now=0.0, **narrow)
        tracker.update(now=0.6, **narrow)
        # 기본 기준 0.21보다 낮지만 본인 뜬 눈(0.22)의 75%(0.165)보다 높으면 졸음이 아니다.
        tracker.update(now=1.0, **{**narrow, "ear": 0.19})
        self.assertFalse(tracker.update(now=5.0, **{**narrow, "ear": 0.19}).drowsiness_detected)

    def test_relaxed_profile_allows_deeper_head_drop(self) -> None:
        p = SENSITIVITY_PROFILES["relaxed"]
        tracker = SeatStateTracker(
            ear_threshold=p["ear"], drowsy_seconds=p["drowsy"],
            posture_drop_ratio=p["drop"], severe_drop_ratio=p["severe_drop"],
            forward_scale_ratio=p["forward"], lateral_shift_ratio=p["lateral"],
            head_tilt_degrees=p["tilt"], posture_hold_seconds=p["hold"],
            calibration_seconds=0.0, measurement_alpha=1.0)
        tracker.update(now=0.0, **self.normal)
        # 얼굴 높이의 35%만큼 내려간 고개 숙임은 허용한다 (이전 relaxed 기준 0.32에서는 경고).
        dropped = {**self.normal, "nose_y": 0.40 + 0.30 * 0.35}
        tracker.update(now=1.0, **dropped)
        self.assertEqual("GOOD", tracker.update(now=4.0, **dropped).posture_status)
        # 책을 보느라 더 숙여도(0.45) 고개 숙임만으로는 경고하지 않는다.
        reading = {**self.normal, "nose_y": 0.40 + 0.30 * 0.45}
        tracker.update(now=5.0, **reading)
        self.assertEqual("GOOD", tracker.update(now=9.0, **reading).posture_status)
        # 책상에 엎드릴 정도로 깊이 숙이면 유지 시간이 지난 뒤 경고한다.
        slumped = {**self.normal, "nose_y": 0.40 + 0.30 * 0.70}
        tracker.update(now=10.0, **slumped)
        self.assertEqual("GOOD", tracker.update(now=11.5, **slumped).posture_status)
        state = tracker.update(now=12.1, **slumped)
        self.assertEqual("TURTLE_NECK", state.posture_status)
        self.assertIn("HEAD_DROPPED", state.posture_reasons)

    def test_initial_calibration_averages_frames_before_judging(self) -> None:
        tracker = SeatStateTracker(calibration_seconds=1.0, measurement_alpha=1.0)
        first = tracker.update(now=0.0, **self.normal)
        second = tracker.update(now=0.5, **{**self.normal, "nose_y": 0.42})
        ready = tracker.update(now=1.1, **{**self.normal, "nose_y": 0.41})
        self.assertEqual(("CALIBRATING",), first.posture_reasons)
        self.assertEqual(("CALIBRATING",), second.posture_reasons)
        self.assertEqual("GOOD", ready.posture_status)


class TelemetryContractTests(unittest.TestCase):
    def test_extra_fits_backend_key_limit(self) -> None:
        try:
            import numpy as np
            from detectors.study_seats import Detector
            detector = Detector()
        except Exception as exc:  # mediapipe·모델이 없는 환경
            self.skipTest(f"Detector unavailable: {exc}")
        if not detector.available:
            self.skipTest(detector.unavailable_reason)
        try:
            extra = detector.detect(np.zeros((480, 640, 3), np.uint8), {})[0].extra
        finally:
            detector.close()
        # main.py가 calibration_id, calibration_ready, study_time_seconds를 더 붙인다.
        # backend/schemas/vision.py MAX_EXTRA_KEYS = 20
        self.assertLessEqual(len(extra) + 3, 20)
        self.assertIn("metrics", extra)


if __name__ == "__main__":
    unittest.main()
