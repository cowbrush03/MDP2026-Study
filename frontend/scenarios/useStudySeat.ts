"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScenarioApi } from "../lib/scenario";
import { StudySeatSession } from "./studySeatEngine";
import type { DetectionType, FeedbackTarget } from "./studySeatEngine";

export function useStudySeat(
  onVision: ScenarioApi["onVision"], connected: boolean,
  feedback: (targets: FeedbackTarget[]) => void,
) {
  const session = useRef(new StudySeatSession());
  const [state, setState] = useState(() => new StudySeatSession().snapshot(0));

  useEffect(() => {
    session.current.setConnected(connected, performance.now());
  }, [connected]);

  useEffect(() => onVision(null, (event) => {
    const now = performance.now();
    const targets = session.current.receive(event, now, new Date().toISOString());
    setState(session.current.snapshot(now));
    if (targets.length) feedback(targets);
  }), [onVision, feedback]);

  useEffect(() => {
    const timer = window.setInterval(() => setState(session.current.tick(performance.now())), 200);
    return () => window.clearInterval(timer);
  }, []);

  const start = useCallback(() => setState(session.current.start(performance.now())), []);
  const finish = useCallback(() => {
    setState(session.current.finish(performance.now(), new Date().toISOString()));
  }, []);
  const reset = useCallback(() => setState(session.current.reset(performance.now())), []);
  const inject = useCallback((types: DetectionType[]) => {
    const now = performance.now();
    const targets = session.current.inject(types, now, new Date().toISOString());
    setState(session.current.snapshot(now));
    if (targets.length) feedback(targets);
  }, [feedback]);

  return { ...state, start, finish, reset, inject };
}
