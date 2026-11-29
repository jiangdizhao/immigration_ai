import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalProjectOperationRequest } from "@/lib/db/project-foundation-utils";
import {
  SERVICE_AGREEMENT_TERMS_MAX_BYTES,
  type ServiceEngagementScopeCode,
  sameScopeCodes,
  serviceAgreementTermsSchema,
} from "./policy";

/**
 * Phase 15 M4's exact target terms. This parser only describes the signed
 * content; it does not establish target ownership, reserve a target or grant
 * authority. Those checks must happen against locked persisted rows.
 *
 * The engagement transaction applies these terms to locked exact-target
 * reservations; legacy agreements continue to use the separate v1 parser.
 */
export const EXACT_TARGET_TERMS_SCHEMA_VERSION =
  "phase15.service-agreement-terms.v2" as const;

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const exactTargetSchema = z.discriminatedUnion("targetKind", [
  z
    .object({
      scopeCode: z.literal("school_admissions"),
      targetId: uuid,
      targetKind: z.literal("managed_school_application"),
    })
    .strict(),
  z
    .object({
      scopeCode: z.literal("student_500_visa"),
      targetId: uuid,
      targetKind: z.literal("student_500_visa_application"),
    })
    .strict(),
]);

export const exactTargetAgreementTermsSchema = serviceAgreementTermsSchema
  .omit({ schemaVersion: true })
  .extend({
    projectId: uuid,
    schemaVersion: z.literal(EXACT_TARGET_TERMS_SCHEMA_VERSION),
    targets: z.array(exactTargetSchema).min(1).max(13),
  })
  .strict();

export type ExactAgreementTarget = z.infer<typeof exactTargetSchema>;
export type ExactTargetAgreementTerms = z.infer<
  typeof exactTargetAgreementTermsSchema
>;

function compareTargets(
  left: ExactAgreementTarget,
  right: ExactAgreementTarget
) {
  const leftKey = `${left.targetKind}:${left.targetId}`;
  const rightKey = `${right.targetKind}:${right.targetId}`;
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

export function canonicalExactAgreementTargets(
  value: unknown
): ExactAgreementTarget[] | null {
  const result = z.array(exactTargetSchema).min(1).max(13).safeParse(value);
  if (!result.success) {
    return null;
  }
  const targets = [...result.data].sort(compareTargets);
  const keys = targets.map(
    (target) => `${target.targetKind}:${target.targetId}`
  );
  const schools = targets.filter(
    (target) => target.targetKind === "managed_school_application"
  ).length;
  if (
    new Set(keys).size !== keys.length ||
    schools > 12 ||
    targets.length - schools > 1
  ) {
    return null;
  }
  return targets;
}

/**
 * Reject duplicates rather than silently dropping a proposed target. Scope
 * codes must describe exactly the signed targets, not a broader service.
 */
export function parseExactTargetAgreementTerms(value: unknown): {
  payload: string;
  projectId: string;
  schemaVersion: typeof EXACT_TARGET_TERMS_SCHEMA_VERSION;
  scopeCodes: ServiceEngagementScopeCode[];
  serviceMode: ExactTargetAgreementTerms["serviceMode"];
  targets: ExactAgreementTarget[];
  termsSha256: string;
} | null {
  const result = exactTargetAgreementTermsSchema.safeParse(value);
  if (!result.success) {
    return null;
  }
  const targets = canonicalExactAgreementTargets(result.data.targets);
  if (!targets) {
    return null;
  }
  const scopeCodes = (
    ["school_admissions", "student_500_visa"] as const
  ).filter((scopeCode) =>
    targets.some((target) => target.scopeCode === scopeCode)
  );
  if (
    result.data.scopeCodes.length !== scopeCodes.length ||
    !sameScopeCodes(result.data.scopeCodes, scopeCodes)
  ) {
    return null;
  }
  const canonical: ExactTargetAgreementTerms = {
    ...result.data,
    scopeCodes,
    targets,
  };
  const payload = canonicalProjectOperationRequest(canonical);
  if (
    new TextEncoder().encode(payload).byteLength >
    SERVICE_AGREEMENT_TERMS_MAX_BYTES
  ) {
    return null;
  }
  return {
    payload,
    projectId: canonical.projectId,
    schemaVersion: canonical.schemaVersion,
    scopeCodes,
    serviceMode: canonical.serviceMode,
    targets,
    termsSha256: createHash("sha256").update(payload, "utf8").digest("hex"),
  };
}

/**
 * Validate canonical bytes and compare the complete originally reserved set.
 * Released rows still belong in `persistedTargets`: release changes future
 * authority, not the terms the customer signed. Callers must obtain these rows
 * and the Project identity from the same authorized, locked transaction.
 */
export function exactTargetTermsMatchPersistedSet(input: {
  projectId: string;
  persistedTargets: readonly ExactAgreementTarget[];
  scopeCodes: readonly string[];
  serviceMode: string;
  termsPayload: string;
  termsSha256: string;
}): boolean {
  let value: unknown;
  try {
    value = JSON.parse(input.termsPayload);
  } catch {
    return false;
  }
  const terms = parseExactTargetAgreementTerms(value);
  if (
    !terms ||
    terms.payload !== input.termsPayload ||
    terms.termsSha256 !== input.termsSha256 ||
    terms.projectId !== input.projectId.toLowerCase() ||
    terms.serviceMode !== input.serviceMode ||
    !sameScopeCodes(terms.scopeCodes, input.scopeCodes) ||
    terms.scopeCodes.length !== input.scopeCodes.length
  ) {
    return false;
  }
  const persisted = z
    .array(exactTargetSchema)
    .safeParse(input.persistedTargets);
  if (!persisted.success || persisted.data.length !== terms.targets.length) {
    return false;
  }
  const targets = [...persisted.data].sort(compareTargets);
  return targets.every(
    (target, index) =>
      target.targetKind === terms.targets[index]?.targetKind &&
      target.targetId === terms.targets[index]?.targetId &&
      target.scopeCode === terms.targets[index]?.scopeCode
  );
}
