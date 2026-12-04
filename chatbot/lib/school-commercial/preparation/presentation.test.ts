import assert from "node:assert/strict";
import { test } from "node:test";
import type { CommercialPreparationCustomerView } from "./contracts";
import { customerCollaborationState } from "./presentation";

const base: CommercialPreparationCustomerView = {
  assignment: {
    assignmentId: "assignment-a",
    status: "active",
    targetRevision: 1,
    currentRevision: 1,
    workerLabel: "Worker",
  },
  consent: "not_granted",
  consentId: null,
  consentRevision: null,
  aiContextAllowed: false,
  canGrantConsent: true,
  canRespond: false,
  requests: [],
  historyTruncated: false,
};
test("customer support states follow available assignment and consent without inventing an invitation", () => {
  assert.equal(
    customerCollaborationState({ ...base, assignment: null }),
    "no_available_assignment"
  );
  assert.ok(base.assignment);
  assert.equal(
    customerCollaborationState({
      ...base,
      assignment: { ...base.assignment, status: "stale" },
    }),
    "assignment_unavailable"
  );
  assert.equal(customerCollaborationState(base), "consent_required");
  assert.equal(
    customerCollaborationState({ ...base, consent: "withdrawn" }),
    "withdrawn"
  );
  assert.equal(
    customerCollaborationState({ ...base, consent: "active" }),
    "active"
  );
});
test("only a currently respondable request prompts the customer for a response", () => {
  const request = {
    requestId: "request-old",
    category: "intake_clarification",
    requestText: "Question",
    status: "open",
    createdAt: "2026-12-03",
    responseText: null,
    respondedAt: null,
    responseProvenance: null,
    canRespond: false,
  } as const;
  assert.equal(
    customerCollaborationState({
      ...base,
      consent: "active",
      requests: [request],
    }),
    "active"
  );
  assert.equal(
    customerCollaborationState({
      ...base,
      consent: "active",
      requests: [{ ...request, canRespond: true }],
    }),
    "response_required"
  );
});
