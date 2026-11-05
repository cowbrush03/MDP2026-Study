"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Clock3,
  Lightbulb,
  Play,
  Settings,
  Sparkles,
  UserRound,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

import { useScenario } from "../lib/scenario";
import { LatestCommandQueue } from "../lib/latestCommandQueue";
import { SeatLightMemory } from "../scenarios/seatLightMemory";

import { useStudySeat } from "../scenarios/useStudySeat";
import type { FeedbackTarget, StudyState } from "../scenarios/studySeatEngine";

const formatTime = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  return `${String(h).padStart(2, "0")}:${String(m).padStart(
    2,
    "0"
  )}:${String(s).padStart(2, "0")}`;
};

const formatClock = (date: Date) => {
  return date.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
};

export default function Page() {
  const {
    connected,
    setActuator,
    onVision,
    onSlotChange,
  } = useScenario();

  const [currentTime, setCurrentTime] = useState("");
  const [ledOn, setLedOn] = useState(true);
  const [brightness, setBrightness] = useState(80);
  const [developerMode, setDeveloperMode] = useState(false);
  const [showDeveloperModal, setShowDeveloperModal] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);
  const ledCommands = useRef<LatestCommandQueue<{ on: boolean; level: number }> | null>(null);
  const pausedLight = useRef(new SeatLightMemory());

  useEffect(() => {
    const queue = new LatestCommandQueue<{ on: boolean; level: number }>(async ({ on, level }) => {
      const ok = await setActuator("actuator_01", on ? "on" : "off", { brightness: level });
      if (!ok) setControlError("조명 제어에 실패했습니다. 연결과 슬롯 설정을 확인하세요.");
    }, () => setControlError("조명 장치와 통신할 수 없습니다."));
    ledCommands.current = queue;
    return () => {
      queue.dispose();
      ledCommands.current = null;
    };
  }, [setActuator]);

  const feedback = useCallback((targets: FeedbackTarget[]) => {
    if (targets.length) {
      // 현재 실기기는 모터 한 개: 자세·졸음을 같은 모터로 한 번만 전달한다.
      const slot = "actuator_02";
      // duration(ms)는 백엔드가 처리하므로 화면을 닫아도 진동이 종료된다.
      void setActuator(slot, "on", { duty: 40, duration: 1200 })
        .then((ok) => { if (!ok) setControlError("진동 장치 제어에 실패했습니다. 연결과 슬롯 설정을 확인하세요."); })
        .catch(() => setControlError("진동 장치와 통신할 수 없습니다."));
    }
  }, [setActuator]);

  useEffect(() => onSlotChange("actuator_01", (slot) => {
    if (slot.desired_state === "on" || slot.desired_state === "off")
      setLedOn(slot.desired_state === "on");
  }), [onSlotChange]);

  const {
    studyState, studySeconds, startTime, endTime, detectionLogs, lastDetection,
    counting, canResume, resuming, calibrationError, retryCalibration,
    status, start, resume, finish, reset, inject,
  } = useStudySeat(onVision, connected, feedback);

  useEffect(() => {
    pausedLight.current.observe(studyState, { on: ledOn, level: brightness });
  }, [studyState, ledOn, brightness]);

  useEffect(() => {
    const updateClock = () => setCurrentTime(formatClock(new Date()));
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const controlLed = (on: boolean, level = brightness) => {
    ledCommands.current?.enqueue({ on, level });
  };

  const stopVibration = () => {
    for (const slot of ["actuator_02"]) {
      void setActuator(slot, "off")
        .then((ok) => { if (!ok) setControlError("진동 종료 요청에 실패했습니다."); })
        .catch(() => setControlError("진동 장치와 통신할 수 없습니다."));
    }
  };

  const startStudy = () => {
    pausedLight.current.clear();
    setControlError(null);
    start();
    setLedOn(true);
    controlLed(true);
  };

  const finishStudy = () => {
    pausedLight.current.clear();
    finish();
    setLedOn(false);
    controlLed(false);
    stopVibration();
  };

  const resumeStudy = () => {
    if (!resume()) return;
    const saved = pausedLight.current.forResume();
    if (saved) {
      setLedOn(saved.on);
      setBrightness(saved.level);
      controlLed(saved.on, saved.level);
    }
  };

  const toggleLed = () => {
    const next = !ledOn;
    setLedOn(next);
    controlLed(next);
  };

  const changeBrightness = (value: number) => {
    setBrightness(value);
    if (ledOn) controlLed(true, value);
  };

  const testPosture = () => inject(["posture"]);
  const testDrowsiness = () => inject(["drowsiness"]);
  const testBoth = () => inject(["posture", "drowsiness"]);

  /* =====================================================
     결과 통계
  ===================================================== */

  const postureCount =
    detectionLogs.filter(
      (item) =>
        item.type ===
        "posture"
    ).length;

  const drowsinessCount =
    detectionLogs.filter(
      (item) =>
        item.type ===
        "drowsiness"
    ).length;

  // QR 코드 자체에 학습 결과 JSON 전체를 넣는다.
  // study_date는 실제 학습 시작 시점의 날짜다.
  const qrPayload = {
    type: "smart_seat_study_result",
    version: 1,

    study_date: startTime
      ? new Date(startTime).toLocaleDateString("sv-SE")
      : null,

    start_time: startTime,
    end_time: endTime,
    total_study_seconds: studySeconds,
    drowsiness_count: drowsinessCount,
    posture_warning_count: postureCount,

    detection_logs: detectionLogs.map((item) => ({
      time: item.time,
      type: item.type,
    })),
  };

  const qrData = encodeURIComponent(
    JSON.stringify(qrPayload)
  );

  const qrUrl =
    `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${qrData}`;

  /* =====================================================
     IDLE
  ===================================================== */

  if (
    studyState === "idle"
  ) {
    return (
      <main className="fixed inset-0 overflow-hidden bg-[#080b10] text-white">

        <div className="relative h-full w-full">

          {/* 상단 */}
          <div className="absolute left-8 right-8 top-7 flex items-center justify-between">

            <div className="flex items-center gap-3">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06]">
                <Sparkles size={21} />
              </div>

              <div>
                <p className="text-sm font-semibold text-white/50">
                  SMART SEAT
                </p>

                <p className="text-lg font-bold">
                  스마트 좌석
                </p>
              </div>

            </div>

            <div className="flex items-center gap-2 text-sm text-white/50">
              <Clock3 size={16} />

              <span>
                {currentTime}
              </span>
            </div>

          </div>

          {/* 중앙 */}
          <div className="absolute inset-0 flex items-center justify-center">

            <div className="flex flex-col items-center text-center">

              <div className="mb-8 flex h-24 w-24 items-center justify-center rounded-[28px] bg-white/[0.06]">
                <UserRound
                  size={46}
                  strokeWidth={1.5}
                />
              </div>

              <p className="mb-3 text-sm font-semibold tracking-[0.2em] text-white/40">
                SMART STUDY
              </p>

              <h1 className="text-[54px] font-black tracking-[-0.04em]">
                학습을 시작해보세요
              </h1>

              <p className="mt-5 text-lg text-white/40">
                편안한 자세를 유지하고 집중해서 학습해보세요.
              </p>

              <button
                type="button"
                onClick={
                  startStudy
                }
                className="mt-10 flex h-[76px] min-w-[310px] items-center justify-center gap-3 rounded-2xl bg-white px-10 text-xl font-bold text-black transition hover:bg-white/90 active:scale-[0.98]"
              >
                <Play
                  size={23}
                  fill="currentColor"
                />

                학습 시작
              </button>

            </div>

          </div>

          {/* 하단 */}
          <div className="absolute bottom-7 left-8 right-8 flex items-center justify-between">

            <div className="flex items-center gap-2 text-xs text-white/30">

              {connected ? (
                <>
                  <Wifi size={14} />
                  시스템 연결됨
                </>
              ) : (
                <>
                  <WifiOff size={14} />
                  오프라인 모드
                </>
              )}

            </div>

            <button
              type="button"
              onClick={() =>
                setShowDeveloperModal(
                  true
                )
              }
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-white/40 transition hover:bg-white/[0.08] hover:text-white/70"
            >
              <Settings size={14} />
              개발자 모드
            </button>

          </div>

        </div>

        {showDeveloperModal && (
          <DeveloperModal
            developerMode={
              developerMode
            }
            setDeveloperMode={
              setDeveloperMode
            }
            onClose={() =>
              setShowDeveloperModal(
                false
              )
            }
            onPosture={
              testPosture
            }
            onDrowsiness={
              testDrowsiness
            }
            onBoth={
              testBoth
            }
            studyState={
              studyState
            }
          />
        )}

      </main>
    );
  }

  /* =====================================================
     CALIBRATING
  ===================================================== */

  if (
    studyState ===
    "calibrating" && !resuming
  ) {
    return (
      <main className="fixed inset-0 overflow-hidden bg-[#080b10] text-white">

        <div className="relative h-full w-full">

          {/* 상단 */}
          <div className="absolute left-8 right-8 top-7 flex items-center justify-between">

            <div className="flex items-center gap-3">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06]">
                <Sparkles size={21} />
              </div>

              <div>
                <p className="text-sm font-semibold text-white/50">
                  SMART SEAT
                </p>

                <p className="text-lg font-bold">
                  스마트 좌석
                </p>
              </div>

            </div>

            <div className="flex items-center gap-2 text-sm text-white/50">

              <Clock3 size={16} />

              <span>
                {currentTime}
              </span>

            </div>

          </div>

          {/* 기준 자세 */}
          <div className="absolute inset-0 flex items-center justify-center">

            <div className="flex flex-col items-center text-center">

              <div className="mb-7 text-[56px] font-black leading-none tracking-[-0.06em]">
                자세 확인
              </div>

              <h1 className="text-[38px] font-black">
                편안한 자세를 잡아주세요
              </h1>

              <p className="mt-4 text-lg text-white/40">
                카메라가 확인한 기준 자세를 사용합니다.
              </p>

              <div className="mt-8 flex items-center gap-2 text-sm text-white/30">

                <span className="h-2 w-2 animate-pulse rounded-full bg-white/50" />

                {status}


              </div>
              {controlError && <p className="mt-4 text-red-300" role="alert">{controlError}</p>}
              {calibrationError && <p className="mt-4 text-red-300" role="alert">{calibrationError}</p>}
              <button type="button" onClick={retryCalibration} className="mt-4 text-white/60 underline">보정 다시 요청</button>
              <button type="button" onClick={() => {
                reset();
                setLedOn(false);
                controlLed(false);
                stopVibration();
              }} className="mt-8 rounded-xl border border-white/20 px-6 py-3">
                취소
              </button>

            </div>

          </div>

        </div>

      </main>
    );
  }

  /* =====================================================
     STUDYING
  ===================================================== */

  if (studyState === "paused" || resuming) {
    return (
      <main className="fixed inset-0 flex items-center justify-center overflow-auto bg-[#080b10] p-8 text-white">
        <div className="w-full max-w-3xl text-center">
          <UserRound size={64} className="mx-auto mb-6 text-white/50" />
          <h1 className="text-4xl font-black sm:text-6xl">{resuming ? "기준 자세를 확인하고 있어요" : "학습이 일시정지됐어요"}</h1>
          <p className="mt-5 text-lg text-white/60" role="status">
            {resuming ? "정면을 바라보고 편안한 자세를 유지해주세요."
              : canResume ? "다시 오셨네요. 버튼을 눌러 학습을 이어가세요."
              : "자리에 앉아 카메라에 얼굴이 보이도록 해주세요."}
          </p>
          <p className="mt-3 text-sm text-white/40">{status}</p>
          <p className="my-10 text-6xl font-black sm:text-8xl">{formatTime(studySeconds)}</p>
          <button type="button" onClick={resumeStudy} disabled={!canResume}
            className="min-h-28 w-full rounded-3xl bg-white px-8 py-6 text-3xl font-bold text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-30">
            {resuming ? "자세 보정 중" : "학습 재개"}
          </button>
          <p className="mt-4 text-sm text-white/40">학습 기록을 유지하고, 재개할 때 기준 자세를 새로 보정합니다.</p>
          {calibrationError && <p className="mt-4 text-red-300" role="alert">{calibrationError}</p>}
          {resuming && <button type="button" onClick={retryCalibration} className="mt-4 text-white/60 underline">보정 다시 요청</button>}
          <button type="button" onClick={finishStudy}
            className="mt-8 rounded-xl border border-white/20 px-8 py-4 text-lg">학습 종료</button>
          {controlError && <p className="mt-4 text-red-300" role="alert">{controlError}</p>}
        </div>
      </main>
    );
  }

  if (
    studyState ===
    "studying"
  ) {
    return (
      <main
        className={`fixed inset-0 overflow-hidden bg-[#080b10] text-white ${
          lastDetection
            ? "border-[6px] border-red-500"
            : "border-[6px] border-transparent"
        }`}
        style={{
          animation: lastDetection
            ? "warningBlink 0.6s infinite"
            : "none",
        }}
      >

        {/* 경고 테두리 애니메이션 */}
        <style jsx>{`
          @keyframes warningBlink {
            0%,
            100% {
              border-color: rgb(239 68 68);
            }

            50% {
              border-color: transparent;
            }
          }
        `}</style>

        <div className="relative h-full w-full">

          {/* 상단 */}
          <div className="absolute left-8 right-8 top-7 z-20 flex items-center justify-between">

            <div className="flex items-center gap-3">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06]">
                <Sparkles size={21} />
              </div>

              <div>

                <p className="text-sm font-semibold text-white/50">
                  SMART SEAT
                </p>

                <p className="text-lg font-bold">
                  {counting ? "학습 중" : "학습 일시정지"}
                </p>

              </div>

            </div>

            <div className="flex items-center gap-2 text-sm text-white/50">

              <Clock3 size={16} />

              <span>
                {currentTime}
              </span>

            </div>

          </div>

          <div className="absolute left-1/2 top-24 z-20 -translate-x-1/2 text-center text-sm text-white/60" role="status">
            <p>{status}</p>
            {controlError && <p className="mt-2 text-red-300" role="alert">{controlError}</p>}
          </div>

          {/* 학습 시간 - 화면 중앙 */}
          <div className="absolute inset-0 z-0 flex items-center justify-center">

            <div
              className="select-none text-[132px] font-black leading-none tracking-[-0.07em] text-white"
              style={{
                fontFamily:
                  "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
                fontWeight: 900,
              }}
            >
              {formatTime(
                studySeconds
              )}
            </div>

          </div>

          {/* 오른쪽 조명 */}
          <div className="absolute right-8 top-1/2 z-10 w-[310px] -translate-y-1/2">

            <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 backdrop-blur-sm">

              <div className="mb-5 flex items-center justify-between">

                <div className="flex items-center gap-3">

                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06]">

                    <Lightbulb
                      size={21}
                      className={
                        ledOn
                          ? "text-white"
                          : "text-white/30"
                      }
                    />

                  </div>

                  <div>

                    <p className="text-base font-bold">
                      조명
                    </p>

                    <p className="text-xs text-white/30">
                      스탠드 LED
                    </p>

                  </div>

                </div>

                <button
                  type="button"
                  onClick={
                    toggleLed
                  }
                  className={`relative h-8 w-14 rounded-full border transition ${
                    ledOn
                      ? "border-white/30 bg-white"
                      : "border-white/10 bg-white/[0.06]"
                  }`}
                >

                  <span
                    className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full transition-all ${
                      ledOn
                        ? "left-[29px] bg-black"
                        : "left-[3px] bg-white/30"
                    }`}
                  />

                </button>

              </div>

              <div>

                <div className="mb-3 flex items-center justify-between">

                  <span className="text-xs font-medium text-white/40">
                    밝기
                  </span>

                  <span className="text-sm font-bold text-white/70">
                    {brightness}%
                  </span>

                </div>

                <input
                  type="range"
                  min="0"
                  max="100"
                  value={
                    brightness
                  }
                  onChange={(e) =>
                    changeBrightness(
                      Number(
                        e.target.value
                      )
                    )
                  }
                  className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-white"
                />

              </div>

            </div>

          </div>

          {/* 학습 종료 */}
          <button
            type="button"
            onClick={
              finishStudy
            }
            className="absolute bottom-7 left-1/2 z-20 h-[64px] w-[310px] -translate-x-1/2 rounded-2xl border border-white/10 bg-white/[0.05] text-lg font-bold text-white/80 transition hover:bg-white/[0.09] active:scale-[0.98]"
          >
            학습 종료
          </button>

          {/* 개발자 모드 */}
          <button
            type="button"
            onClick={() =>
              setShowDeveloperModal(
                true
              )
            }
            className="absolute bottom-7 left-8 z-20 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-white/30 transition hover:bg-white/[0.08] hover:text-white/60"
          >
            <Settings size={14} />
            개발자 모드
          </button>

          {/* 감지 알림 */}
          {lastDetection && (
            <div className="absolute bottom-[95px] left-1/2 z-20 -translate-x-1/2">

              <div className="rounded-full border border-red-500/30 bg-red-500/10 px-5 py-2.5 text-sm font-semibold text-red-300 backdrop-blur-sm">

                {lastDetection ===
                "posture"
                  ? "자세 이상이 감지되었습니다."
                  : "졸음이 감지되었습니다."}

              </div>

            </div>
          )}

        </div>

        {showDeveloperModal && (
          <DeveloperModal
            developerMode={
              developerMode
            }
            setDeveloperMode={
              setDeveloperMode
            }
            onClose={() =>
              setShowDeveloperModal(
                false
              )
            }
            onPosture={
              testPosture
            }
            onDrowsiness={
              testDrowsiness
            }
            onBoth={
              testBoth
            }
            studyState={
              studyState
            }
          />
        )}

      </main>
    );
  }

  /* =====================================================
     FINISHED
  ===================================================== */

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#080b10] text-white">

      <div className="relative h-full w-full">

        {/* 상단 */}
        <div className="absolute left-8 right-8 top-7 flex items-center justify-between">

          <div className="flex items-center gap-3">

            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06]">
              <Sparkles size={21} />
            </div>

            <div>

              <p className="text-sm font-semibold text-white/50">
                SMART SEAT
              </p>

              <p className="text-lg font-bold">
                학습 완료
              </p>

            </div>

          </div>

          <div className="flex items-center gap-2 text-sm text-white/50">

            <Clock3 size={16} />

            <span>
              {currentTime}
            </span>

          </div>

        </div>

        {/* 결과 */}
        <div className="absolute inset-0 flex items-center justify-center">

          <div className="flex w-full max-w-[900px] items-center justify-center gap-16">

            {/* 학습 시간 */}
            <div className="flex flex-col items-center">

              <p className="text-sm font-semibold tracking-[0.18em] text-white/30">
                STUDY TIME
              </p>

              <div
                className="mt-4 text-[82px] font-black leading-none tracking-[-0.06em]"
                style={{
                  fontFamily:
                    "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
                  fontWeight: 900,
                }}
              >
                {formatTime(
                  studySeconds
                )}
              </div>

              <div className="mt-8 grid grid-cols-2 gap-3">

                <div className="min-w-[170px] rounded-2xl border border-white/10 bg-white/[0.035] px-5 py-4 text-center">

                  <p className="text-xs text-white/30">
                    자세 이상
                  </p>

                  <p className="mt-1 text-2xl font-black">
                    {postureCount}
                    회
                  </p>

                </div>

                <div className="min-w-[170px] rounded-2xl border border-white/10 bg-white/[0.035] px-5 py-4 text-center">

                  <p className="text-xs text-white/30">
                    졸음 감지
                  </p>

                  <p className="mt-1 text-2xl font-black">
                    {drowsinessCount}
                    회
                  </p>

                </div>

              </div>

            </div>

            {/* QR */}
            <div className="flex flex-col items-center">

              <div className="rounded-3xl bg-white p-4">

                <img
                  src={qrUrl}
                  alt="학습 결과 QR 코드"
                  width={300}
                  height={300}
                  className="block"
                />

              </div>

              <p className="mt-4 text-sm font-semibold text-white/50">
                학습 결과 확인
              </p>

              <p className="mt-1 text-xs text-white/25">
                QR 코드를 스캔하면 상세 기록을 확인할 수 있습니다.
              </p>

            </div>

          </div>

        </div>

        {/* 하단 */}
        <div className="absolute bottom-7 left-8 right-8 flex items-center justify-between">

          <div className="text-xs text-white/25">
            학습 날짜와 시작·종료 시각, 감지 기록이 QR에 포함되어 있습니다.
          </div>

          <button
            type="button"
            onClick={() => {
              reset();
              setLedOn(true);
              setControlError(null);
            }}
            className="h-[60px] rounded-2xl border border-white/10 bg-white/[0.05] px-8 text-base font-bold text-white/80 transition hover:bg-white/[0.09] active:scale-[0.98]"
          >
            처음으로
          </button>

        </div>

      </div>

    </main>
  );
}

/* =====================================================
   개발자 모드
===================================================== */

function DeveloperModal({
  developerMode,
  setDeveloperMode,
  onClose,
  onPosture,
  onDrowsiness,
  onBoth,
  studyState,
}: {
  developerMode: boolean;
  setDeveloperMode: (
    value: boolean
  ) => void;
  onClose: () => void;
  onPosture: () => void;
  onDrowsiness: () => void;
  onBoth: () => void;
  studyState: StudyState;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/70 px-6 backdrop-blur-sm">

      <div className="w-full max-w-[520px] rounded-3xl border border-white/10 bg-[#10141b] p-6 shadow-2xl">

        {/* 헤더 */}
        <div className="mb-6 flex items-center justify-between">

          <div>

            <p className="text-xs font-semibold tracking-[0.18em] text-white/30">
              DEVELOPER
            </p>

            <h2 className="mt-1 text-2xl font-black">
              개발자 모드
            </h2>

          </div>

          <button
            type="button"
            onClick={
              onClose
            }
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.05] text-white/50 transition hover:bg-white/[0.09] hover:text-white"
          >
            <X size={19} />
          </button>

        </div>

        {/* 개발자 테스트 ON/OFF */}
        <div className="mb-6 flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.035] p-4">

          <div>

            <p className="font-bold">
              개발자 테스트
            </p>

            <p className="mt-1 text-xs text-white/30">
              자세 / 졸음 감지를 수동으로 테스트합니다.
            </p>

          </div>

          <button
            type="button"
            onClick={() =>
              setDeveloperMode(
                !developerMode
              )
            }
            className={`relative h-8 w-14 rounded-full border transition ${
              developerMode
                ? "border-white/30 bg-white"
                : "border-white/10 bg-white/[0.06]"
            }`}
          >

            <span
              className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full transition-all ${
                developerMode
                  ? "left-[29px] bg-black"
                  : "left-[3px] bg-white/30"
              }`}
            />

          </button>

        </div>

        {/* 테스트 */}
        {developerMode ? (
          <div className="space-y-3">

            <button
              type="button"
              onClick={
                onPosture
              }
              disabled={
                studyState !==
                "studying"
              }
              className="h-14 w-full rounded-2xl border border-white/10 bg-white/[0.05] font-bold text-white/80 transition hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-30"
            >
              자세 이상 테스트
            </button>

            <button
              type="button"
              onClick={
                onDrowsiness
              }
              disabled={
                studyState !==
                "studying"
              }
              className="h-14 w-full rounded-2xl border border-white/10 bg-white/[0.05] font-bold text-white/80 transition hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-30"
            >
              졸음 테스트
            </button>

            <button
              type="button"
              onClick={
                onBoth
              }
              disabled={
                studyState !==
                "studying"
              }
              className="h-14 w-full rounded-2xl border border-white/10 bg-white/[0.05] font-bold text-white/80 transition hover:bg-white/[0.09] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-30"
            >
              자세 + 졸음 동시 테스트
            </button>

          </div>
        ) : (
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-5 text-center text-sm text-white/30">
            개발자 모드를 켜면 테스트 버튼이 표시됩니다.
          </div>
        )}

        <p className="mt-5 text-center text-xs text-white/20">
          학습 중에만 감지 테스트가 작동합니다.
        </p>

      </div>

    </div>
  );
}
