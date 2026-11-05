"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { StudySeatScreen } from "../components/study-seat/StudySeatScreen";

import { useScenario } from "../lib/scenario";
import { LatestCommandQueue } from "../lib/latestCommandQueue";
import { SeatLightMemory } from "../scenarios/seatLightMemory";

import { useStudySeat } from "../scenarios/useStudySeat";
import type { FeedbackTarget } from "../scenarios/studySeatEngine";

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
    if (!ledOn) return;
    setBrightness(value);
    controlLed(true, value);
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

  return <StudySeatScreen
    session={{ studyState, studySeconds, counting, canResume, resuming, status, lastDetection }}
    connected={connected} currentTime={currentTime}
    light={{ on: ledOn, brightness, toggle: toggleLed, change: changeBrightness }}
    controlError={controlError} calibrationError={calibrationError}
    postureCount={postureCount} drowsinessCount={drowsinessCount} qrUrl={qrUrl}
    onStart={startStudy} onResume={resumeStudy} onFinish={finishStudy} onRetry={retryCalibration}
    onTest={inject}
    onCancel={() => {
      reset();
      setLedOn(false);
      controlLed(false);
      stopVibration();
    }}
    onReset={() => {
      reset();
      setLedOn(true);
      setControlError(null);
    }}
  />;
}
