import assert from "node:assert/strict";
import { test } from "node:test";
import { observeM8PackageTarget } from "./targets";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const PACKAGE_V1 = "33333333-3333-4333-8333-333333333333";
const PACKAGE_V2 = "44444444-4444-4444-8444-444444444444";
const HASH = "a".repeat(64);

function evidence(overrides: Record<string, unknown> = {}) {
  return {
    confirmations: [],
    freshness: { current: true, reasonCodes: [] },
    integrityVerified: true,
    manifestSha256: HASH,
    packageVersionId: PACKAGE_V1,
    targetVersion: 2,
    version: 1,
    ...overrides,
  } as const;
}

test("M8 package v1 produces the exact School Application revision 2 identity", () => {
  const observation = observeM8PackageTarget({
    currentPackageVersionId: PACKAGE_V1,
    packages: [evidence()],
    projectId: PROJECT,
    targetId: TARGET,
    targetKind: "managed_school_application",
  });

  assert.equal(observation.status, "resolved");
  if (observation.status !== "resolved") {
    return;
  }
  assert.equal(observation.identity.targetVersion, 2);
  assert.equal(observation.identity.targetSha256, HASH);
});

test("a package frozen against a stale application revision stays untrusted", () => {
  const observation = observeM8PackageTarget({
    currentPackageVersionId: PACKAGE_V1,
    packages: [
      evidence({
        freshness: {
          current: false,
          reasonCodes: ["application_revision_changed"],
        },
      }),
    ],
    projectId: PROJECT,
    targetId: TARGET,
    targetKind: "managed_school_application",
  });

  assert.deepEqual(observation, {
    reasonCode: "package_not_current",
    status: "untrusted",
  });
});

test("a superseded package cannot become the managed target", () => {
  const observation = observeM8PackageTarget({
    currentPackageVersionId: PACKAGE_V2,
    packages: [evidence()],
    projectId: PROJECT,
    targetId: TARGET,
    targetKind: "managed_school_application",
  });

  assert.deepEqual(observation, { status: "not_found" });
});
