import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type {
  SchoolCommercialAssignmentStatus,
  SchoolCommercialAssignmentStore,
  SchoolCommercialAssignmentView,
} from "@/lib/school-commercial/assignment-service";
import { SchoolCommercialRouteError } from "@/lib/school-commercial/route-service";
import { isNonGuestServiceAccount } from "@/lib/service-engagement/policy";
import { getLazyDatabase } from "./runtime-client";
import {
  commercialPartnerOrganization,
  projectEvent,
  projectOperation,
  schoolApplication,
  schoolCommercialAssignment,
  schoolCommercialAssignmentEvent,
  studyJourneyProject,
  user,
} from "./schema";

const db = getLazyDatabase();
type Database = typeof db;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
function toView(
  row: typeof schoolCommercialAssignment.$inferSelect,
  projectRevision: number,
  sourceValidity: SchoolCommercialAssignmentView["sourceValidity"]
): SchoolCommercialAssignmentView {
  if (
    !["pending", "active", "revoked"].includes(row.status) ||
    !["school_preparation", "school_handoff"].includes(row.purpose)
  ) {
    throw new SchoolCommercialRouteError("state_conflict");
  }
  return {
    assignmentId: row.id,
    projectId: row.projectId,
    schoolApplicationId: row.schoolApplicationId,
    targetRevision: row.targetRevision,
    workerUserId: row.workerUserId,
    organizationId: row.organizationId,
    purpose: row.purpose as SchoolCommercialAssignmentView["purpose"],
    status: row.status as SchoolCommercialAssignmentView["status"],
    revision: row.revision,
    projectRevision,
    sourceValidity,
  };
}
async function lockContext(
  tx: Tx,
  input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
  },
  lock: boolean
) {
  const projectQuery = tx
    .select()
    .from(studyJourneyProject)
    .where(eq(studyJourneyProject.id, input.projectId))
    .limit(1);
  const [project] = lock
    ? await projectQuery.for("update")
    : await projectQuery;
  const actorQuery = tx
    .select({ id: user.id, email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, input.actorUserId))
    .limit(1);
  const [actor] = lock ? await actorQuery.for("update") : await actorQuery;
  const schoolQuery = tx
    .select()
    .from(schoolApplication)
    .where(
      and(
        eq(schoolApplication.projectId, input.projectId),
        eq(schoolApplication.id, input.schoolApplicationId)
      )
    )
    .limit(1);
  const [school] = lock ? await schoolQuery.for("update") : await schoolQuery;
  if (
    !project ||
    !actor?.email ||
    !isNonGuestServiceAccount(actor.email) ||
    !school ||
    school.ownerUserId !== project.ownerUserId
  ) {
    throw new SchoolCommercialRouteError("not_found");
  }
  return { project, school, actor };
}
function isUnique(error: unknown) {
  for (
    let e = error, depth = 0;
    e && typeof e === "object" && depth < 4;
    depth += 1
  ) {
    const d = e as { code?: unknown; cause?: unknown };
    if (d.code === "23505") {
      return true;
    }
    e = d.cause;
  }
  return false;
}
export function createPostgresSchoolCommercialAssignmentStore(
  options: { database?: Database; now?: () => Date } = {}
): SchoolCommercialAssignmentStore {
  const database = options.database ?? db;
  const now = options.now ?? (() => new Date());
  return {
    async read(input) {
      return await database.transaction(
        async (tx) => {
          const { project, school } = await lockContext(tx, input, false);
          const [assignment] = await tx
            .select()
            .from(schoolCommercialAssignment)
            .where(
              and(
                eq(schoolCommercialAssignment.id, input.assignmentId),
                eq(schoolCommercialAssignment.projectId, project.id),
                eq(
                  schoolCommercialAssignment.schoolApplicationId,
                  input.schoolApplicationId
                )
              )
            )
            .limit(1);
          if (
            !assignment ||
            (input.actorUserId !== project.ownerUserId &&
              input.actorUserId !== assignment.workerUserId)
          ) {
            throw new SchoolCommercialRouteError("not_found");
          }
          const [organization] = await tx
            .select({ status: commercialPartnerOrganization.status })
            .from(commercialPartnerOrganization)
            .where(
              eq(commercialPartnerOrganization.id, assignment.organizationId)
            )
            .limit(1);
          const sourceValidity =
            project.status !== "active" ||
            school.status === "archived" ||
            assignment.status === "revoked"
              ? "unavailable"
              : school.revision !== assignment.targetRevision ||
                  organization?.status !== "active"
                ? "stale"
                : "current";
          return toView(assignment, project.revision, sourceValidity);
        },
        { accessMode: "read only", isolationLevel: "repeatable read" }
      );
    },
    async listForTarget(input) {
      return await database.transaction(
        async (tx) => {
          const { project, school, actor } = await lockContext(
            tx,
            input,
            false
          );
          if (
            actor.id !== project.ownerUserId ||
            actor.role !== "user" ||
            !isNonGuestServiceAccount(actor.email)
          ) {
            throw new SchoolCommercialRouteError("not_found");
          }
          const rows = await tx
            .select({
              purpose: schoolCommercialAssignment.purpose,
              status: schoolCommercialAssignment.status,
              revision: schoolCommercialAssignment.revision,
              targetRevision: schoolCommercialAssignment.targetRevision,
              updatedAt: schoolCommercialAssignment.updatedAt,
              organizationStatus: commercialPartnerOrganization.status,
            })
            .from(schoolCommercialAssignment)
            .leftJoin(
              commercialPartnerOrganization,
              eq(
                commercialPartnerOrganization.id,
                schoolCommercialAssignment.organizationId
              )
            )
            .where(
              and(
                eq(schoolCommercialAssignment.projectId, project.id),
                eq(schoolCommercialAssignment.schoolApplicationId, school.id)
              )
            )
            .orderBy(desc(schoolCommercialAssignment.updatedAt))
            .limit(51);
          const hasMore = rows.length > 50;
          const items: SchoolCommercialAssignmentStatus[] = rows
            .slice(0, 50)
            .map((row) => {
              if (
                !["school_preparation", "school_handoff"].includes(
                  row.purpose
                ) ||
                !["pending", "active", "revoked"].includes(row.status)
              ) {
                throw new SchoolCommercialRouteError("state_conflict");
              }
              const sourceValidity =
                project.status !== "active" || school.status === "archived"
                  ? "unavailable"
                  : school.revision !== row.targetRevision ||
                      row.organizationStatus !== "active"
                    ? "stale"
                    : "current";
              return {
                purpose:
                  row.purpose as SchoolCommercialAssignmentStatus["purpose"],
                revision: row.revision,
                sourceValidity,
                status:
                  row.status as SchoolCommercialAssignmentStatus["status"],
                targetRevision: row.targetRevision,
              };
            });
          return { hasMore, items: hasMore ? [] : items };
        },
        { accessMode: "read only", isolationLevel: "repeatable read" }
      );
    },
    async write(input) {
      const request = input.request;
      const proposedId =
        request.action === "propose" ? randomUUID() : request.assignmentId;
      const operationType =
        request.action === "propose"
          ? ("school_commercial_assignment_propose" as const)
          : request.action === "accept"
            ? ("school_commercial_assignment_accept" as const)
            : ("school_commercial_assignment_revoke" as const);
      try {
        return await database.transaction(async (tx) => {
          const newOperationId = randomUUID();
          const [inserted] = await tx
            .insert(projectOperation)
            .values({
              id: newOperationId,
              actorUserId: input.actorUserId,
              operationId: request.operationKey,
              operationType,
              requestHash: input.requestSha256,
              resultKind: "school_commercial_assignment",
              resultId: proposedId,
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
          const [operation] = inserted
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
                    eq(projectOperation.operationType, operationType),
                    eq(projectOperation.operationId, request.operationKey)
                  )
                )
                .for("update")
                .limit(1);
          if (
            !operation ||
            operation.requestHash !== input.requestSha256 ||
            (request.action !== "propose" && operation.resultId !== proposedId)
          ) {
            throw new SchoolCommercialRouteError("idempotency_conflict");
          }
          const { project, school } = await lockContext(
            tx,
            {
              actorUserId: input.actorUserId,
              projectId: request.projectId,
              schoolApplicationId: request.schoolApplicationId,
            },
            true
          );
          if (project.status !== "active" || school.status === "archived") {
            throw new SchoolCommercialRouteError("state_conflict");
          }
          const assignmentId = operation.resultId;
          const [existing] = await tx
            .select()
            .from(schoolCommercialAssignment)
            .where(
              and(
                eq(schoolCommercialAssignment.id, assignmentId),
                eq(schoolCommercialAssignment.projectId, project.id),
                eq(schoolCommercialAssignment.schoolApplicationId, school.id)
              )
            )
            .for("update")
            .limit(1);
          if (request.action === "propose" || request.action === "revoke") {
            if (input.actorUserId !== project.ownerUserId) {
              throw new SchoolCommercialRouteError("not_found");
            }
          } else if (!existing || existing.workerUserId !== input.actorUserId) {
            throw new SchoolCommercialRouteError("not_found");
          }
          if (!inserted) {
            if (!existing) {
              throw new SchoolCommercialRouteError("state_conflict");
            }
            const [organization] = await tx
              .select({ status: commercialPartnerOrganization.status })
              .from(commercialPartnerOrganization)
              .where(
                eq(commercialPartnerOrganization.id, existing.organizationId)
              )
              .limit(1);
            const sourceValidity =
              existing.status === "revoked"
                ? "unavailable"
                : school.revision !== existing.targetRevision ||
                    organization?.status !== "active"
                  ? "stale"
                  : "current";
            return {
              replayed: true,
              assignment: toView(existing, project.revision, sourceValidity),
            };
          }
          if (project.revision !== request.expectedProjectRevision) {
            throw new SchoolCommercialRouteError("revision_conflict");
          }
          const stamp = now();
          const projectRevision = project.revision + 1;
          let status: "pending" | "active" | "revoked";
          let revision: number;
          if (request.action === "propose") {
            if (existing || request.workerUserId === project.ownerUserId) {
              throw new SchoolCommercialRouteError("state_conflict");
            }
            if (school.revision !== request.expectedTargetRevision) {
              throw new SchoolCommercialRouteError("revision_conflict");
            }
            const [worker] = await tx
              .select({ id: user.id, email: user.email })
              .from(user)
              .where(eq(user.id, request.workerUserId))
              .for("update")
              .limit(1);
            const [organization] = await tx
              .select()
              .from(commercialPartnerOrganization)
              .where(
                eq(commercialPartnerOrganization.id, request.organizationId)
              )
              .for("update")
              .limit(1);
            if (
              !worker?.email ||
              !isNonGuestServiceAccount(worker.email) ||
              !organization ||
              organization.status !== "active" ||
              (request.purpose === "school_handoff" &&
                organization.kind === "domestic_intake")
            ) {
              throw new SchoolCommercialRouteError("identity_unavailable");
            }
            status = "pending";
            revision = 1;
          } else {
            if (!existing) {
              throw new SchoolCommercialRouteError("not_found");
            }
            if (existing.revision !== request.expectedAssignmentRevision) {
              throw new SchoolCommercialRouteError("revision_conflict");
            }
            if (
              (request.action === "accept" && existing.status !== "pending") ||
              (request.action === "revoke" && existing.status === "revoked")
            ) {
              throw new SchoolCommercialRouteError("state_conflict");
            }
            if (
              request.action === "accept" &&
              school.revision !== existing.targetRevision
            ) {
              throw new SchoolCommercialRouteError("revision_conflict");
            }
            const [organization] = await tx
              .select({ status: commercialPartnerOrganization.status })
              .from(commercialPartnerOrganization)
              .where(
                eq(commercialPartnerOrganization.id, existing.organizationId)
              )
              .for("update")
              .limit(1);
            if (
              request.action === "accept" &&
              organization?.status !== "active"
            ) {
              throw new SchoolCommercialRouteError("identity_unavailable");
            }
            status = request.action === "accept" ? "active" : "revoked";
            revision = existing.revision + 1;
          }
          const [advanced] = await tx
            .update(studyJourneyProject)
            .set({ revision: projectRevision, updatedAt: stamp })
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
          if (request.action === "propose") {
            await tx.insert(schoolCommercialAssignment).values({
              id: assignmentId,
              projectId: project.id,
              schoolApplicationId: school.id,
              targetRevision: school.revision,
              workerUserId: request.workerUserId,
              organizationId: request.organizationId,
              purpose: request.purpose,
              status,
              revision,
              lastProjectRevision: projectRevision,
              lastOperationRecordId: operation.id,
              createdAt: stamp,
              updatedAt: stamp,
            });
          } else {
            await tx
              .update(schoolCommercialAssignment)
              .set({
                status,
                revision,
                lastProjectRevision: projectRevision,
                lastOperationRecordId: operation.id,
                updatedAt: stamp,
              })
              .where(
                and(
                  eq(schoolCommercialAssignment.id, assignmentId),
                  eq(
                    schoolCommercialAssignment.revision,
                    request.expectedAssignmentRevision
                  )
                )
              );
          }
          await tx.insert(schoolCommercialAssignmentEvent).values({
            projectId: project.id,
            assignmentId,
            revision,
            eventType:
              request.action === "propose"
                ? "proposed"
                : request.action === "accept"
                  ? "accepted"
                  : "revoked",
            actorUserId: input.actorUserId,
            operationRecordId: operation.id,
            projectRevision,
            createdAt: stamp,
          });
          await tx.insert(projectEvent).values({
            projectId: project.id,
            actorUserId: input.actorUserId,
            projectRevision,
            eventType: "school_commercial_assignment_changed",
            subjectKind: "school_commercial_assignment",
            subjectId: assignmentId,
            operationRecordId: operation.id,
            createdAt: stamp,
          });
          const [saved] = await tx
            .select()
            .from(schoolCommercialAssignment)
            .where(eq(schoolCommercialAssignment.id, assignmentId))
            .limit(1);
          if (!saved) {
            throw new SchoolCommercialRouteError("state_conflict");
          }
          return {
            replayed: false,
            assignment: toView(
              saved,
              projectRevision,
              status === "revoked" ? "unavailable" : "current"
            ),
          };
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
