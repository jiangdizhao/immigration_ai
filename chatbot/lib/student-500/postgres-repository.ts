import type { WorkingDraft } from "./optimization-contracts";
// biome-ignore-all lint/suspicious/useAwait: this adapter implements an asynchronous persistence port.
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { guestRegex } from "@/lib/constants";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  projectMembership,
  schoolApplication,
  student500Application,
  student500ApplicationEvent,
  student500ApplicationOperation,
  studyJourneyProject,
  user,
} from "@/lib/db/schema";
import {
  STUDENT_500_MAX_APPLICATIONS_PER_PROJECT,
  type Student500Context,
  type Student500ContextInput,
  normalizeStudent500Context,
  Student500Error,
  type Student500HistoryFlagEntry,
} from "./contracts";
import type {
  NewStudent500ApplicationValues,
  Student500ActorContext,
  Student500ApplicationRecord,
  Student500ApplicationStore,
  Student500EventRecord,
  Student500OperationStamp,
  Student500WriteResult,
} from "./ports";
import {
  type Student500PreparationDetails,
  student500PreparationDetailsSchema,
  student500SavedProgress,
} from "./preparation-details";
import type { Student500SchoolApplicationLinkResolver } from "./service";

type Database = ReturnType<typeof getLazyDatabase>;
type Executor = Parameters<Parameters<Database["transaction"]>[0]>[0];

type ApplicationRow = typeof student500Application.$inferSelect;

type ContextColumns = {
  applicantAgeBand: Student500Context["applicantAgeBand"];
  applicationPlace: Student500Context["applicationPlace"];
  asOfDate: string | null;
  coeStatus: Student500Context["coeStatus"];
  currentVisaSubclass: string | null;
  dependants: Student500Context["dependants"];
  englishEvidence: Student500Context["englishEvidence"];
  entryRoute: Student500Context["entryRoute"];
  financialEvidence: Student500Context["financialEvidence"];
  historyDeclaration: Student500Context["historyDeclaration"];
  historyFlags: Student500Context["historyFlags"];
  oshcEvidence: Student500Context["oshcEvidence"];
  schoolApplicationId: string | null;
};

/**
 * A persisted history flag must round-trip exactly; a malformed JSON payload is an
 * integrity failure rather than a silently degraded screening.
 */
function readHistoryFlags(value: unknown): Student500HistoryFlagEntry[] {
  if (!Array.isArray(value)) {
    throw new Student500Error("integrity_conflict");
  }
  return value.map((entry) => {
    if (typeof entry !== "object" || entry === null) {
      throw new Student500Error("integrity_conflict");
    }
    const record = entry as { flag?: unknown; reportedOn?: unknown };
    if (typeof record.flag !== "string") {
      throw new Student500Error("integrity_conflict");
    }
    return {
      flag: record.flag as Student500HistoryFlagEntry["flag"],
      reportedOn:
        typeof record.reportedOn === "string" ? record.reportedOn : null,
    };
  });
}

function toRecord(row: ApplicationRow): Student500ApplicationRecord {
  return {
    applicantUserId: row.applicantUserId,
    archivedAt: row.archivedAt ?? null,
    context: {
      applicantAgeBand: row.applicantAgeBand,
      applicationPlace: row.applicationPlace,
      asOfDate: row.asOfDate ?? null,
      coeStatus: row.coeStatus,
      currentVisaSubclass: row.currentVisaSubclass ?? null,
      dependants: row.dependants,
      englishEvidence: row.englishEvidence,
      entryRoute: row.entryRoute ?? null,
      financialEvidence: row.financialEvidence,
      historyDeclaration: row.historyDeclaration,
      historyFlags: readHistoryFlags(row.historyFlags),
      oshcEvidence: row.oshcEvidence,
      schoolApplicationId: row.schoolApplicationId ?? null,
    },
    createdAt: row.createdAt,
    id: row.id,
    ownerUserId: row.ownerUserId,
    projectId: row.projectId,
    revision: row.revision,
    status: row.status,
    updatedAt: row.updatedAt,
  };
}

function contextColumns(context: Student500Context): ContextColumns {
  return {
    applicantAgeBand: context.applicantAgeBand,
    applicationPlace: context.applicationPlace,
    asOfDate: context.asOfDate,
    coeStatus: context.coeStatus,
    currentVisaSubclass: context.currentVisaSubclass,
    dependants: context.dependants,
    englishEvidence: context.englishEvidence,
    entryRoute: context.entryRoute,
    financialEvidence: context.financialEvidence,
    historyDeclaration: context.historyDeclaration,
    historyFlags: context.historyFlags.map((entry) => ({
      flag: entry.flag,
      reportedOn: entry.reportedOn,
    })),
    oshcEvidence: context.oshcEvidence,
    schoolApplicationId: context.schoolApplicationId,
  };
}

function valuesForWrite(values: NewStudent500ApplicationValues) {
  return {
    applicantUserId: values.applicantUserId,
    ownerUserId: values.ownerUserId,
    ...contextColumns(values.context),
  };
}

function fail(code: ConstructorParameters<typeof Student500Error>[0]): never {
  throw new Student500Error(code);
}

/**
 * Signals that this transaction lost an operation-claim race to another
 * transaction. It is never surfaced: the caller rolls the whole transaction back
 * (so no orphan application, operation or event can survive) and resolves the
 * winning operation in a fresh transaction.
 */
class Student500OperationRaceSignal extends Error {
  constructor() {
    super("student_500_operation_race");
    this.name = "Student500OperationRaceSignal";
  }
}

/**
 * Read-only operation lookup. It performs no insert, so it is safe to run before
 * the application row exists - unlike the operation insert, whose composite
 * foreign key to `Student500Application` is immediate in migration 0048.
 *
 * `replay` reports the **persisted** `resultId`, which is the only identity that
 * may be used to load the previously created application.
 */
async function readOperation(
  tx: Executor,
  input: { operation: Student500OperationStamp }
): Promise<
  | { status: "absent" }
  | { status: "conflict" }
  | { status: "replay"; operationRecordId: string; resultId: string }
> {
  const [existing] = await tx
    .select({
      id: student500ApplicationOperation.id,
      operationType: student500ApplicationOperation.operationType,
      requestSha256: student500ApplicationOperation.requestSha256,
      resultId: student500ApplicationOperation.resultId,
      resultKind: student500ApplicationOperation.resultKind,
    })
    .from(student500ApplicationOperation)
    .where(
      and(
        eq(
          student500ApplicationOperation.actorUserId,
          input.operation.actorUserId
        ),
        eq(
          student500ApplicationOperation.operationId,
          input.operation.operationId
        )
      )
    )
    .for("update")
    .limit(1);
  if (!existing) {
    return { status: "absent" };
  }
  if (
    existing.operationType !== input.operation.operationType ||
    existing.requestSha256 !== input.operation.requestSha256 ||
    existing.resultKind !== "student_500_application"
  ) {
    return { status: "conflict" };
  }
  return {
    operationRecordId: existing.id,
    resultId: existing.resultId,
    status: "replay",
  };
}

/**
 * Claims the operation for a freshly inserted application and returns the audit
 * record id. Losing the `(actorUserId, operationId)` race throws the rollback
 * signal instead of leaving a partially claimed write behind.
 */
async function claimOperationForNewApplication(
  tx: Executor,
  input: {
    operation: Student500OperationStamp;
    projectId: string;
    resultId: string;
  }
): Promise<string> {
  const [claimed] = await tx
    .insert(student500ApplicationOperation)
    .values({
      actorUserId: input.operation.actorUserId,
      applicationId: input.resultId,
      operationId: input.operation.operationId,
      operationType: input.operation.operationType,
      projectId: input.projectId,
      requestSha256: input.operation.requestSha256,
      resultId: input.resultId,
      resultKind: "student_500_application",
    })
    .onConflictDoNothing({
      target: [
        student500ApplicationOperation.actorUserId,
        student500ApplicationOperation.operationId,
      ],
    })
    .returning({ id: student500ApplicationOperation.id });
  if (!claimed) {
    throw new Student500OperationRaceSignal();
  }
  return claimed.id;
}

async function claimOperation(
  tx: Executor,
  input: {
    operation: Student500OperationStamp;
    projectId: string;
    resultId: string;
  }
): Promise<{ operationRecordId: string; replayed: boolean }> {
  const [claimed] = await tx
    .insert(student500ApplicationOperation)
    .values({
      actorUserId: input.operation.actorUserId,
      applicationId: input.resultId,
      operationId: input.operation.operationId,
      operationType: input.operation.operationType,
      projectId: input.projectId,
      requestSha256: input.operation.requestSha256,
      resultId: input.resultId,
      resultKind: "student_500_application",
    })
    .onConflictDoNothing({
      target: [
        student500ApplicationOperation.actorUserId,
        student500ApplicationOperation.operationId,
      ],
    })
    .returning({ id: student500ApplicationOperation.id });
  if (claimed) {
    return { operationRecordId: claimed.id, replayed: false };
  }
  const [existing] = await tx
    .select({
      id: student500ApplicationOperation.id,
      operationType: student500ApplicationOperation.operationType,
      requestSha256: student500ApplicationOperation.requestSha256,
    })
    .from(student500ApplicationOperation)
    .where(
      and(
        eq(
          student500ApplicationOperation.actorUserId,
          input.operation.actorUserId
        ),
        eq(
          student500ApplicationOperation.operationId,
          input.operation.operationId
        )
      )
    )
    .for("update")
    .limit(1);
  if (!existing) {
    fail("integrity_conflict");
  }
  if (
    existing.requestSha256 !== input.operation.requestSha256 ||
    existing.operationType !== input.operation.operationType
  ) {
    fail("idempotency_conflict");
  }
  return { operationRecordId: existing.id, replayed: true };
}

/**
 * Locks the application row for this actor. The Project and owner filters are part
 * of the predicate, so a foreign Project, another member or a forged id can never
 * be locked into a write.
 */
async function lockApplication(
  tx: Executor,
  input: {
    applicationId: string;
    ownerUserId: string;
    projectId: string;
  }
) {
  const [row] = await tx
    .select()
    .from(student500Application)
    .where(
      and(
        eq(student500Application.id, input.applicationId),
        eq(student500Application.projectId, input.projectId),
        eq(student500Application.ownerUserId, input.ownerUserId)
      )
    )
    .for("update")
    .limit(1);
  if (!row) {
    fail("application_not_found");
  }
  return row;
}

/**
 * In-transaction authorization revalidation (closes the authorization TOCTOU
 * window).
 *
 * The service authorizes before the write, but a membership revocation or a
 * Project closure can commit in between. Locks are taken in the established M1
 * order - Project (FOR UPDATE) then Membership (FOR UPDATE) then Application -
 * so M1 lifecycle and M6.1 writes cannot form a lock cycle.
 */
async function lockProjectAuthority(
  tx: Executor,
  input: { actorUserId: string; projectId: string }
): Promise<void> {
  const [actor] = await tx
    .select({ email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, input.actorUserId))
    .limit(1);
  if (!actor || actor.role !== "user" || guestRegex.test(actor.email)) {
    // Staff, service and guest actors never hold private preparation authority,
    // even if their earlier read looked eligible.
    fail("actor_not_eligible");
  }
  const [project] = await tx
    .select({
      id: studyJourneyProject.id,
      ownerUserId: studyJourneyProject.ownerUserId,
      status: studyJourneyProject.status,
    })
    .from(studyJourneyProject)
    .where(eq(studyJourneyProject.id, input.projectId))
    .for("update")
    .limit(1);
  if (!project) {
    fail("project_not_found");
  }
  if (project.ownerUserId !== input.actorUserId) {
    const [membership] = await tx
      .select({ status: projectMembership.status })
      .from(projectMembership)
      .where(
        and(
          eq(projectMembership.projectId, project.id),
          eq(projectMembership.userId, input.actorUserId)
        )
      )
      .for("update")
      .limit(1);
    if (membership?.status !== "active") {
      fail("project_forbidden");
    }
  }
  if (project.status !== "active") {
    fail("project_closed");
  }
}

type PreparationDetailsScope = {
  actorUserId: string;
  projectId: string;
  applicationId: string;
};

/** Lock and authorize the complete draft identity before reading or replacing content. */
export async function student500WorkingDraft(
  scope: PreparationDetailsScope,
  key: Pick<WorkingDraft, "step" | "kind">,
  change?: Pick<WorkingDraft, "operationId" | "baseVersion" | "content"> & {
    expectedRevision: number;
  }
) {
  return getLazyDatabase().transaction(async (tx) => {
    await lockProjectAuthority(tx, scope);
    if (scope.applicationId !== "new") {
      const app = await lockApplication(tx, {
        ...scope,
        ownerUserId: scope.actorUserId,
      });
      if (app.status === "archived") fail("application_archived");
    } else if (key.kind !== "basic") fail("application_not_found");
    const table = sql`"Student500WorkingDraft"`;
    const where = sql`"actorUserId"=${scope.actorUserId} and "projectId"=${scope.projectId}
      and "applicationKey"=${scope.applicationId} and step=${key.step} and kind=${key.kind}`;
    const [current] = await tx.execute<WorkingDraft>(
      sql`select * from ${table} where ${where}`
    );
    if (!change) return current ?? null;
    const json =
      change.content === null ? null : JSON.stringify(change.content);
    if (current?.operationId === change.operationId) {
      const [replay] = await tx.execute<{ matches: boolean }>(
        sql`select content is not distinct from ${json}::jsonb as matches from ${table} where ${where}`
      );
      if (
        !replay.matches ||
        current.baseVersion !== change.baseVersion ||
        current.revision !== change.expectedRevision + 1
      )
        fail("idempotency_conflict");
      return current;
    }
    if ((current?.revision ?? 0) !== change.expectedRevision)
      fail("revision_conflict");
    const [saved] = await tx.execute<WorkingDraft>(sql`insert into ${table}
      ("projectId","actorUserId","applicationKey","applicationId",step,kind,revision,"baseVersion","operationId",content)
      values (${scope.projectId},${scope.actorUserId},${scope.applicationId},${scope.applicationId === "new" ? null : scope.applicationId},${key.step},${key.kind},${change.expectedRevision + 1},${change.baseVersion},${change.operationId},${json}::jsonb)
      on conflict ("projectId","actorUserId","applicationKey",step,kind) do update set
      revision=excluded.revision,"baseVersion"=excluded."baseVersion","operationId"=excluded."operationId",content=excluded.content,"acknowledgedAt"=clock_timestamp()
      returning *`);
    return saved;
  });
}

const preparationDetailsSchemaReady = sql`select to_regclass('public."Student500PreparationDetails"') is not null as ready`;

/** Reads currentness metadata without loading preparation text or version history. */
export async function student500PreparationDetailsRevision(
  scope: PreparationDetailsScope
) {
  const db = getLazyDatabase();
  const [schema] = await db.execute<{ ready: boolean }>(
    preparationDetailsSchemaReady
  );
  if (!schema?.ready) {
    return 0;
  }
  const [row] = await db.execute<{ revision: number }>(sql`
    select coalesce(max(d."revision"), 0) as revision
    from "Student500Application" a
    left join "Student500PreparationDetails" d
      on d."projectId" = a."projectId" and d."applicationId" = a.id
    where a.id = ${scope.applicationId} and a."projectId" = ${scope.projectId}
      and a."ownerUserId" = ${scope.actorUserId}
  `);
  return row?.revision ?? 0;
}

/** Project rail receives progress flags only, never identity or funding values. */
export async function student500ProgressForOwner(scope: {
  actorUserId: string;
  projectId: string;
}) {
  const rows = await getLazyDatabase().execute<{
    applicationId: string;
    details: unknown;
  }>(sql`
    select distinct on (a.id) a.id as "applicationId", d.details
    from "Student500Application" a
    left join "Student500PreparationDetails" d
      on d."projectId" = a."projectId" and d."applicationId" = a.id
    where a."projectId" = ${scope.projectId} and a."ownerUserId" = ${scope.actorUserId}
      and a.status <> 'archived'
    order by a.id, d.revision desc
  `);
  return new Map(
    rows.flatMap(({ applicationId, details }) => {
      const parsed = student500PreparationDetailsSchema.safeParse(
        details ?? {}
      );
      return parsed.success
        ? [[applicationId, student500SavedProgress(parsed.data)] as const]
        : [];
    })
  );
}

/** Versioned private preparation inputs use the existing Project and application locks. */
export async function student500PreparationDetailsForOwner(
  scope: PreparationDetailsScope,
  change?: {
    expectedRevision: number;
    operationId: string;
    details: Student500PreparationDetails;
    applicationContext?: {
      expectedApplicationRevision: number;
      context: Student500ContextInput;
    };
    evidenceDeclaration?: {
      key:
        | "coeStatus"
        | "englishEvidence"
        | "financialEvidence"
        | "oshcEvidence";
      value: "unknown" | "reported_held" | "reported_not_held";
      expectedApplicationRevision: number;
    };
  }
) {
  return getLazyDatabase().transaction(async (tx) => {
    await lockProjectAuthority(tx, scope);
    let application = await lockApplication(tx, {
      ...scope,
      ownerUserId: scope.actorUserId,
    });
    const [schema] = await tx.execute<{ ready: boolean }>(
      preparationDetailsSchemaReady
    );
    if (!schema?.ready) {
      return null;
    }
    const load = () =>
      tx.execute<{ revision: number; createdAt: string; details: unknown }>(sql`
      select "revision", "createdAt"::text, "details" from "Student500PreparationDetails"
      where "projectId" = ${scope.projectId} and "applicationId" = ${scope.applicationId}
      order by "revision" desc limit 20
    `);
    let versions = await load();
    if (change) {
      if (application.status === "archived") {
        fail("application_archived");
      }
      const details = student500PreparationDetailsSchema.parse(change.details);
      const stored = JSON.stringify(details);
      const [prior] = await tx.execute<{ matches: boolean }>(sql`
        select ("details" = ${stored}::jsonb and "revision" = ${change.expectedRevision + 1}) as matches
        from "Student500PreparationDetails" where "applicationId" = ${scope.applicationId}
          and "operationId" = ${change.operationId}
      `);
      if (prior && !change.evidenceDeclaration && !change.applicationContext) {
        const [combinedOperation] = await tx
          .select({ id: student500ApplicationOperation.id })
          .from(student500ApplicationOperation)
          .where(
            and(
              eq(student500ApplicationOperation.actorUserId, scope.actorUserId),
              eq(student500ApplicationOperation.projectId, scope.projectId),
              eq(
                student500ApplicationOperation.applicationId,
                scope.applicationId
              ),
              eq(
                student500ApplicationOperation.operationId,
                change.operationId
              ),
              eq(
                student500ApplicationOperation.operationType,
                "student_500_update"
              )
            )
          )
          .limit(1);
        if (combinedOperation) {
          fail("idempotency_conflict");
        }
      }
      if (prior && !prior.matches) {
        fail("idempotency_conflict");
      }
      let claim: { operationRecordId: string; replayed: boolean } | null = null;
      if (change.evidenceDeclaration || change.applicationContext) {
        const requestSha256 = createHash("sha256")
          .update(
            JSON.stringify({
              kind: "student500_details_and_declaration_v1",
              projectId: scope.projectId,
              applicationId: scope.applicationId,
              expectedRevision: change.expectedRevision,
              details,
              evidenceDeclaration: change.evidenceDeclaration,
              applicationContext: change.applicationContext,
            })
          )
          .digest("hex");
        claim = await claimOperation(tx, {
          operation: {
            actorUserId: scope.actorUserId,
            operationId: change.operationId,
            operationType: "student_500_update",
            requestSha256,
          },
          projectId: scope.projectId,
          resultId: scope.applicationId,
        });
        if (claim.replayed !== Boolean(prior)) fail("idempotency_conflict");
      }
      if (!prior) {
        if (
          (change.evidenceDeclaration &&
            application.revision !==
              change.evidenceDeclaration.expectedApplicationRevision) ||
          (change.applicationContext &&
            application.revision !==
              change.applicationContext.expectedApplicationRevision)
        ) {
          fail("revision_conflict");
        }
        const current = versions[0]?.revision ?? 0;
        if (change.expectedRevision !== current) {
          fail("revision_conflict");
        }
        await tx.execute(sql`
          insert into "Student500PreparationDetails" ("projectId", "applicationId", "revision", "operationId", "details")
          values (${scope.projectId}, ${scope.applicationId}, ${current + 1}, ${change.operationId}, ${stored}::jsonb)
        `);
        if (
          (change.evidenceDeclaration || change.applicationContext) &&
          claim
        ) {
          const context = normalizeStudent500Context({
            ...(change.applicationContext?.context ??
              toRecord(application).context),
            ...(change.evidenceDeclaration
              ? {
                  [change.evidenceDeclaration.key]:
                    change.evidenceDeclaration.value,
                }
              : {}),
          });
          if (context.schoolApplicationId) {
            const [linked] = await tx
              .select({ id: schoolApplication.id })
              .from(schoolApplication)
              .where(
                and(
                  eq(schoolApplication.id, context.schoolApplicationId),
                  eq(schoolApplication.projectId, scope.projectId),
                  eq(schoolApplication.ownerUserId, scope.actorUserId)
                )
              )
              .for("share")
              .limit(1);
            if (!linked) fail("reference_unavailable");
          }
          const [updated] = await tx
            .update(student500Application)
            .set({
              ...contextColumns(context),
              revision: application.revision + 1,
              status: "in_progress",
              updatedAt: new Date(),
            })
            .where(eq(student500Application.id, application.id))
            .returning();
          if (!updated) fail("integrity_conflict");
          application = updated;
          await appendEvent(tx, {
            actorUserId: scope.actorUserId,
            applicationId: application.id,
            applicationRevision: application.revision,
            eventType: "student_500_updated",
            operationRecordId: claim.operationRecordId,
            projectId: scope.projectId,
          });
        }
        versions = await load();
      }
    }
    return {
      applicationRevision: application.revision,
      context: toRecord(application).context,
      versions: versions.map((version) => ({
        ...version,
        details: student500PreparationDetailsSchema.parse(version.details),
      })),
    };
  });
}

async function appendEvent(
  tx: Executor,
  input: {
    actorUserId: string;
    applicationId: string;
    applicationRevision: number;
    eventType:
      | "student_500_created"
      | "student_500_updated"
      | "student_500_archived";
    operationRecordId: string;
    projectId: string;
  }
) {
  await tx.insert(student500ApplicationEvent).values({
    actorUserId: input.actorUserId,
    applicationId: input.applicationId,
    applicationRevision: input.applicationRevision,
    eventType: input.eventType,
    operationRecordId: input.operationRecordId,
    projectId: input.projectId,
    subjectId: input.applicationId,
    subjectKind: "student_500_application",
  });
}

/**
 * Phase 13 M6.1 PostgreSQL store.
 *
 * Invariants are owned by the database, not an in-process mutex:
 *   - `SELECT ... FOR UPDATE` on the application row serializes concurrent writes;
 *   - `unique (actorUserId, operationId)` makes exact replay a lookup and a changed
 *     request an idempotency conflict;
 *   - the guard trigger keeps identity immutable, archived terminal and the
 *     revision strictly advancing;
 *   - operation/event triggers keep the audit trail append-only;
 *   - every write is one transaction, so a rejected request leaves no partial
 *     state.
 */
export function createPostgresStudent500Store(): Student500ApplicationStore {
  const db = getLazyDatabase();

  return {
    async findOperation(input) {
      const [existing] = await db
        .select({
          operationType: student500ApplicationOperation.operationType,
          requestSha256: student500ApplicationOperation.requestSha256,
          resultId: student500ApplicationOperation.resultId,
          resultKind: student500ApplicationOperation.resultKind,
        })
        .from(student500ApplicationOperation)
        .where(
          and(
            eq(student500ApplicationOperation.actorUserId, input.actorUserId),
            eq(student500ApplicationOperation.operationId, input.operationId)
          )
        )
        .limit(1);
      if (!existing) {
        return { status: "absent" };
      }
      if (
        existing.operationType !== input.operationType ||
        existing.requestSha256 !== input.requestSha256
      ) {
        return { status: "conflict" };
      }
      return {
        resultId: existing.resultId,
        resultKind: existing.resultKind,
        status: "replay",
      };
    },

    async readActorContext(input): Promise<Student500ActorContext> {
      const [actor] = await db
        .select({ email: user.email, role: user.role })
        .from(user)
        .where(eq(user.id, input.actorUserId))
        .limit(1);
      const [project] = await db
        .select({
          id: studyJourneyProject.id,
          ownerUserId: studyJourneyProject.ownerUserId,
          status: studyJourneyProject.status,
        })
        .from(studyJourneyProject)
        .where(eq(studyJourneyProject.id, input.projectId))
        .limit(1);
      let membershipStatus: Student500ActorContext["membershipStatus"] =
        "missing";
      if (project?.ownerUserId === input.actorUserId) {
        membershipStatus = "owner";
      } else if (project) {
        const [membership] = await db
          .select({ status: projectMembership.status })
          .from(projectMembership)
          .where(
            and(
              eq(projectMembership.projectId, input.projectId),
              eq(projectMembership.userId, input.actorUserId)
            )
          )
          .limit(1);
        membershipStatus =
          membership?.status === "active"
            ? "active_member"
            : membership?.status === "pending"
              ? "pending"
              : membership?.status === "revoked"
                ? "revoked"
                : "missing";
      }
      return {
        membershipStatus,
        project: project
          ? {
              id: project.id,
              ownerUserId: project.ownerUserId,
              status: project.status,
            }
          : null,
        registeredCustomer: Boolean(
          actor && actor.role === "user" && !guestRegex.test(actor.email)
        ),
        staff: Boolean(actor && actor.role !== "user"),
      };
    },

    async listApplications(input) {
      const query = db
        .select()
        .from(student500Application)
        .where(
          and(
            eq(student500Application.projectId, input.projectId),
            eq(student500Application.ownerUserId, input.ownerUserId)
          )
        )
        .orderBy(
          asc(student500Application.createdAt),
          asc(student500Application.id)
        );
      const rows =
        input.maxRows === undefined
          ? await query
          : await query.limit(input.maxRows);
      return rows.map(toRecord);
    },

    async getApplication(input) {
      const [row] = await db
        .select()
        .from(student500Application)
        .where(
          and(
            eq(student500Application.id, input.applicationId),
            eq(student500Application.projectId, input.projectId),
            eq(student500Application.ownerUserId, input.ownerUserId)
          )
        )
        .limit(1);
      return row ? toRecord(row) : null;
    },

    async listEvents(input) {
      const base = db
        .select()
        .from(student500ApplicationEvent)
        .where(
          eq(student500ApplicationEvent.applicationId, input.applicationId)
        );
      const rows =
        input.recentLimit === undefined
          ? await base.orderBy(
              asc(student500ApplicationEvent.applicationRevision),
              asc(student500ApplicationEvent.createdAt)
            )
          : (
              await base
                .orderBy(
                  desc(
                    sql`date_trunc('milliseconds', ${student500ApplicationEvent.createdAt})`
                  ),
                  desc(student500ApplicationEvent.applicationRevision),
                  desc(student500ApplicationEvent.id)
                )
                .limit(input.recentLimit)
            ).reverse();
      return rows.map<Student500EventRecord>((row) => ({
        actorUserId: row.actorUserId,
        applicationId: row.applicationId,
        applicationRevision: row.applicationRevision,
        createdAt: row.createdAt,
        eventType: row.eventType,
        id: row.id,
        projectId: row.projectId,
        subjectId: row.subjectId,
        subjectKind: row.subjectKind,
      }));
    },

    async countApplications(input) {
      const [owned] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(student500Application)
        .where(
          and(
            eq(student500Application.projectId, input.projectId),
            eq(student500Application.ownerUserId, input.ownerUserId)
          )
        );
      return owned?.count ?? 0;
    },

    /**
     * Creates one application.
     *
     * Write order is forced by the schema: `Student500ApplicationOperation` has an
     * immediate composite foreign key to `Student500Application(projectId, id)`,
     * so the application row must exist first. The operation row is therefore
     * claimed after the insert, and an exact retry resolves the recorded operation
     * (and its persisted `resultId`) before anything is written.
     *
     * Concurrency:
     *   - same Project + same operationId: `lockProjectAuthority` takes the Project
     *     row lock, so the second transaction waits and then observes the committed
     *     operation, resolving as a replay;
     *   - different Projects + same operationId: the operation unique index decides
     *     the winner. The loser throws the race signal, the whole transaction rolls
     *     back (no orphan application/operation/event), and a fresh transaction
     *     resolves the winner - a digest mismatch becomes `idempotency_conflict`.
     */
    createApplication(
      input
    ): Promise<Student500WriteResult<Student500ApplicationRecord>> {
      return db
        .transaction(async (tx) => {
          await lockProjectAuthority(tx, {
            actorUserId: input.operation.actorUserId,
            projectId: input.projectId,
          });
          const existing = await readOperation(tx, {
            operation: input.operation,
          });
          if (existing.status === "conflict") {
            fail("idempotency_conflict");
          }
          if (existing.status === "replay") {
            // Load the previously created row by its *persisted* result id.
            const row = await lockApplication(tx, {
              applicationId: existing.resultId,
              ownerUserId: input.values.ownerUserId,
              projectId: input.projectId,
            });
            return { replayed: true, value: toRecord(row) };
          }

          const [owned] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(student500Application)
            .where(
              and(
                eq(student500Application.projectId, input.projectId),
                eq(student500Application.ownerUserId, input.values.ownerUserId)
              )
            );
          if ((owned?.count ?? 0) >= STUDENT_500_MAX_APPLICATIONS_PER_PROJECT) {
            fail("limit_exceeded");
          }

          const [created] = await tx
            .insert(student500Application)
            .values({
              id: randomUUID(),
              projectId: input.projectId,
              revision: 1,
              status: "draft",
              ...valuesForWrite(input.values),
            })
            .returning();
          if (!created) {
            fail("integrity_conflict");
          }

          const operationRecordId = await claimOperationForNewApplication(tx, {
            operation: input.operation,
            projectId: input.projectId,
            resultId: created.id,
          });

          await appendEvent(tx, {
            actorUserId: input.operation.actorUserId,
            applicationId: created.id,
            applicationRevision: 1,
            eventType: "student_500_created",
            operationRecordId,
            projectId: created.projectId,
          });
          return { replayed: false, value: toRecord(created) };
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof Student500OperationRaceSignal)) {
            throw error;
          }
          // The losing transaction has rolled back completely; resolve the winner
          // in a fresh transaction so the caller sees the real persisted record.
          return await db.transaction(async (tx) => {
            await lockProjectAuthority(tx, {
              actorUserId: input.operation.actorUserId,
              projectId: input.projectId,
            });
            const winner = await readOperation(tx, {
              operation: input.operation,
            });
            if (winner.status === "conflict") {
              fail("idempotency_conflict");
            }
            if (winner.status === "absent") {
              // The winner rolled back too; the request can be retried safely.
              fail("state_conflict");
            }
            const row = await lockApplication(tx, {
              applicationId: winner.resultId,
              ownerUserId: input.values.ownerUserId,
              projectId: input.projectId,
            });
            return { replayed: true, value: toRecord(row) };
          });
        });
    },

    updateApplication(
      input
    ): Promise<Student500WriteResult<Student500ApplicationRecord>> {
      return db.transaction(async (tx) => {
        await lockProjectAuthority(tx, {
          actorUserId: input.operation.actorUserId,
          projectId: input.projectId,
        });
        const existing = await lockApplication(tx, input);
        const claim = await claimOperation(tx, {
          operation: input.operation,
          projectId: input.projectId,
          resultId: input.applicationId,
        });
        if (claim.replayed) {
          return { replayed: true, value: toRecord(existing) };
        }
        if (existing.revision !== input.expectedRevision) {
          fail("revision_conflict");
        }
        if (existing.status === "archived") {
          fail("application_archived");
        }
        const revision = existing.revision + 1;
        const [updated] = await tx
          .update(student500Application)
          .set({
            ...valuesForWrite(input.values),
            revision,
            status: "in_progress",
            updatedAt: new Date(),
          })
          .where(eq(student500Application.id, existing.id))
          .returning();
        if (!updated) {
          fail("integrity_conflict");
        }
        await appendEvent(tx, {
          actorUserId: input.operation.actorUserId,
          applicationId: updated.id,
          applicationRevision: revision,
          eventType: "student_500_updated",
          operationRecordId: claim.operationRecordId,
          projectId: updated.projectId,
        });
        return { replayed: false, value: toRecord(updated) };
      });
    },

    archiveApplication(
      input
    ): Promise<Student500WriteResult<Student500ApplicationRecord>> {
      return db.transaction(async (tx) => {
        await lockProjectAuthority(tx, {
          actorUserId: input.operation.actorUserId,
          projectId: input.projectId,
        });
        const existing = await lockApplication(tx, input);
        const claim = await claimOperation(tx, {
          operation: input.operation,
          projectId: input.projectId,
          resultId: input.applicationId,
        });
        if (claim.replayed) {
          return { replayed: true, value: toRecord(existing) };
        }
        if (existing.revision !== input.expectedRevision) {
          fail("revision_conflict");
        }
        if (existing.status === "archived") {
          fail("application_archived");
        }
        const revision = existing.revision + 1;
        const now = new Date();
        const [archived] = await tx
          .update(student500Application)
          .set({
            archivedAt: now,
            revision,
            status: "archived",
            updatedAt: now,
          })
          .where(eq(student500Application.id, existing.id))
          .returning();
        if (!archived) {
          fail("integrity_conflict");
        }
        await appendEvent(tx, {
          actorUserId: input.operation.actorUserId,
          applicationId: archived.id,
          applicationRevision: revision,
          eventType: "student_500_archived",
          operationRecordId: claim.operationRecordId,
          projectId: archived.projectId,
        });
        return { replayed: false, value: toRecord(archived) };
      });
    },
  };
}

/**
 * M5.1 school-application link resolver.
 *
 * It re-authorizes the link for this actor and Project and returns identity plus
 * preparation status only. A CoE is never treated as verified by this path, and the
 * resolution never returns institution, course or document content.
 */
export const postgresStudent500SchoolApplicationLinkResolver: Student500SchoolApplicationLinkResolver =
  {
    async resolve(input) {
      const [row] = await db_client()
        .select({
          id: schoolApplication.id,
          status: schoolApplication.status,
          sourceStatus: schoolApplication.sourceStatus,
        })
        .from(schoolApplication)
        .where(
          and(
            eq(schoolApplication.id, input.applicationId),
            eq(schoolApplication.projectId, input.projectId),
            eq(schoolApplication.ownerUserId, input.actorUserId)
          )
        )
        .limit(1);
      if (!row) {
        return { status: "not_found" };
      }
      return {
        applicationStatus: row.status,
        sourceStatus: row.sourceStatus,
        status: "resolved",
      };
    },
  };

function db_client() {
  return getLazyDatabase();
}
