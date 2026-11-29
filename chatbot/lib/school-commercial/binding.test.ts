import assert from "node:assert/strict";
import { test } from "node:test";
import {
  schoolChannelAuthorizationDigest,
  schoolChannelBindingDigest,
} from "./binding";
import { syntheticSchoolBinding } from "./synthetic-binding.test-helper";

const id = "10000000-0000-4000-8000-000000000001";
const packageId = "10000000-0000-4000-8000-000000000002";
const binding = syntheticSchoolBinding({
  projectId: id,
  targetId: id,
  targetVersion: 2,
  targetSha256: "a".repeat(64),
  packageVersionId: packageId,
  packageVersion: 1,
  manifestSha256: "a".repeat(64),
});

test("school channel authorization digest changes for every target authority input", () => {
  const original = schoolChannelAuthorizationDigest(binding);
  assert.ok(original);
  for (const change of [
    { targetVersion: 3 },
    { packageVersion: 2 },
    { packageVersionId: id },
    { routeRevision: 2 },
    { routeMode: "managed_first_tier" },
    { representationRevision: 2 },
    { formVersion: 2 },
    { formSha256: "b".repeat(64) },
    { engagementStatus: "active", targetReservationId: id },
    { targetReservationRevision: 2 },
    { agreementVersionId: id },
    { agreementTermsSha256: "c".repeat(64) },
    { assignmentRevision: 2 },
    { senderUserId: id },
    { recipientUserId: id },
    { recipientOrganizationId: id },
    { recipientOrganizationRevision: 2 },
    { disclosureRevision: 2 },
    { policyVersion: "other-policy" },
  ]) {
    assert.notEqual(
      schoolChannelAuthorizationDigest({ ...binding, ...change }),
      original,
      JSON.stringify(change)
    );
  }
});

test("parent engagement revision is audit-only for target authorization identity", () => {
  assert.equal(
    schoolChannelAuthorizationDigest({ ...binding, engagementRevision: 2 }),
    schoolChannelAuthorizationDigest(binding)
  );
  assert.notEqual(
    schoolChannelAuthorizationDigest({
      ...binding,
      engagementStatus: "suspended",
    }),
    schoolChannelAuthorizationDigest(binding)
  );
  assert.notEqual(
    schoolChannelBindingDigest({ ...binding, engagementRevision: 2 }),
    schoolChannelBindingDigest(binding),
    "persisted payload integrity still covers the audit revision"
  );
});

test("incomplete, contradictory or fabricated form identity is rejected", () => {
  assert.equal(
    schoolChannelBindingDigest({ ...binding, manifestSha256: "b".repeat(64) }),
    null
  );
  assert.equal(
    schoolChannelBindingDigest({
      ...binding,
      formApplicability: "required",
      formSha256: null,
    }),
    null
  );
  assert.equal(
    schoolChannelBindingDigest({
      ...binding,
      formApplicability: "not_required",
      formSha256: "a".repeat(64),
    }),
    null
  );
  assert.ok(
    schoolChannelBindingDigest({
      ...binding,
      formApplicability: "not_required",
      formSha256: null,
    })
  );
  assert.equal(
    schoolChannelBindingDigest({ ...binding, projectId: "another-project" }),
    null
  );
  assert.equal(
    schoolChannelBindingDigest({ ...binding, extra: "not-allowed" }),
    null
  );
});
