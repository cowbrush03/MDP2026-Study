"""Temporary QR result contracts."""
from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, model_validator
from schemas.daylog import SessionCreate


class StudyResultCreate(BaseModel):
    creation_id: UUID
    result: SessionCreate

    @model_validator(mode="after")
    def validate_result(self):
        result = self.result
        duration = (result.end_time - result.start_time).total_seconds()
        if duration < 0 or result.total_study_seconds > duration + 1:
            raise ValueError("학습 시간과 시작·종료 시각을 확인해 주세요.")
        if len(result.detection_logs) > 10000:
            raise ValueError("감지 기록은 10000개 이하여야 합니다.")
        for log in result.detection_logs:
            if not result.start_time <= log.time <= result.end_time:
                raise ValueError("감지 시각은 학습 시작과 종료 사이여야 합니다.")
        if (sum(log.type == "posture" for log in result.detection_logs) != result.posture_warning_count
                or sum(log.type == "drowsiness" for log in result.detection_logs) != result.drowsiness_count):
            raise ValueError("감지 횟수와 상세 기록이 일치해야 합니다.")
        return self


class StudyResultReference(BaseModel):
    result_id: str
    expires_at: datetime


class PublicStudyResult(StudyResultReference):
    result: SessionCreate
