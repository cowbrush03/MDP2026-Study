import type { StudyState } from "./studySeatEngine";

export interface LightPreference { on: boolean; level: number }

/** 자동 소등 후에도 같은 학습 화면에서 일시정지 직전의 조명 설정을 유지한다. */
export class SeatLightMemory {
  private saved: LightPreference | null = null;

  observe(phase: StudyState, current: LightPreference) {
    if (phase === "paused" && this.saved === null) this.saved = { ...current };
    if (phase === "studying" || phase === "idle" || phase === "finished") this.clear();
  }

  forResume(): LightPreference | null {
    return this.saved ? { ...this.saved } : null;
  }

  clear() { this.saved = null; }
}
