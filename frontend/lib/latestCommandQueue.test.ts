import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as flush, setTimeout as wait } from "node:timers/promises";
import { LatestCommandQueue } from "./latestCommandQueue.ts";

test("느린 요청 중의 중간 밝기는 생략하고 마지막 OFF를 순서대로 전송한다", async () => {
  const sent: string[] = [];
  let release!: () => void;
  const first = new Promise<void>((resolve) => { release = resolve; });
  const queue = new LatestCommandQueue<string>(async (command) => {
    sent.push(command);
    if (sent.length === 1) await first;
  }, (error) => assert.fail(String(error)), 0);
  queue.enqueue("on:10");
  queue.enqueue("on:30");
  queue.enqueue("on:90");
  queue.enqueue("off");
  assert.deepEqual(sent, ["on:10"]);
  release();
  await flush();
  assert.deepEqual(sent, ["on:10", "off"]);
  queue.dispose();
});

test("짧은 간격의 슬라이더 값은 마지막 값까지 전송하고 실패 후에도 다음 값을 처리한다", async () => {
  const sent: number[] = [];
  const errors: unknown[] = [];
  const queue = new LatestCommandQueue<number>(async (value) => {
    sent.push(value);
    if (value === 10) throw new Error("offline");
  }, (error) => { errors.push(error); }, 20);
  queue.enqueue(10);
  await flush();
  queue.enqueue(20);
  queue.enqueue(80);
  assert.deepEqual(sent, [10]);
  await wait(60);
  assert.deepEqual(sent, [10, 80]);
  assert.equal(errors.length, 1);
  queue.dispose();
});

test("화면 종료 후 예약된 밝기 명령은 보내지 않는다", async () => {
  const sent: number[] = [];
  const queue = new LatestCommandQueue<number>(async (value) => { sent.push(value); },
    (error) => assert.fail(String(error)), 20);
  queue.enqueue(10);
  await flush();
  queue.enqueue(80);
  queue.dispose();
  await wait(60);
  assert.deepEqual(sent, [10]);
});
