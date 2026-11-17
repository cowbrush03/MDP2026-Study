"""Temporary kiosk results, public previews, and authenticated account claims."""
from typing import Annotated
from fastapi import APIRouter, Depends, Path, Response
from auth import verify_user_auth
from db import daylog as repository
from schemas.daylog import DataResponse, SessionResponse
from schemas.study_result import StudyResultCreate, StudyResultReference, PublicStudyResult
from services.daylog_auth import require_user

router = APIRouter(prefix="/api/v1", tags=["study-results"])
ResultId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{43}$")]


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"


@router.post("/study-results", status_code=201, response_model=DataResponse[StudyResultReference])
def create_result(data: StudyResultCreate, response: Response, user=Depends(verify_user_auth)):
    private_response(response)
    return {"data": repository.create_pending_result(str(data.creation_id), data.result)}


@router.get("/study-results/{result_id}", response_model=DataResponse[PublicStudyResult])
def read_result(result_id: ResultId, response: Response):
    private_response(response)
    return {"data": repository.get_pending_result(result_id)}


@router.post("/me/study-results/{result_id}/claim", response_model=DataResponse[SessionResponse])
def claim_result(result_id: ResultId, response: Response, user: dict = Depends(require_user)):
    private_response(response)
    return {"data": repository.claim_pending_result(result_id, user["id"])}


@router.get("/me/sessions/{session_id}", response_model=DataResponse[SessionResponse])
def read_saved_session(session_id: str, response: Response, user: dict = Depends(require_user)):
    private_response(response)
    return {"data": repository.get_session(user["id"], session_id)}
