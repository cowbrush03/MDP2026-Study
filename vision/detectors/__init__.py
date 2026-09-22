"""AI 스마트 학습 좌석 검출 패키지."""

from .base import DetectionEvent, FrameDetector
from .study_seats import Detector

__all__ = ["DetectionEvent", "FrameDetector", "Detector"]
