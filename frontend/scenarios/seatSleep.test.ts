// frontend에서 node --experimental-strip-types --test scenarios/seatSleep.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { SeatSleepController, WAKE_CONFIRM_MS } from "./seatSleep.ts";

const SLEEP_AFTER = 60_000;

/** now까지 1초마다 비전·거리 보고를 넣고, 발생한 전환을 모은다. */
function run(sleep: SeatSleepController, from: number, to: number,
  opts: { occupied?: boolean; cm?: number | null; phase?: "idle" | "studying" | "finished";
    connected?: boolean } = {}) {
  const { occupied = false, cm = null, phase = "idle", connected = true } = opts;
  const events: [number, string][] = [];
  for (let now = from; now <= to; now += 250) {
    if (now % 1000 === 0) {
      sleep.receiveVision(occupied, now);
      sleep.receiveDistance(cm, now);
    }
    const result = sleep.update(now, phase, connected);
    if (result) events.push([now, result]);
  }
  return events;
}

test("시작 화면에서 사람이 1분 동안 안 보이면 잠든다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  assert.deepEqual(run(sleep, 0, 59_750), []);
  assert.deepEqual(run(sleep, 60_000, 61_000), [[60_000, "sleep"]]);
  assert.equal(sleep.isSleeping, true);
});

test("카메라에 사람이 보이면 잠들 시간을 다시 센다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  run(sleep, 0, 50_000);
  run(sleep, 50_250, 51_000, { occupied: true });
  assert.deepEqual(run(sleep, 51_250, 110_000), []);
  assert.deepEqual(run(sleep, 110_250, 112_000), [[111_750, "sleep"]]);
});

test("초음파만 가까운 것(센서 앞 물건)으로는 잠들지 않고 버티지 않는다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  assert.deepEqual(run(sleep, 0, 61_000, { cm: 50 }), [[60_000, "sleep"]]);
  // 자는 동안에도 거리만 가까워서는 깨지 않는다
  assert.deepEqual(run(sleep, 61_250, 70_000, { cm: 50 }), []);
});

test("초음파가 가깝고 카메라도 사람을 1초 동안 확인하면 깨어난다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  run(sleep, 0, 61_000, { cm: 180 });
  // 카메라에 보여도 거리가 멀면 (지나가는 사람) 깨지 않는다
  assert.deepEqual(run(sleep, 61_250, 70_000, { occupied: true, cm: 180 }), []);
  const events = run(sleep, 70_250, 73_000, { occupied: true, cm: 60 });
  assert.equal(events.length, 1);
  assert.equal(events[0][1], "wake");
  assert.ok(events[0][0] >= 71_000 + WAKE_CONFIRM_MS - 250 && events[0][0] <= 72_250, String(events[0][0]));
  assert.equal(sleep.isSleeping, false);
});

test("거리 센서 보고가 한 번도 없으면 카메라만으로 깨어난다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  run(sleep, 0, 61_000);
  const events = run(sleep, 61_250, 64_000, { occupied: true });
  assert.deepEqual(events.map(([, kind]) => kind), ["wake"]);
});

test("화면을 터치하면 바로 깨어나고 잠들 시간을 다시 센다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0);
  run(sleep, 0, 61_000);
  assert.equal(sleep.activity(62_000), "wake");
  assert.equal(sleep.activity(63_000), null);
  assert.deepEqual(run(sleep, 63_250, 122_750), []);
  assert.deepEqual(run(sleep, 123_000, 124_000), [[123_000, "sleep"]]);
});

test("학습 중이거나 백엔드 연결이 끊기면 잠들지 않는다", () => {
  const studying = new SeatSleepController(SLEEP_AFTER, 0);
  assert.deepEqual(run(studying, 0, 200_000, { phase: "studying" }), []);
  // 학습이 끝나 결과 화면이 되면 그때부터 1분을 센다
  assert.deepEqual(run(studying, 200_250, 261_000, { phase: "finished" }), [[260_000, "sleep"]]);

  const offline = new SeatSleepController(SLEEP_AFTER, 0);
  assert.deepEqual(run(offline, 0, 200_000, { connected: false }), []);
});

test("끄면 절대 잠들지 않는다", () => {
  const sleep = new SeatSleepController(SLEEP_AFTER, 0, false);
  assert.deepEqual(run(sleep, 0, 200_000), []);
});
