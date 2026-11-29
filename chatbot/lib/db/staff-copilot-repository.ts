import "server-only";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { SERVICE_GUEST_EMAIL_SQL_REGEX } from "@/lib/service-engagement/policy";
import type { StaffCopilotAssignmentReadRow } from "@/lib/staff-copilot/contracts";
import type { StaffCopilotStore } from "@/lib/staff-copilot/service";
import { getLazyDatabase } from "./runtime-client";
import {
  commercialPartnerOrganization,
  schoolApplication,
  schoolCommercialAssignment,
  schoolCommercialPreparationConsent,
  schoolCommercialPreparationRequest,
  studyJourneyProject,
  user,
} from "./schema";

const db = getLazyDatabase();

/**
 * M5 read adapter. It joins the named worker, active domestic-intake
 * organization, exact Project and exact School target in one bounded query.
 * This is deliberately not a Project membership, Project State, document,
 * message, Student 500 or package-content read.
 */
export function createPostgresStaffCopilotStore(
  database: typeof db = db
): StaffCopilotStore {
  function query(actorUserId: string, assignmentId?: string) {
    const predicates = [
      eq(schoolCommercialAssignment.workerUserId, actorUserId),
      inArray(schoolCommercialAssignment.status, ["pending", "active"]),
    ];
    if (assignmentId) {
      predicates.push(eq(schoolCommercialAssignment.id, assignmentId));
    }
    const targetReadAllowed = and(
      eq(schoolCommercialAssignment.status, "active"),
      eq(user.role, "user"),
      isNotNull(user.emailVerifiedAt),
      sql`${user.email} !~* ${SERVICE_GUEST_EMAIL_SQL_REGEX}`,
      eq(commercialPartnerOrganization.kind, "domestic_intake"),
      eq(commercialPartnerOrganization.status, "active"),
      eq(studyJourneyProject.status, "active"),
      eq(schoolApplication.ownerUserId, studyJourneyProject.ownerUserId),
      eq(schoolApplication.revision, schoolCommercialAssignment.targetRevision),
      inArray(schoolApplication.status, [
        "draft",
        "preparing",
        "package_prepared",
      ])
    );
    return database
      .select({
        assignmentId: schoolCommercialAssignment.id,
        projectId: schoolCommercialAssignment.projectId,
        schoolApplicationId: schoolCommercialAssignment.schoolApplicationId,
        targetRevision: schoolCommercialAssignment.targetRevision,
        workerUserId: schoolCommercialAssignment.workerUserId,
        purpose: schoolCommercialAssignment.purpose,
        assignmentStatus: schoolCommercialAssignment.status,
        assignmentRevision: schoolCommercialAssignment.revision,
        projectOwnerUserId: studyJourneyProject.ownerUserId,
        projectStatus: studyJourneyProject.status,
        projectRevision: studyJourneyProject.revision,
        schoolOwnerUserId: schoolApplication.ownerUserId,
        schoolStatus: schoolApplication.status,
        schoolRevision: schoolApplication.revision,
        institutionName: sql<
          string | null
        >`CASE WHEN ${targetReadAllowed} THEN ${schoolApplication.institutionName} ELSE NULL END`,
        courseTitle: sql<
          string | null
        >`CASE WHEN ${targetReadAllowed} THEN ${schoolApplication.courseTitle} ELSE NULL END`,
        intakeLabel: sql<
          string | null
        >`CASE WHEN ${targetReadAllowed} THEN ${schoolApplication.intakeLabel} ELSE NULL END`,
        sourceStatus: sql<
          string | null
        >`CASE WHEN ${targetReadAllowed} THEN ${schoolApplication.sourceStatus} ELSE NULL END`,
        workerRole: user.role,
        workerEmail: user.email,
        workerEmailVerifiedAt: user.emailVerifiedAt,
        organizationKind: commercialPartnerOrganization.kind,
        organizationStatus: commercialPartnerOrganization.status,
        preparationConsentStatus: sql<string>`COALESCE((
          SELECT preparation_consent."status"
          FROM "SchoolCommercialPreparationConsent" preparation_consent
          WHERE preparation_consent."assignmentId" = ${schoolCommercialAssignment.id}
            AND preparation_consent."projectId" = ${schoolCommercialAssignment.projectId}
            AND preparation_consent."schoolApplicationId" = ${schoolCommercialAssignment.schoolApplicationId}
          ORDER BY preparation_consent."createdAt" DESC, preparation_consent."id" DESC
          LIMIT 1
        ), 'not_granted')`,
        openRequestCount: sql<number>`CASE WHEN ${targetReadAllowed} THEN (
          SELECT count(*)::int
          FROM ${schoolCommercialPreparationRequest} preparation_request
          INNER JOIN ${schoolCommercialPreparationConsent} preparation_consent
            ON preparation_consent."id" = preparation_request."consentId"
            AND preparation_consent."projectId" = preparation_request."projectId"
            AND preparation_consent."schoolApplicationId" = preparation_request."schoolApplicationId"
          WHERE preparation_request."assignmentId" = ${schoolCommercialAssignment.id}
            AND preparation_request."targetRevision" = ${schoolCommercialAssignment.targetRevision}
            AND preparation_request."status" = 'open'
            AND preparation_consent."status" = 'active'
        ) ELSE 0 END`,
        responseReceivedCount: sql<number>`CASE WHEN ${targetReadAllowed} THEN (
          SELECT count(*)::int
          FROM ${schoolCommercialPreparationRequest} preparation_request
          INNER JOIN ${schoolCommercialPreparationConsent} preparation_consent
            ON preparation_consent."id" = preparation_request."consentId"
            AND preparation_consent."projectId" = preparation_request."projectId"
            AND preparation_consent."schoolApplicationId" = preparation_request."schoolApplicationId"
          WHERE preparation_request."assignmentId" = ${schoolCommercialAssignment.id}
            AND preparation_request."targetRevision" = ${schoolCommercialAssignment.targetRevision}
            AND preparation_request."status" = 'response_received'
            AND preparation_consent."status" = 'active'
        ) ELSE 0 END`,
      })
      .from(schoolCommercialAssignment)
      .innerJoin(
        studyJourneyProject,
        eq(studyJourneyProject.id, schoolCommercialAssignment.projectId)
      )
      .innerJoin(
        schoolApplication,
        and(
          eq(
            schoolApplication.id,
            schoolCommercialAssignment.schoolApplicationId
          ),
          eq(schoolApplication.projectId, schoolCommercialAssignment.projectId)
        )
      )
      .innerJoin(user, eq(user.id, schoolCommercialAssignment.workerUserId))
      .innerJoin(
        commercialPartnerOrganization,
        eq(
          commercialPartnerOrganization.id,
          schoolCommercialAssignment.organizationId
        )
      )
      .where(and(...predicates, eq(user.role, "user")))
      .orderBy(desc(schoolCommercialAssignment.updatedAt))
      .limit(51);
  }

  return {
    async listForWorker(actorUserId) {
      const rows = await query(actorUserId);
      return rows as StaffCopilotAssignmentReadRow[];
    },
    async readForWorker({ actorUserId, assignmentId }) {
      const [row] = await query(actorUserId, assignmentId);
      return (row as StaffCopilotAssignmentReadRow | undefined) ?? null;
    },
  };
}

export const staffCopilotStore = createPostgresStaffCopilotStore();
