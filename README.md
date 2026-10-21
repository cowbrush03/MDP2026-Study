# MDP2026 Study 스마트 학습 좌석

2026 MDP 스마트 학습좌석 프로젝트입니다.

정면 카메라와 라즈베리파이를 이용해 착석 시간, 졸음, 자세 불균형을 감지하고 조명 및 진동 피드백을 제공하는 팀 프로젝트입니다.

## 구성

- `vision/`: 착석, EAR 기반 졸음, 자세 불균형 감지
- `backend/`: FastAPI API, 실시간 이벤트 중계 및 데이터 저장
- `pi/`: LED와 방석 및 등받이 진동 모터 제어
- `frontend/`: 좌석 화면 및 모바일 학습 리포트
- `docs/`: 플랫폼 및 프로젝트 문서

## 담당별 설치 및 실행 방법

아래 명령은 저장소 최상위 폴더인 `MDP2026-Study`에서 시작하는 것을 기준으로 합니다. 처음 설치할 때는 Python 3.12, Node.js 20 이상, Git이 필요합니다.

### 공통 환경 설정

백엔드, Vision, Pi는 각 폴더의 `.env.example`을 복사해서 개인 설정 파일을 만듭니다. `.env`는 비밀번호와 인증 키가 들어갈 수 있으므로 Git에 올리지 않습니다.

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item vision/.env.example vision/.env
Copy-Item pi/.env.example pi/.env
```

`backend/.env`, `vision/.env`, `pi/.env`의 `DEVICE_API_KEY`는 모두 같은 값이어야 합니다. 로컬 PC에서 실행할 때 Vision의 `BACKEND_URL`은 기본값인 `http://localhost:8000`을 사용합니다. Raspberry Pi에서는 `pi/.env`의 `BACKEND_URL`을 백엔드 PC의 실제 IP 주소로 바꿉니다.

권장 실행 순서는 다음과 같습니다.

```text
1. backend 실행
2. frontend 실행
3. pi 실행
4. vision 실행
```

각 프로그램은 계속 실행되어야 하므로 담당별로 별도의 PowerShell 또는 터미널 창을 사용합니다.

### 백엔드 담당

백엔드는 FastAPI 서버이며 기본 주소는 `http://localhost:8000`입니다. 처음 한 번만 가상 환경을 만들고 패키지를 설치합니다.

```powershell
cd backend
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

이후 실행할 때는 다음 명령을 사용합니다.

```powershell
cd backend
.\venv\Scripts\Activate.ps1
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

실행 후 아래 주소에서 상태를 확인합니다.

- API 상태: `http://localhost:8000/health`
- API 문서: `http://localhost:8000/docs`

MySQL 또는 MariaDB가 꺼져 있어도 서버는 실행되지만 기록 저장 기능은 제한됩니다. 기록 기능이 필요하면 XAMPP 등의 DB를 먼저 실행하고 `backend/.env`의 DB 설정을 확인합니다.

### 프론트엔드 담당

프론트엔드는 Next.js로 구성되어 있습니다. 처음 한 번만 패키지를 설치합니다.

```powershell
cd frontend
npm install
```

이후 개발 화면을 실행합니다.

```powershell
cd frontend
npm run dev
```

브라우저에서 `http://localhost:3000`을 엽니다. 로컬에서는 별도 설정 없이 `http://localhost:8000`의 백엔드에 연결됩니다. 백엔드 주소가 다르면 `frontend/.env.local`을 만들고 다음 값을 설정한 뒤 프론트엔드를 다시 실행합니다.

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://백엔드주소:8000
NEXT_PUBLIC_WS_URL=ws://백엔드주소:8000/ws
```

코드 점검과 배포용 빌드는 각각 다음 명령으로 확인합니다.

```powershell
npm run lint
npm run build
```

### Vision 담당

Vision은 웹캠 영상에서 착석, 졸음, 자세 상태를 감지하고 결과를 백엔드로 전송합니다. MediaPipe 호환성을 위해 Python 3.12 사용을 권장합니다.

처음 한 번만 설치합니다.

```powershell
cd vision
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

이후 실행할 때는 다음 명령을 사용합니다.

```powershell
cd vision
.\venv\Scripts\Activate.ps1
python main.py
```

카메라가 열리지 않으면 `vision/.env`의 `CAMERA_INDEX`를 `0`, `1` 순서로 바꿔 확인합니다. 영상 창에서 `R`은 현재 사용자를 기준으로 자세를 다시 보정하고, `Q`는 프로그램을 종료합니다. 감지 민감도는 `SMART_SEAT_SENSITIVITY=relaxed`, `normal`, `sensitive` 중 하나로 설정할 수 있습니다.

Vision 테스트만 실행하려면 다음 명령을 사용합니다.

```powershell
cd vision
.\venv\Scripts\Activate.ps1
python -m unittest test_smart_seat.py
```

### Pi 담당: PC에서 모의 실행

GPIO가 없는 Windows PC에서는 실제 장치 대신 모의 장치로 동작을 확인할 수 있습니다. `pi/.env`에서 `DEVICE_MODE=mock`으로 설정하는 것을 권장합니다.

```powershell
cd pi
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python daemon.py --check
python daemon.py
```

`--check`는 배선과 슬롯 설정을 검사하고 종료합니다. 실제 실행 전에 `pi/slot_map.py`가 우리 팀의 조명과 진동 모터 구성에 맞는지 확인합니다.

### Pi 담당: Raspberry Pi 5에서 실행

Raspberry Pi OS 터미널에서 아래 명령을 사용합니다.

```bash
cd pi
sudo apt update
sudo apt install -y python3-gpiozero python3-lgpio python3-venv
python3 -m venv --system-site-packages venv
source venv/bin/activate
pip install -r requirements.txt
python daemon.py --check
python daemon.py
```

실제 장치를 사용할 때는 `pi/.env`의 `DEVICE_MODE=hardware` 또는 `auto`를 사용합니다. `BACKEND_URL`에는 `localhost`가 아니라 백엔드를 실행하는 PC의 같은 Wi-Fi 내 IP 주소를 입력합니다. GPIO 핀 번호는 BCM 기준으로 `pi/slot_map.py`에서 관리합니다.

### Windows에서 전체 시스템 한 번에 실행

각 폴더의 초기 설치와 `.env` 설정을 모두 끝낸 뒤 저장소 최상위 폴더에서 다음 명령을 사용할 수 있습니다.

```powershell
.\run_system.ps1
```

이 스크립트는 백엔드, 프론트엔드, Pi 모의 실행, Vision을 각각 새 PowerShell 창에서 실행합니다. 오류 원인을 확인하거나 한 부분만 개발할 때는 위의 담당별 명령으로 따로 실행하는 편이 좋습니다.

## Git 협업

- 안정 버전: `main`
- 개발 통합: `integration`
- 작업 브랜치: `feature/*`, `fix/*`, `docs/*`

기능 작업은 `integration`에서 브랜치를 만든 뒤 Pull Request로 다시 `integration`에 병합합니다. 전체 시연 검증이 끝난 버전만 `main`으로 병합합니다.

## 보안

실제 API 키, DB 비밀번호, 장치 인증 키가 담긴 `.env`는 커밋하지 않습니다. 실행에 필요한 예시는 각 디렉터리의 `.env.example`에서 관리합니다.
