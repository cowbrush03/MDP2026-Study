/**
 * 학습 좌석 절전 모드 판단. 시각은 단조 증가하는 ms(performance.now)를 받는다.
 *
 * - 잠들기: 시작 화면이나 결과 화면에서 카메라에 사람이 SLEEP_AFTER 동안 보이지 않을 때.
 *   학습 중(보정·일시정지 포함)에는 잠들지 않는다. 학습 중 자리 비움은 기존 일시정지가 맡는다.
 * - 깨어나기: 초음파 거리가 가깝고(NEAR_DISTANCE_CM 이하) 카메라도 사람을 확인한 상태가
 *   WAKE_CONFIRM_MS 동안 이어질 때. 거리 센서 보고가 한 번도 없으면 카메라만으로 판단한다.
 *   화면을 터치해도 바로 깨어난다.
 * - 초음파만 가까운 것(센서 앞 물건)으로는 깨어나지도, 잠들지 않고 버티지도 않는다.
 */
import { DISTANCE_TIMEOUT_MS, NEAR_DISTANCE_CM, TELEMETRY_TIMEOUT_MS } from "./studySeatEngine.ts";
import type { StudyState } from "./studySeatEngine.ts";

export const DEFAULT_SLEEP_AFTER_MS = 60_000;
export const WAKE_CONFIRM_MS = 1000;
export type SleepTransition = "sleep" | "wake" | null;

const SLEEPABLE: StudyState[] = ["idle", "finished"];

export class SeatSleepController {
  private sleeping = false;
  private lastPresenceAt: number;
  private occupied = false;
  private visionAt = -Infinity;
  private distanceCm: number | null = null;
  private distanceAt = -Infinity;
  private distanceSeen = false;
  private wakeSince: number | null = null;
  private readonly sleepAfterMs: number;
  private readonly enabled: boolean;

  constructor(sleepAfterMs = DEFAULT_SLEEP_AFTER_MS, now = 0, enabled = true) {
    this.sleepAfterMs = sleepAfterMs;
    this.lastPresenceAt = now;
    this.enabled = enabled;
  }

  get isSleeping() { return this.sleeping; }

  receiveVision(occupied: boolean, now: number) {
    this.occupied = occupied;
    this.visionAt = now;
  }

  receiveDistance(cm: number | null, now: number) {
    if (cm === null || !Number.isFinite(cm)) return;
    this.distanceCm = cm;
    this.distanceAt = now;
    this.distanceSeen = true;
  }

  /** 화면 터치. 잠들기까지의 시간을 다시 세고, 자고 있었다면 깨운다. */
  activity(now: number): SleepTransition {
    this.lastPresenceAt = now;
    this.wakeSince = null;
    if (!this.sleeping) return null;
    this.sleeping = false;
    return "wake";
  }

  private seen(now: number) {
    return this.occupied && now - this.visionAt < TELEMETRY_TIMEOUT_MS;
  }

  private near(now: number) {
    return this.distanceCm !== null && this.distanceCm > 0 && this.distanceCm <= NEAR_DISTANCE_CM
      && now - this.distanceAt < DISTANCE_TIMEOUT_MS;
  }

  update(now: number, phase: StudyState, connected: boolean): SleepTransition {
    if (!this.enabled) return null;
    if (!SLEEPABLE.includes(phase)) {
      // 학습이 진행 중이면 잠들지 않고, 끝난 시점부터 다시 센다.
      this.lastPresenceAt = now;
      this.wakeSince = null;
      if (!this.sleeping) return null;
      this.sleeping = false;
      return "wake";
    }
    if (!this.sleeping) {
      // 연결이 끊기면 사람을 확인할 수 없으니 잠들지 않는다 (깨울 방법이 터치뿐이 된다).
      if (!connected || this.seen(now)) {
        this.lastPresenceAt = now;
        return null;
      }
      if (now - this.lastPresenceAt < this.sleepAfterMs) return null;
      this.sleeping = true;
      this.wakeSince = null;
      return "sleep";
    }
    const confirmed = this.seen(now) && (!this.distanceSeen || this.near(now));
    if (!confirmed) {
      this.wakeSince = null;
      return null;
    }
    this.wakeSince ??= now;
    if (now - this.wakeSince < WAKE_CONFIRM_MS) return null;
    this.sleeping = false;
    this.wakeSince = null;
    this.lastPresenceAt = now;
    return "wake";
  }
}
