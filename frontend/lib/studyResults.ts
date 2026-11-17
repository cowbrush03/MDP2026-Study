export interface StudyResultPayload {
  type: "smart_seat_study_result";
  version: 1;
  study_date: string;
  start_time: string;
  end_time: string;
  total_study_seconds: number;
  drowsiness_count: number;
  posture_warning_count: number;
  detection_logs: { time: string; type: "posture" | "drowsiness" }[];
}

export interface StudyResultReference { result_id: string; expires_at: string }
export interface PublicStudyResult extends StudyResultReference { result: StudyResultPayload }

// UUID v4 works on local HTTP/LAN too (randomUUID requires a secure context).
export function createResultRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function studyResultUrl(origin: string, resultId: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(resultId)) throw new Error("잘못된 결과 ID입니다.");
  const base = new URL(origin);
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password)
    throw new Error("결과 조회 주소를 확인해 주세요.");
  // Fragment keeps the bearer-like result ID out of page request logs/referrers.
  return new URL(`/results#${resultId}`, base.origin).href;
}

export function resultIdFromHash(hash: string): string | null {
  const value = hash.startsWith("#") ? hash.slice(1) : hash;
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
