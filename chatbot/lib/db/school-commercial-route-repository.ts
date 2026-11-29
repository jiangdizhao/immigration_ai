import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  SchoolCommercialRouteError,
  type SchoolCommercialRouteStore,
  type SchoolCommercialRouteView,
} from "@/lib/school-commercial/route-service";
import { isNonGuestServiceAccount } from "@/lib/service-engagement/policy";
import { getLazyDatabase } from "./runtime-client";
import {
  commercialInstitutionIdentity,
  commercialPartnerOrganization,
  commercialSchoolFormVersion,
  commercialSchoolRepresentation,
  projectEvent,
  projectOperation,
  schoolAdmissionCase,
  schoolApplication,
  schoolCommercialRoute,
  schoolCommercialRouteVersion,
  studyJourneyProject,
  user,
} from "./schema";

const db = getLazyDatabase();
type Database = typeof db;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
function routeId(projectId: string, schoolApplicationId: string) {
  const bytes = createHash("sha256")
    .update(`phase15.school-route.v1\0${projectId}\0${schoolApplicationId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 15) | 80;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
async function projectAndSchool(
  tx: Tx,
  actorUserId: string,
  projectId: string,
  schoolApplicationId: string,
  lock: boolean
) {
  const p = tx
    .select()
    .from(studyJourneyProject)
    .where(eq(studyJourneyProject.id, projectId))
    .limit(1);
  const [project] = lock ? await p.for("update") : await p;
  const a = tx
    .select({ id: user.id, role: user.role, email: user.email })
    .from(user)
    .where(eq(user.id, actorUserId))
    .limit(1);
  const [actor] = lock ? await a.for("update") : await a;
  if (
    !project ||
    !actor ||
    actor.id !== project.ownerUserId ||
    actor.role !== "user" ||
    !actor.email ||
    !isNonGuestServiceAccount(actor.email)
  ) {
    throw new SchoolCommercialRouteError("not_found");
  }
  const s = tx
    .select()
    .from(schoolApplication)
    .where(
      and(
        eq(schoolApplication.projectId, project.id),
        eq(schoolApplication.id, schoolApplicationId)
      )
    )
    .limit(1);
  const [school] = lock ? await s.for("update") : await s;
  if (!school || school.ownerUserId !== project.ownerUserId) {
    throw new SchoolCommercialRouteError("not_found");
  }
  return { project, school };
}
async function view(
  tx: Tx,
  projectId: string,
  id: string,
  projectRevision: number,
  at: Date
): Promise<SchoolCommercialRouteView | null> {
  const [head] = await tx
    .select()
    .from(schoolCommercialRoute)
    .where(
      and(
        eq(schoolCommercialRoute.projectId, projectId),
        eq(schoolCommercialRoute.id, id)
      )
    )
    .limit(1);
  if (!head) {
    return null;
  }
  const [version] = await tx
    .select()
    .from(schoolCommercialRouteVersion)
    .where(
      and(
        eq(schoolCommercialRouteVersion.routeId, head.id),
        eq(schoolCommercialRouteVersion.id, head.currentVersionId),
        eq(schoolCommercialRouteVersion.projectId, projectId)
      )
    )
    .limit(1);
  if (
    !version ||
    version.version !== head.revision ||
    version.schoolApplicationId !== head.schoolApplicationId
  ) {
    throw new SchoolCommercialRouteError("state_conflict");
  }
  if (
    ![
      "diy",
      "managed_unselected",
      "managed_direct",
      "managed_first_tier",
    ].includes(version.mode)
  ) {
    throw new SchoolCommercialRouteError("state_conflict");
  }
  let sourceValidity: SchoolCommercialRouteView["sourceValidity"] = "current";
  let sourceReason: string | null = null;
  let formApplicability: SchoolCommercialRouteView["formApplicability"] =
    version.mode === "diy" ? "not_applicable" : "unknown";
  let formAvailability: SchoolCommercialRouteView["formAvailability"] =
    version.mode === "diy" ? "not_applicable" : "unknown";
  let formVersionNumber: number | null = null;
  const [target] = await tx
    .select()
    .from(schoolApplication)
    .where(
      and(
        eq(schoolApplication.projectId, projectId),
        eq(schoolApplication.id, head.schoolApplicationId)
      )
    )
    .limit(1);
  if (
    !target ||
    target.status === "archived" ||
    target.revision !== version.targetRevision
  ) {
    sourceValidity = "stale";
    sourceReason = "target_changed";
  }
  const [admission] = await tx
    .select({ serviceMode: schoolAdmissionCase.serviceMode })
    .from(schoolAdmissionCase)
    .where(
      and(
        eq(schoolAdmissionCase.projectId, projectId),
        eq(schoolAdmissionCase.applicationId, head.schoolApplicationId)
      )
    )
    .limit(1);
  if (
    admission &&
    ((version.mode === "diy" && admission.serviceMode !== "self_service") ||
      (version.mode !== "diy" && admission.serviceMode !== "managed_service"))
  ) {
    sourceValidity = "stale";
    sourceReason = "admissions_mode_changed";
  }
  if (
    sourceValidity === "current" &&
    (version.mode === "managed_direct" || version.mode === "managed_first_tier")
  ) {
    const [institution] = version.institutionId
      ? await tx
          .select()
          .from(commercialInstitutionIdentity)
          .where(eq(commercialInstitutionIdentity.id, version.institutionId))
          .limit(1)
      : [];
    const [representation] = version.representationId
      ? await tx
          .select()
          .from(commercialSchoolRepresentation)
          .where(
            eq(commercialSchoolRepresentation.id, version.representationId)
          )
          .limit(1)
      : [];
    const [recipient] = version.recipientOrganizationId
      ? await tx
          .select()
          .from(commercialPartnerOrganization)
          .where(
            eq(
              commercialPartnerOrganization.id,
              version.recipientOrganizationId
            )
          )
          .limit(1)
      : [];
    const [domestic] = version.domesticIntakeOrganizationId
      ? await tx
          .select()
          .from(commercialPartnerOrganization)
          .where(
            eq(
              commercialPartnerOrganization.id,
              version.domesticIntakeOrganizationId
            )
          )
          .limit(1)
      : [];
    if (
      !institution ||
      institution.status !== "active" ||
      target?.institutionId !== institution.sourceInstitutionId ||
      !representation ||
      representation.status !== "active" ||
      representation.verification !== "authority_verified" ||
      representation.revision !== version.representationRevision ||
      representation.institutionId !== institution.id ||
      representation.organizationId !== recipient?.id ||
      representation.channel !== version.mode ||
      !currentInterval(
        representation.validFrom,
        representation.validUntil,
        at
      ) ||
      !recipient ||
      recipient.status !== "active" ||
      (version.mode === "managed_direct"
        ? recipient.kind !== "own_organization"
        : recipient.kind !== "australian_first_tier") ||
      (version.domesticIntakeOrganizationId !== null &&
        (!domestic ||
          domestic.kind !== "domestic_intake" ||
          domestic.status !== "active"))
    ) {
      sourceValidity = "stale";
      sourceReason = "representation_or_identity_changed";
    } else if (version.formVersionId) {
      const [form] = await tx
        .select({
          version: commercialSchoolFormVersion.version,
          applicability: commercialSchoolFormVersion.applicability,
          availability: commercialSchoolFormVersion.availability,
          contentSha256: commercialSchoolFormVersion.contentSha256,
          byteLength: commercialSchoolFormVersion.byteLength,
          authorityCode: commercialSchoolFormVersion.authorityCode,
          institutionId: commercialSchoolFormVersion.institutionId,
          representationId: commercialSchoolFormVersion.representationId,
          channel: commercialSchoolFormVersion.channel,
          validFrom: commercialSchoolFormVersion.validFrom,
          validUntil: commercialSchoolFormVersion.validUntil,
        })
        .from(commercialSchoolFormVersion)
        .where(eq(commercialSchoolFormVersion.id, version.formVersionId))
        .limit(1);
      formVersionNumber = form?.version ?? null;
      formApplicability =
        form?.applicability === "required" ||
        form?.applicability === "not_required" ||
        form?.applicability === "unknown"
          ? form.applicability
          : "unknown";
      formAvailability =
        form?.applicability === "not_required" && form.authorityCode
          ? "not_applicable"
          : form?.applicability === "required" &&
              form.availability === "available" &&
              form.contentSha256 !== null &&
              form.byteLength !== null &&
              currentInterval(form.validFrom, form.validUntil, at)
            ? "available"
            : form?.applicability === "unknown"
              ? "unknown"
              : "unavailable";
      const [latest] = await tx
        .select({ version: commercialSchoolFormVersion.version })
        .from(commercialSchoolFormVersion)
        .where(
          eq(commercialSchoolFormVersion.representationId, representation.id)
        )
        .orderBy(desc(commercialSchoolFormVersion.version))
        .limit(1);
      if (
        !form ||
        form.institutionId !== institution.id ||
        form.representationId !== representation.id ||
        form.channel !== version.mode ||
        latest?.version !== form.version ||
        !currentInterval(form.validFrom, form.validUntil, at) ||
        (form.applicability === "required" &&
          (form.availability !== "available" ||
            !form.contentSha256 ||
            !form.byteLength)) ||
        (form.applicability === "not_required" && !form.authorityCode)
      ) {
        sourceValidity = "stale";
        sourceReason = "form_changed_or_unavailable";
      } else if (form.applicability === "unknown") {
        sourceValidity = "unavailable";
        sourceReason = "form_applicability_unknown";
      }
    } else {
      sourceValidity = "unavailable";
      sourceReason = "form_applicability_unknown";
    }
  } else if (
    sourceValidity === "current" &&
    version.mode === "managed_unselected"
  ) {
    sourceValidity = "unavailable";
    sourceReason = "route_unselected";
  }
  return {
    routeId: head.id,
    versionId: version.id,
    revision: head.revision,
    targetRevision: version.targetRevision,
    mode: version.mode as SchoolCommercialRouteView["mode"],
    institutionId: version.institutionId,
    representationId: version.representationId,
    representationRevision: version.representationRevision,
    domesticIntakeOrganizationId: version.domesticIntakeOrganizationId,
    formVersionId: version.formVersionId,
    recipientOrganizationId: version.recipientOrganizationId,
    formApplicability,
    formAvailability,
    formVersion: formVersionNumber,
    projectRevision,
    sourceValidity,
    sourceReason,
  };
}
function currentInterval(from: Date | null, until: Date | null, now: Date) {
  return (
    from !== null &&
    until !== null &&
    from.getTime() <= now.getTime() &&
    now.getTime() < until.getTime()
  );
}
function isUnique(error: unknown) {
  for (
    let current = error, depth = 0;
    current && typeof current === "object" && depth < 4;
    depth += 1
  ) {
    const detail = current as { code?: unknown; cause?: unknown };
    if (detail.code === "23505") {
      return true;
    }
    current = detail.cause;
  }
  return false;
}

/** Owner-selected route metadata is not a customer-data grant or a handoff. */
export function createPostgresSchoolCommercialRouteStore(
  options: { database?: Database; now?: () => Date } = {}
): SchoolCommercialRouteStore {
  const database = options.database ?? db;
  const now = options.now ?? (() => new Date());
  return {
    async read(input) {
      return await database.transaction(
        async (tx) => {
          const { project } = await projectAndSchool(
            tx,
            input.actorUserId,
            input.projectId,
            input.schoolApplicationId,
            false
          );
          const result = await view(
            tx,
            project.id,
            routeId(project.id, input.schoolApplicationId),
            project.revision,
            now()
          );
          return result && project.status !== "active"
            ? {
                ...result,
                sourceValidity: "unavailable" as const,
                sourceReason: "project_closed",
              }
            : result;
        },
        { accessMode: "read only", isolationLevel: "repeatable read" }
      );
    },
    async set(input) {
      const request = input.request;
      const id = routeId(request.projectId, request.schoolApplicationId);
      try {
        return await database.transaction(async (tx) => {
          const opId = randomUUID();
          const [inserted] = await tx
            .insert(projectOperation)
            .values({
              id: opId,
              actorUserId: input.actorUserId,
              operationId: request.operationKey,
              operationType: "school_commercial_route_set",
              requestHash: input.requestSha256,
              resultKind: "school_commercial_route",
              resultId: id,
            })
            .onConflictDoNothing({
              target: [
                projectOperation.actorUserId,
                projectOperation.operationType,
                projectOperation.operationId,
              ],
            })
            .returning({
              id: projectOperation.id,
              resultId: projectOperation.resultId,
              requestHash: projectOperation.requestHash,
            });
          const [existingOperation] = inserted
            ? [inserted]
            : await tx
                .select({
                  id: projectOperation.id,
                  resultId: projectOperation.resultId,
                  requestHash: projectOperation.requestHash,
                })
                .from(projectOperation)
                .where(
                  and(
                    eq(projectOperation.actorUserId, input.actorUserId),
                    eq(
                      projectOperation.operationType,
                      "school_commercial_route_set"
                    ),
                    eq(projectOperation.operationId, request.operationKey)
                  )
                )
                .for("update")
                .limit(1);
          if (
            !existingOperation ||
            existingOperation.requestHash !== input.requestSha256 ||
            existingOperation.resultId !== id
          ) {
            throw new SchoolCommercialRouteError("idempotency_conflict");
          }
          const { project, school } = await projectAndSchool(
            tx,
            input.actorUserId,
            request.projectId,
            request.schoolApplicationId,
            true
          );
          if (project.status !== "active" || school.status === "archived") {
            throw new SchoolCommercialRouteError("state_conflict");
          }
          if (!inserted) {
            const old = await view(tx, project.id, id, project.revision, now());
            if (!old) {
              throw new SchoolCommercialRouteError("state_conflict");
            }
            return { replayed: true, route: old };
          }
          const [head] = await tx
            .select()
            .from(schoolCommercialRoute)
            .where(
              and(
                eq(schoolCommercialRoute.projectId, project.id),
                eq(schoolCommercialRoute.id, id)
              )
            )
            .for("update")
            .limit(1);
          if (
            project.revision !== request.expectedProjectRevision ||
            school.revision !== request.expectedTargetRevision ||
            (head?.revision ?? 0) !== request.expectedRouteRevision
          ) {
            throw new SchoolCommercialRouteError("revision_conflict");
          }
          const [admission] = await tx
            .select({ serviceMode: schoolAdmissionCase.serviceMode })
            .from(schoolAdmissionCase)
            .where(
              and(
                eq(schoolAdmissionCase.projectId, project.id),
                eq(schoolAdmissionCase.applicationId, school.id)
              )
            )
            .limit(1);
          if (
            admission &&
            ((request.mode === "diy" &&
              admission.serviceMode !== "self_service") ||
              (request.mode !== "diy" &&
                admission.serviceMode !== "managed_service"))
          ) {
            throw new SchoolCommercialRouteError("state_conflict");
          }
          let institutionId: string | null = null;
          let representationId: string | null = null;
          let representationRevision: number | null = null;
          let domesticIntakeOrganizationId: string | null = null;
          let formVersionId: string | null = null;
          let recipientOrganizationId: string | null = null;
          const timestamp = now();
          if (
            request.mode === "managed_direct" ||
            request.mode === "managed_first_tier"
          ) {
            const [institution] = await tx
              .select()
              .from(commercialInstitutionIdentity)
              .where(
                eq(commercialInstitutionIdentity.id, request.institutionId)
              )
              .for("update")
              .limit(1);
            const [representation] = await tx
              .select()
              .from(commercialSchoolRepresentation)
              .where(
                eq(commercialSchoolRepresentation.id, request.representationId)
              )
              .for("update")
              .limit(1);
            if (
              !institution ||
              institution.status !== "active" ||
              !school.institutionId ||
              school.institutionId !== institution.sourceInstitutionId ||
              !representation ||
              representation.institutionId !== institution.id ||
              representation.channel !== request.mode ||
              representation.status !== "active" ||
              representation.verification !== "authority_verified" ||
              !representation.authorityCode ||
              !currentInterval(
                representation.validFrom,
                representation.validUntil,
                timestamp
              )
            ) {
              throw new SchoolCommercialRouteError("identity_unavailable");
            }
            if (
              representation.revision !== request.expectedRepresentationRevision
            ) {
              throw new SchoolCommercialRouteError("revision_conflict");
            }
            const [recipient] = await tx
              .select()
              .from(commercialPartnerOrganization)
              .where(
                eq(
                  commercialPartnerOrganization.id,
                  representation.organizationId
                )
              )
              .for("update")
              .limit(1);
            if (
              !recipient ||
              recipient.status !== "active" ||
              (request.mode === "managed_direct"
                ? recipient.kind !== "own_organization"
                : recipient.kind !== "australian_first_tier")
            ) {
              throw new SchoolCommercialRouteError("identity_unavailable");
            }
            if (request.domesticIntakeOrganizationId) {
              const [domestic] = await tx
                .select()
                .from(commercialPartnerOrganization)
                .where(
                  eq(
                    commercialPartnerOrganization.id,
                    request.domesticIntakeOrganizationId
                  )
                )
                .for("update")
                .limit(1);
              if (
                !domestic ||
                domestic.status !== "active" ||
                domestic.kind !== "domestic_intake"
              ) {
                throw new SchoolCommercialRouteError("state_conflict");
              }
              domesticIntakeOrganizationId = domestic.id;
            }
            if (request.formVersionId) {
              const [form] = await tx
                .select()
                .from(commercialSchoolFormVersion)
                .where(
                  eq(commercialSchoolFormVersion.id, request.formVersionId)
                )
                .for("update")
                .limit(1);
              const [latest] = await tx
                .select({ version: commercialSchoolFormVersion.version })
                .from(commercialSchoolFormVersion)
                .where(
                  eq(
                    commercialSchoolFormVersion.representationId,
                    representation.id
                  )
                )
                .orderBy(desc(commercialSchoolFormVersion.version))
                .limit(1);
              if (
                !form ||
                latest?.version !== form.version ||
                form.institutionId !== institution.id ||
                form.representationId !== representation.id ||
                form.channel !== request.mode ||
                !currentInterval(form.validFrom, form.validUntil, timestamp) ||
                (form.applicability === "required" &&
                  (form.availability !== "available" ||
                    !form.contentSha256 ||
                    !form.byteLength)) ||
                (form.applicability === "not_required" && !form.authorityCode)
              ) {
                throw new SchoolCommercialRouteError("identity_unavailable");
              }
              formVersionId = form.id;
            }
            institutionId = institution.id;
            representationId = representation.id;
            representationRevision = representation.revision;
            recipientOrganizationId = recipient.id;
          }
          const nextRevision = project.revision + 1;
          const [advanced] = await tx
            .update(studyJourneyProject)
            .set({ revision: nextRevision, updatedAt: timestamp })
            .where(
              and(
                eq(studyJourneyProject.id, project.id),
                eq(studyJourneyProject.revision, project.revision),
                eq(studyJourneyProject.status, "active")
              )
            )
            .returning({ revision: studyJourneyProject.revision });
          if (!advanced) {
            throw new SchoolCommercialRouteError("revision_conflict");
          }
          const versionId = randomUUID();
          const revision = (head?.revision ?? 0) + 1;
          if (head) {
            await tx
              .update(schoolCommercialRoute)
              .set({
                currentVersionId: versionId,
                revision,
                lastProjectRevision: nextRevision,
                lastOperationRecordId: opId,
                updatedAt: timestamp,
              })
              .where(
                and(
                  eq(schoolCommercialRoute.id, id),
                  eq(schoolCommercialRoute.revision, head.revision)
                )
              );
          } else {
            await tx.insert(schoolCommercialRoute).values({
              id,
              projectId: project.id,
              schoolApplicationId: school.id,
              revision,
              currentVersionId: versionId,
              lastProjectRevision: nextRevision,
              lastOperationRecordId: opId,
              createdAt: timestamp,
              updatedAt: timestamp,
            });
          }
          await tx.insert(schoolCommercialRouteVersion).values({
            id: versionId,
            routeId: id,
            projectId: project.id,
            schoolApplicationId: school.id,
            version: revision,
            targetRevision: school.revision,
            mode: request.mode,
            institutionId,
            representationId,
            representationRevision,
            domesticIntakeOrganizationId,
            formVersionId,
            recipientOrganizationId,
            operationRecordId: opId,
            actorUserId: input.actorUserId,
            createdAt: timestamp,
          });
          await tx.insert(projectEvent).values({
            projectId: project.id,
            actorUserId: input.actorUserId,
            projectRevision: nextRevision,
            eventType: "school_commercial_route_changed",
            subjectKind: "school_commercial_route",
            subjectId: id,
            operationRecordId: opId,
            createdAt: timestamp,
          });
          const route = await view(tx, project.id, id, nextRevision, timestamp);
          if (!route) {
            throw new SchoolCommercialRouteError("state_conflict");
          }
          return { replayed: false, route };
        });
      } catch (error) {
        if (isUnique(error)) {
          throw new SchoolCommercialRouteError("state_conflict");
        }
        throw error;
      }
    },
  };
}
