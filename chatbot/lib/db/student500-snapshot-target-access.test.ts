import assert from "node:assert/strict";
import { test } from "node:test";
import { isStudent500SnapshotTargetAuthorized } from "./student500-snapshot-target-access";

const actorUserId = "owner-1";
const projectId = "project-1";
const targetId = "application-1";

function input(overrides: Record<string, unknown> = {}) {
  return {
    actor: { email: "owner@example.test", role: "user" },
    application: {
      id: targetId,
      ownerUserId: actorUserId,
      projectId,
      status: "active",
    },
    actorUserId,
    projectAccess: "owner" as const,
    projectId,
    targetId,
    ...overrides,
  };
}

test("Student 500 snapshot access permits the exact owner target", () => {
  assert.equal(isStudent500SnapshotTargetAuthorized(input()), true);
});

test("an active Project member can read only their own exact Student 500 target", () => {
  assert.equal(
    isStudent500SnapshotTargetAuthorized(input({ projectAccess: "member" })),
    true
  );
  assert.equal(
    isStudent500SnapshotTargetAuthorized(
      input({
        application: {
          id: targetId,
          ownerUserId: "another-owner",
          projectId,
          status: "active",
        },
        projectAccess: "member",
      })
    ),
    false
  );
});

test("revoked membership cannot expose Student 500 readiness metadata", () => {
  assert.equal(
    isStudent500SnapshotTargetAuthorized(input({ projectAccess: "none" })),
    false
  );
});

test("a different persisted target or Project cannot authorize a snapshot read", () => {
  assert.equal(
    isStudent500SnapshotTargetAuthorized(input({ targetId: "application-2" })),
    false
  );
  assert.equal(
    isStudent500SnapshotTargetAuthorized(
      input({
        application: {
          id: targetId,
          ownerUserId: actorUserId,
          projectId: "project-2",
          status: "active",
        },
      })
    ),
    false
  );
});

test("archived, missing, guest and non-customer targets fail before readiness reads", () => {
  assert.equal(
    isStudent500SnapshotTargetAuthorized(
      input({
        application: {
          id: targetId,
          ownerUserId: actorUserId,
          projectId,
          status: "archived",
        },
      })
    ),
    false
  );
  assert.equal(
    isStudent500SnapshotTargetAuthorized(input({ application: null })),
    false
  );
  assert.equal(
    isStudent500SnapshotTargetAuthorized(
      input({ actor: { email: "guest-1234567890123", role: "user" } })
    ),
    false
  );
  assert.equal(
    isStudent500SnapshotTargetAuthorized(
      input({ actor: { email: "owner@example.test", role: "staff" } })
    ),
    false
  );
});
