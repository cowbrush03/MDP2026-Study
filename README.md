# MDP2026 Study 스마트 학습 좌석

2026 MDP 스마트 학습좌석 프로젝트입니다.

정면 카메라와 라즈베리파이를 이용해 착석 시간, 졸음, 자세 불균형을 감지하고 조명 및 진동 피드백을 제공하는 팀 프로젝트입니다.

## 구성

- `vision/`: 착석, EAR 기반 졸음, 자세 불균형 감지
- `backend/`: FastAPI API, 실시간 이벤트 중계 및 데이터 저장
- `pi/`: LED와 방석 및 등받이 진동 모터 제어
- `frontend/`: 좌석 화면 및 모바일 학습 리포트
- `docs/`: 플랫폼 및 프로젝트 문서

## 로컬 준비

각 디렉터리의 `.env.example`을 `.env`로 복사하고 실제 환경에 맞게 값을 설정합니다. `.env` 파일은 Git에 포함되지 않습니다.

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item vision/.env.example vision/.env
Copy-Item pi/.env.example pi/.env
```

vision 실행 예시:

```powershell
cd vision
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

영상 창에서 `R`은 방문자 기준 자세 재보정, `Q`는 종료입니다.

## Git 협업

- 안정 버전: `main`
- 개발 통합: `integration`
- 작업 브랜치: `feature/*`, `fix/*`, `docs/*`

기능 작업은 `integration`에서 브랜치를 만든 뒤 Pull Request로 다시 `integration`에 병합합니다. 전체 시연 검증이 끝난 버전만 `main`으로 병합합니다.

## 보안

실제 API 키, DB 비밀번호, 장치 인증 키가 담긴 `.env`는 커밋하지 않습니다. 실행에 필요한 예시는 각 디렉터리의 `.env.example`에서 관리합니다.
