from fastapi import APIRouter, HTTPException

from database import create_study_result, get_study_result
from schemas.study_result import (
    StudyResultCreate,
    StudyResultResponse,
)

router = APIRouter(
    prefix="/study-results",
    tags=["study-results"],
)


@router.post(
    "",
    response_model=StudyResultResponse,
)
def create_result(data: StudyResultCreate):
    try:
        result = create_study_result(
            study_seconds=data.study_seconds,
            posture_count=data.posture_count,
            drowsiness_count=data.drowsiness_count,
            detection_logs=data.detection_logs,
        )

        return result

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"학습 결과 저장 실패: {str(e)}",
        )


@router.get(
    "/{result_id}",
    response_model=StudyResultResponse,
)
def read_result(result_id: str):
    try:
        result = get_study_result(result_id)

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="학습 결과를 찾을 수 없습니다.",
            )

        return result

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"학습 결과 조회 실패: {str(e)}",
        )