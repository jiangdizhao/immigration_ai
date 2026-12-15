import assert from "node:assert/strict";
import test from "node:test";
import { scopeDocumentVersions } from "./document-version-scope";

test("exact version scope excludes other applications and superseded versions", () => {
  const rows = [
    { version: "bound", value: "current" },
    { version: "old", value: "superseded" },
    { version: "other", value: "other application" },
  ];
  assert.deepEqual(
    scopeDocumentVersions(rows, ["bound"], (row) => row.version),
    [rows[0]]
  );
  assert.deepEqual(
    scopeDocumentVersions(rows, [], (row) => row.version),
    []
  );
  assert.deepEqual(
    scopeDocumentVersions(rows, undefined, (row) => row.version),
    rows
  );
});
