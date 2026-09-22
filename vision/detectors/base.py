"""Minimal detector contract used by the smart-seat client."""

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple


@dataclass
class DetectionEvent:
    label: str
    detected: bool
    confidence: Optional[float] = None
    count: int = 0
    event_type: str = "SEAT_TELEMETRY"
    extra: Dict[str, Any] = field(default_factory=dict)


class FrameDetector:
    name: str = "smart_seat"
    labels: Tuple[str, ...] = ()
    description: str = ""

    def __init__(self) -> None:
        self.available = True
        self.unavailable_reason = ""

    def detect(self, frame_bgr, config: Dict[str, Any]) -> List[DetectionEvent]:
        raise NotImplementedError

    def draw(self, frame_bgr, events: Sequence[DetectionEvent]) -> None:
        pass

    def close(self) -> None:
        pass

    def disable(self, reason: str) -> None:
        self.available = False
        self.unavailable_reason = reason

    def describe(self) -> Dict[str, Any]:
        return {"name": self.name, "labels": list(self.labels),
                "description": self.description, "available": self.available,
                "reason": self.unavailable_reason}
