/** SEAT_TELEMETRY를 학습 세션으로 변환한다. 시각은 단조 증가하는 ms를 받는다. */
export type StudyState = "idle" | "calibrating" | "studying" | "paused" | "finished";
export type DetectionType = "posture" | "drowsiness";
export type FeedbackTarget = "BACKREST" | "SEAT_CUSHION";
// Pi slot_map.py와 같은 배치: 등받이 GPIO 18, 방석 GPIO 17 (BCM).
export const FEEDBACK_SLOTS: Record<FeedbackTarget, string> = {
  BACKREST: "actuator_02",
  SEAT_CUSHION: "actuator_03",
};

export function feedbackSlots(targets: FeedbackTarget[]): string[] {
  return [...new Set(targets.map((target) => FEEDBACK_SLOTS[target]))];
}

export interface DetectionLog { type: DetectionType; time: string }
export interface SeatTelemetry {
  occupied: boolean;
  faceVisible: boolean;
  calibrationId: string | null;
  calibrated: boolean;
  posture: boolean;
  drowsiness: boolean;
  time: string;
}
export interface VisionMessage {
  event_type?: string;
  label?: string | null;
  extra?: Record<string, unknown> | null;
  created_at?: string | null;
}

// Vision의 기본 전송 주기는 1초. 중계가 멈추면 마지막 값으로 계속 시간을 늘리지 않는다.
export const TELEMETRY_TIMEOUT_MS = 3000;
// 초음파 거리 센서 (pi/slot_map.py sensor_01). 얼굴이 안 보여도 이 거리 이하면 자리에 있다고 본다.
export const DISTANCE_SLOT = "sensor_01";
export const NEAR_DISTANCE_CM = 100;
// Pi는 0.5초마다 보고한다. 끊긴 센서의 마지막 값으로 착석을 판단하지 않는다.
export const DISTANCE_TIMEOUT_MS = 3000;
// 고개를 잠깐 돌린 것과 구분하려고 얼굴이 이 시간 이상 안 보일 때만 자세 경고를 띄운다.
export const FACE_LOST_WARNING_MS = 1500;
// 엎드림(얼굴 안 보임 + 초음파 가까움)은 이 시간까지만 착석으로 본다. 센서 앞에 가방이나
// 의자 등받이가 있어 사람이 떠나도 가깝게 잡히는 경우 학습 시간이 끝없이 늘지 않게 한다.
export const SLUMP_MAX_MS = 5 * 60 * 1000;
// 경고가 이어지는 동안 진동을 끊어서 반복하는 간격(ms). 한 번의 진동 길이는 page.tsx에서 정한다.
// Pi는 1초마다 명령을 읽어 가므로 쉬는 구간이 1초보다 충분히 길어야 끊김이 느껴진다.
export const FEEDBACK_REPEAT_MS: Record<FeedbackTarget, number> = {
  BACKREST: 3500,
  SEAT_CUSHION: 3000,
};

export function parseSeatTelemetry(event: VisionMessage, receivedAt: string): SeatTelemetry | null {
  const extra = event.extra;
  if (event.event_type !== "SEAT_TELEMETRY" || !extra
      || (extra.seat_id ?? event.label) !== "SEAT_01"
      || typeof extra.is_occupied !== "boolean"
      || typeof extra.drowsiness_detected !== "boolean"
      || !["GOOD", "TURTLE_NECK", "UNKNOWN"].includes(String(extra.posture_status))) return null;
  const reasons = Array.isArray(extra.posture_reasons) ? extra.posture_reasons : [];
  return {
    occupied: extra.is_occupied,
    faceVisible: typeof extra.face_visible === "boolean" ? extra.face_visible
      : !reasons.includes("FACE_NOT_VISIBLE") && extra.posture_status !== "UNKNOWN",
    calibrationId: typeof extra.calibration_id === "string" ? extra.calibration_id : null,
    calibrated: typeof extra.calibration_ready === "boolean" ? extra.calibration_ready
      : extra.posture_status === "GOOD" && !reasons.includes("CALIBRATING"),
    posture: extra.posture_status === "TURTLE_NECK",
    drowsiness: extra.drowsiness_detected,
    // 시작·종료 시각과 같은 시계(이 화면)를 써야 QR 저장 시 '시작과 종료 사이' 검사를 통과한다.
    // 백엔드 created_at은 다른 컴퓨터의 시계일 수 있어 기록 시각으로 쓰지 않는다.
    time: receivedAt,
  };
}

export class StudySeatSession {
  private phase: StudyState = "idle";
  private connected = false;
  private telemetry: SeatTelemetry | null = null;
  private seenAt = -Infinity;
  private advancedAt = 0;
  private elapsedMs = 0;
  private startTime: string | null = null;
  private endTime: string | null = null;
  private logs: DetectionLog[] = [];
  private active = { posture: false, drowsiness: false };
  private manual = new Set<DetectionType>();
  private manualUntil = 0;
  private calibrationId: string | null = null;
  private manualPause = false;
  private recalibrating = false;
  private distanceCm: number | null = null;
  private distanceAt = -Infinity;
  private faceMissingSince: number | null = null;
  private lastFeedbackAt: Record<DetectionType, number> = { posture: -Infinity, drowsiness: -Infinity };

  private fresh(now: number) {
    return this.connected && this.telemetry !== null && now - this.seenAt < TELEMETRY_TIMEOUT_MS;
  }

  private near(now: number) {
    return this.distanceCm !== null && this.distanceCm > 0 && this.distanceCm <= NEAR_DISTANCE_CM
      && now - this.distanceAt < DISTANCE_TIMEOUT_MS;
  }

  /** 얼굴이 안 보인 지 SLUMP_MAX_MS가 지나 엎드림을 더는 착석으로 보지 않는 상태 */
  private slumpExpired(now: number) {
    return this.faceMissingSince !== null && now - this.faceMissingSince >= SLUMP_MAX_MS;
  }

  /** 카메라에 얼굴은 안 보이지만 초음파 센서로는 가까이 앉아 있는 상태 (엎드림·고개 숙임). */
  private slumped(now: number) {
    return this.phase === "studying" && this.telemetry !== null && !this.telemetry.faceVisible
      && this.faceMissingSince !== null && now - this.faceMissingSince >= FACE_LOST_WARNING_MS
      && this.near(now) && !this.slumpExpired(now);
  }

  /** 비전이 자리 비움으로 판단해도 얼굴만 사라지고 거리가 가까우면 (최대 5분까지) 착석으로 본다. */
  private present(now: number) {
    const telemetry = this.telemetry;
    return Boolean(telemetry && (telemetry.occupied
      || (!telemetry.faceVisible && this.near(now) && !this.slumpExpired(now))));
  }

  tick(now: number) {
    if (this.phase === "studying" && this.connected && this.present(now)) {
      const until = Math.min(now, this.seenAt + TELEMETRY_TIMEOUT_MS);
      this.elapsedMs += Math.max(0, until - this.advancedAt);
    }
    this.advancedAt = now;
    if (this.phase === "studying" && (!this.fresh(now) || !this.present(now))) this.pause();
    if (!this.fresh(now)) this.active = { posture: false, drowsiness: false };
    return this.snapshot(now);
  }

  setConnected(connected: boolean, now: number) {
    this.tick(now);
    if (this.connected !== connected) {
      this.telemetry = null; // 재연결 후에는 새 텔레메트리가 와야 재개한다.
      this.active = { posture: false, drowsiness: false };
    }
    this.connected = connected;
    if (!connected && this.phase === "studying") this.pause();
  }

  private pause() {
    this.phase = "paused";
    this.manualPause = false;
    this.recalibrating = false;
    this.active = { posture: false, drowsiness: false };
    this.manual.clear();
    this.manualUntil = 0;
  }

  /** 사용자가 버튼으로 일시정지한다. 재개할 때는 자세를 다시 보정한다. */
  pauseManually(now: number) {
    this.tick(now);
    if (this.phase === "studying" || (this.phase === "calibrating" && this.startTime !== null)) {
      this.pause();
      this.manualPause = true;
    }
    return this.snapshot(now);
  }

  resume(now: number, requestId: string | null = null) {
    this.tick(now);
    if (this.phase === "paused" && this.fresh(now)
        && this.telemetry?.occupied && this.telemetry.faceVisible) {
      this.phase = "calibrating";
      this.calibrationId = requestId;
      this.manualPause = false;
      this.recalibrating = false;
      this.advancedAt = now;
    }
    return this.snapshot(now);
  }

  /** 학습 중 기준 자세를 다시 잡는다. 보정이 끝나면 학습 시간이 이어서 기록된다. */
  recalibrate(now: number, requestId: string | null = null) {
    this.tick(now);
    if (this.phase === "studying" && this.fresh(now)
        && this.telemetry?.occupied && this.telemetry.faceVisible) {
      this.phase = "calibrating";
      this.calibrationId = requestId;
      this.recalibrating = true;
      this.active = { posture: false, drowsiness: false };
      this.manual.clear();
      this.manualUntil = 0;
      this.advancedAt = now;
    }
    return this.snapshot(now);
  }

  start(now: number, requestId: string | null = null) {
    this.phase = "calibrating";
    this.calibrationId = requestId;
    this.elapsedMs = 0;
    this.startTime = this.endTime = null;
    this.logs = [];
    this.telemetry = null;
    this.active = { posture: false, drowsiness: false };
    this.manual.clear();
    this.manualUntil = 0;
    this.lastFeedbackAt = { posture: -Infinity, drowsiness: -Infinity };
    this.manualPause = false;
    this.recalibrating = false;
    this.faceMissingSince = null;
    this.advancedAt = now;
    return this.snapshot(now);
  }

  finish(now: number, time: string) {
    this.tick(now);
    this.phase = "finished";
    this.endTime = time;
    return this.snapshot(now);
  }

  reset(now: number) {
    this.start(now);
    this.phase = "idle";
    return this.snapshot(now);
  }

  receive(event: VisionMessage, now: number, receivedAt: string): FeedbackTarget[] {
    const telemetry = parseSeatTelemetry(event, receivedAt);
    if (!telemetry || !this.connected) return [];
    this.tick(now);
    this.telemetry = telemetry;
    this.seenAt = now;
    this.faceMissingSince = telemetry.faceVisible ? null : this.faceMissingSince ?? now;
    if (this.phase === "studying" && !this.present(now)) this.pause();
    if (this.phase === "calibrating" && telemetry.occupied && telemetry.faceVisible
        && telemetry.calibrated && telemetry.calibrationId === this.calibrationId) {
      this.phase = "studying";
      this.startTime ??= receivedAt;
      this.recalibrating = false;
    }
    return this.evaluate(now, telemetry.time);
  }

  /** 초음파 거리(cm) 보고. 얼굴이 사라진 뒤 가까이 있으면 자세 경고를 낸다. */
  receiveDistance(cm: number | null, now: number, receivedAt: string): FeedbackTarget[] {
    if (!this.connected || cm === null || !Number.isFinite(cm)) return [];
    this.distanceCm = cm;
    this.distanceAt = now;
    this.tick(now);
    if (!this.fresh(now)) return [];
    return this.evaluate(now, receivedAt);
  }

  private evaluate(now: number, time: string): FeedbackTarget[] {
    const telemetry = this.telemetry;
    if (!telemetry) return [];
    const studying = this.phase === "studying";
    const visible = studying && telemetry.occupied && telemetry.faceVisible;
    const warnings = {
      posture: (visible && telemetry.posture) || this.slumped(now),
      drowsiness: visible && telemetry.drowsiness,
    };
    const targets = new Set<FeedbackTarget>();
    for (const type of ["posture", "drowsiness"] as const) {
      if (warnings[type] && !this.active[type]) {
        this.logs = [...this.logs, { type, time }];
        targets.add(type === "posture" ? "BACKREST" : "SEAT_CUSHION");
        this.lastFeedbackAt[type] = now;
      }
      this.active[type] = warnings[type];
    }
    return [...targets];
  }

  /**
   * 자세·졸음 경고가 이어지는 동안 FEEDBACK_REPEAT_MS마다 다시 진동할 대상을 돌려준다.
   * 감지 기록(횟수)은 경고가 처음 시작될 때만 남긴다. 화면이 주기적으로 호출한다.
   */
  repeatFeedback(now: number): FeedbackTarget[] {
    if (this.phase !== "studying" || !this.fresh(now)) return [];
    const targets: FeedbackTarget[] = [];
    for (const type of ["posture", "drowsiness"] as const) {
      const target: FeedbackTarget = type === "posture" ? "BACKREST" : "SEAT_CUSHION";
      if (this.active[type] && now - this.lastFeedbackAt[type] >= FEEDBACK_REPEAT_MS[target]) {
        this.lastFeedbackAt[type] = now;
        targets.push(target);
      }
    }
    return targets;
  }

  inject(types: DetectionType[], now: number, time: string): FeedbackTarget[] {
    if (this.phase !== "studying") return [];
    if (now >= this.manualUntil) this.manual.clear();
    this.manualUntil = now + 2500;
    this.logs = [...this.logs, ...types.map((type) => ({ type, time }))];
    types.forEach((type) => this.manual.add(type));
    return [...new Set(types.map((type) => type === "posture" ? "BACKREST" as const : "SEAT_CUSHION" as const))];
  }

  snapshot(now: number) {
    const fresh = this.fresh(now);
    const counting = this.phase === "studying" && fresh && this.present(now);
    const slumped = fresh && this.slumped(now);
    const canResume = this.phase === "paused" && fresh
      && Boolean(this.telemetry?.occupied && this.telemetry.faceVisible);
    const posture = (fresh && this.active.posture) || (now < this.manualUntil && this.manual.has("posture"));
    const drowsiness = (fresh && this.active.drowsiness) || (now < this.manualUntil && this.manual.has("drowsiness"));
    const lastDetection: DetectionType | "both" | null = posture && drowsiness ? "both"
      : posture ? "posture" : drowsiness ? "drowsiness" : null;
    const status = !this.connected ? "백엔드 연결 대기 · 시간 일시정지"
      : !fresh ? "카메라 감지 대기 · 시간 일시정지"
      : this.phase === "paused" && this.manualPause ? (canResume ? "일시정지 중 · 학습 재개 버튼을 눌러 주세요"
        : "일시정지 중 · 자리에 앉아 카메라를 바라봐 주세요")
      : !this.present(now) ? (this.slumpExpired(now) && this.near(now)
        ? "얼굴이 5분 넘게 보이지 않아 자리 비움으로 처리했어요 · 시간 일시정지"
        : "자리 비움 · 시간 일시정지")
      : this.phase === "paused" ? (canResume ? "얼굴 확인됨 · 학습 재개 버튼을 눌러 주세요"
        : "얼굴 확인 대기 · 시간 일시정지")
      : this.phase === "calibrating" ? "정면을 바라보고 자세 보정이 끝날 때까지 기다려 주세요"
      : slumped ? "얼굴이 보이지 않아요 · 자세를 바로 해 주세요"
      : "착석 감지 · 학습 시간 기록 중";
    return {
      studyState: this.phase, studySeconds: Math.floor(this.elapsedMs / 1000),
      startTime: this.startTime, endTime: this.endTime, detectionLogs: this.logs,
      lastDetection, counting, canResume, status,
      resuming: this.phase === "calibrating" && this.startTime !== null,
      recalibrating: this.phase === "calibrating" && this.recalibrating,
      manualPause: this.phase === "paused" && this.manualPause,
      slumped,
      canRecalibrate: this.phase === "studying" && fresh
        && Boolean(this.telemetry?.occupied && this.telemetry.faceVisible),
    };
  }
}
