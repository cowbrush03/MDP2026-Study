import assert from "node:assert/strict";
import { test } from "node:test";
import { createResultRequestId, resultIdFromHash, studyResultUrl } from "./studyResults.ts";

test("QR contains only a result link with the token in the fragment", () => {
  const id = "Abc_123-" + "x".repeat(35);
  const url = new URL(studyResultUrl("http://192.168.0.10:3000", id));
  assert.equal(url.pathname, "/results");
  assert.equal(url.search, "");
  assert.equal(url.hash, `#${id}`);
  assert.equal(resultIdFromHash(url.hash), id);
});

test("invalid IDs and unsafe URL schemes are rejected", () => {
  assert.equal(resultIdFromHash("#../../other"), null);
  assert.equal(resultIdFromHash(""), null);
  assert.throws(() => studyResultUrl("https://example.com", "bad"));
  assert.throws(() => studyResultUrl("javascript:alert(1)", "a".repeat(43)));
  assert.throws(() => studyResultUrl("https://user:password@example.com", "a".repeat(43)));
});

test("creation requests use distinct UUIDs on HTTP as well as HTTPS", () => {
  const first = createResultRequestId();
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, createResultRequestId());
});
