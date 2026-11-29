import assert from "node:assert/strict";
import { test } from "node:test";
import { SubmissionPackageError } from "@/lib/submission-packages/contracts";
import {
  m4T3PackageBuildTargetVersion,
  sanitizedM4T3PackageBuildPreconditionCode,
  sanitizedSubmissionPackageErrorCode,
} from "./phase15-m4-t3-package-build-guard";

test("M8 package expectedVersion is the fresh School target revision even with zero M8 packages", () => {
  const target = {
    projectId: "166944b4-b030-498c-b4ab-f02562501910",
    applicationId: "bd197d33-1312-490a-bb23-75b9261d6f27",
    revision: 2,
  };
  const existingM8Packages: readonly unknown[] = [];
  assert.equal(existingM8Packages.length, 0);
  assert.equal(
    m4T3PackageBuildTargetVersion({
      target,
      expectedProjectId: target.projectId,
      expectedApplicationId: target.applicationId,
      expectedRevision: 2,
    }),
    2
  );
});

test("M8 package target identity and stale revisions fail before build", () => {
  const target = {
    projectId: "166944b4-b030-498c-b4ab-f02562501910",
    applicationId: "bd197d33-1312-490a-bb23-75b9261d6f27",
    revision: 2,
  };
  assert.throws(
    () =>
      m4T3PackageBuildTargetVersion({
        target,
        expectedProjectId: target.projectId,
        expectedApplicationId: target.applicationId,
        expectedRevision: 1,
      }),
    /m4_t3_package_target_revision_conflict/u
  );
  assert.throws(() =>
    m4T3PackageBuildTargetVersion({
      target,
      expectedProjectId: "00000000-0000-4000-8000-000000000000",
      expectedApplicationId: target.applicationId,
      expectedRevision: 2,
    })
  );
});

test("M8 package errors expose only known domain codes", () => {
  assert.equal(
    sanitizedSubmissionPackageErrorCode(
      new SubmissionPackageError("revision_conflict")
    ),
    "revision_conflict"
  );
  assert.equal(sanitizedSubmissionPackageErrorCode(new Error("secret")), null);
});

test("M8 package target revision failures stay distinct from source errors", () => {
  assert.equal(
    sanitizedM4T3PackageBuildPreconditionCode(
      new Error("m4_t3_package_target_revision_conflict")
    ),
    "m4_t3_package_target_revision_conflict"
  );
  assert.equal(
    sanitizedM4T3PackageBuildPreconditionCode(new Error("private details")),
    null
  );
});
