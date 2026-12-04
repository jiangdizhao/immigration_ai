import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActiveStepSelectionV1 } from "./active-step-context";
import { businessTargetForSelection } from "./project-task-target";

const selection = {
  projectId: "project-a",
  targetKind: "school_application",
  targetId: "school-a",
} as ActiveStepSelectionV1;
test("specialized view targets belong to the selected Project", () => {
  assert.deepEqual(businessTargetForSelection("project-a", selection), {
    kind: "school_application",
    id: "school-a",
  });
  assert.equal(businessTargetForSelection("project-b", selection), null);
  assert.equal(
    businessTargetForSelection("project-a", {
      ...selection,
      targetKind: "project",
    }),
    null
  );
  assert.equal(businessTargetForSelection("project-a", null), null);
});
