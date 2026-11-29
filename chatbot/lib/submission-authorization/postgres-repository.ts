import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { guestRegex } from "@/lib/constants";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import { schoolSubmissionAuthorizationBinding } from "@/lib/db/schema";
import { canonicalJson } from "@/lib/managed-target/policy";
import {
  type SchoolChannelBinding,
  schoolChannelAuthorizationDigest,
  schoolChannelBindingDigest,
  schoolChannelBindingSchema,
} from "@/lib/school-commercial/binding";
import {
  assertSchoolChannelBindingCurrent,
  type SchoolChannelAction,
  type SchoolChannelTransactionAuthority,
} from "@/lib/school-commercial/transaction-binding";
import {
  SCHOOL_EXTERNAL_STAGES,
  SubmissionAuthorizationError,
  type SubmissionHandoffStatus,
} from "./contracts";
import { authorizationBindingSha256 } from "./policy";
import type {
  AuthorizationActorContext,
  AuthorizationMembershipStatus,
  AuthorizationWriteGuard,
  SubmissionAuthorizationRecord,
  SubmissionAuthorizationStore,
  SubmissionExternalRecord,
  SubmissionHandoffEventRecord,
  SubmissionHandoffRecord,
} from "./ports";

/**
 * Phase 13 M8.2 PostgreSQL store (migration 0052).
 *
 * Durable-write boundary: every write runs inside one transaction that first locks
 * the Project row (`SELECT ... FOR UPDATE`, the established M1/M5/M6 lock order) and
 * re-derives the actor's authority from persisted rows. A membership revocation, a
 * staff-assignment revocation or a Project closure between the service's preliminary
 * read and the commit therefore cannot produce a successful invalid write.
 *
 * Database-owned invariants (0052):
 *   - `unique (projectId, operationId)` per family makes an exact retry a lookup and
 *     a changed request an idempotency conflict;
 *   - the composite foreign keys bind every row to the exact package version and, for
 *     a handoff, to the authorization it was created from;
 *   - one live handoff per package version (partial unique index);
 *   - compare-and-set `revision` plus a transition trigger forbids rewriting state;
 *   - insert-only triggers make authorizations, handoff events and external records
 *     immutable.
 *
 * Every read is filtered by `projectId`, so a member of another Project can never
 * observe or act on a foreign authorization.
 */

const db = () => getLazyDatabase();

type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];

type AuthorizationRow = {
  id: string;
  projectId: string;
  targetKind: string;
  targetId: string;
  packageVersionId: string;
  packageVersion: number;
  targetVersion: number;
  manifestSha256: string;
  authorizationType: string;
  disclosurePolicyVersion: string;
  acknowledgedDisclosures: unknown;
  bindingSha256: string;
  actorUserId: string;
  operationId: string;
  requestSha256: string;
  authorizedAt: string | Date;
};

type HandoffRow = {
  id: string;
  projectId: string;
  targetKind: string;
  targetId: string;
  packageVersionId: string;
  packageVersion: number;
  manifestSha256: string;
  authorizationId: string;
  status: string;
  revision: number;
  requestedByUserId: string;
  recipientUserId: string | null;
  operationId: string;
  requestSha256: string;
  createdAt: string | Date;
  updatedAt: string | Date;
};

type HandoffEventRow = {
  id: string;
  projectId: string;
  handoffId: string;
  status: string;
  actorUserId: string;
  reasonCode: string | null;
  createdAt: string | Date;
};

type ExternalRecordRow = {
  schoolStage: string | null;
  schoolRecipientKind: string | null;
  schoolRecipientId: string | null;
  schoolBindingSha256: string | null;
  schoolOutcomeId: string | null;
  id: string;
  projectId: string;
  targetKind: string;
  targetId: string;
  handoffId: string | null;
  packageVersionId: string;
  kind: string;
  channel: string | null;
  outcomeCode: string | null;
  reference: string | null;
  provenance: string;
  verification: string;
  verifierCode: string | null;
  occurredAt: string;
  reportedByUserId: string;
  operationId: string;
  requestSha256: string;
  createdAt: string | Date;
};

const AUTHORIZATION_COLUMNS = `"id", "projectId", "targetKind", "targetId",
  "packageVersionId", "packageVersion", "targetVersion", "manifestSha256",
  "authorizationType", "disclosurePolicyVersion", "acknowledgedDisclosures",
  "bindingSha256", "actorUserId", "operationId", "requestSha256", "authorizedAt"`;

const HANDOFF_COLUMNS = `"id", "projectId", "targetKind", "targetId",
  "packageVersionId", "packageVersion", "manifestSha256", "authorizationId",
  "status", "revision", "requestedByUserId", "recipientUserId", "operationId",
  "requestSha256", "createdAt", "updatedAt"`;

const EVENT_COLUMNS = `"id", "projectId", "handoffId", "handoffRevision", "status",
  "actorUserId", "reasonCode", "createdAt"`;

const EXTERNAL_COLUMNS = `"id", "projectId", "targetKind", "targetId", "handoffId",
  "packageVersionId", "kind", "channel", "outcomeCode", "reference", "provenance",
  "verification", "verifierCode", "occurredAt", "reportedByUserId", "operationId",
  "requestSha256", "createdAt",
  to_jsonb("SubmissionExternalRecord")->>'schoolStage' as "schoolStage",
  to_jsonb("SubmissionExternalRecord")->>'schoolRecipientKind' as "schoolRecipientKind",
  to_jsonb("SubmissionExternalRecord")->>'schoolRecipientId' as "schoolRecipientId",
  to_jsonb("SubmissionExternalRecord")->>'schoolBindingSha256' as "schoolBindingSha256",
  to_jsonb("SubmissionExternalRecord")->>'schoolOutcomeId' as "schoolOutcomeId"`;

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }
  if (result && typeof result === "object" && "rows" in result) {
    return ((result as { rows?: T[] }).rows ?? []) as T[];
  }
  return [];
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

function constraintName(error: unknown): string {
  return String(
    (error as { constraint_name?: string }).constraint_name ??
      (error as { constraint?: string }).constraint ??
      ""
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23503"
  );
}

/**
 * Maps a database rejection onto a stable code. A composite-identity FK rejection is
 * an integrity conflict, never a silent success; a unique rejection is either an
 * idempotency replay or a state conflict depending on which key fired.
 */
function mapWriteError(
  error: unknown,
  duplicateCode: "handoff_state_conflict" | "integrity_conflict"
): unknown {
  if (error instanceof SubmissionAuthorizationError) {
    return error;
  }
  if (isForeignKeyViolation(error)) {
    return new SubmissionAuthorizationError("integrity_conflict");
  }
  if (!isUniqueViolation(error)) {
    return error;
  }
  const name = constraintName(error);
  if (name.includes("operation")) {
    return new SubmissionAuthorizationError("idempotency_conflict");
  }
  if (name.includes("live_package")) {
    return new SubmissionAuthorizationError("handoff_state_conflict");
  }
  if (name.includes("handoff_revision")) {
    return new SubmissionAuthorizationError("revision_conflict");
  }
  if (name.includes("binding")) {
    return new SubmissionAuthorizationError("integrity_conflict");
  }
  return new SubmissionAuthorizationError(duplicateCode);
}

function membershipStatusOf(
  value: string | null
): AuthorizationMembershipStatus {
  if (value === null) {
    return "missing";
  }
  if (value === "active") {
    return "active_member";
  }
  if (value === "pending") {
    return "pending";
  }
  return "revoked";
}

function assignmentStatusOf(
  value: string | null
): "active" | "pending" | "revoked" {
  if (value === "active") {
    return "active";
  }
  if (value === "proposed" || value === "owner_approved") {
    return "pending";
  }
  return "revoked";
}

/**
 * Locks the Project row and re-derives authority inside the write transaction.
 * Throws a coded error, so the whole transaction rolls back and nothing persists.
 */
async function lockAndAssertAuthority(
  tx: Tx,
  projectId: string,
  guard: AuthorizationWriteGuard
): Promise<void> {
  const rows = rowsOf<{
    ownerUserId: string;
    status: string;
    role: string | null;
    email: string | null;
    assignmentStatus: string | null;
  }>(
    await tx.execute(sql`
      select p."ownerUserId" as "ownerUserId",
             p."status" as "status",
             u."role" as "role",
             u."email" as "email",
             (
               select a."status" from "ProjectStaffAssignment" a
               where a."projectId" = p."id"
                 and a."staffUserId" = ${guard.actorUserId}
                 and a."purpose" = 'project_staff_collaboration'
               order by a."createdAt" desc
               limit 1
             ) as "assignmentStatus"
      from "StudyJourneyProject" p
      left join "User" u on u."id" = ${guard.actorUserId}
      where p."id" = ${projectId}
      for update of p
    `)
  );
  const row = rows[0];
  if (!row) {
    throw new SubmissionAuthorizationError("project_not_found");
  }
  const isCustomer =
    row.role === "user" && (row.email === null || !guestRegex.test(row.email));
  if (guard.allowAssignedStaff) {
    if (guard.schoolAssignment) {
      if (
        row.role === null ||
        row.email === null ||
        guestRegex.test(row.email)
      ) {
        throw new SubmissionAuthorizationError("handoff_actor_not_authorized");
      }
      const [scoped] = rowsOf<{ id: string }>(
        await tx.execute(
          sql`select a."id" from "SchoolCommercialAssignment" a join "SchoolApplication" s on s."projectId" = a."projectId" and s."id" = a."schoolApplicationId" where a."id" = ${guard.schoolAssignment.assignmentId} and a."projectId" = ${projectId} and a."schoolApplicationId" = ${guard.schoolAssignment.targetId} and a."workerUserId" = ${guard.actorUserId} and a."revision" = ${guard.schoolAssignment.revision} and a."status" = 'active' and a."purpose" = 'school_handoff' and a."targetRevision" = s."revision" and s."status" <> 'archived' for update of a, s`
        )
      );
      if (!scoped) {
        throw new SubmissionAuthorizationError("handoff_actor_not_authorized");
      }
    } else if (isCustomer) {
      throw new SubmissionAuthorizationError("actor_not_staff");
    } else if (assignmentStatusOf(row.assignmentStatus) !== "active") {
      throw new SubmissionAuthorizationError("handoff_actor_not_authorized");
    }
  } else {
    if (!isCustomer) {
      throw new SubmissionAuthorizationError("actor_not_eligible");
    }
    if (row.ownerUserId !== guard.actorUserId) {
      const membership = rowsOf<{ status: string }>(
        await tx.execute(sql`
          select "status" from "ProjectMembership"
          where "projectId" = ${projectId} and "userId" = ${guard.actorUserId}
          limit 1
        `)
      )[0];
      if (membership?.status !== "active") {
        throw new SubmissionAuthorizationError("project_forbidden");
      }
    }
  }
  if (guard.requireActiveProject && row.status !== "active") {
    throw new SubmissionAuthorizationError("project_closed");
  }
}

export function createPostgresSubmissionAuthorizationStore(
  options: {
    database?: ReturnType<typeof db>;
    schoolChannelAuthority?: SchoolChannelTransactionAuthority;
  } = {}
): SubmissionAuthorizationStore {
  const database = () => options.database ?? db();
  async function validateSchoolBinding(
    tx: Tx,
    binding: unknown,
    actorUserId: string,
    action: SchoolChannelAction
  ) {
    if (!options.schoolChannelAuthority) {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    return await assertSchoolChannelBindingCurrent({
      tx,
      rawBinding: binding,
      actorUserId,
      action,
      authority: options.schoolChannelAuthority,
    });
  }
  async function loadSchoolBindingWithDigest(
    tx: Tx,
    projectId: string,
    authorizationId: string,
    actorUserId: string,
    action: SchoolChannelAction
  ): Promise<{ binding: SchoolChannelBinding; bindingSha256: string }> {
    if (!options.schoolChannelAuthority) {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    const [row] = await tx
      .select()
      .from(schoolSubmissionAuthorizationBinding)
      .where(
        sql`${schoolSubmissionAuthorizationBinding.projectId} = ${projectId} and ${schoolSubmissionAuthorizationBinding.authorizationId} = ${authorizationId}`
      )
      .limit(1);
    if (!row) {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    let raw: unknown;
    try {
      raw = JSON.parse(row.bindingPayload);
    } catch {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    const parsed = schoolChannelBindingSchema.safeParse(raw);
    const authorizationDigest = parsed.success
      ? schoolChannelAuthorizationDigest(parsed.data)
      : null;
    if (
      !parsed.success ||
      canonicalJson(parsed.data) !== row.bindingPayload ||
      schoolChannelBindingDigest(parsed.data) !== row.bindingSha256 ||
      !authorizationDigest ||
      parsed.data.projectId !== row.projectId ||
      parsed.data.targetId !== row.schoolApplicationId ||
      parsed.data.packageVersionId !== row.packageVersionId ||
      parsed.data.manifestSha256 !== row.manifestSha256
    ) {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    const [parent] = rowsOf<AuthorizationRow>(
      await tx.execute(
        sql`select ${sql.raw(AUTHORIZATION_COLUMNS)} from "SubmissionAuthorization" where "projectId" = ${projectId} and "id" = ${authorizationId}`
      )
    );
    if (
      !parent ||
      parent.targetKind !== "managed_school_application" ||
      parent.authorizationType !== "managed_service_professional_handoff" ||
      parent.targetId !== parsed.data.targetId ||
      parent.packageVersionId !== parsed.data.packageVersionId ||
      parent.packageVersion !== parsed.data.packageVersion ||
      parent.targetVersion !== parsed.data.targetVersion ||
      parent.manifestSha256 !== parsed.data.manifestSha256 ||
      parent.bindingSha256 !==
        authorizationBindingSha256({
          actorUserId: parent.actorUserId,
          authorizationType: "managed_service_professional_handoff",
          disclosurePolicyVersion: parent.disclosurePolicyVersion,
          manifestSha256: parent.manifestSha256,
          packageVersion: parent.packageVersion,
          packageVersionId: parent.packageVersionId,
          projectId: parent.projectId,
          targetId: parent.targetId,
          targetKind: "managed_school_application",
          targetVersion: parent.targetVersion,
          schoolChannelBinding: `${parsed.data.policyVersion}:${authorizationDigest}`,
        })
    ) {
      throw new SubmissionAuthorizationError("source_unavailable");
    }
    return {
      binding: await validateSchoolBinding(
        tx,
        parsed.data,
        actorUserId,
        action
      ),
      bindingSha256: row.bindingSha256,
    };
  }
  async function loadSchoolBinding(
    tx: Tx,
    projectId: string,
    authorizationId: string,
    actorUserId: string,
    action: SchoolChannelAction
  ): Promise<SchoolChannelBinding> {
    return (
      await loadSchoolBindingWithDigest(
        tx,
        projectId,
        authorizationId,
        actorUserId,
        action
      )
    ).binding;
  }
  function toAuthorization(
    row: AuthorizationRow
  ): SubmissionAuthorizationRecord {
    return {
      acknowledgedDisclosures: Array.isArray(row.acknowledgedDisclosures)
        ? (row.acknowledgedDisclosures as string[])
        : [],
      actorUserId: row.actorUserId,
      authorizationType:
        row.authorizationType as SubmissionAuthorizationRecord["authorizationType"],
      authorizedAt: toDate(row.authorizedAt),
      bindingSha256: row.bindingSha256,
      disclosurePolicyVersion: row.disclosurePolicyVersion,
      id: row.id,
      manifestSha256: row.manifestSha256,
      operationId: row.operationId,
      packageVersion: row.packageVersion,
      packageVersionId: row.packageVersionId,
      projectId: row.projectId,
      requestSha256: row.requestSha256,
      targetId: row.targetId,
      targetKind: row.targetKind as SubmissionAuthorizationRecord["targetKind"],
      targetVersion: row.targetVersion,
    };
  }

  function toHandoff(row: HandoffRow): SubmissionHandoffRecord {
    return {
      authorizationId: row.authorizationId,
      createdAt: toDate(row.createdAt),
      id: row.id,
      manifestSha256: row.manifestSha256,
      operationId: row.operationId,
      packageVersion: row.packageVersion,
      packageVersionId: row.packageVersionId,
      projectId: row.projectId,
      recipientUserId: row.recipientUserId,
      requestSha256: row.requestSha256,
      requestedByUserId: row.requestedByUserId,
      revision: row.revision,
      status: row.status as SubmissionHandoffStatus,
      targetId: row.targetId,
      targetKind: row.targetKind as SubmissionHandoffRecord["targetKind"],
      updatedAt: toDate(row.updatedAt),
    };
  }

  function toEvent(row: HandoffEventRow): SubmissionHandoffEventRecord {
    return {
      actorUserId: row.actorUserId,
      createdAt: toDate(row.createdAt),
      handoffId: row.handoffId,
      id: row.id,
      projectId: row.projectId,
      reasonCode: row.reasonCode,
      status: row.status as SubmissionHandoffStatus,
    };
  }

  function toExternalRecord(row: ExternalRecordRow): SubmissionExternalRecord {
    return {
      schoolStage: row.schoolStage as SubmissionExternalRecord["schoolStage"],
      schoolRecipientKind:
        row.schoolRecipientKind as SubmissionExternalRecord["schoolRecipientKind"],
      schoolRecipientId: row.schoolRecipientId,
      schoolBindingSha256: row.schoolBindingSha256,
      schoolOutcomeId: row.schoolOutcomeId,
      channel: row.channel as SubmissionExternalRecord["channel"],
      createdAt: toDate(row.createdAt),
      handoffId: row.handoffId,
      id: row.id,
      kind: row.kind as SubmissionExternalRecord["kind"],
      occurredAt: row.occurredAt,
      operationId: row.operationId,
      outcomeCode: row.outcomeCode as SubmissionExternalRecord["outcomeCode"],
      packageVersionId: row.packageVersionId,
      projectId: row.projectId,
      provenance: row.provenance as SubmissionExternalRecord["provenance"],
      reference: row.reference,
      reportedByUserId: row.reportedByUserId,
      requestSha256: row.requestSha256,
      targetId: row.targetId,
      targetKind: row.targetKind as SubmissionExternalRecord["targetKind"],
      verification:
        row.verification as SubmissionExternalRecord["verification"],
      verifierCode: row.verifierCode,
    };
  }

  return {
    async readActorContext(input): Promise<AuthorizationActorContext> {
      const rows = rowsOf<{
        id: string;
        ownerUserId: string;
        status: string;
        role: string | null;
        email: string | null;
        membershipStatus: string | null;
        assignmentId: string | null;
        assignmentStatus: string | null;
      }>(
        await database().execute(sql`
          select p."id" as "id",
                 p."ownerUserId" as "ownerUserId",
                 p."status" as "status",
                 u."role" as "role",
                 u."email" as "email",
                 (
                   select m."status" from "ProjectMembership" m
                   where m."projectId" = p."id"
                     and m."userId" = ${input.actorUserId}
                   limit 1
                 ) as "membershipStatus",
                 (
                   select a."id" from "ProjectStaffAssignment" a
                   where a."projectId" = p."id"
                     and a."staffUserId" = ${input.actorUserId}
                     and a."purpose" = 'project_staff_collaboration'
                   order by a."createdAt" desc
                   limit 1
                 ) as "assignmentId",
                 (
                   select a."status" from "ProjectStaffAssignment" a
                   where a."projectId" = p."id"
                     and a."staffUserId" = ${input.actorUserId}
                     and a."purpose" = 'project_staff_collaboration'
                   order by a."createdAt" desc
                   limit 1
                 ) as "assignmentStatus"
          from "StudyJourneyProject" p
          left join "User" u on u."id" = ${input.actorUserId}
          where p."id" = ${input.projectId}
          limit 1
        `)
      );
      const row = rows[0];
      const role = row?.role ?? null;
      const email = row?.email ?? null;
      const registeredCustomer =
        role === "user" && (email === null || !guestRegex.test(email));
      return {
        // The Project owner has no ProjectMembership row of their own: production
        // project creation deliberately creates none. Ownership is therefore derived
        // from StudyJourneyProject.ownerUserId, exactly like the in-memory store and
        // like the write guard below. Without this, a legitimate owner was reported as
        // "missing" and every owner-initiated authorization was refused with
        // project_forbidden.
        membershipStatus:
          row === undefined
            ? "missing"
            : row.ownerUserId === input.actorUserId
              ? "owner"
              : membershipStatusOf(row.membershipStatus),
        project: row
          ? {
              id: row.id,
              ownerUserId: row.ownerUserId,
              status: row.status === "active" ? "active" : "closed",
            }
          : null,
        registeredCustomer,
        staff: row !== undefined && role !== null && role !== "user",
        staffAssignment:
          row?.assignmentId && row.assignmentStatus
            ? {
                id: row.assignmentId,
                reviewerUserId: input.actorUserId,
                status: assignmentStatusOf(row.assignmentStatus),
              }
            : null,
        staffRole: role,
      };
    },

    async listAuthorizations(input) {
      const rows = rowsOf<AuthorizationRow>(
        await database().execute(sql`
          select ${sql.raw(AUTHORIZATION_COLUMNS)} from "SubmissionAuthorization"
          where "projectId" = ${input.projectId}
            and "targetKind" = ${input.targetKind}
            and "targetId" = ${input.targetId}
          order by "authorizedAt" desc
        `)
      );
      return rows.map(toAuthorization);
    },

    async findAuthorizationOperation(input) {
      const rows = rowsOf<AuthorizationRow>(
        await database().execute(sql`
          select ${sql.raw(AUTHORIZATION_COLUMNS)} from "SubmissionAuthorization"
          where "projectId" = ${input.projectId}
            and "operationId" = ${input.operationId}
          limit 1
        `)
      );
      return rows[0] ? toAuthorization(rows[0]) : null;
    },

    async insertAuthorization(input) {
      try {
        return await database().transaction(async (tx) => {
          await lockAndAssertAuthority(tx, input.projectId, input.guard);
          const replay = rowsOf<AuthorizationRow>(
            await tx.execute(sql`
              select ${sql.raw(AUTHORIZATION_COLUMNS)} from "SubmissionAuthorization"
              where "projectId" = ${input.projectId}
                and "operationId" = ${input.operation.operationId}
              limit 1
            `)
          )[0];
          if (replay) {
            if (replay.requestSha256 !== input.operation.requestSha256) {
              throw new SubmissionAuthorizationError("idempotency_conflict");
            }
            if (
              replay.targetKind === "managed_school_application" &&
              replay.authorizationType ===
                "managed_service_professional_handoff"
            ) {
              await loadSchoolBinding(
                tx,
                input.projectId,
                replay.id,
                input.operation.actorUserId,
                "authorize"
              );
            }
            return { replayed: true, value: toAuthorization(replay) };
          }
          const values = input.values;
          let schoolBinding: SchoolChannelBinding | null = null;
          if (
            values.targetKind === "managed_school_application" &&
            values.authorizationType === "managed_service_professional_handoff"
          ) {
            schoolBinding = await validateSchoolBinding(
              tx,
              values.schoolBinding,
              input.operation.actorUserId,
              "authorize"
            );
            const digest = schoolChannelAuthorizationDigest(schoolBinding);
            const expected = authorizationBindingSha256({
              actorUserId: input.operation.actorUserId,
              authorizationType: values.authorizationType,
              disclosurePolicyVersion: values.disclosurePolicyVersion,
              manifestSha256: values.manifestSha256,
              packageVersion: values.packageVersion,
              packageVersionId: values.packageVersionId,
              projectId: input.projectId,
              targetId: values.targetId,
              targetKind: values.targetKind,
              targetVersion: values.targetVersion,
              schoolChannelBinding: `${schoolBinding.policyVersion}:${digest}`,
            });
            if (
              !digest ||
              schoolBinding.projectId !== input.projectId ||
              schoolBinding.targetId !== values.targetId ||
              schoolBinding.targetVersion !== values.targetVersion ||
              schoolBinding.packageVersionId !== values.packageVersionId ||
              schoolBinding.packageVersion !== values.packageVersion ||
              schoolBinding.manifestSha256 !== values.manifestSha256 ||
              expected !== values.bindingSha256
            ) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
          }
          const inserted = rowsOf<AuthorizationRow>(
            await tx.execute(sql`
              insert into "SubmissionAuthorization" (
                "id", "projectId", "targetKind", "targetId", "packageVersionId",
                "packageVersion", "targetVersion", "manifestSha256",
                "authorizationType", "disclosurePolicyVersion",
                "acknowledgedDisclosures", "bindingSha256", "actorUserId",
                "operationId", "requestSha256"
              ) values (
                ${values.id}, ${input.projectId}, ${values.targetKind},
                ${values.targetId}, ${values.packageVersionId},
                ${values.packageVersion}, ${values.targetVersion},
                ${values.manifestSha256}, ${values.authorizationType},
                ${values.disclosurePolicyVersion},
                ${JSON.stringify(values.acknowledgedDisclosures)}::jsonb,
                ${values.bindingSha256}, ${input.operation.actorUserId},
                ${input.operation.operationId}, ${input.operation.requestSha256}
              )
              returning ${sql.raw(AUTHORIZATION_COLUMNS)}
            `)
          )[0];
          if (!inserted) {
            throw new SubmissionAuthorizationError("integrity_conflict");
          }
          if (schoolBinding) {
            const digest = schoolChannelBindingDigest(schoolBinding);
            if (!digest) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
            await tx.insert(schoolSubmissionAuthorizationBinding).values({
              authorizationId: inserted.id,
              projectId: input.projectId,
              schoolApplicationId: values.targetId,
              packageVersionId: values.packageVersionId,
              manifestSha256: values.manifestSha256,
              bindingPayload: canonicalJson(schoolBinding),
              bindingSha256: digest,
            });
          }
          return { replayed: false, value: toAuthorization(inserted) };
        });
      } catch (error) {
        throw mapWriteError(error, "integrity_conflict");
      }
    },

    async listHandoffs(input) {
      const rows = rowsOf<HandoffRow>(
        await database().execute(sql`
          select ${sql.raw(HANDOFF_COLUMNS)} from "SubmissionHandoff"
          where "projectId" = ${input.projectId}
            and "targetKind" = ${input.targetKind}
            and "targetId" = ${input.targetId}
          order by "createdAt" desc
        `)
      );
      return rows.map(toHandoff);
    },

    async findHandoffOperation(input) {
      const rows = rowsOf<HandoffRow>(
        await database().execute(sql`
          select ${sql.raw(HANDOFF_COLUMNS)} from "SubmissionHandoff"
          where "projectId" = ${input.projectId}
            and "operationId" = ${input.operationId}
          limit 1
        `)
      );
      return rows[0] ? toHandoff(rows[0]) : null;
    },

    async insertHandoff(input) {
      try {
        return await database().transaction(async (tx) => {
          await lockAndAssertAuthority(tx, input.projectId, input.guard);
          const replay = rowsOf<HandoffRow>(
            await tx.execute(sql`
              select ${sql.raw(HANDOFF_COLUMNS)} from "SubmissionHandoff"
              where "projectId" = ${input.projectId}
                and "operationId" = ${input.operation.operationId}
              limit 1
            `)
          )[0];
          if (replay) {
            if (replay.requestSha256 !== input.operation.requestSha256) {
              throw new SubmissionAuthorizationError("idempotency_conflict");
            }
            if (replay.targetKind === "managed_school_application") {
              const binding = await loadSchoolBinding(
                tx,
                input.projectId,
                replay.authorizationId,
                input.operation.actorUserId,
                "request_handoff"
              );
              if (
                binding.recipientUserId !== replay.recipientUserId ||
                binding.targetId !== replay.targetId ||
                binding.packageVersionId !== replay.packageVersionId ||
                binding.manifestSha256 !== replay.manifestSha256
              ) {
                throw new SubmissionAuthorizationError("source_unavailable");
              }
            }
            return { replayed: true, value: toHandoff(replay) };
          }
          const values = input.values;
          if (values.targetKind === "managed_school_application") {
            const binding = await loadSchoolBinding(
              tx,
              input.projectId,
              values.authorizationId,
              input.operation.actorUserId,
              "request_handoff"
            );
            if (
              binding.targetId !== values.targetId ||
              binding.packageVersionId !== values.packageVersionId ||
              binding.packageVersion !== values.packageVersion ||
              binding.manifestSha256 !== values.manifestSha256 ||
              binding.recipientUserId !== values.recipientUserId
            ) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
          }
          const inserted = rowsOf<HandoffRow>(
            await tx.execute(sql`
              insert into "SubmissionHandoff" (
                "id", "projectId", "targetKind", "targetId", "packageVersionId",
                "packageVersion", "manifestSha256", "authorizationId", "status",
                "revision", "requestedByUserId", "recipientUserId", "operationId",
                "requestSha256"
              ) values (
                ${values.id}, ${input.projectId}, ${values.targetKind},
                ${values.targetId}, ${values.packageVersionId},
                ${values.packageVersion}, ${values.manifestSha256},
                ${values.authorizationId}, 'requested', 1,
                ${input.operation.actorUserId}, ${values.recipientUserId},
                ${input.operation.operationId}, ${input.operation.requestSha256}
              )
              returning ${sql.raw(HANDOFF_COLUMNS)}
            `)
          )[0];
          if (!inserted) {
            throw new SubmissionAuthorizationError("integrity_conflict");
          }
          await tx.execute(sql`
            insert into "SubmissionHandoffEvent" (
              "id", "projectId", "handoffId", "handoffRevision", "status",
              "actorUserId", "reasonCode"
            ) values (
              ${randomUUID()},
              ${input.projectId}, ${values.id}, 1, 'requested',
              ${input.operation.actorUserId}, null
            )
          `);
          return { replayed: false, value: toHandoff(inserted) };
        });
      } catch (error) {
        throw mapWriteError(error, "handoff_state_conflict");
      }
    },

    async transitionHandoff(input) {
      try {
        return await database().transaction(async (tx) => {
          await lockAndAssertAuthority(tx, input.projectId, input.guard);
          const current = rowsOf<HandoffRow>(
            await tx.execute(sql`
              select ${sql.raw(HANDOFF_COLUMNS)} from "SubmissionHandoff"
              where "projectId" = ${input.projectId} and "id" = ${input.handoffId}
              for update
            `)
          )[0];
          if (!current) {
            throw new SubmissionAuthorizationError("handoff_not_found");
          }
          if (
            current.targetKind === "managed_school_application" &&
            input.toStatus === "accepted"
          ) {
            const binding = await loadSchoolBinding(
              tx,
              input.projectId,
              current.authorizationId,
              input.actorUserId,
              "accept_handoff"
            );
            if (
              binding.targetId !== current.targetId ||
              binding.packageVersionId !== current.packageVersionId ||
              binding.manifestSha256 !== current.manifestSha256 ||
              binding.recipientUserId !== current.recipientUserId ||
              binding.recipientUserId !== input.actorUserId
            ) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
          }
          if (current.revision !== input.expectedRevision) {
            throw new SubmissionAuthorizationError("revision_conflict");
          }
          const updated = rowsOf<HandoffRow>(
            await tx.execute(sql`
              update "SubmissionHandoff"
                 set "status" = ${input.toStatus},
                     "revision" = "revision" + 1
               where "projectId" = ${input.projectId}
                 and "id" = ${input.handoffId}
                 and "revision" = ${input.expectedRevision}
              returning ${sql.raw(HANDOFF_COLUMNS)}
            `)
          )[0];
          if (!updated) {
            throw new SubmissionAuthorizationError("revision_conflict");
          }
          await tx.execute(sql`
            insert into "SubmissionHandoffEvent" (
              "id", "projectId", "handoffId", "handoffRevision", "status",
              "actorUserId", "reasonCode"
            ) values (
              ${input.eventId}, ${input.projectId}, ${input.handoffId},
              ${updated.revision}, ${input.toStatus}, ${input.actorUserId},
              ${input.reasonCode}
            )
          `);
          return toHandoff(updated);
        });
      } catch (error) {
        throw mapWriteError(error, "handoff_state_conflict");
      }
    },

    async listHandoffEvents(input) {
      const rows = rowsOf<HandoffEventRow>(
        await database().execute(sql`
          select ${sql.raw(EVENT_COLUMNS)} from "SubmissionHandoffEvent"
          where "projectId" = ${input.projectId}
            and "handoffId" = ${input.handoffId}
          order by "handoffRevision" asc
        `)
      );
      return rows.map(toEvent);
    },

    async listExternalRecords(input) {
      const rows = rowsOf<ExternalRecordRow>(
        await database().execute(sql`
          select ${sql.raw(EXTERNAL_COLUMNS)} from "SubmissionExternalRecord"
          where "projectId" = ${input.projectId}
            and "targetKind" = ${input.targetKind}
            and "targetId" = ${input.targetId}
          order by "occurredAt" desc
        `)
      );
      return rows.map(toExternalRecord);
    },

    async findExternalRecordOperation(input) {
      const rows = rowsOf<ExternalRecordRow>(
        await database().execute(sql`
          select ${sql.raw(EXTERNAL_COLUMNS)} from "SubmissionExternalRecord"
          where "projectId" = ${input.projectId}
            and "operationId" = ${input.operationId}
          limit 1
        `)
      );
      return rows[0] ? toExternalRecord(rows[0]) : null;
    },

    async insertExternalRecord(input) {
      try {
        return await database().transaction(async (tx) => {
          await lockAndAssertAuthority(tx, input.projectId, input.guard);
          const replay = rowsOf<ExternalRecordRow>(
            await tx.execute(sql`
              select ${sql.raw(EXTERNAL_COLUMNS)} from "SubmissionExternalRecord"
              where "projectId" = ${input.projectId}
                and "operationId" = ${input.operation.operationId}
              limit 1
            `)
          )[0];
          if (
            replay &&
            replay.requestSha256 !== input.operation.requestSha256
          ) {
            throw new SubmissionAuthorizationError("idempotency_conflict");
          }
          const values = input.values;
          if (
            values.targetKind === "managed_school_application" &&
            values.handoffId !== null
          ) {
            if (
              !values.schoolStage ||
              !(SCHOOL_EXTERNAL_STAGES as readonly string[]).includes(
                values.schoolStage
              ) ||
              !input.guard.schoolAssignment
            ) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
            const handoff = rowsOf<HandoffRow>(
              await tx.execute(
                sql`select ${sql.raw(HANDOFF_COLUMNS)} from "SubmissionHandoff" where "projectId" = ${input.projectId} and "id" = ${values.handoffId} for update`
              )
            )[0];
            if (
              !handoff ||
              handoff.status !== "accepted" ||
              handoff.targetKind !== values.targetKind ||
              handoff.targetId !== values.targetId ||
              handoff.packageVersionId !== values.packageVersionId ||
              handoff.recipientUserId !== input.operation.actorUserId
            ) {
              throw new SubmissionAuthorizationError("handoff_not_current");
            }
            const loadedBinding = await loadSchoolBindingWithDigest(
              tx,
              input.projectId,
              handoff.authorizationId,
              input.operation.actorUserId,
              "record_external_evidence"
            );
            const binding = loadedBinding.binding;
            const firstTier =
              values.schoolStage === "first_tier_dispatch" ||
              values.schoolStage === "first_tier_acknowledgement";
            const dispatch =
              values.schoolStage === "first_tier_dispatch" ||
              values.schoolStage === "school_dispatch";
            const acknowledgement =
              values.schoolStage === "first_tier_acknowledgement" ||
              values.schoolStage === "school_acknowledgement";
            if (
              binding.targetId !== values.targetId ||
              binding.packageVersionId !== values.packageVersionId ||
              binding.manifestSha256 !== handoff.manifestSha256 ||
              binding.recipientUserId !== input.operation.actorUserId ||
              binding.assignmentId !==
                input.guard.schoolAssignment.assignmentId ||
              binding.assignmentRevision !==
                input.guard.schoolAssignment.revision ||
              loadedBinding.bindingSha256 !== values.schoolBindingSha256 ||
              (firstTier && binding.routeMode !== "managed_first_tier") ||
              values.schoolRecipientKind !==
                (firstTier ? "first_tier" : "institution") ||
              values.schoolRecipientId !==
                (firstTier
                  ? binding.recipientOrganizationId
                  : binding.institutionId) ||
              (dispatch &&
                (values.kind !== "external_submission" ||
                  values.channel === null ||
                  values.outcomeCode !== null)) ||
              (!dispatch &&
                (values.kind !== "external_outcome" ||
                  values.channel !== null)) ||
              (acknowledgement &&
                values.outcomeCode !== "acknowledgement_received" &&
                values.outcomeCode !== "receipt_received") ||
              (values.schoolStage === "school_outcome" &&
                (values.outcomeCode !== "decision_received" ||
                  !values.schoolOutcomeId)) ||
              (values.schoolStage !== "school_outcome" &&
                values.schoolOutcomeId) ||
              values.provenance === "customer_reported"
            ) {
              throw new SubmissionAuthorizationError("source_unavailable");
            }
            if (values.schoolOutcomeId) {
              const outcome = rowsOf<{ id: string }>(
                await tx.execute(
                  sql`select o."id" from "SchoolAdmissionOutcome" o join "SchoolAdmissionCase" c on c."id" = o."caseId" and c."projectId" = o."projectId" where o."id" = ${values.schoolOutcomeId} and o."projectId" = ${input.projectId} and c."applicationId" = ${values.targetId} and o."supersededById" is null for update of o, c`
                )
              )[0];
              if (!outcome) {
                throw new SubmissionAuthorizationError("source_unavailable");
              }
            }
            if (replay) {
              return { replayed: true, value: toExternalRecord(replay) };
            }
            const inserted = rowsOf<ExternalRecordRow>(
              await tx.execute(sql`
              insert into "SubmissionExternalRecord" ("id", "projectId", "targetKind", "targetId", "handoffId", "packageVersionId", "kind", "channel", "outcomeCode", "reference", "provenance", "verification", "verifierCode", "occurredAt", "reportedByUserId", "operationId", "requestSha256", "schoolStage", "schoolRecipientKind", "schoolRecipientId", "schoolBindingSha256", "schoolOutcomeId")
              values (${values.id}, ${input.projectId}, ${values.targetKind}, ${values.targetId}, ${values.handoffId}, ${values.packageVersionId}, ${values.kind}, ${values.channel}, ${values.outcomeCode}, ${values.reference}, ${values.provenance}, ${values.verification}, ${values.verifierCode}, ${values.occurredAt}, ${input.operation.actorUserId}, ${input.operation.operationId}, ${input.operation.requestSha256}, ${values.schoolStage}, ${values.schoolRecipientKind}, ${values.schoolRecipientId}, ${loadedBinding.bindingSha256}, ${values.schoolOutcomeId ?? null}) returning ${sql.raw(EXTERNAL_COLUMNS)}
            `)
            )[0];
            if (!inserted) {
              throw new SubmissionAuthorizationError("integrity_conflict");
            }
            return { replayed: false, value: toExternalRecord(inserted) };
          }
          if (
            values.schoolStage ||
            values.schoolOutcomeId ||
            replay?.schoolStage
          ) {
            throw new SubmissionAuthorizationError("source_unavailable");
          }
          if (replay) {
            return { replayed: true, value: toExternalRecord(replay) };
          }
          const inserted = rowsOf<ExternalRecordRow>(
            await tx.execute(sql`
              insert into "SubmissionExternalRecord" (
                "id", "projectId", "targetKind", "targetId", "handoffId",
                "packageVersionId", "kind", "channel", "outcomeCode", "reference",
                "provenance", "verification", "verifierCode", "occurredAt",
                "reportedByUserId", "operationId", "requestSha256"
              ) values (
                ${values.id}, ${input.projectId}, ${values.targetKind},
                ${values.targetId}, ${values.handoffId}, ${values.packageVersionId},
                ${values.kind}, ${values.channel}, ${values.outcomeCode},
                ${values.reference}, ${values.provenance}, ${values.verification},
                ${values.verifierCode}, ${values.occurredAt},
                ${input.operation.actorUserId}, ${input.operation.operationId},
                ${input.operation.requestSha256}
              )
              returning ${sql.raw(EXTERNAL_COLUMNS)}
            `)
          )[0];
          if (!inserted) {
            throw new SubmissionAuthorizationError("integrity_conflict");
          }
          return { replayed: false, value: toExternalRecord(inserted) };
        });
      } catch (error) {
        throw mapWriteError(error, "integrity_conflict");
      }
    },
  };
}
