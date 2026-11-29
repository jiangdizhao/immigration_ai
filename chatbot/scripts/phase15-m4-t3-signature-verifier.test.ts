import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildServiceSignaturePayload,
  hashServiceSignaturePayload,
} from "@/lib/service-engagement/policy";
import type { ServiceSignatureVerificationInput } from "@/lib/service-engagement/signature";
import { createM4T3SyntheticSignatureVerifier } from "./phase15-m4-t3-signature-verifier";

const signatureValues = {
  evidenceId: "8a8f11bd-e086-4478-a18e-38588639547a",
  engagementId: "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  projectId: "166944b4-b030-498c-b4ab-f02562501910",
  agreementVersionId: "fd89f473-fc99-4428-b72f-4c1b8f026dc2",
  termsSha256: "a".repeat(64),
  evidenceRef: "synthetic:m4t3:retry:test-attempt",
  evidenceSha256: "b".repeat(64),
  signerUserId: "9a7339ee-9dc0-4f54-8183-3511490b0a83",
  declaredSignedAt: "2026-11-28T12:30:45.123Z",
  requestingActorUserId: "90ac1a54-825b-47c0-8930-f42ca553363a",
};

function independentlyExpectedInput(): ServiceSignatureVerificationInput {
  return {
    ...signatureValues,
    signaturePayloadSha256: hashServiceSignaturePayload(
      buildServiceSignaturePayload({
        agreementVersionId: signatureValues.agreementVersionId,
        engagementId: signatureValues.engagementId,
        termsSha256: signatureValues.termsSha256,
        signerUserId: signatureValues.signerUserId,
        evidenceRef: signatureValues.evidenceRef,
        evidenceSha256: signatureValues.evidenceSha256,
        signedAt: signatureValues.declaredSignedAt,
      })
    ),
  };
}

test("public signature response without payload hash verifies from retained request values", async () => {
  const publicSubmitResponse = {
    signatureEvidence: {
      evidenceId: signatureValues.evidenceId,
      agreementVersionId: signatureValues.agreementVersionId,
      signerRole: "customer_owner",
      declaredSignedAt: signatureValues.declaredSignedAt,
      verificationStatus: "pending",
      verificationMethod: "unverified",
      submittedAt: "2026-11-28T12:30:45.124Z",
      verifiedAt: null,
      rejectionReasonCode: null,
    },
  };
  assert.equal(
    "signaturePayloadSha256" in publicSubmitResponse.signatureEvidence,
    false
  );

  const expected = independentlyExpectedInput();
  const verifier = createM4T3SyntheticSignatureVerifier(expected);
  const outcome = await verifier.verify(expected);
  assert.equal(outcome.status, "verified");
  assert.equal(
    outcome.status === "verified" && outcome.evidenceId,
    expected.evidenceId
  );
});

test("signature verifier rejects a received hash or mismatched evidence identity", async () => {
  const expected = independentlyExpectedInput();
  const verifier = createM4T3SyntheticSignatureVerifier(expected);
  const mismatches: Partial<ServiceSignatureVerificationInput>[] = [
    { evidenceId: "27528dc0-66d3-4fe2-a3cf-29a563f63c88" },
    { engagementId: "27528dc0-66d3-4fe2-a3cf-29a563f63c88" },
    { projectId: "27528dc0-66d3-4fe2-a3cf-29a563f63c88" },
    { signaturePayloadSha256: "c".repeat(64) },
    { termsSha256: "c".repeat(64) },
    { evidenceRef: "synthetic:m4t3:other-reference" },
    { evidenceSha256: "d".repeat(64) },
    { agreementVersionId: "5a65e1ba-ab56-4b62-a05e-cdc7b0ed2b45" },
    { signerUserId: "473dd0af-cb55-4978-9404-a61642c553db" },
    { declaredSignedAt: "2026-11-28T12:30:46.123Z" },
    { requestingActorUserId: "8c4c3d8e-ec17-4fc2-b14a-8e7477f1fab6" },
  ];

  for (const mismatch of mismatches) {
    const outcome = await verifier.verify({ ...expected, ...mismatch });
    assert.equal(outcome.status, "rejected");
    assert.equal(
      outcome.status === "rejected" && outcome.reasonCode,
      "synthetic_evidence_binding_mismatch"
    );
  }
});
