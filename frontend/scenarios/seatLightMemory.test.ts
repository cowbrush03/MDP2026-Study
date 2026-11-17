import assert from "node:assert/strict";
import { test } from "node:test";
import { SeatLightMemory } from "./seatLightMemory.ts";

test("자리 비움 후 자동 소등되어도 재개 시 원래 켜짐과 밝기를 복원한다", () => {
  const memory = new SeatLightMemory();
  memory.observe("studying", { on: true, level: 35 });
  memory.observe("paused", { on: true, level: 35 });
  memory.observe("paused", { on: false, level: 35 });
  assert.deepEqual(memory.forResume(), { on: true, level: 35 });
  memory.observe("calibrating", { on: true, level: 35 });
  assert.deepEqual(memory.forResume(), { on: true, level: 35 });
  memory.observe("studying", { on: true, level: 35 });
  assert.equal(memory.forResume(), null);
});

test("수동으로 꺼둔 조명은 학습 재개 시에도 켜지지 않는다", () => {
  const memory = new SeatLightMemory();
  memory.observe("paused", { on: false, level: 65 });
  assert.deepEqual(memory.forResume(), { on: false, level: 65 });
});

test("두 번째 자리 비움에는 새 밝기를 기억하고 종료 후에는 복원하지 않는다", () => {
  const memory = new SeatLightMemory();
  memory.observe("paused", { on: true, level: 35 });
  memory.observe("studying", { on: true, level: 35 });
  memory.observe("paused", { on: true, level: 70 });
  memory.observe("paused", { on: false, level: 70 });
  assert.deepEqual(memory.forResume(), { on: true, level: 70 });
  memory.observe("finished", { on: false, level: 70 });
  assert.equal(memory.forResume(), null);
});
