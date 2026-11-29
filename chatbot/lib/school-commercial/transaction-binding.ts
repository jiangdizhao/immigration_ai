import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  commercialInstitutionIdentity,
  commercialPartnerOrganization,
  commercialSchoolFormVersion,
  commercialSchoolRepresentation,
  projectServiceIntent,
  schoolAdmissionCase,
  schoolApplication,
  schoolCommercialAssignment,
  schoolCommercialRoute,
  schoolCommercialRouteVersion,
  serviceAgreementAcceptance,
  serviceAgreementVersion,
  serviceEngagement,
  serviceEngagementTarget,
  servicePaymentCondition,
  servicePaymentEvidence,
  servicePaymentResolution,
  serviceSignatureEvidence,
} from "@/lib/db/schema";
import { canonicalJson } from "@/lib/managed-target/policy";
import {
  canonicalExactAgreementTargets,
  exactTargetTermsMatchPersistedSet,
} from "@/lib/service-engagement/exact-target-terms";
import { evaluateServicePaymentState } from "@/lib/service-payment/policy";
import { SubmissionAuthorizationError } from "@/lib/submission-authorization/contracts";
import {
  type SchoolChannelBinding,
  schoolChannelBindingSchema,
} from "./binding";

type Database = ReturnType<typeof getLazyDatabase>;
export type SchoolChannelTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];
export type SchoolChannelAction =
  | "authorize"
  | "request_handoff"
  | "accept_handoff"
  | "record_external_evidence";
/** The policy must validate the exact package disclosure and other approved authorities inside this transaction. */
export type SchoolChannelTransactionAuthority = {
  revalidate(input: {
    tx: SchoolChannelTransaction;
    binding: SchoolChannelBinding;
    actorUserId: string;
    action: SchoolChannelAction;
  }): Promise<boolean>;
};
export const unavailableSchoolChannelTransactionAuthority: SchoolChannelTransactionAuthority =
  { revalidate: async () => false };
const unavailable = (): never => {
  throw new SubmissionAuthorizationError("source_unavailable");
};
function current(from: Date | null, until: Date | null, now: Date) {
  return (
    from !== null &&
    until !== null &&
    from.getTime() <= now.getTime() &&
    now.getTime() < until.getTime()
  );
}
function rowsOf<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? (value as T[])
    : ((value as { rows?: T[] } | null)?.rows ?? []);
}

/** Stable digest of the complete bounded payment observation. */
export function schoolPaymentObservationSha256(input: {
  conditionId: string;
  conditionRevision: number;
  status: string;
  evidences: readonly {
    id: string;
    status: string;
    verificationRevision: number | null;
  }[];
  resolutions: readonly {
    id: string;
    kind: string;
    supersedesId: string | null;
  }[];
}) {
  return createHash("sha256")
    .update(
      canonicalJson({
        conditionId: input.conditionId,
        conditionRevision: input.conditionRevision,
        status: input.status,
        evidences: [...input.evidences].sort((a, b) =>
          a.id < b.id ? -1 : a.id > b.id ? 1 : 0
        ),
        resolutions: [...input.resolutions].sort((a, b) =>
          a.id < b.id ? -1 : a.id > b.id ? 1 : 0
        ),
      })
    )
    .digest("hex");
}

/**
 * Project is locked by M8 before this function. Lock exact mutable sources and
 * recompute every source identity before a prospective mutation. The injected
 * authority independently rechecks the unresolved exact-package disclosure and
 * business policy; production supplies the always-unavailable implementation.
 */
export async function assertSchoolChannelBindingCurrent(input: {
  tx: SchoolChannelTransaction;
  rawBinding: unknown;
  actorUserId: string;
  action: SchoolChannelAction;
  authority: SchoolChannelTransactionAuthority;
}): Promise<SchoolChannelBinding> {
  const parsed = schoolChannelBindingSchema.safeParse(input.rawBinding);
  if (!parsed.success) {
    return unavailable();
  }
  const b = parsed.data;
  const tx = input.tx;
  const [target] = await tx
    .select()
    .from(schoolApplication)
    .where(
      and(
        eq(schoolApplication.projectId, b.projectId),
        eq(schoolApplication.id, b.targetId)
      )
    )
    .for("update")
    .limit(1);
  const [route] = await tx
    .select()
    .from(schoolCommercialRoute)
    .where(
      and(
        eq(schoolCommercialRoute.projectId, b.projectId),
        eq(schoolCommercialRoute.id, b.routeId),
        eq(schoolCommercialRoute.schoolApplicationId, b.targetId)
      )
    )
    .for("update")
    .limit(1);
  const [routeVersion] = await tx
    .select()
    .from(schoolCommercialRouteVersion)
    .where(
      and(
        eq(schoolCommercialRouteVersion.id, b.routeVersionId),
        eq(schoolCommercialRouteVersion.routeId, b.routeId),
        eq(schoolCommercialRouteVersion.projectId, b.projectId)
      )
    )
    .limit(1);
  const [institution] = await tx
    .select()
    .from(commercialInstitutionIdentity)
    .where(eq(commercialInstitutionIdentity.id, b.institutionId))
    .for("update")
    .limit(1);
  const [representation] = await tx
    .select()
    .from(commercialSchoolRepresentation)
    .where(eq(commercialSchoolRepresentation.id, b.representationId))
    .for("update")
    .limit(1);
  const [recipient] = await tx
    .select()
    .from(commercialPartnerOrganization)
    .where(eq(commercialPartnerOrganization.id, b.recipientOrganizationId))
    .for("update")
    .limit(1);
  const [form] = await tx
    .select()
    .from(commercialSchoolFormVersion)
    .where(eq(commercialSchoolFormVersion.id, b.formVersionId))
    .limit(1);
  const [latestForm] = await tx
    .select({ version: commercialSchoolFormVersion.version })
    .from(commercialSchoolFormVersion)
    .where(eq(commercialSchoolFormVersion.representationId, b.representationId))
    .orderBy(desc(commercialSchoolFormVersion.version))
    .limit(1);
  const [assignment] = await tx
    .select()
    .from(schoolCommercialAssignment)
    .where(
      and(
        eq(schoolCommercialAssignment.projectId, b.projectId),
        eq(schoolCommercialAssignment.id, b.assignmentId)
      )
    )
    .for("update")
    .limit(1);
  const clock = rowsOf<{ now: Date | string }>(
    await tx.execute(sql`select now() as now`)
  )[0];
  if (!clock) {
    return unavailable();
  }
  const now = new Date(clock.now);
  if (
    !Number.isFinite(now.getTime()) ||
    !target ||
    target.status === "archived" ||
    target.revision !== b.targetVersion ||
    !route ||
    route.revision !== b.routeRevision ||
    route.currentVersionId !== b.routeVersionId ||
    !routeVersion ||
    routeVersion.version !== b.routeRevision ||
    routeVersion.targetRevision !== b.targetVersion ||
    routeVersion.mode !== b.routeMode ||
    routeVersion.schoolApplicationId !== b.targetId ||
    routeVersion.institutionId !== b.institutionId ||
    routeVersion.representationId !== b.representationId ||
    routeVersion.representationRevision !== b.representationRevision ||
    routeVersion.formVersionId !== b.formVersionId ||
    routeVersion.recipientOrganizationId !== b.recipientOrganizationId
  ) {
    return unavailable();
  }
  const [admission] = await tx
    .select({ serviceMode: schoolAdmissionCase.serviceMode })
    .from(schoolAdmissionCase)
    .where(
      and(
        eq(schoolAdmissionCase.projectId, b.projectId),
        eq(schoolAdmissionCase.applicationId, b.targetId)
      )
    )
    .for("update")
    .limit(1);
  if (admission) {
    if (admission.serviceMode !== "managed_service") {
      return unavailable();
    }
  } else {
    const [intent] = await tx
      .select({ intent: projectServiceIntent.intent })
      .from(projectServiceIntent)
      .where(
        and(
          eq(projectServiceIntent.projectId, b.projectId),
          eq(projectServiceIntent.schoolApplicationId, b.targetId)
        )
      )
      .for("update")
      .limit(1);
    if (!intent || intent.intent !== "managed_requested") {
      return unavailable();
    }
  }
  if (
    !institution ||
    institution.status !== "active" ||
    institution.revision !== b.institutionRevision ||
    institution.sourceInstitutionId !== target.institutionId ||
    !representation ||
    representation.status !== "active" ||
    representation.verification !== "authority_verified" ||
    !representation.authorityCode ||
    representation.revision !== b.representationRevision ||
    representation.institutionId !== b.institutionId ||
    representation.organizationId !== b.recipientOrganizationId ||
    representation.channel !== b.routeMode ||
    !current(representation.validFrom, representation.validUntil, now) ||
    !recipient ||
    recipient.status !== "active" ||
    recipient.revision !== b.recipientOrganizationRevision ||
    (b.routeMode === "managed_direct"
      ? recipient.kind !== "own_organization"
      : recipient.kind !== "australian_first_tier")
  ) {
    return unavailable();
  }
  if (routeVersion.domesticIntakeOrganizationId) {
    const [domestic] = await tx
      .select()
      .from(commercialPartnerOrganization)
      .where(
        eq(
          commercialPartnerOrganization.id,
          routeVersion.domesticIntakeOrganizationId
        )
      )
      .for("update")
      .limit(1);
    if (
      !domestic ||
      domestic.status !== "active" ||
      domestic.kind !== "domestic_intake"
    ) {
      return unavailable();
    }
  }
  if (
    !form ||
    form.institutionId !== b.institutionId ||
    form.representationId !== b.representationId ||
    form.channel !== b.routeMode ||
    form.version !== b.formVersion ||
    latestForm?.version !== b.formVersion ||
    form.applicability !== b.formApplicability ||
    form.contentSha256 !== b.formSha256 ||
    !current(form.validFrom, form.validUntil, now) ||
    (form.applicability === "required" &&
      (form.availability !== "available" || !form.byteLength)) ||
    (form.applicability === "not_required" && !form.authorityCode)
  ) {
    return unavailable();
  }
  if (
    !assignment ||
    assignment.schoolApplicationId !== b.targetId ||
    assignment.targetRevision !== b.targetVersion ||
    assignment.status !== "active" ||
    assignment.revision !== b.assignmentRevision ||
    assignment.purpose !== "school_handoff" ||
    assignment.workerUserId !== b.recipientUserId ||
    assignment.organizationId !== b.recipientOrganizationId ||
    b.senderUserId !== assignment.workerUserId
  ) {
    return unavailable();
  }
  const [engagement] = await tx
    .select()
    .from(serviceEngagement)
    .where(
      and(
        eq(serviceEngagement.projectId, b.projectId),
        eq(serviceEngagement.id, b.engagementId)
      )
    )
    .for("update")
    .limit(1);
  if (
    !engagement ||
    engagement.scopeModel !== "exact_targets_v2" ||
    engagement.status !== b.engagementStatus ||
    engagement.serviceMode !== "managed" ||
    engagement.revision < b.engagementRevision ||
    engagement.currentAgreementVersionId !== b.agreementVersionId
  ) {
    return unavailable();
  }
  const targets = await tx
    .select()
    .from(serviceEngagementTarget)
    .where(eq(serviceEngagementTarget.engagementId, engagement.id))
    .for("update")
    .limit(14);
  if (
    targets.length === 0 ||
    targets.length > 13 ||
    !targets.some(
      (targetRow) =>
        targetRow.projectId === b.projectId &&
        targetRow.id === b.targetReservationId &&
        targetRow.revision === b.targetReservationRevision &&
        targetRow.targetKind === "managed_school_application" &&
        targetRow.schoolApplicationId === b.targetId &&
        targetRow.status === b.targetReservationStatus
    )
  ) {
    return unavailable();
  }
  const persistedTargets = targets.map((targetRow) => ({
    targetKind: targetRow.targetKind,
    targetId:
      targetRow.schoolApplicationId ?? targetRow.student500ApplicationId,
    scopeCode: targetRow.scopeCode,
  }));
  const canonicalTargets = canonicalExactAgreementTargets(persistedTargets);
  const initialTargets = canonicalExactAgreementTargets(
    engagement.initialTargets
  );
  const [agreement] = await tx
    .select()
    .from(serviceAgreementVersion)
    .where(
      and(
        eq(serviceAgreementVersion.id, b.agreementVersionId),
        eq(serviceAgreementVersion.projectId, b.projectId),
        eq(serviceAgreementVersion.engagementId, b.engagementId)
      )
    )
    .for("update")
    .limit(1);
  if (
    !agreement ||
    agreement.status !== "issued" ||
    agreement.termsSchemaVersion !== "phase15.service-agreement-terms.v2" ||
    agreement.termsSha256 !== b.agreementTermsSha256 ||
    !canonicalTargets ||
    !initialTargets ||
    !exactTargetTermsMatchPersistedSet({
      projectId: b.projectId,
      persistedTargets: canonicalTargets,
      scopeCodes: engagement.scopeCodes,
      serviceMode: engagement.serviceMode,
      termsPayload: agreement.termsPayload,
      termsSha256: agreement.termsSha256,
    }) ||
    !exactTargetTermsMatchPersistedSet({
      projectId: b.projectId,
      persistedTargets: initialTargets,
      scopeCodes: engagement.scopeCodes,
      serviceMode: engagement.serviceMode,
      termsPayload: agreement.termsPayload,
      termsSha256: agreement.termsSha256,
    })
  ) {
    return unavailable();
  }
  const [acceptance] = await tx
    .select()
    .from(serviceAgreementAcceptance)
    .where(
      and(
        eq(serviceAgreementAcceptance.projectId, b.projectId),
        eq(serviceAgreementAcceptance.agreementVersionId, b.agreementVersionId),
        eq(serviceAgreementAcceptance.termsSha256, b.agreementTermsSha256)
      )
    )
    .limit(1);
  const [signature] = await tx
    .select()
    .from(serviceSignatureEvidence)
    .where(
      and(
        eq(serviceSignatureEvidence.id, b.signatureEvidenceId),
        eq(serviceSignatureEvidence.projectId, b.projectId),
        eq(serviceSignatureEvidence.agreementVersionId, b.agreementVersionId)
      )
    )
    .for("update")
    .limit(1);
  if (
    !acceptance ||
    !signature ||
    signature.verificationStatus !== "verified" ||
    signature.termsSha256 !== b.agreementTermsSha256
  ) {
    return unavailable();
  }
  const [condition] = await tx
    .select()
    .from(servicePaymentCondition)
    .where(
      and(
        eq(servicePaymentCondition.id, b.paymentConditionId),
        eq(servicePaymentCondition.projectId, b.projectId),
        eq(servicePaymentCondition.engagementId, b.engagementId),
        isNull(servicePaymentCondition.supersededAt)
      )
    )
    .for("update")
    .limit(1);
  if (
    !condition ||
    condition.agreementVersionId !== b.agreementVersionId ||
    condition.agreementTermsSha256 !== b.agreementTermsSha256
  ) {
    return unavailable();
  }
  const evidences = await tx
    .select()
    .from(servicePaymentEvidence)
    .where(eq(servicePaymentEvidence.conditionId, condition.id))
    .for("update")
    .limit(201);
  const resolutions = await tx
    .select()
    .from(servicePaymentResolution)
    .where(eq(servicePaymentResolution.conditionId, condition.id))
    .for("update")
    .limit(201);
  if (evidences.length + resolutions.length > 200) {
    return unavailable();
  }
  const payment = evaluateServicePaymentState({
    condition: {
      agreementTermsSha256: condition.agreementTermsSha256,
      agreementVersionId: condition.agreementVersionId,
      amountMinor: condition.amountMinor,
      conditionId: condition.id,
      currency: condition.currency,
      requirement: condition.requirement as
        | "required"
        | "not_required"
        | "unknown",
      supersededAt: condition.supersededAt?.toISOString() ?? null,
    },
    currentAgreementTermsSha256: b.agreementTermsSha256,
    currentAgreementVersionId: b.agreementVersionId,
    engagementStatus: engagement.status,
    evidences: evidences.map((e) => ({
      amountMinor: e.declaredAmountMinor,
      currency: e.declaredCurrency,
      evidenceId: e.id,
      status: e.verificationStatus as "pending" | "verified" | "rejected",
      submittedAt: e.submittedAt.toISOString(),
      verifiedAt: e.verifiedAt?.toISOString() ?? null,
    })),
    resolutions: resolutions.map((r) => ({
      evidenceId: r.evidenceId,
      kind: r.resolutionKind as
        | "dispute"
        | "refund"
        | "reversal"
        | "void"
        | "correction",
      resolutionId: r.id,
      resolvedAt: r.resolvedAt.toISOString(),
      supersedesResolutionId: r.supersedesResolutionId,
    })),
  });
  if (
    !["NOT_REQUIRED", "SATISFIED"].includes(payment.status) ||
    (payment.status === "NOT_REQUIRED" &&
      !condition.contractualBasisCode.trim()) ||
    schoolPaymentObservationSha256({
      conditionId: condition.id,
      conditionRevision: condition.createdProjectRevision,
      status: payment.status,
      evidences: evidences.map((e) => ({
        id: e.id,
        status: e.verificationStatus,
        verificationRevision: e.verificationProjectRevision,
      })),
      resolutions: resolutions.map((r) => ({
        id: r.id,
        kind: r.resolutionKind,
        supersedesId: r.supersedesResolutionId,
      })),
    }) !== b.paymentStateSha256
  ) {
    return unavailable();
  }
  // Invalidation inserts do not take the Project lock. Lock the exact parent
  // confirmations so their foreign-key checks cannot race this transaction.
  const confirmations = rowsOf<{ id: string }>(
    await tx.execute(
      sql`select c."id" from "SubmissionPackageConfirmation" c where c."projectId" = ${b.projectId} and c."packageVersionId" = ${b.packageVersionId} and c."targetVersion" = ${b.targetVersion} and c."confirmationType" in ('package_content_review','customer_declarations') for update`
    )
  );
  if (confirmations.length !== 2) {
    return unavailable();
  }
  const packages = rowsOf<{ count: number }>(
    await tx.execute(sql`
    select count(*)::int as count from "SubmissionPackage" p
    where p."id" = ${b.packageVersionId} and p."projectId" = ${b.projectId} and p."targetKind" = 'managed_school_application' and p."targetId" = ${b.targetId} and p."version" = ${b.packageVersion} and p."manifestSha256" = ${b.manifestSha256}
      and not exists (select 1 from "SubmissionPackage" newer where newer."projectId" = p."projectId" and newer."targetKind" = p."targetKind" and newer."targetId" = p."targetId" and newer."version" > p."version")
      and (select count(*) from "SubmissionPackageConfirmation" c join "SubmissionPackageConfirmationFinalization" f on f."confirmationId" = c."id" and f."projectId" = c."projectId" and f."packageVersionId" = c."packageVersionId" where c."projectId" = p."projectId" and c."packageVersionId" = p."id" and c."targetVersion" = ${b.targetVersion} and c."confirmationType" in ('package_content_review','customer_declarations') and c."manifestSha256" = p."manifestSha256" and f."validatedDependencySha256" = p."dependencySha256" and not exists (select 1 from "SubmissionPackageInvalidation" i where i."confirmationId" = c."id")) = 2
  `)
  );
  if (Number(packages[0]?.count ?? 0) !== 1) {
    return unavailable();
  }
  if (
    !(await input.authority.revalidate({
      tx,
      binding: b,
      actorUserId: input.actorUserId,
      action: input.action,
    }))
  ) {
    return unavailable();
  }
  return b;
}
