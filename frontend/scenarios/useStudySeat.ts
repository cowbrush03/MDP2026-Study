"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScenarioApi } from "../lib/scenario";
import { apiFetch } from "../lib/api";
import { DISTANCE_SLOT, StudySeatSession } from "./studySeatEngine";
import type { DetectionType, FeedbackTarget } from "./studySeatEngine";

export function useStudySeat(
  onVision: ScenarioApi["onVision"], onSensor: ScenarioApi["onSensor"], connected: boolean,
  feedback: (targets: FeedbackTarget[]) => void,
) {
  const session = useRef(new StudySeatSession());
  const [state, setState] = useState(() => new StudySeatSession().snapshot(0));
  const [calibrationError, setCalibrationError] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);
  const feedbackRef = useRef(feedback);
  useEffect(() => { feedbackRef.current = feedback; }, [feedback]);

  const requestCalibration = useCallback(async (id: string) => {
    setCalibrationError(null);
    const result = await apiFetch("/api/vision/seats/SEAT_01/calibration", {
      method: "POST", body: JSON.stringify({ request_id: id }),
    });
    if (requestId.current === id && !result.ok)
      setCalibrationError(result.errorMessage ?? "보정 요청에 실패했습니다.");
  }, []);

  const newRequestId = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };

  useEffect(() => {
    session.current.setConnected(connected, performance.now());
  }, [connected]);

  useEffect(() => onVision(null, (event) => {
    const now = performance.now();
    const targets = session.current.receive(event, now, new Date().toISOString());
    setState(session.current.snapshot(now));
    if (targets.length) feedback(targets);
  }), [onVision, feedback]);

  useEffect(() => onSensor(DISTANCE_SLOT, (event) => {
    const now = performance.now();
    const targets = session.current.receiveDistance(event.number, now, new Date().toISOString());
    setState(session.current.snapshot(now));
    if (targets.length) feedback(targets);
  }), [onSensor, feedback]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = performance.now();
      setState(session.current.tick(now));
      // 경고가 이어지면 진동을 끊어서 반복한다 (감지 횟수는 늘리지 않음).
      const targets = session.current.repeatFeedback(now);
      if (targets.length) feedbackRef.current(targets);
    }, 200);
    return () => window.clearInterval(timer);
  }, []);

  const start = useCallback(() => {
    const id = newRequestId();
    requestId.current = id;
    setState(session.current.start(performance.now(), id));
    void requestCalibration(id);
  }, [requestCalibration]);
  const resume = useCallback(() => {
    if (!session.current.snapshot(performance.now()).canResume) return false;
    const id = newRequestId();
    const next = session.current.resume(performance.now(), id);
    setState(next);
    if (next.studyState === "calibrating") {
      requestId.current = id;
      void requestCalibration(id);
    }
    return next.studyState === "calibrating";
  }, [requestCalibration]);
  const pause = useCallback(() => {
    requestId.current = null;
    setCalibrationError(null);
    setState(session.current.pauseManually(performance.now()));
  }, []);
  const recalibrate = useCallback(() => {
    if (!session.current.snapshot(performance.now()).canRecalibrate) return false;
    const id = newRequestId();
    const next = session.current.recalibrate(performance.now(), id);
    setState(next);
    if (next.studyState === "calibrating") {
      requestId.current = id;
      void requestCalibration(id);
    }
    return next.studyState === "calibrating";
  }, [requestCalibration]);
  const retryCalibration = useCallback(() => {
    if (requestId.current) void requestCalibration(requestId.current);
  }, [requestCalibration]);
  const finish = useCallback(() => {
    const result = session.current.finish(performance.now(), new Date().toISOString());
    setState(result);
    return result;
  }, []);
  const reset = useCallback(() => setState(session.current.reset(performance.now())), []);
  const inject = useCallback((types: DetectionType[]) => {
    const now = performance.now();
    const targets = session.current.inject(types, now, new Date().toISOString());
    setState(session.current.snapshot(now));
    if (targets.length) feedback(targets);
  }, [feedback]);

  return {
    ...state, calibrationError, retryCalibration, start, pause, resume, recalibrate, finish, reset, inject,
  };
}
