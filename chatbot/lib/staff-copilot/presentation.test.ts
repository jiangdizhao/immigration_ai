import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assignmentScopedValue,
  isCurrentStaffAssignment,
  staffAssignmentMayChange,
} from "./presentation";

test("staff cannot change targets while a request, load or draft is in progress", () => {
  const ready = {
    loading: false,
    busy: false,
    preparationBusy: false,
    draftOpen: false,
  };
  assert.equal(staffAssignmentMayChange(ready), true);
  for (const key of Object.keys(ready) as (keyof typeof ready)[]) {
    assert.equal(staffAssignmentMayChange({ ...ready, [key]: true }), false);
  }
});
test("a result for a different assignment is not current", () => {
  assert.equal(isCurrentStaffAssignment("assignment-a", "assignment-a"), true);
  assert.equal(isCurrentStaffAssignment("assignment-a", "assignment-b"), false);
  assert.equal(isCurrentStaffAssignment("assignment-a", null), false);
  assert.equal(
    assignmentScopedValue("assignment-a", "assignment-b", "private request"),
    null
  );
  assert.equal(
    assignmentScopedValue("assignment-a", "assignment-a", "private request"),
    "private request"
  );
  assert.equal(assignmentScopedValue(null, null, "private request"), null);
});
