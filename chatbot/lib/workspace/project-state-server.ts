import { navigationCheck } from "@/lib/student-500/navigation-status";
import {
  isProjectDocumentActorAllowed,
  projectDocumentCatalogReadiness,
} from "@/lib/project-documents/configured-runtime";
import { currentPreparationCheck } from "@/lib/student-500/current-preparation-check";
import "server-only";

import { auth } from "@/app/(auth)/auth";
import {
  ProjectFoundationError,
  projectFoundationRepository,
} from "@/lib/db/project-foundation";
import { projectFoundationSchemaAvailable } from "@/lib/db/project-foundation-schema-availability";
import { projectStaffAssignmentSchemaAvailable } from "@/lib/db/project-staff-assignment-schema-availability";
import { schoolAdmissionsSchemaAvailable } from "@/lib/db/school-admissions-schema-availability";
import { schoolApplicationSchemaAvailable } from "@/lib/db/school-application-schema-availability";
import { serviceEngagementRepository } from "@/lib/db/service-engagement-repository";
import {
  exactTargetEngagementSchemaAvailable,
  schoolCommercialAssignmentSchemaAvailable,
  schoolCommercialRouteSchemaAvailable,
  serviceEngagementSchemaAvailable,
} from "@/lib/db/service-engagement-schema-availability";
import { student500PreparationSchemaAvailable } from "@/lib/db/student-500-preparation-schema-availability";
import { student500SchemaAvailable } from "@/lib/db/student-500-schema-availability";
import { submissionAuthorizationSchemaAvailable } from "@/lib/db/submission-authorization-schema-availability";
import { PROJECT_STATE_FACT_SOURCE_MAX } from "@/lib/project-facts/facts";
import { projectFactServices } from "@/lib/project-facts/runtime";
import { projectChatWritesEnabled } from "@/lib/projects/chat-policy";
import {
  SCHOOL_ADMISSIONS_MAX_CASES_PER_PROJECT,
  schoolAdmissionsEnabled,
} from "@/lib/school-admissions/contracts";
import { schoolAdmissionsService } from "@/lib/school-admissions/runtime";
import {
  SCHOOL_APPLICATION_MAX_APPLICATIONS_PER_PROJECT,
  schoolApplicationsEnabled,
} from "@/lib/school-applications/contracts";
import { schoolApplicationService } from "@/lib/school-applications/runtime";
import { schoolCommercialAssignmentService } from "@/lib/school-commercial/assignment-runtime";
import { schoolCommercialRouteService } from "@/lib/school-commercial/runtime";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import {
  STUDENT_500_MAX_APPLICATIONS_PER_PROJECT,
  student500ApplicationsEnabled,
} from "@/lib/student-500/contracts";
import { student500ProgressForOwner } from "@/lib/student-500/postgres-repository";
import { student500ProjectStatePreparationService } from "@/lib/student-500/preparation/runtime";
import { student500Service } from "@/lib/student-500/runtime";
import { submissionAuthorizationEnabled } from "@/lib/submission-authorization/contracts";
import { submissionAuthorizationService } from "@/lib/submission-authorization/runtime";
import { submissionPackagesEnabled } from "@/lib/submission-packages/contracts";
import {
  buildProjectState,
  PROJECT_STATE_MAX_AUTHORIZED_FACTS,
  PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
  type ProjectState,
  type ProjectStateAdmissionInput,
  type ProjectStateCapability,
  type ProjectStateCommercialTarget,
  type ProjectStateInput,
  type ProjectStateSchoolApplicationInput,
  type ProjectStateStudent500Input,
  unavailableCommercialTarget,
} from "./project-state";
import { createProjectStateHttpHandler } from "./project-state-http";
import {
  mapWithConcurrency,
  projectStateSourceFailure,
} from "./project-state-load-utils";
import { student500ProjectStateInput } from "./project-state-student500-adapter";

export type ProjectStateLoadResult =
  | { kind: "ok"; state: ProjectState }
  | { kind: "not_found" }
  | { kind: "unavailable" };

function capability(
  state: ProjectStateCapability["state"],
  reasonCode: string | null = null
): ProjectStateCapability {
  return { reasonCode, state };
}

function asIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function preparationCapabilityState(
  state: ProjectStateCapability["state"]
): ProjectStateInput["student500PreparationCapability"] {
  return state === "unsupported" ? "unavailable" : state;
}

async function readSchoolApplications(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
}) {
  if (!schoolApplicationsEnabled()) {
    return {
      capability: capability("disabled", "school_applications_disabled"),
      rows: null,
    };
  }
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      rows: null,
    };
  }
  try {
    if (!(await schoolApplicationSchemaAvailable())) {
      return {
        capability: capability(
          "unavailable",
          "school_application_schema_unavailable"
        ),
        rows: null,
      };
    }
    const listed = await schoolApplicationService.listProjectState(input);
    if (listed.length > SCHOOL_APPLICATION_MAX_APPLICATIONS_PER_PROJECT) {
      return {
        capability: capability(
          "unavailable",
          "school_application_list_exceeds_bound"
        ),
        rows: null,
      };
    }
    const rows: ProjectStateSchoolApplicationInput[] = await mapWithConcurrency(
      {
        concurrency: PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
        items: listed,
        mapper: async (entry) => {
          const detail = await schoolApplicationService.getProjectState({
            actorUserId: input.actorUserId,
            applicationId: entry.applicationId,
            projectId: input.projectId,
          });
          const latestPackage =
            detail.currentPackage ?? detail.packages[0] ?? null;
          return {
            applicationId: detail.applicationId,
            archivedAt: detail.archivedAt,
            course: detail.course,
            createdAt: detail.createdAt,
            latestPackage: latestPackage
              ? {
                  contentSha256: latestPackage.contentSha256,
                  inputsSha256: latestPackage.inputsSha256,
                  packageId: latestPackage.packageId,
                  staleReasonCodes:
                    latestPackage.staleReasonCodes.length > 0
                      ? latestPackage.staleReasonCodes
                      : detail.staleReasonCodes,
                  status: latestPackage.status,
                  usable: latestPackage.usable,
                  version: latestPackage.version,
                }
              : null,
            events: detail.events.map((event) => ({
              createdAt: event.createdAt,
              eventType: event.eventType,
              revision: event.applicationRevision,
              subjectId: event.subjectId,
              subjectKind: event.subjectKind,
            })),
            institution: detail.institution,
            intake: detail.intake,
            missingDataCodes: detail.missingDataCodes,
            invalidReferenceRecordId: detail.references.find(
              (entry) => !entry.revokedAt && (!entry.available || entry.changed)
            )?.referenceRecordId,
            packageStale: detail.packageStale,
            projectId: detail.projectId,
            revision: detail.revision,
            source: { status: detail.source.status },
            staleReasonCodes: detail.staleReasonCodes,
            status: detail.status,
            updatedAt: detail.updatedAt,
          };
        },
      }
    );
    return { capability: capability("available"), rows };
  } catch (error) {
    return { capability: projectStateSourceFailure(error), rows: null };
  }
}

async function readAdmissions(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
  applicationDataAvailable: boolean;
}) {
  if (!schoolAdmissionsEnabled()) {
    return {
      capability: capability("disabled", "school_admissions_disabled"),
      rows: null,
    };
  }
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      rows: null,
    };
  }
  try {
    if (!(await schoolAdmissionsSchemaAvailable())) {
      return {
        capability: capability(
          "unavailable",
          "school_admissions_schema_unavailable"
        ),
        rows: null,
      };
    }
    const listed = await schoolAdmissionsService.listProjectStateCases(input);
    if (listed.length > SCHOOL_ADMISSIONS_MAX_CASES_PER_PROJECT) {
      return {
        capability: capability(
          "unavailable",
          "school_admissions_list_exceeds_bound"
        ),
        rows: null,
      };
    }
    const rows: ProjectStateAdmissionInput[] = await mapWithConcurrency({
      concurrency: PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
      items: listed,
      mapper: async (summary) => {
        const { case: detail } =
          await schoolAdmissionsService.getProjectStateCase({
            actorUserId: input.actorUserId,
            caseId: summary.caseId,
            applicationDataAvailable: input.applicationDataAvailable,
            projectId: input.projectId,
          });
        return {
          applicationId: detail.applicationId,
          caseId: detail.caseId,
          coe: detail.coe
            ? {
                evidenceAttached: detail.coe.evidenceAttached,
                independentlyVerified: detail.coe.independentlyVerified,
                kind: "coe",
                outcomeId: detail.coe.outcomeId,
                provenance: detail.coe.provenance,
                recordedAt: detail.coe.recordedAt,
                state: detail.coe.state,
                superseded: detail.coe.superseded,
                validityState: detail.coe.expiryState,
                version: detail.coe.version,
              }
            : null,
          createdAt: detail.createdAt,
          courseTitle: detail.courseTitle,
          events: detail.events.map((event) => ({
            createdAt: event.createdAt,
            eventType: event.eventType,
            revision: event.caseRevision,
            subjectId: event.subjectId,
            subjectKind: event.subjectKind,
          })),
          externalActions: detail.externalActions.map((action) => ({
            actionId: action.actionId,
            actionKind: action.actionKind,
            performedOn: action.performedOn,
            provenance: "customer_reported",
            verified: false,
          })),
          institutionName: detail.institutionName,
          intakeLabel: detail.intakeLabel,
          managedReadiness: {
            reasonCodes: detail.managedReadiness.reasonCodes,
            status: detail.managedReadiness.status,
          },
          nextStepCodes: detail.nextStepCodes,
          offer: detail.offer
            ? {
                evidenceAttached: detail.offer.evidenceAttached,
                independentlyVerified: detail.offer.independentlyVerified,
                kind: "offer",
                outcomeId: detail.offer.outcomeId,
                provenance: detail.offer.provenance,
                recordedAt: detail.offer.recordedAt,
                state: detail.offer.state,
                superseded: detail.offer.superseded,
                validityState: detail.offer.expiryState,
                version: detail.offer.version,
              }
            : null,
          originKind: detail.originKind,
          preparationStale: detail.preparationStale,
          preparationState: detail.preparationState,
          preparationVersion: detail.preparation?.version,
          preparationConfirmed: detail.preparation
            ? detail.preparation.confirmedAt !== null
            : undefined,
          projectId: detail.projectId,
          requirements: detail.requirements.map((requirement) => ({
            code: requirement.code,
            status: requirement.status,
            required: requirement.required,
            appliesTo: requirement.appliesTo,
          })),
          revision: detail.revision,
          serviceMode: detail.serviceMode,
          staleReasonCodes: detail.staleReasonCodes,
          updatedAt: detail.updatedAt,
        };
      },
    });
    return { capability: capability("available"), rows };
  } catch (error) {
    return { capability: projectStateSourceFailure(error), rows: null };
  }
}

async function readStudent500(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
}) {
  if (!student500ApplicationsEnabled()) {
    return {
      capability: capability("disabled", "student500_disabled"),
      rows: null,
    };
  }
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      rows: null,
    };
  }
  try {
    if (!(await student500SchemaAvailable())) {
      return {
        capability: capability("unavailable", "student500_schema_unavailable"),
        rows: null,
      };
    }
    const [listed, savedProgress] = await Promise.all([
      student500Service.listProjectState(input),
      student500ProgressForOwner(input).catch(() => null),
    ]);
    if (listed.length > STUDENT_500_MAX_APPLICATIONS_PER_PROJECT) {
      return {
        capability: capability("unavailable", "student500_list_exceeds_bound"),
        rows: null,
      };
    }
    const rows = await mapWithConcurrency({
      concurrency: PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
      items: listed,
      mapper: async (entry) => {
        const detail = await student500Service.getProjectState({
          actorUserId: input.actorUserId,
          applicationId: entry.applicationId,
          projectId: input.projectId,
        });
        const saved = savedProgress?.get(entry.applicationId);
        let progress: ProjectStateStudent500Input["savedProgress"] = saved;
        if (saved && detail.status !== "archived") {
          const check = await currentPreparationCheck({
            ...input,
            applicationId: entry.applicationId,
          }).catch(() => null);
          progress = { ...saved, navigationCheck: navigationCheck(check) };
          if (check) {
            progress = {
              ...saved,
              navigationCheck: navigationCheck(check),
              english:
                saved.english ||
                check.requirements.some(
                  (r) => r.id === "test" && r.applicability === "not_applicable"
                ),
              detailGaps: check.findings.map((f) =>
                f.id === "course_dates" ? "course_date_conflict" : f.id
              ),
            };
          }
        }
        return {
          ...student500ProjectStateInput(detail),
          ...(progress ? { savedProgress: progress } : {}),
        };
      },
    });
    return { capability: capability("available"), rows };
  } catch (error) {
    return { capability: projectStateSourceFailure(error), rows: null };
  }
}

async function readStudent500Preparations(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
  applications: readonly ProjectStateStudent500Input[] | null;
  studentCapability: ProjectStateCapability;
}) {
  if (input.studentCapability.state !== "available") {
    return {
      capability: capability(
        input.studentCapability.state,
        input.studentCapability.reasonCode
      ),
      rows: null,
    };
  }
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      rows: null,
    };
  }
  try {
    if (!(await student500PreparationSchemaAvailable())) {
      return {
        capability: capability(
          "unavailable",
          "student500_preparation_schema_unavailable"
        ),
        rows: null,
      };
    }
    const rows = await mapWithConcurrency({
      concurrency: PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
      items: input.applications ?? [],
      mapper: async (application) => {
        const view = await student500ProjectStatePreparationService.get({
          actorUserId: input.actorUserId,
          applicationId: application.applicationId,
          projectId: input.projectId,
        });
        return {
          applicationId: view.applicationId,
          drafts: view.drafts.map((draft) => ({
            createdAt: draft.createdAt,
            draftId: draft.draftId,
            stale: draft.stale,
            staleReasons: draft.staleReasons,
            version: draft.version,
          })),
          schoolContext: view.schoolContext
            ? {
                admissionCaseId: view.schoolContext.admissionCaseId,
                admissionOutcomeIndependentlyVerified:
                  view.schoolContext.admissionOutcomeIndependentlyVerified,
                current: view.schoolContext.current,
                kind: view.schoolContext.kind,
                schoolApplicationId: view.schoolContext.schoolApplicationId,
                studyEvidenceKind: view.schoolContext.studyEvidenceKind,
                unavailableReason: view.schoolContext.unavailableReason,
              }
            : null,
          snapshots: view.snapshots.map((snapshot) => ({
            createdAt: snapshot.createdAt,
            legalCurrentness: snapshot.legalCurrentness,
            snapshotId: snapshot.snapshotId,
            stale: snapshot.stale,
            staleReasons: snapshot.staleReasons,
            version: snapshot.version,
          })),
        };
      },
    });
    return { capability: capability("available"), rows };
  } catch (error) {
    return { capability: projectStateSourceFailure(error), rows: null };
  }
}

async function readProjectFacts(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
}) {
  if (
    process.env.PHASE14_PROJECT_FACTS_ENABLED?.trim().toLowerCase() !== "true"
  ) {
    return {
      capability: capability("disabled", "project_facts_disabled"),
      facts: {
        authorizedForAI: null,
        conflictCount: null,
        state: "disabled" as const,
      },
    };
  }
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      facts: {
        authorizedForAI: null,
        conflictCount: null,
        state: "restricted" as const,
      },
    };
  }
  try {
    if (!(await projectFoundationSchemaAvailable())) {
      return {
        capability: capability(
          "unavailable",
          "project_facts_schema_unavailable"
        ),
        facts: {
          authorizedForAI: null,
          conflictCount: null,
          state: "unavailable" as const,
        },
      };
    }
    const projection = await projectFactServices.facts.stableProjection({
      ...input,
      maxSourceRows: PROJECT_STATE_FACT_SOURCE_MAX,
      metadataOnly: true,
    });
    if (!projection.available) {
      return {
        capability: capability(
          "unavailable",
          "project_facts_projection_unavailable"
        ),
        facts: {
          authorizedForAI: null,
          conflictCount: null,
          state: "unavailable" as const,
        },
      };
    }
    if (
      projection.authorizedForAI.length > PROJECT_STATE_MAX_AUTHORIZED_FACTS
    ) {
      return {
        capability: capability(
          "unavailable",
          "project_fact_list_exceeds_bound"
        ),
        facts: {
          authorizedForAI: null,
          conflictCount: null,
          state: "unavailable" as const,
        },
      };
    }
    return {
      capability: capability("available"),
      facts: {
        authorizedForAI: projection.authorizedForAI.map((fact) => ({
          assertionId: fact.id,
          key: fact.key,
          sourceEvidenceRef: fact.sourceEvidenceRef,
          version: fact.version,
        })),
        conflictCount: projection.conflicts.filter(
          (conflict) => conflict.resolvedAt === null
        ).length,
        state: "available" as const,
      },
    };
  } catch (error) {
    const failed = projectStateSourceFailure(error);
    return {
      capability: failed,
      facts: {
        authorizedForAI: null,
        conflictCount: null,
        state:
          failed.state === "restricted"
            ? ("restricted" as const)
            : ("unavailable" as const),
      },
    };
  }
}

async function readServiceEngagements(input: {
  actorUserId: string;
  projectId: string;
  actorType: "guest" | "regular";
}) {
  if (input.actorType === "guest") {
    return {
      capability: capability("restricted", "registered_customer_required"),
      rows: null,
    };
  }
  try {
    const available = await Promise.all([
      projectFoundationSchemaAvailable(),
      projectStaffAssignmentSchemaAvailable(),
      serviceEngagementSchemaAvailable(),
    ]);
    if (!available.every(Boolean)) {
      return {
        capability: capability(
          "unavailable",
          "service_engagement_schema_unavailable"
        ),
        rows: null,
      };
    }
    // 50 is the owning repository's bounded maximum. If the source reports more,
    // fail closed rather than exposing an incomplete service scope.
    const result = await serviceEngagementRepository.listEngagements({
      actorUserId: input.actorUserId,
      limit: 50,
      projectId: input.projectId,
    });
    if (result.hasMore) {
      return {
        capability: capability(
          "unavailable",
          "service_engagement_list_exceeds_bound"
        ),
        rows: null,
      };
    }
    return {
      capability: capability("available"),
      rows: result.items.map((engagement) => {
        if (
          engagement.scopeCodes === null ||
          engagement.serviceMode === null ||
          engagement.status === null
        ) {
          throw new Error("service_engagement_metadata_unavailable");
        }
        return {
          engagementId: engagement.engagementId,
          revision: engagement.revision,
          scopeCodes: [...engagement.scopeCodes],
          serviceMode: engagement.serviceMode,
          status: engagement.status,
          updatedAt: asIso(engagement.updatedAt),
        };
      }),
    };
  } catch (error) {
    return { capability: projectStateSourceFailure(error), rows: null };
  }
}

function commercialSourceFailure(error: unknown): "restricted" | "unavailable" {
  const code = (error as { code?: unknown } | null)?.code;
  return [
    "actor_not_eligible",
    "project_forbidden",
    "project_not_found",
    "not_found",
  ].includes(String(code))
    ? "restricted"
    : "unavailable";
}

function safeCommercialReason(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[a-z0-9_]{1,64}$/u.test(code)
    ? code
    : "commercial_source_unavailable";
}

function commercialHistoryState(
  rows: Awaited<
    ReturnType<
      typeof serviceEngagementRepository.readTargetCommercialEngagementHistory
    >
  >["items"]
): ProjectStateCommercialTarget["engagement"] {
  if (rows === null) {
    return {
      agreement: null,
      historyCount: null,
      lifecycle: null,
      revision: null,
      state: "unavailable",
      targetReservation: null,
      targetReservationRevision: null,
    };
  }
  const current = rows.find((entry) => entry.reservationStatus === "reserved");
  const latest = current ?? rows[0];
  if (!latest) {
    return {
      agreement: null,
      historyCount: 0,
      lifecycle: null,
      revision: null,
      state: "not_recorded",
      targetReservation: null,
      targetReservationRevision: null,
    };
  }
  const agreement = latest.agreementAccepted
    ? "accepted"
    : latest.agreementStatus === "issued"
      ? "issued_unaccepted"
      : latest.agreementStatus === null || latest.agreementStatus === "draft"
        ? "not_issued"
        : "unknown";
  return {
    agreement,
    historyCount: rows.length,
    lifecycle: latest.engagementStatus,
    revision: latest.engagementRevision,
    state: current ? "current" : "historical",
    targetReservation: latest.reservationStatus,
    targetReservationRevision: latest.reservationRevision,
  };
}

function nextPartyForAction(
  action: string | null
): ProjectStateCommercialTarget["handoff"]["nextParty"] {
  switch (action) {
    case "authorize_self_service":
    case "authorize_managed_service":
    case "build_package":
    case "confirm_package":
    case "rebuild_package":
    case "record_external_action":
    case "request_handoff":
      return "customer";
    case "await_handoff":
    case "await_professional_submission":
      return "professional";
    default:
      return "unknown";
  }
}

function commercialFromSubmissionView(
  view: Awaited<ReturnType<typeof submissionAuthorizationService.get>>
): Pick<ProjectStateCommercialTarget, "handoff" | "externalRecords"> {
  const handoff = view.handoff;
  const validity = view.authorization?.validity.status;
  return {
    handoff: {
      authorization:
        validity === "effective"
          ? "effective"
          : view.authorization
            ? validity === "unknown"
              ? "unknown"
              : "ineffective"
            : view.package.status === "unknown"
              ? "unknown"
              : "not_recorded",
      lifecycle: handoff?.status ?? null,
      nextAction: view.nextAction,
      nextParty: nextPartyForAction(view.nextAction),
      packageVersion:
        view.authorization?.packageVersion ?? view.currentPackageVersion,
      targetVersion: view.authorization?.targetVersion ?? null,
      reasonCodes: [
        ...view.package.reasonCodes,
        ...view.handoffEligibility.reasonCodes,
      ].slice(0, 12),
    },
    externalRecords: view.externalRecords.map((entry) => ({
      kind: entry.kind,
      stage: entry.schoolStage,
      recipient: entry.schoolRecipientKind,
      provenance: entry.provenance,
      verification: entry.verification,
      occurredAt: entry.occurredAt,
      recordedAt: entry.recordedAt,
      packageVersion: entry.packageVersion,
    })),
  };
}

async function readProjectCommercialTargets(input: {
  actorUserId: string;
  actorType: "guest" | "regular";
  projectId: string;
  projectStatus: "active" | "closed";
  schools: readonly ProjectStateSchoolApplicationInput[] | null;
  students: readonly ProjectStateStudent500Input[] | null;
}): Promise<Map<string, ProjectStateCommercialTarget>> {
  const targetRows = [
    ...(input.schools ?? []).map((row) => ({
      id: row.applicationId,
      revision: row.revision,
      kind: "managed_school_application" as const,
    })),
    ...(input.students ?? []).map((row) => ({
      id: row.applicationId,
      revision: row.revision,
      kind: "student_500_visa_application" as const,
    })),
  ];
  const result = new Map<string, ProjectStateCommercialTarget>();
  const key = (kind: string, id: string) => `${kind}:${id}`;
  const setAll = (status: ProjectStateCommercialTarget) => {
    for (const target of targetRows) {
      result.set(key(target.kind, target.id), status);
    }
  };
  if (targetRows.length === 0) {
    return result;
  }
  if (input.actorType === "guest") {
    setAll(
      unavailableCommercialTarget("restricted", "registered_customer_required")
    );
    return result;
  }
  if (!exactTargetEngagementEnabled()) {
    setAll(
      unavailableCommercialTarget(
        "disabled",
        "exact_target_engagement_disabled"
      )
    );
    return result;
  }
  let engagementSchema = false;
  let exactSchema = false;
  let routeSchema = false;
  let assignmentSchema = false;
  let handoffSchema = false;
  try {
    [
      engagementSchema,
      exactSchema,
      routeSchema,
      assignmentSchema,
      handoffSchema,
    ] = await Promise.all([
      serviceEngagementSchemaAvailable(),
      exactTargetEngagementSchemaAvailable(),
      schoolCommercialRouteSchemaAvailable(),
      schoolCommercialAssignmentSchemaAvailable(),
      submissionAuthorizationEnabled()
        ? submissionAuthorizationSchemaAvailable()
        : Promise.resolve(false),
    ]);
  } catch {
    setAll(
      unavailableCommercialTarget(
        "unavailable",
        "commercial_schema_probe_failed"
      )
    );
    return result;
  }
  if (!engagementSchema || !exactSchema) {
    setAll(
      unavailableCommercialTarget(
        "unavailable",
        "exact_target_schema_unavailable"
      )
    );
    return result;
  }
  await mapWithConcurrency({
    concurrency: PROJECT_STATE_MAX_CONCURRENT_DETAIL_READS,
    items: targetRows,
    mapper: async (target) => {
      const sourceInput = {
        actorUserId: input.actorUserId,
        projectId: input.projectId,
        targetId: target.id,
        targetKind: target.kind,
      } as const;
      let intent: Awaited<
        ReturnType<
          typeof serviceEngagementRepository.readProjectServiceIntentForState
        >
      >;
      let history: Awaited<
        ReturnType<
          typeof serviceEngagementRepository.readTargetCommercialEngagementHistory
        >
      >;
      try {
        [intent, history] = await Promise.all([
          serviceEngagementRepository.readProjectServiceIntentForState(
            sourceInput
          ),
          serviceEngagementRepository.readTargetCommercialEngagementHistory(
            sourceInput
          ),
        ]);
      } catch (error) {
        result.set(
          key(target.kind, target.id),
          unavailableCommercialTarget(
            commercialSourceFailure(error),
            safeCommercialReason(error)
          )
        );
        return;
      }
      if (history.hasMore || history.items === null) {
        result.set(
          key(target.kind, target.id),
          unavailableCommercialTarget(
            "unavailable",
            "engagement_history_exceeds_bound"
          )
        );
        return;
      }
      const engagement = commercialHistoryState(history.items);
      let route: ProjectStateCommercialTarget["route"] =
        target.kind === "student_500_visa_application"
          ? {
              mode: null,
              reasonCode: null,
              revision: null,
              state: "not_applicable",
            }
          : {
              mode: null,
              reasonCode: "school_route_source_unavailable",
              revision: null,
              state: "unavailable",
            };
      let form: ProjectStateCommercialTarget["form"] =
        target.kind === "student_500_visa_application"
          ? {
              applicability: "not_applicable",
              availability: "not_applicable",
              version: null,
            }
          : {
              applicability: "unknown",
              availability: "unknown",
              version: null,
            };
      if (target.kind === "managed_school_application" && routeSchema) {
        try {
          const view = await schoolCommercialRouteService.read(
            input.actorUserId,
            input.projectId,
            target.id
          );
          route = view
            ? {
                mode: view.mode,
                revision: view.revision,
                reasonCode: view.sourceReason,
                state:
                  view.sourceValidity === "current"
                    ? "current"
                    : view.sourceValidity,
              }
            : {
                mode: null,
                reasonCode: null,
                revision: null,
                state: "not_recorded",
              };
          form = view
            ? {
                applicability: view.formApplicability,
                availability: view.formAvailability,
                version: view.formVersion,
              }
            : {
                applicability: "unknown",
                availability: "unknown",
                version: null,
              };
        } catch {
          route = {
            mode: null,
            reasonCode: "school_route_read_failed",
            revision: null,
            state: "unavailable",
          };
          form = {
            applicability: "unavailable",
            availability: "unavailable",
            version: null,
          };
        }
      }
      let assignment: ProjectStateCommercialTarget["assignment"] = {
        purpose: null,
        revision: null,
        state:
          target.kind === "student_500_visa_application"
            ? "not_recorded"
            : "unavailable",
      };
      if (target.kind === "managed_school_application" && assignmentSchema) {
        try {
          const list = await schoolCommercialAssignmentService.listForTarget({
            actorUserId: input.actorUserId,
            projectId: input.projectId,
            schoolApplicationId: target.id,
          });
          if (list.hasMore) {
            assignment = {
              purpose: null,
              revision: null,
              state: "unavailable",
            };
          } else {
            const latest = list.items[0];
            assignment = latest
              ? {
                  purpose: latest.purpose,
                  revision: latest.revision,
                  state:
                    latest.sourceValidity === "stale"
                      ? "stale"
                      : latest.sourceValidity === "unavailable"
                        ? "unavailable"
                        : latest.status,
                }
              : { purpose: null, revision: null, state: "not_recorded" };
          }
        } catch {
          assignment = { purpose: null, revision: null, state: "unavailable" };
        }
      }
      let handoff: ProjectStateCommercialTarget["handoff"] = {
        authorization: "unavailable",
        lifecycle: null,
        nextAction: null,
        nextParty: "unknown",
        targetVersion: null,
        packageVersion: null,
        reasonCodes: [
          submissionAuthorizationEnabled()
            ? "submission_authorization_schema_unavailable"
            : "submission_authorization_disabled",
        ],
      };
      let externalRecords: ProjectStateCommercialTarget["externalRecords"] = [];
      if (handoffSchema) {
        try {
          const view = await submissionAuthorizationService.get({
            actorUserId: input.actorUserId,
            projectId: input.projectId,
            targetId: target.id,
            targetKind: target.kind,
          });
          if (
            view.handoffs.length > view.limits.maxHandoffsPerTarget ||
            view.externalRecords.length >
              view.limits.maxExternalRecordsPerTarget ||
            view.authorizations.length > view.limits.maxAuthorizationsPerTarget
          ) {
            throw new Error("submission_history_exceeds_bound");
          }
          const reduced = commercialFromSubmissionView(view);
          handoff = reduced.handoff;
          externalRecords = reduced.externalRecords;
        } catch (error) {
          handoff = {
            authorization: "unavailable",
            lifecycle: null,
            nextAction: null,
            nextParty: "unknown",
            targetVersion: null,
            packageVersion: null,
            reasonCodes: [safeCommercialReason(error)],
          };
        }
      }
      const blockers = [
        ...(route.state === "stale" || route.state === "unavailable"
          ? [
              route.reasonCode ??
                (route.state === "stale"
                  ? "school_route_stale"
                  : "school_route_unavailable"),
            ]
          : []),
        ...(form.applicability === "unknown" ||
        form.availability === "unavailable"
          ? ["form_applicability_or_bytes_unavailable"]
          : []),
        ...(handoff.authorization === "ineffective" ||
        handoff.authorization === "unknown" ||
        handoff.authorization === "unavailable"
          ? handoff.reasonCodes
          : []),
      ].slice(0, 12);
      result.set(key(target.kind, target.id), {
        assignment,
        blockers,
        engagement,
        externalRecords,
        form,
        handoff,
        intent: {
          revision: intent.revision,
          source:
            intent.source === "target_intent" ||
            intent.source === "admission_case"
              ? intent.source
              : null,
          state: intent.state === "recorded" ? "recorded" : "not_recorded",
          value:
            intent.state === "recorded" &&
            (intent.intent === "self_service" ||
              intent.intent === "managed_requested")
              ? intent.intent
              : null,
        },
        reasonCode: null,
        route,
        sourceRevision: target.revision,
        sourceState: "available",
      });
    },
  });
  return result;
}

export async function loadProjectStateForActor(input: {
  actorUserId: string;
  actorType: "guest" | "regular";
  projectId: string;
}): Promise<ProjectStateLoadResult> {
  let project: ProjectStateInput["project"];
  try {
    const record =
      await projectFoundationRepository.authorizeProjectRead(input);
    project = {
      id: record.id,
      status: record.status,
      revision: record.revision,
      goal: record.goal,
      canEditGoal:
        record.ownerUserId === input.actorUserId &&
        record.status === "active" &&
        projectChatWritesEnabled(),
    };
  } catch (error) {
    return {
      kind:
        error instanceof ProjectFoundationError ? "not_found" : "unavailable",
    };
  }

  const sourceInput = {
    actorType: input.actorType,
    actorUserId: input.actorUserId,
    projectId: input.projectId,
  } as const;
  // Start unrelated sources together. Admissions depends on the school read;
  // commercial targets need both school and student records, while preparation
  // depends only on the student read. None requires the others to finish first.
  const schoolPromise = readSchoolApplications(sourceInput);
  const studentPromise = readStudent500(sourceInput);
  const admissionsPromise = schoolPromise.then((school) =>
    readAdmissions({
      ...sourceInput,
      applicationDataAvailable: school.capability.state === "available",
    })
  );
  const commercialPromise = Promise.all([schoolPromise, studentPromise]).then(
    ([school, student500]) =>
      readProjectCommercialTargets({
        actorType: input.actorType,
        actorUserId: input.actorUserId,
        projectId: input.projectId,
        projectStatus: project.status,
        schools: school.rows,
        students: student500.rows,
      })
  );
  const preparationsPromise = studentPromise.then((student500) =>
    readStudent500Preparations({
      ...sourceInput,
      applications: student500.rows,
      studentCapability: student500.capability,
    })
  );
  const documentCapabilityPromise = projectDocumentCatalogReadiness().then(
    async (documents) => ({
      documents,
      documentCustomer:
        documents !== "disabled" &&
        input.actorType === "regular" &&
        isProjectDocumentActorAllowed(input.actorUserId) &&
        (await projectFoundationRepository
          .isRegisteredCustomer(input.actorUserId)
          .catch(() => false)),
    })
  );
  const [
    school,
    admissions,
    student500,
    facts,
    serviceScope,
    commercialStates,
    preparations,
    documentCapability,
  ] = await Promise.all([
    schoolPromise,
    admissionsPromise,
    studentPromise,
    readProjectFacts(sourceInput),
    readServiceEngagements(sourceInput),
    commercialPromise,
    preparationsPromise,
    documentCapabilityPromise,
  ]);
  const commercialSchools =
    school.rows?.map((row) => ({
      ...row,
      commercial:
        commercialStates.get(
          `managed_school_application:${row.applicationId}`
        ) ?? unavailableCommercialTarget(),
    })) ?? null;
  const commercialStudents =
    student500.rows?.map((row) => ({
      ...row,
      commercial:
        commercialStates.get(
          `student_500_visa_application:${row.applicationId}`
        ) ?? unavailableCommercialTarget(),
    })) ?? null;
  const { documents, documentCustomer } = documentCapability;
  const capabilities = {
    projectDocuments: capability(
      documents === "disabled"
        ? "disabled"
        : documentCustomer
          ? documents === "available"
            ? "available"
            : "unavailable"
          : "restricted",
      documents === "disabled"
        ? "project_documents_disabled"
        : documentCustomer
          ? documents === "available"
            ? null
            : `project_documents_${documents}`
          : "project_documents_registered_customer_required"
    ),
    projectFacts: facts.capability,
    schoolAdmissions: admissions.capability,
    schoolApplications: school.capability,
    serviceEngagements: serviceScope.capability,
    student500: student500.capability,
    student500Preparation: preparations.capability,
    submissionPackages: submissionPackagesEnabled()
      ? capability("unsupported", "no_project_level_submission_package_read")
      : capability("disabled", "submission_packages_disabled"),
  };

  try {
    return {
      kind: "ok",
      state: buildProjectState({
        admissionsCases: admissions.rows,
        capabilities,
        facts: facts.facts,
        generatedAt: new Date().toISOString(),
        project,
        schoolApplications: commercialSchools,
        serviceEngagements: serviceScope.rows,
        student500Applications: commercialStudents,
        student500PreparationCapability: preparationCapabilityState(
          preparations.capability.state
        ),
        student500Preparations: preparations.rows,
      }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

const handleProjectState = createProjectStateHttpHandler({
  async authenticate() {
    const session = await auth();
    if (!session?.user?.id) {
      return null;
    }
    return { type: session.user.type, userId: session.user.id };
  },
  loadForActor: loadProjectStateForActor,
});

export function projectStateResponse(projectId: string) {
  return handleProjectState(projectId);
}
