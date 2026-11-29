import type { SchoolChannelBinding } from "./binding";

const id = (suffix: number) =>
  `90000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
/** Test-only metadata: no source or authority in this fixture is real. */
export function syntheticSchoolBinding(
  input: {
    projectId: string;
    targetId: string;
    targetVersion: number;
    targetSha256: string;
    packageVersionId: string;
    packageVersion: number;
    manifestSha256: string;
  },
  options: {
    policyCode?: string;
    routeMode?: "managed_direct" | "managed_first_tier";
  } = {}
): SchoolChannelBinding {
  return {
    schemaVersion: "phase15.school-channel-binding.v2",
    ...input,
    routeId: id(1),
    routeVersionId: id(2),
    routeRevision: 1,
    routeMode: options.routeMode ?? "managed_direct",
    institutionId: id(3),
    institutionRevision: 1,
    representationId: id(4),
    representationRevision: 1,
    formVersionId: id(5),
    formVersion: 1,
    formApplicability: "required",
    formSha256: "f".repeat(64),
    engagementId: id(6),
    engagementRevision: 1,
    engagementStatus: "active",
    targetReservationId: id(14),
    targetReservationRevision: 1,
    targetReservationStatus: "reserved",
    agreementVersionId: id(7),
    agreementTermsSha256: "e".repeat(64),
    signatureEvidenceId: id(12),
    paymentConditionId: id(13),
    paymentStateSha256: "d".repeat(64),
    assignmentId: id(8),
    assignmentRevision: 1,
    senderUserId: id(9),
    recipientUserId: id(9),
    recipientOrganizationId: id(10),
    recipientOrganizationRevision: 1,
    disclosureId: id(11),
    disclosureRevision: 1,
    policyVersion: options.policyCode ?? "synthetic-school-channel",
    professionalReview: "required",
    action: "school_handoff",
  };
}
