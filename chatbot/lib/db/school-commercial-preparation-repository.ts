import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type {
  CommercialPreparationCategory,
  CommercialPreparationCustomerView,
  CommercialPreparationRequestView,
  CommercialPreparationWorkerView,
} from "@/lib/school-commercial/preparation/contracts";
import {
  CommercialPreparationError,
  type CommercialPreparationStore,
} from "@/lib/school-commercial/preparation/service";
import { isNonGuestServiceAccount } from "@/lib/service-engagement/policy";
import { getLazyDatabase } from "./runtime-client";
import {
  commercialPartnerOrganization,
  schoolApplication,
  schoolCommercialAssignment,
  schoolCommercialPreparationConsent,
  schoolCommercialPreparationConsentEvent,
  schoolCommercialPreparationRequest,
  studyJourneyProject,
  user,
} from "./schema";

const db = getLazyDatabase();
type Database = typeof db;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const MAX_CUSTOMER_HISTORY = 50;
const MAX_WORKER_REQUESTS = 20;

function dateString(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function requestView(
  row: {
    id: string;
    consentId: string;
    category: string;
    requestText: string;
    status: string;
    createdAt: Date;
    responseText: string | null;
    respondedAt: Date | null;
  },
  canRespond = false
): CommercialPreparationRequestView {
  if (
    ![
      "intake_clarification",
      "application_information",
      "business_owner_review",
    ].includes(row.category) ||
    !["open", "response_received"].includes(row.status)
  ) {
    throw new CommercialPreparationError("unavailable");
  }
  return {
    requestId: row.id,
    category: row.category as CommercialPreparationCategory,
    requestText: row.requestText,
    status: row.status as "open" | "response_received",
    createdAt: row.createdAt.toISOString(),
    responseText: row.responseText,
    respondedAt: dateString(row.respondedAt),
    responseProvenance: row.responseText
      ? "customer_submitted_unverified"
      : null,
    canRespond,
  };
}

async function lockProjectScope(
  tx: Tx,
  input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    lock: boolean;
  }
) {
  const projectQuery = tx
    .select()
    .from(studyJourneyProject)
    .where(eq(studyJourneyProject.id, input.projectId))
    .limit(1);
  const [project] = input.lock
    ? await projectQuery.for("update")
    : await projectQuery;
  const actorQuery = tx
    .select()
    .from(user)
    .where(eq(user.id, input.actorUserId))
    .limit(1);
  const [actor] = input.lock
    ? await actorQuery.for("update")
    : await actorQuery;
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
  const [school] = input.lock
    ? await schoolQuery.for("update")
    : await schoolQuery;
  if (!project || !school || !actor) {
    throw new CommercialPreparationError("not_found");
  }
  return { project, school, actor };
}

async function lockOwnerContext(
  tx: Tx,
  input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    lock: boolean;
  }
) {
  const context = await lockProjectScope(tx, input);
  if (
    context.actor.role !== "user" ||
    !context.actor.emailVerifiedAt ||
    !isNonGuestServiceAccount(context.actor.email) ||
    context.actor.id !== context.project.ownerUserId ||
    context.school.ownerUserId !== context.project.ownerUserId
  ) {
    throw new CommercialPreparationError("not_found");
  }
  return context;
}

async function lockWorkerContext(
  tx: Tx,
  actorUserId: string,
  assignmentId: string,
  lock = true
) {
  const [assignmentIdentity] = await tx
    .select({
      projectId: schoolCommercialAssignment.projectId,
      schoolApplicationId: schoolCommercialAssignment.schoolApplicationId,
    })
    .from(schoolCommercialAssignment)
    .where(eq(schoolCommercialAssignment.id, assignmentId))
    .limit(1);
  if (!assignmentIdentity) {
    throw new CommercialPreparationError("not_found");
  }
  const { project, school, actor } = await lockProjectScope(tx, {
    actorUserId,
    projectId: assignmentIdentity.projectId,
    schoolApplicationId: assignmentIdentity.schoolApplicationId,
    lock,
  });
  const assignmentQuery = tx
    .select()
    .from(schoolCommercialAssignment)
    .where(
      and(
        eq(schoolCommercialAssignment.id, assignmentId),
        eq(schoolCommercialAssignment.projectId, project.id),
        eq(schoolCommercialAssignment.schoolApplicationId, school.id)
      )
    )
    .limit(1);
  const [assignment] = lock
    ? await assignmentQuery.for("update")
    : await assignmentQuery;
  if (!assignment || assignment.workerUserId !== actorUserId) {
    throw new CommercialPreparationError("not_found");
  }
  const organizationQuery = tx
    .select()
    .from(commercialPartnerOrganization)
    .where(eq(commercialPartnerOrganization.id, assignment.organizationId))
    .limit(1);
  const [organization] = lock
    ? await organizationQuery.for("update")
    : await organizationQuery;
  return { project, school, actor, assignment, organization };
}

async function latestConsent(tx: Tx, assignmentId: string) {
  const [consent] = await tx
    .select()
    .from(schoolCommercialPreparationConsent)
    .where(eq(schoolCommercialPreparationConsent.assignmentId, assignmentId))
    .orderBy(desc(schoolCommercialPreparationConsent.createdAt))
    .limit(1);
  return consent ?? null;
}

function workerEligible(
  context: Awaited<ReturnType<typeof lockWorkerContext>>
) {
  return (
    context.actor.role === "user" &&
    context.actor.emailVerifiedAt !== null &&
    isNonGuestServiceAccount(context.actor.email) &&
    context.assignment.purpose === "school_preparation" &&
    context.assignment.status === "active" &&
    context.project.status === "active" &&
    context.school.status !== "archived" &&
    context.school.revision === context.assignment.targetRevision &&
    context.organization?.kind === "domestic_intake" &&
    context.organization.status === "active"
  );
}

async function assertActiveWorkerConsent(
  tx: Tx,
  context: Awaited<ReturnType<typeof lockWorkerContext>>
) {
  const consent = await latestConsent(tx, context.assignment.id);
  if (
    !consent ||
    consent.status !== "active" ||
    consent.projectId !== context.project.id ||
    consent.schoolApplicationId !== context.school.id ||
    consent.ownerUserId !== context.project.ownerUserId ||
    consent.workerUserId !== context.assignment.workerUserId ||
    consent.targetRevision !== context.school.revision ||
    consent.assignmentRevision !== context.assignment.revision ||
    !workerEligible(context)
  ) {
    throw new CommercialPreparationError("consent_required");
  }
  return consent;
}

async function readRequests(
  tx: Tx,
  projectId: string,
  schoolApplicationId: string,
  assignmentId?: string,
  consentId?: string,
  limit = MAX_CUSTOMER_HISTORY + 1
) {
  const predicates = [
    eq(schoolCommercialPreparationRequest.projectId, projectId),
    eq(
      schoolCommercialPreparationRequest.schoolApplicationId,
      schoolApplicationId
    ),
  ];
  if (assignmentId) {
    predicates.push(
      eq(schoolCommercialPreparationRequest.assignmentId, assignmentId)
    );
  }
  if (consentId) {
    predicates.push(
      eq(schoolCommercialPreparationRequest.consentId, consentId)
    );
  }
  return await tx
    .select({
      id: schoolCommercialPreparationRequest.id,
      consentId: schoolCommercialPreparationRequest.consentId,
      category: schoolCommercialPreparationRequest.category,
      requestText: schoolCommercialPreparationRequest.requestText,
      status: schoolCommercialPreparationRequest.status,
      createdAt: schoolCommercialPreparationRequest.createdAt,
      responseText: schoolCommercialPreparationRequest.responseText,
      respondedAt: schoolCommercialPreparationRequest.respondedAt,
    })
    .from(schoolCommercialPreparationRequest)
    .where(and(...predicates))
    .orderBy(desc(schoolCommercialPreparationRequest.createdAt))
    .limit(limit);
}

export function createPostgresCommercialPreparationStore(
  options: { database?: Database; now?: () => Date } = {}
): CommercialPreparationStore {
  const database = options.database ?? db;
  const now = options.now ?? (() => new Date());
  return {
    async readForCustomer(input) {
      return await database.transaction(
        async (tx) => {
          const { project, school } = await lockOwnerContext(tx, {
            ...input,
            lock: false,
          });
          const assignments = await tx
            .select({
              id: schoolCommercialAssignment.id,
              status: schoolCommercialAssignment.status,
              targetRevision: schoolCommercialAssignment.targetRevision,
              revision: schoolCommercialAssignment.revision,
              workerUserId: schoolCommercialAssignment.workerUserId,
              workerEmail: user.email,
              workerRole: user.role,
              workerEmailVerifiedAt: user.emailVerifiedAt,
              purpose: schoolCommercialAssignment.purpose,
              organizationKind: commercialPartnerOrganization.kind,
              organizationStatus: commercialPartnerOrganization.status,
            })
            .from(schoolCommercialAssignment)
            .innerJoin(
              user,
              eq(user.id, schoolCommercialAssignment.workerUserId)
            )
            .innerJoin(
              commercialPartnerOrganization,
              eq(
                commercialPartnerOrganization.id,
                schoolCommercialAssignment.organizationId
              )
            )
            .where(
              and(
                eq(schoolCommercialAssignment.projectId, project.id),
                eq(schoolCommercialAssignment.schoolApplicationId, school.id),
                eq(schoolCommercialAssignment.purpose, "school_preparation")
              )
            )
            .orderBy(desc(schoolCommercialAssignment.updatedAt))
            .limit(51);
          if (assignments.length > 50) {
            throw new CommercialPreparationError("unavailable");
          }
          const activeAssignments = assignments.filter(
            (row) => row.status === "active"
          );
          const selected =
            activeAssignments.length === 1 ? activeAssignments[0] : null;
          const current = Boolean(
            selected &&
              project.status === "active" &&
              school.status !== "archived" &&
              selected.purpose === "school_preparation" &&
              selected.targetRevision === school.revision &&
              selected.organizationKind === "domestic_intake" &&
              selected.organizationStatus === "active" &&
              selected.workerRole === "user" &&
              selected.workerEmailVerifiedAt !== null &&
              isNonGuestServiceAccount(selected.workerEmail)
          );
          const consent = selected
            ? await latestConsent(tx, selected.id)
            : null;
          const effectiveConsent =
            current &&
            consent?.status === "active" &&
            consent.targetRevision === school.revision &&
            consent.assignmentRevision === selected?.revision &&
            consent.ownerUserId === project.ownerUserId &&
            consent.workerUserId === selected?.workerUserId;
          const history = await readRequests(tx, project.id, school.id);
          const historyTruncated = history.length > MAX_CUSTOMER_HISTORY;
          const requestRows = history.slice(0, MAX_CUSTOMER_HISTORY);
          return {
            assignment: selected
              ? {
                  assignmentId: selected.id,
                  status: current
                    ? "active"
                    : selected.status === "revoked"
                      ? "unavailable"
                      : "stale",
                  targetRevision: selected.targetRevision,
                  currentRevision: school.revision,
                  workerLabel: selected.workerEmail,
                }
              : null,
            consent: effectiveConsent
              ? "active"
              : consent
                ? "withdrawn"
                : "not_granted",
            consentId: consent?.id ?? null,
            consentRevision: consent?.revision ?? null,
            aiContextAllowed: Boolean(
              effectiveConsent && consent?.aiContextAllowed
            ),
            canGrantConsent: Boolean(current && selected),
            canRespond: Boolean(
              effectiveConsent && project.status === "active"
            ),
            requests: requestRows.map((request) =>
              requestView(
                request,
                Boolean(
                  effectiveConsent &&
                    request.consentId === consent?.id &&
                    request.status === "open"
                )
              )
            ),
            historyTruncated,
          } satisfies CommercialPreparationCustomerView;
        },
        { accessMode: "read only", isolationLevel: "repeatable read" }
      );
    },

    async readForWorker(input) {
      return await database.transaction(
        async (tx) => {
          const context = await lockWorkerContext(
            tx,
            input.actorUserId,
            input.assignmentId,
            false
          );
          if (!workerEligible(context)) {
            throw new CommercialPreparationError("not_found");
          }
          const consent = await latestConsent(tx, context.assignment.id);
          const effectiveConsent = Boolean(
            consent?.status === "active" &&
              consent.targetRevision === context.school.revision &&
              consent.assignmentRevision === context.assignment.revision &&
              consent.ownerUserId === context.project.ownerUserId &&
              consent.workerUserId === context.actor.id
          );
          const requestRows = effectiveConsent
            ? await readRequests(
                tx,
                context.project.id,
                context.school.id,
                context.assignment.id,
                consent?.id,
                MAX_WORKER_REQUESTS + 1
              )
            : [];
          if (requestRows.length > MAX_WORKER_REQUESTS) {
            throw new CommercialPreparationError("unavailable");
          }
          if (
            !["draft", "preparing", "package_prepared"].includes(
              context.school.status
            ) ||
            ![
              "unverified_customer_declared",
              "unverified_catalog_match",
              "synthetic_catalog_match",
            ].includes(context.school.sourceStatus)
          ) {
            throw new CommercialPreparationError("not_found");
          }
          return {
            consent: effectiveConsent
              ? "active"
              : consent
                ? "withdrawn"
                : "not_granted",
            aiContextAllowed: Boolean(
              effectiveConsent && consent?.aiContextAllowed
            ),
            applicationStatus: context.school
              .status as CommercialPreparationWorkerView["applicationStatus"],
            sourceStatus: context.school
              .sourceStatus as CommercialPreparationWorkerView["sourceStatus"],
            missingCategories:
              context.school.intakeLabel === null
                ? ["intake_not_recorded"]
                : [],
            requests: requestRows.map((request) => requestView(request)),
          } satisfies CommercialPreparationWorkerView;
        },
        { accessMode: "read only", isolationLevel: "repeatable read" }
      );
    },

    async grantConsent(input) {
      return await database.transaction(async (tx) => {
        const { project, school } = await lockOwnerContext(tx, {
          ...input,
          lock: true,
        });
        const [eventReplay] = await tx
          .select()
          .from(schoolCommercialPreparationConsentEvent)
          .where(
            and(
              eq(
                schoolCommercialPreparationConsentEvent.operationKey,
                input.operationKey
              ),
              eq(schoolCommercialPreparationConsentEvent.projectId, project.id),
              eq(
                schoolCommercialPreparationConsentEvent.schoolApplicationId,
                school.id
              )
            )
          )
          .limit(1);
        if (eventReplay) {
          if (
            eventReplay.eventType !== "granted" ||
            eventReplay.actorUserId !== input.actorUserId ||
            eventReplay.requestSha256 !== input.requestSha256
          ) {
            throw new CommercialPreparationError("idempotency_conflict");
          }
          return {
            consentId: eventReplay.consentId,
            revision: eventReplay.revision,
            replayed: true,
          };
        }
        const [assignment] = await tx
          .select()
          .from(schoolCommercialAssignment)
          .where(
            and(
              eq(schoolCommercialAssignment.id, input.assignmentId),
              eq(schoolCommercialAssignment.projectId, project.id),
              eq(schoolCommercialAssignment.schoolApplicationId, school.id),
              eq(schoolCommercialAssignment.purpose, "school_preparation")
            )
          )
          .for("update")
          .limit(1);
        if (!assignment) {
          throw new CommercialPreparationError("not_found");
        }
        const [organization] = await tx
          .select()
          .from(commercialPartnerOrganization)
          .where(
            eq(commercialPartnerOrganization.id, assignment.organizationId)
          )
          .for("update")
          .limit(1);
        const [worker] = await tx
          .select()
          .from(user)
          .where(eq(user.id, assignment.workerUserId))
          .for("update")
          .limit(1);
        if (
          project.status !== "active" ||
          school.status === "archived" ||
          school.revision !== input.expectedTargetRevision ||
          assignment.status !== "active" ||
          assignment.targetRevision !== school.revision ||
          organization?.kind !== "domestic_intake" ||
          organization.status !== "active" ||
          worker?.role !== "user" ||
          !worker.emailVerifiedAt ||
          !isNonGuestServiceAccount(worker.email)
        ) {
          throw new CommercialPreparationError("state_conflict");
        }
        const activeConsent = await latestConsent(tx, assignment.id);
        if (activeConsent?.status === "active") {
          return {
            consentId: activeConsent.id,
            revision: activeConsent.revision,
            replayed: true,
          };
        }
        const proposedStamp = now();
        const stamp =
          activeConsent &&
          proposedStamp.getTime() <= activeConsent.updatedAt.getTime()
            ? new Date(activeConsent.updatedAt.getTime() + 1)
            : proposedStamp;
        const consentId = randomUUID();
        await tx.insert(schoolCommercialPreparationConsent).values({
          id: consentId,
          projectId: project.id,
          schoolApplicationId: school.id,
          assignmentId: assignment.id,
          ownerUserId: project.ownerUserId,
          workerUserId: assignment.workerUserId,
          targetRevision: school.revision,
          assignmentRevision: assignment.revision,
          aiContextAllowed: input.aiContextAllowed,
          noticeVersion: input.noticeVersion,
          noticeSha256: input.noticeSha256,
          status: "active",
          revision: 1,
          lastActorUserId: input.actorUserId,
          lastOperationKey: input.operationKey,
          lastRequestSha256: input.requestSha256,
          createdAt: stamp,
          updatedAt: stamp,
        });
        await tx.insert(schoolCommercialPreparationConsentEvent).values({
          consentId,
          projectId: project.id,
          schoolApplicationId: school.id,
          revision: 1,
          eventType: "granted",
          actorUserId: input.actorUserId,
          operationKey: input.operationKey,
          requestSha256: input.requestSha256,
          createdAt: stamp,
        });
        return { consentId, revision: 1, replayed: false };
      });
    },

    async withdrawConsent(input) {
      return await database.transaction(async (tx) => {
        const { project, school } = await lockOwnerContext(tx, {
          ...input,
          lock: true,
        });
        const [eventReplay] = await tx
          .select()
          .from(schoolCommercialPreparationConsentEvent)
          .where(
            and(
              eq(
                schoolCommercialPreparationConsentEvent.operationKey,
                input.operationKey
              ),
              eq(schoolCommercialPreparationConsentEvent.projectId, project.id),
              eq(
                schoolCommercialPreparationConsentEvent.schoolApplicationId,
                school.id
              )
            )
          )
          .limit(1);
        if (eventReplay) {
          if (
            eventReplay.actorUserId !== input.actorUserId ||
            eventReplay.requestSha256 !== input.requestSha256
          ) {
            throw new CommercialPreparationError("idempotency_conflict");
          }
          return {
            consentId: eventReplay.consentId,
            revision: eventReplay.revision,
            replayed: true,
          };
        }
        const [consent] = await tx
          .select()
          .from(schoolCommercialPreparationConsent)
          .where(
            and(
              eq(schoolCommercialPreparationConsent.id, input.consentId),
              eq(schoolCommercialPreparationConsent.projectId, project.id),
              eq(
                schoolCommercialPreparationConsent.schoolApplicationId,
                school.id
              )
            )
          )
          .for("update")
          .limit(1);
        if (!consent) {
          throw new CommercialPreparationError("not_found");
        }
        if (consent.status === "withdrawn") {
          return {
            consentId: consent.id,
            revision: consent.revision,
            replayed: true,
          };
        }
        if (consent.revision !== input.expectedConsentRevision) {
          throw new CommercialPreparationError("revision_conflict");
        }
        const proposedStamp = now();
        const stamp =
          proposedStamp.getTime() <= consent.updatedAt.getTime()
            ? new Date(consent.updatedAt.getTime() + 1)
            : proposedStamp;
        const revision = consent.revision + 1;
        await tx
          .update(schoolCommercialPreparationConsent)
          .set({
            status: "withdrawn",
            revision,
            lastActorUserId: input.actorUserId,
            lastOperationKey: input.operationKey,
            lastRequestSha256: input.requestSha256,
            updatedAt: stamp,
          })
          .where(eq(schoolCommercialPreparationConsent.id, consent.id));
        await tx.insert(schoolCommercialPreparationConsentEvent).values({
          consentId: consent.id,
          projectId: project.id,
          schoolApplicationId: school.id,
          revision,
          eventType: "withdrawn",
          actorUserId: input.actorUserId,
          operationKey: input.operationKey,
          requestSha256: input.requestSha256,
          createdAt: stamp,
        });
        return { consentId: consent.id, revision, replayed: false };
      });
    },

    async respond(input) {
      return await database.transaction(async (tx) => {
        const { project, school } = await lockOwnerContext(tx, {
          ...input,
          lock: true,
        });
        const [replay] = await tx
          .select()
          .from(schoolCommercialPreparationRequest)
          .where(
            and(
              eq(
                schoolCommercialPreparationRequest.responseOperationKey,
                input.operationKey
              ),
              eq(schoolCommercialPreparationRequest.projectId, project.id),
              eq(
                schoolCommercialPreparationRequest.schoolApplicationId,
                school.id
              )
            )
          )
          .limit(1);
        if (replay) {
          if (
            replay.respondedByUserId !== input.actorUserId ||
            replay.responseSha256 !== input.requestSha256
          ) {
            throw new CommercialPreparationError("idempotency_conflict");
          }
          return { requestId: replay.id, replayed: true };
        }
        const [request] = await tx
          .select()
          .from(schoolCommercialPreparationRequest)
          .where(
            and(
              eq(schoolCommercialPreparationRequest.id, input.requestId),
              eq(schoolCommercialPreparationRequest.projectId, project.id),
              eq(
                schoolCommercialPreparationRequest.schoolApplicationId,
                school.id
              )
            )
          )
          .for("update")
          .limit(1);
        if (!request) {
          throw new CommercialPreparationError("not_found");
        }
        const [assignment] = await tx
          .select()
          .from(schoolCommercialAssignment)
          .where(
            and(
              eq(schoolCommercialAssignment.id, request.assignmentId),
              eq(schoolCommercialAssignment.projectId, project.id),
              eq(schoolCommercialAssignment.schoolApplicationId, school.id)
            )
          )
          .for("update")
          .limit(1);
        const consent = assignment
          ? await latestConsent(tx, assignment.id)
          : null;
        const [organization] = assignment
          ? await tx
              .select()
              .from(commercialPartnerOrganization)
              .where(
                eq(commercialPartnerOrganization.id, assignment.organizationId)
              )
              .for("update")
              .limit(1)
          : [null];
        const [worker] = assignment
          ? await tx
              .select()
              .from(user)
              .where(eq(user.id, assignment.workerUserId))
              .for("update")
              .limit(1)
          : [null];
        if (
          project.status !== "active" ||
          school.status === "archived" ||
          request.status !== "open" ||
          !assignment ||
          assignment.status !== "active" ||
          assignment.targetRevision !== school.revision ||
          request.targetRevision !== school.revision ||
          consent?.id !== request.consentId ||
          consent.status !== "active" ||
          consent.assignmentRevision !== assignment.revision ||
          consent.targetRevision !== school.revision ||
          organization?.kind !== "domestic_intake" ||
          organization.status !== "active" ||
          worker?.role !== "user" ||
          !worker.emailVerifiedAt ||
          !isNonGuestServiceAccount(worker.email)
        ) {
          throw new CommercialPreparationError("consent_required");
        }
        const stamp = now();
        await tx
          .update(schoolCommercialPreparationRequest)
          .set({
            status: "response_received",
            responseText: input.responseText,
            responseOperationKey: input.operationKey,
            responseSha256: input.requestSha256,
            respondedByUserId: input.actorUserId,
            respondedAt: stamp,
          })
          .where(eq(schoolCommercialPreparationRequest.id, request.id));
        return { requestId: request.id, replayed: false };
      });
    },

    async createRequest(input) {
      return await database.transaction(async (tx) => {
        const context = await lockWorkerContext(
          tx,
          input.actorUserId,
          input.assignmentId
        );
        const consent = await assertActiveWorkerConsent(tx, context);
        if (
          input.expectedTargetRevision !== context.school.revision ||
          input.expectedTargetRevision !== context.assignment.targetRevision
        ) {
          throw new CommercialPreparationError("revision_conflict");
        }
        const [replay] = await tx
          .select()
          .from(schoolCommercialPreparationRequest)
          .where(
            and(
              eq(
                schoolCommercialPreparationRequest.operationKey,
                input.operationKey
              ),
              eq(
                schoolCommercialPreparationRequest.assignmentId,
                context.assignment.id
              ),
              eq(schoolCommercialPreparationRequest.consentId, consent.id),
              eq(
                schoolCommercialPreparationRequest.projectId,
                context.project.id
              ),
              eq(
                schoolCommercialPreparationRequest.schoolApplicationId,
                context.school.id
              )
            )
          )
          .limit(1);
        if (replay) {
          if (
            replay.requesterUserId !== input.actorUserId ||
            replay.requestSha256 !== input.requestSha256
          ) {
            throw new CommercialPreparationError("idempotency_conflict");
          }
          return { requestId: replay.id, replayed: true };
        }
        const [openDuplicate] = await tx
          .select({ id: schoolCommercialPreparationRequest.id })
          .from(schoolCommercialPreparationRequest)
          .where(
            and(
              eq(
                schoolCommercialPreparationRequest.assignmentId,
                context.assignment.id
              ),
              eq(
                schoolCommercialPreparationRequest.targetRevision,
                context.school.revision
              ),
              eq(schoolCommercialPreparationRequest.consentId, consent.id),
              eq(schoolCommercialPreparationRequest.category, input.category),
              eq(schoolCommercialPreparationRequest.status, "open")
            )
          )
          .limit(1);
        if (openDuplicate) {
          throw new CommercialPreparationError("duplicate_outstanding_request");
        }
        const id = randomUUID();
        await tx.insert(schoolCommercialPreparationRequest).values({
          id,
          consentId: consent.id,
          assignmentId: context.assignment.id,
          projectId: context.project.id,
          schoolApplicationId: context.school.id,
          targetRevision: context.school.revision,
          requesterUserId: input.actorUserId,
          category: input.category,
          requestText: input.requestText,
          status: "open",
          operationKey: input.operationKey,
          requestSha256: input.requestSha256,
          createdAt: now(),
        });
        return { requestId: id, replayed: false };
      });
    },
  };
}

export const commercialPreparationStore =
  createPostgresCommercialPreparationStore();
