from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class StudyResultCreate(BaseModel):
    study_seconds: int = Field(
        default=0,
        ge=0,
    )

    posture_count: int = Field(
        default=0,
        ge=0,
    )

    drowsiness_count: int = Field(
        default=0,
        ge=0,
    )

    detection_logs: List[Dict[str, Any]] = Field(
        default_factory=list,
    )


class StudyResultResponse(BaseModel):
    result_id: str

    study_seconds: int

    posture_count: int

    drowsiness_count: int

    detection_logs: List[Dict[str, Any]] = Field(
        default_factory=list,
    )

    created_at: Optional[datetime] = None