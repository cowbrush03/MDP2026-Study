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

### Git과 GitHub가 무엇인가요?

- **Git**은 파일의 변경 기록을 저장하는 도구입니다. 문제가 생기면 이전 기록을 확인할 수 있습니다.
- **GitHub**는 Git으로 관리하는 프로젝트를 팀원들과 공유하는 웹사이트입니다.
- **저장소(Repository)**는 프로젝트 파일과 변경 기록이 들어 있는 공간입니다.
- **브랜치(Branch)**는 원본에 바로 영향을 주지 않고 따로 작업하는 복사본 같은 작업 공간입니다.
- **커밋(Commit)**은 현재 변경 사항에 이름을 붙여 저장하는 일입니다.
- **푸시(Push)**는 내 컴퓨터의 커밋을 GitHub에 올리는 일입니다.
- **Pull Request(PR)**는 내 브랜치의 변경 사항을 다른 브랜치에 합쳐 달라고 요청하는 검토 절차입니다.

우리 팀의 변경 흐름은 다음과 같습니다.

```text
각자 작업 브랜치 → integration → main
```

`integration`은 여러 팀원의 기능을 합쳐서 함께 테스트하는 개발용 브랜치입니다. `main`은 실제 시연에 사용할 안정된 버전이므로 팀 전체 테스트가 끝난 내용만 올립니다.

### 1. 처음 한 번만 준비하기

먼저 Git을 설치하고 GitHub에서 저장소 초대를 수락합니다. 그다음 PowerShell을 열어 아래 명령을 실행합니다.

```powershell
git clone https://github.com/cowbrush03/MDP2026-Study.git
cd MDP2026-Study
git config user.name "GitHub에 표시할 이름"
git config user.email "GitHub 계정 이메일"
```

`git clone`은 GitHub의 프로젝트를 내 컴퓨터로 내려받는 명령입니다. 이름과 이메일 설정은 커밋을 누가 만들었는지 기록할 때 사용합니다. 이미 프로젝트를 내려받았다면 다시 `clone`하지 않아도 됩니다.

### 2. 새 작업 브랜치 만들기

새 기능을 시작할 때는 항상 최신 `integration`에서 작업 브랜치를 만듭니다.

```powershell
git switch integration
git pull origin integration
git switch -c feature/작업이름
```

예를 들어 프론트엔드 대시보드를 만든다면 마지막 명령을 `git switch -c feature/frontend-dashboard`로 입력합니다. 브랜치 이름은 영문 소문자와 하이픈 사용을 권장합니다.

- 새 기능: `feature/vision-detection`, `feature/frontend-dashboard`
- 버그 수정: `fix/camera-reconnect`
- 문서 수정: `docs/setup-guide`

`main`이나 `integration`에서 직접 파일을 수정하거나 커밋하지 않습니다.

### 3. 변경 사항 커밋하기

파일을 수정한 뒤 먼저 현재 상태를 확인합니다.

```powershell
git status
```

내가 수정한 파일만 커밋 대상으로 선택합니다. 예를 들어 vision 폴더와 README를 수정했다면 다음과 같이 입력합니다.

```powershell
git add vision
git add README.md
git status
git commit -m "feat: improve posture detection"
```

`git add`는 다음 커밋에 넣을 파일을 고르는 명령입니다. 두 번째 `git status`에서 예상하지 않은 파일이 포함되지 않았는지 확인한 뒤 커밋합니다.

커밋 메시지는 변경 내용을 짧고 구체적으로 적습니다.

- 기능 추가: `feat: add drowsiness alert`
- 오류 수정: `fix: handle camera disconnect`
- 문서 수정: `docs: add setup guide`
- 설정 및 기타 작업: `chore: update dependencies`

비밀번호나 API 키가 들어 있는 `.env`, 가상 환경 폴더인 `venv`, `node_modules`는 커밋하지 않습니다.

### 4. GitHub에 브랜치 올리기

새 브랜치를 처음 올릴 때는 다음 명령을 사용합니다.

```powershell
git push -u origin feature/작업이름
```

예를 들어 `feature/frontend-dashboard` 브랜치라면 `git push -u origin feature/frontend-dashboard`로 입력합니다. 같은 브랜치에서 추가로 작업한 뒤에는 아래 과정을 반복하면 됩니다.

```powershell
git add 수정한파일
git commit -m "feat: 변경 내용"
git push
```

명령의 `feature/작업이름`과 `수정한파일`은 그대로 입력하는 문장이 아니라 자신의 실제 브랜치 이름과 파일 경로로 바꿔야 합니다.

### 5. Pull Request 만들기

푸시가 끝나면 GitHub 저장소 페이지에서 다음 순서로 진행합니다.

1. GitHub의 `cowbrush03/MDP2026-Study` 저장소를 엽니다.
2. 화면에 나타나는 **Compare & pull request** 버튼을 누릅니다. 버튼이 없다면 **Pull requests → New pull request**를 누릅니다.
3. 합칠 대상인 **base**를 `integration`으로 선택합니다.
4. 내가 만든 브랜치인 **compare**를 `feature/작업이름`으로 선택합니다.
5. 제목에는 무엇을 바꿨는지 적고, 본문에는 변경 내용과 테스트 방법을 적습니다.
6. **Create pull request**를 누르고 팀원에게 검토를 요청합니다.
7. 검토와 테스트가 끝난 뒤 팀에서 정한 사람이 PR을 병합합니다.

가장 중요한 설정은 다음과 같습니다.

```text
base: integration  ←  compare: 내 작업 브랜치
```

PR을 만들었다고 즉시 `integration`이 바뀌는 것은 아닙니다. PR이 승인되고 **Merge**되어야 변경 내용이 실제로 합쳐집니다. 시연 버전을 만들 때는 팀 전체 테스트 후 `integration`에서 `main`으로 별도의 PR을 만듭니다.

### 6. 작업 중 최신 integration 가져오기

다른 팀원의 변경 사항이 `integration`에 합쳐졌다면 내 브랜치에도 가져올 수 있습니다. 먼저 작업 중인 내용을 커밋한 뒤 실행합니다.

```powershell
git switch integration
git pull origin integration
git switch feature/내작업이름
git merge integration
```

병합 후 프로그램을 다시 테스트합니다. 문제가 없다면 `git push`로 갱신한 내용을 올립니다. 같은 줄을 서로 다르게 수정한 경우 충돌 메시지가 나올 수 있으므로, 내용을 잘 모르겠다면 임의로 삭제하지 말고 팀원에게 도움을 요청합니다.

### 7. PR이 병합된 뒤 정리하기

PR이 `integration`에 병합되면 다음 작업을 시작하기 전에 로컬 브랜치를 정리할 수 있습니다.

```powershell
git switch integration
git pull origin integration
git branch -d feature/끝난작업이름
```

GitHub PR 화면에 **Delete branch** 버튼이 보이면 원격 작업 브랜치도 삭제해도 됩니다. 브랜치를 삭제해도 이미 병합된 커밋은 `integration`에 남아 있습니다.

### 매번 기억할 작업 순서

```text
1. integration을 최신으로 받기
2. 내 작업 브랜치 만들기
3. 파일 수정하기
4. git status로 확인하기
5. git add → git commit → git push
6. GitHub에서 integration 대상 PR 만들기
7. 팀원 검토와 테스트 후 병합하기
```

`push`가 거절되거나 충돌이 발생했을 때는 `--force`, `reset --hard` 같은 명령으로 억지로 해결하지 않습니다. 오류 메시지와 `git status` 결과를 팀원에게 공유하면 작업을 잃지 않고 해결할 수 있습니다.

## 보안

실제 API 키, DB 비밀번호, 장치 인증 키가 담긴 `.env`는 커밋하지 않습니다. 실행에 필요한 예시는 각 디렉터리의 `.env.example`에서 관리합니다.
