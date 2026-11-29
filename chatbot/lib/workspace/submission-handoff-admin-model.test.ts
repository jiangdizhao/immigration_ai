import assert from "node:assert/strict";
import { test } from "node:test";
import { staffObservationRequest } from "./submission-handoff-admin-model";

const common = {
  operationId: "m4-test-observation-1",
  targetId: "22222222-2222-4222-8222-222222222222",
  targetKind: "managed_school_application" as const,
  packageVersionId: "33333333-3333-4333-8333-333333333333",
  handoffId: "44444444-4444-4444-8444-444444444444",
  occurredAt: "2026-11-28T03:00:00.000Z",
  reference: null,
};

test("staff observation contract keeps first-tier acknowledgement distinct from school receipt", () => {
  const firstTierAck = staffObservationRequest({
    ...common,
    stage: "first_tier_acknowledgement",
  });
  assert.equal(firstTierAck.kind, "external_outcome");
  assert.equal(firstTierAck.outcomeCode, "acknowledgement_received");
  assert.equal(firstTierAck.schoolStage, "first_tier_acknowledgement");
  assert.equal(firstTierAck.provenance, "staff_attested");

  const schoolAck = staffObservationRequest({
    ...common,
    stage: "school_acknowledgement",
  });
  assert.equal(schoolAck.kind, "external_outcome");
  assert.equal(schoolAck.outcomeCode, "receipt_received");
  assert.equal(schoolAck.schoolStage, "school_acknowledgement");
  assert.notEqual(firstTierAck.schoolStage, schoolAck.schoolStage);
  assert.equal(schoolAck.provenance, "staff_attested");
  assert.equal("verification" in schoolAck, false);
});

test("dispatch observations remain human-reported and bound to the current handoff and package", () => {
  const dispatch = staffObservationRequest({
    ...common,
    stage: "school_dispatch",
    reference: "owner-note-1",
  });
  assert.equal(dispatch.kind, "external_submission");
  assert.equal(dispatch.channel, "school_portal");
  assert.equal(dispatch.schoolStage, "school_dispatch");
  assert.equal(dispatch.handoffId, common.handoffId);
  assert.equal(dispatch.packageVersionId, common.packageVersionId);
  assert.equal(dispatch.reference, "owner-note-1");
  assert.equal(dispatch.provenance, "staff_attested");
  assert.equal("verification" in dispatch, false);
});
