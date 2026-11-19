// frontend에서 node --experimental-strip-types --test scenarios/studySeatEngine.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { feedbackSlots, parseSeatTelemetry, StudySeatSession } from "./studySeatEngine.ts";
import type { VisionMessage } from "./studySeatEngine.ts";

const at = "2026-11-03T07:00:00.000Z";
function telemetry(extra: Record<string, unknown> = {}): VisionMessage {
  return {
    event_type: "SEAT_TELEMETRY", label: "SEAT_01", created_at: at,
    extra: { seat_id: "SEAT_01", is_occupied: true, drowsiness_detected: false,
      posture_status: "GOOD", posture_reasons: [], ...extra },
  };
}
function session() {
  const state = new StudySeatSession();
  state.setConnected(true, 0);
  state.start(0);
  return state;
}

test("실제 비전 상태가 자세·졸음별 모터 슬롯으로 이어지고 지속 경고는 재전송하지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  const slots = (extra: Record<string, unknown>, now: number) =>
    feedbackSlots(state.receive(telemetry(extra), now, at));
  assert.deepEqual(slots({ posture_status: "TURTLE_NECK" }, 100), ["actuator_02"]);
  assert.deepEqual(slots({ drowsiness_detected: true }, 200), ["actuator_03"]);
  slots({}, 300);
  const both = { posture_status: "TURTLE_NECK", drowsiness_detected: true };
  assert.deepEqual(slots(both, 400), ["actuator_02", "actuator_03"]);
  assert.deepEqual(slots(both, 500), []);
  assert.deepEqual(slots({ ...both, is_occupied: false }, 600), []);
  assert.deepEqual(feedbackSlots(["BACKREST", "BACKREST", "SEAT_CUSHION"]),
    ["actuator_02", "actuator_03"]);
});

test("타 좌석/다른 이벤트/잘못된 계약은 무시하고 졸음·자세를 독립 해석한다", () => {
  assert.equal(parseSeatTelemetry(telemetry({ seat_id: "SEAT_02" }), at), null);
  assert.equal(parseSeatTelemetry({ event_type: "posture" }, at), null);
  assert.equal(parseSeatTelemetry(telemetry({ is_occupied: "true" }), at), null);
  const value = parseSeatTelemetry(telemetry({ posture_status: "TURTLE_NECK", drowsiness_detected: true }), at);
  assert.equal(value?.posture, true);
  assert.equal(value?.drowsiness, true);
});

test("5초가 지나도 실제 보정이 끝나지 않으면 시작하지 않는다", () => {
  const state = session();
  state.receive(telemetry({ posture_status: "UNKNOWN", posture_reasons: ["CALIBRATING"] }), 1000, at);
  assert.equal(state.tick(6000).studyState, "calibrating");
  state.receive(telemetry({ is_occupied: false }), 7000, at);
  assert.equal(state.snapshot(7000).studyState, "calibrating");
  state.receive(telemetry(), 8000, at);
  assert.equal(state.snapshot(8000).studyState, "studying");
  assert.equal(state.snapshot(8000).startTime, at);
  assert.equal(state.snapshot(8000).studySeconds, 0);
});

test("착석 구간만 합산하고 종료 시 벽시계 경과 시간으로 덮어쓰지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receive(telemetry(), 2000, at);
  state.receive(telemetry({ is_occupied: false }), 2500, at);
  assert.equal(state.tick(10000).studySeconds, 2);
  state.receive(telemetry(), 11000, at);
  state.resume(11000);
  state.receive(telemetry(), 11000, at);
  assert.equal(state.finish(12500, "2026-11-03T07:00:12.500Z").studySeconds, 4);
  assert.equal(state.tick(20000).studySeconds, 4);
});

test("신호가 멈추면 유효기간까지만 누적하고 이후 시간을 소급하지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  assert.equal(state.tick(10000).studySeconds, 3);
  assert.equal(state.snapshot(10000).counting, false);
  state.receive(telemetry(), 11000, at);
  assert.equal(state.snapshot(11000).studyState, "paused");
  assert.equal(state.snapshot(11000).counting, false);
  state.resume(11000);
  state.receive(telemetry(), 11000, at);
  assert.equal(state.tick(12000).studySeconds, 4);
});

test("WebSocket 재연결만으로는 재개하지 않고 새 감지를 기다린다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.setConnected(false, 1000);
  assert.equal(state.tick(7000).studySeconds, 1);
  state.setConnected(true, 8000);
  assert.equal(state.tick(10000).studySeconds, 1);
  state.receive(telemetry(), 11000, at);
  assert.equal(state.snapshot(11000).studyState, "paused");
  state.resume(11000);
  state.receive(telemetry(), 11000, at);
  assert.equal(state.tick(12000).studySeconds, 2);
});

test("같은 구독 콜백이 세션 시작 후에도 현재 상태로 처리하고 경고 시작만 기록한다", () => {
  const state = new StudySeatSession();
  state.setConnected(true, 0);
  const subscribed = (event: VisionMessage, now: number) => state.receive(event, now, at);
  subscribed(telemetry({ drowsiness_detected: true }), 0);
  assert.equal(state.snapshot(0).detectionLogs.length, 0);
  state.start(100);
  subscribed(telemetry(), 200);
  const warning = telemetry({ drowsiness_detected: true, posture_status: "TURTLE_NECK" });
  assert.deepEqual(subscribed(warning, 300), ["BACKREST", "SEAT_CUSHION"]);
  assert.deepEqual(subscribed(warning, 400), []);
  assert.equal(state.snapshot(400).detectionLogs.length, 2);
  assert.equal(state.snapshot(400).lastDetection, "both");
  subscribed(telemetry(), 500);
  assert.deepEqual(subscribed(warning, 600), ["BACKREST", "SEAT_CUSHION"]);
  assert.equal(state.snapshot(600).detectionLogs.length, 4);
  state.finish(700, at);
  assert.deepEqual(subscribed(warning, 800), []);
  assert.equal(state.snapshot(800).detectionLogs.length, 4);
});

test("자세 보정·유휴·부재 중에는 경고 로그와 진동을 만들지 않는다", () => {
  const state = session();
  assert.deepEqual(state.receive(telemetry({ posture_status: "TURTLE_NECK" }), 0, at), []);
  state.receive(telemetry(), 100, at);
  assert.deepEqual(state.receive(telemetry({ is_occupied: false, drowsiness_detected: true }), 200, at), []);
  assert.deepEqual(state.snapshot(200).detectionLogs, []);
});

test("일시정지 버튼은 시간을 멈추고 재개 시 자세를 다시 보정한다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  const paused = state.pauseManually(2000);
  assert.equal(paused.studyState, "paused");
  assert.equal(paused.manualPause, true);
  assert.equal(paused.studySeconds, 2);
  state.receive(telemetry(), 2500, at);
  assert.equal(state.tick(5000).studySeconds, 2);
  assert.equal(state.snapshot(5000).canResume, true);
  assert.equal(state.resume(5000, "resume-1").studyState, "calibrating");
  state.receive(telemetry({ calibration_id: "old", calibration_ready: true }), 5500, at);
  assert.equal(state.snapshot(5500).studyState, "calibrating");
  state.receive(telemetry({ calibration_id: "resume-1", calibration_ready: true }), 6000, at);
  assert.equal(state.snapshot(6000).studyState, "studying");
  assert.equal(state.snapshot(6000).manualPause, false);
  assert.equal(state.tick(7000).studySeconds, 3);
});

test("학습 중 자세 재보정은 기준을 새로 잡은 뒤 같은 세션을 이어간다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receive(telemetry({ posture_status: "TURTLE_NECK" }), 1000, at);
  assert.equal(state.snapshot(1000).canRecalibrate, true);
  const recal = state.recalibrate(2000, "recal-1");
  assert.equal(recal.studyState, "calibrating");
  assert.equal(recal.recalibrating, true);
  assert.equal(recal.lastDetection, null);
  state.receive(telemetry({ calibration_id: "recal-1", calibration_ready: true }), 3000, at);
  const after = state.snapshot(3000);
  assert.equal(after.studyState, "studying");
  assert.equal(after.recalibrating, false);
  assert.equal(after.startTime, at);
  assert.equal(after.detectionLogs.length, 1);
  assert.equal(state.tick(4000).studySeconds, 3);
});

test("얼굴이 보이지 않을 때는 자세 재보정을 시작하지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receive(telemetry({ face_visible: false, posture_status: "UNKNOWN",
    posture_reasons: ["FACE_NOT_VISIBLE"] }), 500, at);
  assert.equal(state.snapshot(500).canRecalibrate, false);
  assert.equal(state.recalibrate(600, "x").studyState, "studying");
});

const faceLost = (occupied: boolean) => telemetry({ is_occupied: occupied, face_visible: false,
  posture_status: "UNKNOWN", posture_reasons: ["FACE_NOT_VISIBLE"] });

test("얼굴이 사라져도 초음파 거리가 100cm 이하이면 자세 경고를 띄우고 학습을 이어간다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receiveDistance(60, 500, at);
  assert.deepEqual(state.receive(faceLost(true), 1000, at), []);
  assert.deepEqual(state.receiveDistance(60, 2000, at), []);
  assert.deepEqual(state.receiveDistance(65, 2500, at), ["BACKREST"]);
  const warned = state.snapshot(2500);
  assert.equal(warned.lastDetection, "posture");
  assert.equal(warned.slumped, true);
  assert.equal(warned.detectionLogs.length, 1);
  // 비전이 자리 비움으로 넘겨도 거리가 가까우면 일시정지하지 않고 경고를 다시 보내지 않는다.
  state.receive(faceLost(true), 3500, at);
  assert.deepEqual(state.receive(faceLost(false), 4500, at), []);
  state.receiveDistance(70, 4600, at);
  const kept = state.tick(5000);
  assert.equal(kept.studyState, "studying");
  assert.equal(kept.counting, true);
  assert.equal(kept.studySeconds, 5);
  // 얼굴이 돌아오면 경고가 풀린다.
  state.receive(telemetry(), 5200, at);
  assert.equal(state.snapshot(5200).lastDetection, null);
});

test("얼굴이 사라지고 거리가 멀거나 센서가 없으면 기존처럼 자리 비움으로 일시정지한다", () => {
  const far = session();
  far.receive(telemetry(), 0, at);
  far.receive(faceLost(true), 1000, at);
  assert.deepEqual(far.receiveDistance(150, 3000, at), []);
  far.receive(faceLost(false), 4000, at);
  assert.equal(far.snapshot(4000).studyState, "paused");
  assert.deepEqual(far.snapshot(4000).detectionLogs, []);

  const none = session();
  none.receive(telemetry(), 0, at);
  none.receive(faceLost(true), 1000, at);
  none.receive(faceLost(false), 4000, at);
  assert.equal(none.snapshot(4000).studyState, "paused");
});

test("거리 센서 값이 끊기면 가까웠던 마지막 값으로 착석을 유지하지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receiveDistance(60, 500, at);
  state.receive(faceLost(true), 2000, at);
  state.receive(faceLost(false), 3000, at);
  assert.equal(state.snapshot(3000).studyState, "studying");
  state.receive(faceLost(false), 3600, at);
  assert.equal(state.snapshot(3600).studyState, "paused");
});

test("백엔드 시계가 어긋나도 감지 시각은 화면 시계 기준으로 시작과 종료 사이에 있다", () => {
  const state = session();
  const screen = (seconds: number) => new Date(Date.parse(at) + seconds * 1000).toISOString();
  const serverAhead = (extra: Record<string, unknown> = {}) =>
    ({ ...telemetry(extra), created_at: screen(600) });
  state.receive(serverAhead(), 0, screen(0));
  state.receive(serverAhead({ posture_status: "TURTLE_NECK" }), 1000, screen(1));
  const done = state.finish(2000, screen(2));
  assert.equal(done.detectionLogs.length, 1);
  const time = Date.parse(done.detectionLogs[0].time);
  assert.ok(Date.parse(done.startTime!) <= time && time <= Date.parse(done.endTime!));
});

test("세션 재시작 시 로그·순공 시간·경고를 초기화한다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.inject(["posture", "drowsiness"], 500, at);
  state.tick(2000);
  const reset = state.reset(2100);
  assert.equal(reset.studyState, "idle");
  assert.equal(reset.studySeconds, 0);
  assert.equal(reset.lastDetection, null);
  assert.deepEqual(reset.detectionLogs, []);
});


test("자리 비움 후 얼굴이 돌아와도 버튼 전에는 재개하지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receive(telemetry({ is_occupied: false, face_visible: false }), 1000, at);
  assert.equal(state.snapshot(1000).studyState, "paused");
  assert.equal(state.resume(1100).studyState, "paused");
  assert.deepEqual(state.receive(telemetry({ posture_status: "TURTLE_NECK" }), 2000, at), []);
  assert.equal(state.snapshot(2000).canResume, true);
  assert.equal(state.tick(2500).studySeconds, 1);
  assert.equal(state.resume(2500).studyState, "calibrating");
  state.receive(telemetry(), 2500, at);
  assert.equal(state.tick(3500).studySeconds, 2);
  assert.deepEqual(state.snapshot(3500).detectionLogs, []);
  assert.equal(state.snapshot(3500).startTime, at);
});

test("얼굴 미검출 유예 중에는 자세 경고 없이 유지하고 부재 확정 시 멈춘다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  assert.deepEqual(state.receive(telemetry({ face_visible: false,
    posture_status: "UNKNOWN", posture_reasons: ["FACE_NOT_VISIBLE"] }), 1000, at), []);
  assert.equal(state.snapshot(1000).studyState, "studying");
  state.receive(telemetry({ is_occupied: false, face_visible: false,
    posture_status: "UNKNOWN", posture_reasons: ["FACE_NOT_VISIBLE"] }), 2000, at);
  assert.equal(state.snapshot(2000).studyState, "paused");
  assert.equal(state.snapshot(2000).canResume, false);
  assert.deepEqual(state.inject(["posture"], 2100, at), []);
});

test("시작과 재개 모두 요청한 보정의 완료 신호만 수락한다", () => {
  const state = new StudySeatSession();
  state.setConnected(true, 0);
  state.start(0, "first");
  state.receive(telemetry({ calibration_id: "old", calibration_ready: true }), 100, at);
  assert.equal(state.snapshot(100).studyState, "calibrating");
  state.receive(telemetry({ calibration_id: "first", calibration_ready: false }), 200, at);
  assert.equal(state.snapshot(200).studyState, "calibrating");
  state.receive(telemetry({ calibration_id: "first", calibration_ready: true }), 300, at);
  state.inject(["posture"], 400, at);
  state.receive(telemetry({ is_occupied: false }), 1300, at);
  state.receive(telemetry(), 1400, at);
  assert.equal(state.resume(1400, "second").resuming, true);
  state.receive(telemetry({ calibration_id: "first", calibration_ready: true }), 1500, at);
  assert.equal(state.snapshot(1500).studyState, "calibrating");
  assert.equal(state.snapshot(1500).studySeconds, 1);
  state.receive(telemetry({ calibration_id: "second", calibration_ready: true }), 2500, at);
  assert.equal(state.snapshot(2500).studyState, "studying");
  assert.equal(state.snapshot(2500).startTime, at);
  assert.equal(state.snapshot(2500).detectionLogs.length, 1);
});

test("자세 경고가 이어지면 진동을 끊어서 반복하지만 감지 횟수는 늘리지 않는다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  assert.deepEqual(state.receive(telemetry({ posture_status: "TURTLE_NECK" }), 1000, at), ["BACKREST"]);
  const pulses: number[] = [];
  for (let now = 1200; now <= 12000; now += 200) {
    if (now % 1000 === 0) state.receive(telemetry({ posture_status: "TURTLE_NECK" }), now, at);
    if (state.repeatFeedback(now).includes("BACKREST")) pulses.push(now);
  }
  assert.deepEqual(pulses, [4600, 8200, 11800]);
  assert.equal(state.snapshot(12000).detectionLogs.length, 1);
  // 자세가 돌아오면 반복을 멈춘다
  state.receive(telemetry(), 12200, at);
  assert.deepEqual(state.repeatFeedback(16000), []);
});

test("졸음이 이어지면 방석 진동을 3초마다 반복하고 일시정지하면 멈춘다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  assert.deepEqual(state.receive(telemetry({ drowsiness_detected: true }), 1000, at), ["SEAT_CUSHION"]);
  state.receive(telemetry({ drowsiness_detected: true }), 2000, at);
  assert.deepEqual(state.repeatFeedback(3800), []);
  state.receive(telemetry({ drowsiness_detected: true }), 4000, at);
  assert.deepEqual(state.repeatFeedback(4000), ["SEAT_CUSHION"]);
  state.pauseManually(4200);
  state.receive(telemetry({ drowsiness_detected: true }), 5000, at);
  assert.deepEqual(state.repeatFeedback(8000), []);
});

test("엎드림은 얼굴이 사라진 뒤 5분까지만 착석으로 보고 그 뒤에는 자리 비움으로 일시정지한다", () => {
  const state = session();
  state.receive(telemetry(), 0, at);
  state.receiveDistance(60, 0, at);
  let pulses = 0;
  for (let now = 1000; now <= 299000; now += 1000) {
    state.receive(faceLost(now < 4000), now, at);
    state.receiveDistance(60, now, at);
    pulses += state.repeatFeedback(now).length;
  }
  const before = state.snapshot(299000);
  assert.equal(before.studyState, "studying");
  assert.equal(before.slumped, true);
  assert.equal(before.detectionLogs.length, 1);
  assert.ok(pulses > 60, `엎드려 있는 동안 등받이 진동이 반복돼야 함 (${pulses})`);
  state.receive(faceLost(false), 300000, at);
  state.receiveDistance(60, 300500, at);
  const after = state.tick(301000);
  assert.equal(after.studyState, "paused");
  assert.match(after.status, /5분/);
  assert.ok(after.studySeconds >= 299 && after.studySeconds <= 301, String(after.studySeconds));
});
