"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { StudySeatScreen } from "../components/study-seat/StudySeatScreen";

import { useScenario } from "../lib/scenario";
import { LatestCommandQueue } from "../lib/latestCommandQueue";
import { SeatLightMemory } from "../scenarios/seatLightMemory";

import { useStudySeat } from "../scenarios/useStudySeat";
import { useStudyResult } from "../scenarios/useStudyResult";
import type { FeedbackTarget } from "../scenarios/studySeatEngine";
import { FEEDBACK_SLOTS, feedbackSlots } from "../scenarios/studySeatEngine";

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
    for (const slot of feedbackSlots(targets)) {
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
    studyState, studySeconds, detectionLogs, lastDetection,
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
    for (const slot of Object.values(FEEDBACK_SLOTS)) {
      void setActuator(slot, "off")
        .then((ok) => { if (!ok) setControlError("진동 종료 요청에 실패했습니다."); })
        .catch(() => setControlError("진동 장치와 통신할 수 없습니다."));
    }
  };

  const result = useStudyResult();

  const startStudy = () => {
    result.clear();
    pausedLight.current.clear();
    setControlError(null);
    start();
    setLedOn(true);
    controlLed(true);
  };

  const finishStudy = () => {
    pausedLight.current.clear();
    const snapshot = finish();
    const end = snapshot.endTime!;
    const start = snapshot.startTime || end;
    result.save({
      type: "smart_seat_study_result", version: 1,
      study_date: new Date(start).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }),
      start_time: start, end_time: end, total_study_seconds: snapshot.studySeconds,
      posture_warning_count: snapshot.detectionLogs.filter((log) => log.type === "posture").length,
      drowsiness_count: snapshot.detectionLogs.filter((log) => log.type === "drowsiness").length,
      detection_logs: snapshot.detectionLogs,
    });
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

  return <StudySeatScreen
    session={{ studyState, studySeconds, counting, canResume, resuming, status, lastDetection }}
    connected={connected} currentTime={currentTime}
    light={{ on: ledOn, brightness, toggle: toggleLed, change: changeBrightness }}
    controlError={controlError} calibrationError={calibrationError}
    postureCount={postureCount} drowsinessCount={drowsinessCount} qrUrl={result.qrUrl}
    resultSaving={result.saving} resultError={result.error} resultExpiresAt={result.expiresAt} onResultRetry={result.retry}
    onStart={startStudy} onResume={resumeStudy} onFinish={finishStudy} onRetry={retryCalibration}
    onTest={inject}
    onCancel={() => {
      reset();
      setLedOn(false);
      controlLed(false);
      stopVibration();
    }}
    onReset={() => {
      result.clear();
      reset();
      setLedOn(true);
      setControlError(null);
    }}
  />;
}
