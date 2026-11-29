import type {
  ServiceSignatureEvidenceVerifier,
  ServiceSignatureVerificationInput,
} from "@/lib/service-engagement/signature";

/** Test-only verifier bound to independently retained synthetic request values. */
export function createM4T3SyntheticSignatureVerifier(
  expected: ServiceSignatureVerificationInput
): ServiceSignatureEvidenceVerifier {
  return {
    code: "synthetic_test_m4_t3_signature_verifier",
    verify(input) {
      const matches =
        input.evidenceId === expected.evidenceId &&
        input.engagementId === expected.engagementId &&
        input.projectId === expected.projectId &&
        input.agreementVersionId === expected.agreementVersionId &&
        input.termsSha256 === expected.termsSha256 &&
        input.signaturePayloadSha256 === expected.signaturePayloadSha256 &&
        input.evidenceRef === expected.evidenceRef &&
        input.evidenceSha256 === expected.evidenceSha256 &&
        input.signerUserId === expected.signerUserId &&
        input.declaredSignedAt === expected.declaredSignedAt &&
        input.requestingActorUserId === expected.requestingActorUserId;

      return matches
        ? {
            status: "verified" as const,
            evidenceId: input.evidenceId,
            agreementVersionId: input.agreementVersionId,
            signaturePayloadSha256: input.signaturePayloadSha256,
            method: "manual_evidence_review" as const,
            providerCode: "m4_t3_isolated_lab",
            provenance: "synthetic_test_only_not_legally_attested",
            verifiedAt: new Date().toISOString(),
          }
        : {
            status: "rejected" as const,
            evidenceId: input.evidenceId,
            agreementVersionId: input.agreementVersionId,
            signaturePayloadSha256: input.signaturePayloadSha256,
            method: "manual_evidence_review" as const,
            providerCode: "m4_t3_isolated_lab",
            provenance: "synthetic_test_only_not_legally_attested",
            rejectedAt: new Date().toISOString(),
            reasonCode: "synthetic_evidence_binding_mismatch",
          };
    },
  };
}
