import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeDatabaseTimestamp } from "./phase15-m4-timestamp-normalization";

test("normalizes Date and database timestamp values without losing milliseconds", () => {
  assert.equal(
    normalizeDatabaseTimestamp(new Date("2026-11-28T07:00:20.702Z")),
    "2026-11-28T07:00:20.702Z"
  );
  assert.equal(
    normalizeDatabaseTimestamp("2026-11-28 07:00:20.702"),
    "2026-11-28T07:00:20.702Z"
  );
  assert.equal(
    normalizeDatabaseTimestamp("2026-11-28T07:00:20.906Z"),
    "2026-11-28T07:00:20.906Z"
  );
  assert.equal(
    normalizeDatabaseTimestamp("2026-11-28 17:00:20.906+10:00"),
    "2026-11-28T07:00:20.906Z"
  );
  assert.equal(
    normalizeDatabaseTimestamp("2026-11-28 07:00:20.702000"),
    "2026-11-28T07:00:20.702Z"
  );
});

test("rejects invalid, timezone-ambiguous shape, and sub-millisecond precision loss", () => {
  for (const invalid of [
    "2026-02-30T07:00:20.702Z",
    "2026-11-28",
    "2026-11-28T07:00:20.702garbage",
    "2026-11-28T07:00:20.702123Z",
  ]) {
    assert.throws(
      () => normalizeDatabaseTimestamp(invalid),
      /invalid_database_timestamp/u
    );
  }
  assert.throws(
    () => normalizeDatabaseTimestamp(new Date(Number.NaN)),
    /invalid_database_timestamp/u
  );
});
