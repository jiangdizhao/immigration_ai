import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "@/lib/managed-target/policy";

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const revision = z.number().int().positive().safe();
/** Metadata only. A valid tuple is evidence identity, never an authority decision. */
export const schoolChannelBindingSchema = z
  .object({
    schemaVersion: z.literal("phase15.school-channel-binding.v2"),
    projectId: uuid,
    targetId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u),
    targetVersion: revision,
    targetSha256: hash,
    packageVersionId: uuid,
    packageVersion: revision,
    manifestSha256: hash,
    routeId: uuid,
    routeVersionId: uuid,
    routeRevision: revision,
    routeMode: z.enum(["managed_direct", "managed_first_tier"]),
    institutionId: uuid,
    institutionRevision: revision,
    representationId: uuid,
    representationRevision: revision,
    formVersionId: uuid,
    formVersion: revision,
    formApplicability: z.enum(["required", "not_required"]),
    formSha256: hash.nullable(),
    engagementId: uuid,
    /** Parent revision is retained for audit/concurrency, not per-target identity. */
    engagementRevision: revision,
    engagementStatus: z.literal("active"),
    targetReservationId: uuid,
    targetReservationRevision: revision,
    targetReservationStatus: z.literal("reserved"),
    agreementVersionId: uuid,
    agreementTermsSha256: hash,
    signatureEvidenceId: uuid,
    paymentConditionId: uuid,
    paymentStateSha256: hash,
    assignmentId: uuid,
    assignmentRevision: revision,
    senderUserId: uuid,
    recipientUserId: uuid,
    recipientOrganizationId: uuid,
    recipientOrganizationRevision: revision,
    disclosureId: uuid,
    disclosureRevision: revision,
    policyVersion: z.string().trim().min(1).max(128),
    professionalReview: z.enum(["required", "not_required"]),
    action: z.literal("school_handoff"),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.targetSha256 !== value.manifestSha256) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "target and manifest identity differ",
      });
    }
    if (
      (value.formApplicability === "required") !==
      (value.formSha256 !== null)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "form content identity differs from applicability",
      });
    }
  });
export type SchoolChannelBinding = z.infer<typeof schoolChannelBindingSchema>;
export function schoolChannelBindingDigest(value: unknown): string | null {
  const parsed = schoolChannelBindingSchema.safeParse(value);
  return parsed.success
    ? createHash("sha256").update(canonicalJson(parsed.data)).digest("hex")
    : null;
}

/** Effective target authorization identity, excluding the parent audit revision. */
export function schoolChannelAuthorizationDigest(
  value: unknown
): string | null {
  const parsed = schoolChannelBindingSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  // A sibling target release advances the parent audit revision. Excluding only
  // that revision keeps the effective authorization scoped to the exact target;
  // lifecycle, agreement and immutable target reservation identities remain in
  // the digest and are independently checked by the transaction validator.
  const { engagementRevision: _auditRevision, ...effectiveBinding } =
    parsed.data;
  return createHash("sha256")
    .update(canonicalJson(effectiveBinding))
    .digest("hex");
}
