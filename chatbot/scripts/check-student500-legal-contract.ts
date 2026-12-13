import assert from "node:assert/strict";
import { MAX_PROJECT_EVIDENCE_EXCERPT_CHARS } from "../lib/project-documents/types";
import { STUDENT_500_TASK_ORDER } from "../lib/workspace/project-workflows";

async function check() {
  const url = new URL(
    "/openapi.json",
    process.argv[2] ?? "http://127.0.0.1:8000"
  );
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  assert.ok(response.ok, `Legal Service OpenAPI returned ${response.status}`);
  const { components } = await response.json();
  const keys =
    components?.schemas?.ActiveStepContextPacket?.properties?.stepKey?.enum;
  assert.ok(
    Array.isArray(keys),
    "Legal Service active-step enum is unavailable"
  );
  for (const key of [...STUDENT_500_TASK_ORDER, "lodgement_events"]) {
    assert.ok(keys.includes(key), `Legal Service does not accept ${key}`);
  }
  assert.equal(
    components?.schemas?.ProjectContextDocumentEvidence?.properties?.excerpt
      ?.maxLength,
    MAX_PROJECT_EVIDENCE_EXCERPT_CHARS,
    "Legal Service excerpt limit differs from the producer limit"
  );
  console.info("Student 500 Legal Service request contract verified");
}

check().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Contract check failed"
  );
  process.exitCode = 1;
});
