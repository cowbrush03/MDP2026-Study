"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScenarioApi } from "../lib/scenario";
import { DEFAULT_SLEEP_AFTER_MS, SeatSleepController } from "./seatSleep";
import type { SleepTransition } from "./seatSleep";
import { DISTANCE_SLOT, parseSeatTelemetry } from "./studySeatEngine";
import type { StudyState } from "./studySeatEngine";

// NEXT_PUBLIC_SLEEP_MODE=0이면 절전 모드를 끈다.
const ENABLED = process.env.NEXT_PUBLIC_SLEEP_MODE !== "0";
const configured = Number(process.env.NEXT_PUBLIC_SLEEP_AFTER_SECONDS);
const SLEEP_AFTER_MS = Number.isFinite(configured) && configured > 0
  ? configured * 1000 : DEFAULT_SLEEP_AFTER_MS;

/** 시작·결과 화면에서 사람이 없으면 잠들고, 초음파와 카메라로 사람을 확인하면 깨어난다. */
export function useSeatSleep(
  onVision: ScenarioApi["onVision"], onSensor: ScenarioApi["onSensor"],
  connected: boolean, phase: StudyState,
  handlers: { onSleep: () => void; onWake: () => void },
) {
  const controller = useRef<SeatSleepController | null>(null);
  const [sleeping, setSleeping] = useState(false);
  const handlersRef = useRef(handlers);
  const phaseRef = useRef(phase);
  const connectedRef = useRef(connected);
  useEffect(() => { handlersRef.current = handlers; }, [handlers]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { connectedRef.current = connected; }, [connected]);

  const get = useCallback(() => {
    controller.current ??= new SeatSleepController(SLEEP_AFTER_MS, performance.now(), ENABLED);
    return controller.current;
  }, []);

  const apply = useCallback((transition: SleepTransition) => {
    if (transition === "sleep") {
      setSleeping(true);
      handlersRef.current.onSleep();
    } else if (transition === "wake") {
      setSleeping(false);
      handlersRef.current.onWake();
    }
  }, []);

  useEffect(() => onVision(null, (event) => {
    const telemetry = parseSeatTelemetry(event, new Date().toISOString());
    if (telemetry) get().receiveVision(telemetry.occupied, performance.now());
  }), [onVision, get]);

  useEffect(() => onSensor(DISTANCE_SLOT, (event) => {
    get().receiveDistance(event.number, performance.now());
  }), [onSensor, get]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      apply(get().update(performance.now(), phaseRef.current, connectedRef.current));
    }, 250);
    return () => window.clearInterval(timer);
  }, [apply, get]);

  /** 화면 터치: 잠들 시간을 다시 세고, 자고 있었다면 깨운다. */
  const activity = useCallback(() => apply(get().activity(performance.now())), [apply, get]);

  return { sleeping, activity };
}
