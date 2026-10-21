"use client";

import { useEffect, useRef, useState } from "react";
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

type StudyState =
  | "idle"
  | "calibrating"
  | "studying"
  | "finished";

type DetectionType =
  | "posture"
  | "drowsiness";

type DetectionLog = {
  type: DetectionType;
  /** 감지 순간의 ISO 8601 날짜·시각 */
  time: string;
};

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
  } = useScenario();

  const [studyState, setStudyState] =
    useState<StudyState>("idle");

  const [currentTime, setCurrentTime] =
    useState("");

  const [studySeconds, setStudySeconds] =
    useState(0);

  const [startTime, setStartTime] =
    useState<string | null>(null);

  const [endTime, setEndTime] =
    useState<string | null>(null);

  const [calibrationSeconds, setCalibrationSeconds] =
    useState(5);

  const [ledOn, setLedOn] =
    useState(true);

  const [brightness, setBrightness] =
    useState(80);

  const [developerMode, setDeveloperMode] =
    useState(false);

  const [detectionLogs, setDetectionLogs] =
    useState<DetectionLog[]>([]);

  const [showDeveloperModal, setShowDeveloperModal] =
    useState(false);

  const [lastDetection, setLastDetection] =
    useState<DetectionType | "both" | null>(null);

  const studyTimerRef =
    useRef<number | null>(null);

  const calibrationTimerRef =
    useRef<number | null>(null);

  const clockTimerRef =
    useRef<number | null>(null);

  const startTimeRef =
    useRef<number | null>(null);

  /* =====================================================
     현재 시간
  ===================================================== */

  useEffect(() => {
    const updateClock = () => {
      setCurrentTime(
        formatClock(new Date())
      );
    };

    updateClock();

    clockTimerRef.current =
      window.setInterval(
        updateClock,
        1000
      );

    return () => {
      if (
        clockTimerRef.current !== null
      ) {
        window.clearInterval(
          clockTimerRef.current
        );
      }
    };
  }, []);

  /* =====================================================
     비전 감지
  ===================================================== */

  useEffect(() => {
    if (!onVision) return;

    const unsubscribe = onVision(
      null,
      (data) => {
        if (!data) return;

        const type =
          data.event_type ||
          data.label;

        if (type === "posture") {
          handleDetection("posture");
        }

        if (type === "drowsiness") {
          handleDetection("drowsiness");
        }

        if (type === "both") {
          handleDetection("posture");
          handleDetection("drowsiness");
        }
      }
    );

    return () => {
      if (
        typeof unsubscribe ===
        "function"
      ) {
        unsubscribe();
      }
    };
  }, [onVision]);

  /* =====================================================
     학습 타이머
  ===================================================== */

  useEffect(() => {
    if (studyState !== "studying") {
      if (
        studyTimerRef.current !== null
      ) {
        window.clearInterval(
          studyTimerRef.current
        );

        studyTimerRef.current = null;
      }

      return;
    }

    studyTimerRef.current =
      window.setInterval(() => {
        setStudySeconds(
          (prev) => prev + 1
        );
      }, 1000);

    return () => {
      if (
        studyTimerRef.current !== null
      ) {
        window.clearInterval(
          studyTimerRef.current
        );

        studyTimerRef.current = null;
      }
    };
  }, [studyState]);

  /* =====================================================
     자세 기준 설정 5초
  ===================================================== */

  useEffect(() => {
    if (studyState !== "calibrating") {
      if (
        calibrationTimerRef.current !==
        null
      ) {
        window.clearInterval(
          calibrationTimerRef.current
        );

        calibrationTimerRef.current = null;
      }

      return;
    }

    setCalibrationSeconds(5);

    calibrationTimerRef.current =
      window.setInterval(() => {
        setCalibrationSeconds(
          (prev) => {
            if (prev <= 1) {
              if (
                calibrationTimerRef.current !==
                null
              ) {
                window.clearInterval(
                  calibrationTimerRef.current
                );

                calibrationTimerRef.current =
                  null;
              }

              startActualStudy();

              return 0;
            }

            return prev - 1;
          }
        );
      }, 1000);

    return () => {
      if (
        calibrationTimerRef.current !==
        null
      ) {
        window.clearInterval(
          calibrationTimerRef.current
        );

        calibrationTimerRef.current = null;
      }
    };
  }, [studyState]);

  /* =====================================================
     LED 제어
  ===================================================== */

  const controlLed = (
    on: boolean,
    level = brightness
  ) => {
    try {
      void setActuator(
        "actuator_01",
        on ? "on" : "off",
        {
          brightness: level,
        }
      );
    } catch (error) {
      console.error(
        "LED control error:",
        error
      );
    }
  };

  /* =====================================================
     진동 제어
  ===================================================== */

  const controlVibration = (
    target: "back" | "cushion",
    duration = 1200
  ) => {
    try {
      if (target === "back") {
        void setActuator(
          "actuator_02",
          "on",
          {
            duration,
          }
        );
      }

      if (target === "cushion") {
        void setActuator(
          "actuator_03",
          "on",
          {
            duration,
          }
        );
      }
    } catch (error) {
      console.error(
        "Vibration control error:",
        error
      );
    }
  };

  /* =====================================================
     학습 시작
  ===================================================== */

  const startStudy = () => {
    setStudySeconds(0);
    setStartTime(null);
    setEndTime(null);
    startTimeRef.current = null;
    setDetectionLogs([]);
    setLastDetection(null);

    setLedOn(true);
    controlLed(true, brightness);

    setStudyState("calibrating");
  };

  /* =====================================================
     실제 학습 시작
  ===================================================== */

  const startActualStudy = () => {
    const startedAt = new Date();

    startTimeRef.current =
      startedAt.getTime();

    setStartTime(
      startedAt.toISOString()
    );

    setEndTime(null);
    setStudySeconds(0);
    setStudyState("studying");
  };

  /* =====================================================
     학습 종료
  ===================================================== */

  const finishStudy = () => {
    const endedAt = new Date();
    const startedAt = startTimeRef.current;

    if (startedAt !== null) {
      setStudySeconds(
        Math.max(
          0,
          Math.floor(
            (endedAt.getTime() - startedAt) / 1000
          )
        )
      );
    }

    setEndTime(
      endedAt.toISOString()
    );

    if (
      studyTimerRef.current !== null
    ) {
      window.clearInterval(
        studyTimerRef.current
      );

      studyTimerRef.current = null;
    }

    setLedOn(false);
    controlLed(false);

    setLastDetection(null);

    setStudyState("finished");
  };

  /* =====================================================
     LED ON / OFF
  ===================================================== */

  const toggleLed = () => {
    const next = !ledOn;

    setLedOn(next);

    controlLed(
      next,
      brightness
    );
  };

  /* =====================================================
     밝기 조절
  ===================================================== */

  const changeBrightness = (
    value: number
  ) => {
    setBrightness(value);

    if (ledOn) {
      controlLed(
        true,
        value
      );
    }
  };

  /* =====================================================
     감지 처리
  ===================================================== */

  function handleDetection(
    type: DetectionType
  ) {
    if (
      studyState !== "studying"
    ) {
      return;
    }

    const now = new Date();

    const log: DetectionLog = {
      type,
      time: now.toISOString(),
    };

    setDetectionLogs(
      (prev) => [
        ...prev,
        log,
      ]
    );

    /*
     * 감지 상태 저장
     * 이 값이 있을 때 빨간 경고 테두리가
     * 깜빡이면서 표시됨
     */
    setLastDetection(type);

    /* 졸음 감지 시 등받이 + 방석 진동 */
    if (
      type === "drowsiness"
    ) {
      controlVibration(
        "back"
      );

      controlVibration(
        "cushion"
      );
    }

    /*
     * 2.5초 후 경고 종료
     */
    window.setTimeout(() => {
      setLastDetection(null);
    }, 2500);
  }

  /* =====================================================
     개발자 테스트
  ===================================================== */

  const testPosture = () => {
    handleDetection(
      "posture"
    );
  };

  const testDrowsiness = () => {
    handleDetection(
      "drowsiness"
    );
  };

  const testBoth = () => {
    handleDetection(
      "posture"
    );

    handleDetection(
      "drowsiness"
    );
  };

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
    "calibrating"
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

              <div className="mb-7 text-[120px] font-black leading-none tracking-[-0.06em]">
                {calibrationSeconds}
              </div>

              <h1 className="text-[38px] font-black">
                편안한 자세를 잡아주세요
              </h1>

              <p className="mt-4 text-lg text-white/40">
                현재 자세를 기준 자세로 설정합니다.
              </p>

              <div className="mt-8 flex items-center gap-2 text-sm text-white/30">

                <span className="h-2 w-2 animate-pulse rounded-full bg-white/50" />

                자세를 유지해주세요

              </div>

            </div>

          </div>

        </div>

      </main>
    );
  }

  /* =====================================================
     STUDYING
  ===================================================== */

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
                  학습 중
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
              setStudySeconds(0);
              setStartTime(null);
              setEndTime(null);
              startTimeRef.current = null;
              setDetectionLogs([]);
              setLastDetection(null);
              setLedOn(true);
              setStudyState(
                "idle"
              );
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