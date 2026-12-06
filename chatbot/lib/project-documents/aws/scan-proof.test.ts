import assert from "node:assert/strict";
import { test } from "node:test";
import { localScanToken } from "../local-security";
import { awsScanToken, matchesAwsScanToken } from "./scan-proof";

const key = "ab".repeat(32);
const identity = {
  projectId: "project",
  versionId: "version",
  generation: 1,
  storageKey: "key",
  storageObjectVersionId: "s3-version",
  sha256: "cd".repeat(32),
  byteSize: 20,
  result: "clean" as const,
};

test("production proof binds every exact object and verdict field and rejects local proof", () => {
  const token = awsScanToken(key, identity);
  assert.ok(matchesAwsScanToken(key, identity, token));
  for (const change of [
    { projectId: "another" },
    { versionId: "another" },
    { generation: 2 },
    { storageKey: "another" },
    { storageObjectVersionId: "another" },
    { sha256: "ef".repeat(32) },
    { byteSize: 21 },
    { result: "rejected" as const },
  ]) {
    assert.equal(
      matchesAwsScanToken(key, { ...identity, ...change }, token),
      false
    );
  }
  assert.equal(
    matchesAwsScanToken(key, identity, localScanToken(key, identity)),
    false
  );
  assert.equal(matchesAwsScanToken("12".repeat(32), identity, token), false);
  assert.throws(() => awsScanToken("bad", identity));
});
