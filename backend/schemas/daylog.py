"""오늘로그 앱의 QR 입력 및 REST 응답 계약."""
from datetime import date, datetime, timezone
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import (
    AfterValidator, AwareDatetime, BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, SecretStr,
    field_validator,
)


class RegisterRequest(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: SecretStr = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=100)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value):
        return value.lower()

    @field_validator("name")
    @classmethod
    def strip_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("이름을 입력해 주세요.")
        return value


class LoginRequest(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value):
        return value.lower()


def require_iso_timestamp(value):
    if not isinstance(value, (str, datetime)):
        raise ValueError("시간은 시간대를 포함한 ISO 8601 문자열이어야 합니다.")
    return value


UtcTimestamp = Annotated[
    AwareDatetime, BeforeValidator(require_iso_timestamp),
    AfterValidator(lambda value: value.astimezone(timezone.utc)),
]


class DetectionLog(BaseModel):
    time: UtcTimestamp
    type: Literal["drowsiness", "posture"]


NonNegativeInt = Annotated[int, Field(strict=True, ge=0, le=9223372036854775807)]


class SessionCreate(BaseModel):
    # QR에 다른 메타데이터가 추가되어도 사용자 연결은 토큰만 사용한다.
    model_config = ConfigDict(extra="ignore")

    type: Literal["smart_seat_study_result"]
    version: Literal[1]
    study_date: date
    start_time: UtcTimestamp
    end_time: UtcTimestamp
    total_study_seconds: NonNegativeInt
    drowsiness_count: NonNegativeInt
    posture_warning_count: NonNegativeInt
    detection_logs: list[DetectionLog]

    @field_validator("version", mode="before")
    @classmethod
    def require_integer_version(cls, value):
        if type(value) is not int:
            raise ValueError("version은 정수 1이어야 합니다.")
        return value

    @field_validator("study_date", mode="before")
    @classmethod
    def require_date(cls, value):
        if isinstance(value, str):
            if len(value) != 10:
                raise ValueError("study_date는 YYYY-MM-DD 형식이어야 합니다.")
            return date.fromisoformat(value)
        if type(value) is not date:
            raise ValueError("study_date는 YYYY-MM-DD 형식이어야 합니다.")
        return value

class UserSummary(BaseModel):
    user_id: str
    name: str


class RegisteredUser(UserSummary):
    email: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: Literal["Bearer"] = "Bearer"
    expires_in: int = 2592000
    user: UserSummary


class SessionResponse(BaseModel):
    session_id: str
    study_date: date
    total_study_seconds: int
    drowsiness_count: int
    posture_warning_count: int
    start_time: datetime
    end_time: datetime
    detection_logs: list[DetectionLog]


class StudyDay(BaseModel):
    date: date
    total_study_seconds: int


class MonthlyDay(StudyDay):
    session_count: int


class MonthlyStatistics(BaseModel):
    month: str
    total_study_seconds: int
    study_day_count: int
    days: list[MonthlyDay]


class WeeklyStatistics(BaseModel):
    start_date: date
    end_date: date
    total_study_seconds: int
    days: list[StudyDay]


class DailyStatistics(BaseModel):
    date: date
    total_study_seconds: int
    session_count: int
    sessions: list[SessionResponse]


T = TypeVar("T")


class DataResponse(BaseModel, Generic[T]):
    data: T
