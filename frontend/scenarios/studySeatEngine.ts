/** SEAT_TELEMETRY를 학습 세션으로 변환한다. 시각은 단조 증가하는 ms를 받는다. */
export type StudyState = "idle" | "calibrating" | "studying" | "finished";
export type DetectionType = "posture" | "drowsiness";
export type FeedbackTarget = "BACKREST" | "SEAT_CUSHION";
export interface DetectionLog { type: DetectionType; time: string }
export interface SeatTelemetry {
  occupied: boolean;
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
    calibrated: extra.posture_status === "GOOD" && !reasons.includes("CALIBRATING"),
    posture: extra.posture_status === "TURTLE_NECK",
    drowsiness: extra.drowsiness_detected,
    time: event.created_at && Number.isFinite(Date.parse(event.created_at))
      ? new Date(event.created_at).toISOString() : receivedAt,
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

  private fresh(now: number) {
    return this.connected && this.telemetry !== null && now - this.seenAt < TELEMETRY_TIMEOUT_MS;
  }

  tick(now: number) {
    if (this.phase === "studying" && this.connected && this.telemetry?.occupied) {
      const until = Math.min(now, this.seenAt + TELEMETRY_TIMEOUT_MS);
      this.elapsedMs += Math.max(0, until - this.advancedAt);
    }
    this.advancedAt = now;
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
  }

  start(now: number) {
    this.phase = "calibrating";
    this.elapsedMs = 0;
    this.startTime = this.endTime = null;
    this.logs = [];
    this.telemetry = null;
    this.active = { posture: false, drowsiness: false };
    this.manual.clear();
    this.manualUntil = 0;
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
    if (this.phase === "calibrating" && telemetry.occupied && telemetry.calibrated) {
      this.phase = "studying";
      this.startTime = receivedAt;
    }
    const targets = new Set<FeedbackTarget>();
    for (const type of ["posture", "drowsiness"] as const) {
      const warning = this.phase === "studying" && telemetry.occupied && telemetry[type];
      if (warning && !this.active[type]) {
        this.logs = [...this.logs, { type, time: telemetry.time }];
        targets.add(type === "posture" ? "BACKREST" : "SEAT_CUSHION");
      }
      this.active[type] = warning;
    }
    return [...targets];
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
    const counting = this.phase === "studying" && fresh && Boolean(this.telemetry?.occupied);
    const posture = (fresh && this.active.posture) || (now < this.manualUntil && this.manual.has("posture"));
    const drowsiness = (fresh && this.active.drowsiness) || (now < this.manualUntil && this.manual.has("drowsiness"));
    const lastDetection: DetectionType | "both" | null = posture && drowsiness ? "both"
      : posture ? "posture" : drowsiness ? "drowsiness" : null;
    const status = !this.connected ? "백엔드 연결 대기 · 시간 일시정지"
      : !fresh ? "카메라 감지 대기 · 시간 일시정지"
      : !this.telemetry?.occupied ? "자리 비움 · 시간 일시정지"
      : this.phase === "calibrating" ? "정면을 바라보고 자세 보정이 끝날 때까지 기다려 주세요"
      : "착석 감지 · 학습 시간 기록 중";
    return {
      studyState: this.phase, studySeconds: Math.floor(this.elapsedMs / 1000),
      startTime: this.startTime, endTime: this.endTime, detectionLogs: this.logs,
      lastDetection, counting, status,
    };
  }
}
