import type { ManagedTargetKind } from "@/lib/managed-target/policy";

export const STAFF_OBSERVATION_STAGES = [
  "first_tier_dispatch",
  "first_tier_acknowledgement",
  "school_dispatch",
  "school_acknowledgement",
] as const;
export type StaffObservationStage = (typeof STAFF_OBSERVATION_STAGES)[number];

/** The browser selects a stage only; the server derives recipient and verification. */
export function staffObservationRequest(input: {
  readonly operationId: string;
  readonly targetId: string;
  readonly targetKind: ManagedTargetKind;
  readonly packageVersionId: string;
  readonly handoffId: string;
  readonly stage: StaffObservationStage;
  readonly occurredAt: string;
  readonly reference: string | null;
}) {
  const dispatch =
    input.stage === "first_tier_dispatch" || input.stage === "school_dispatch";
  return {
    action: "record_external_record" as const,
    channel: dispatch
      ? input.stage === "first_tier_dispatch"
        ? ("email" as const)
        : ("school_portal" as const)
      : null,
    handoffId: input.handoffId,
    kind: dispatch
      ? ("external_submission" as const)
      : ("external_outcome" as const),
    occurredAt: input.occurredAt,
    operationId: input.operationId,
    outcomeCode:
      input.stage === "first_tier_acknowledgement"
        ? ("acknowledgement_received" as const)
        : input.stage === "school_acknowledgement"
          ? ("receipt_received" as const)
          : null,
    packageVersionId: input.packageVersionId,
    provenance: "staff_attested" as const,
    reference: input.reference,
    schoolStage: input.stage,
    targetId: input.targetId,
    targetKind: input.targetKind,
  };
}
