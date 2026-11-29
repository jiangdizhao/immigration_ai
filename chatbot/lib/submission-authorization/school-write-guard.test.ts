// biome-ignore-all lint/suspicious/useAwait: the transaction double intentionally has asynchronous methods without I/O.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { createPostgresSubmissionAuthorizationStore } from "./postgres-repository";

const projectId = "10000000-0000-4000-8000-000000000001";
const owner = "10000000-0000-4000-8000-000000000002";
const target = "20000000-0000-4000-8000-000000000001";
const packageId = "30000000-0000-4000-8000-000000000001";
const handoffId = "40000000-0000-4000-8000-000000000001";
const dialect = new PgDialect();
function fixture() {
  const writes: string[] = [];
  const tx = {
    async execute(statement: SQL) {
      const query = dialect.sqlToQuery(statement).sql;
      if (query.includes('from "StudyJourneyProject" p')) {
        return [
          {
            ownerUserId: owner,
            status: "active",
            role: "user",
            email: "owner@example.test",
            assignmentStatus: null,
          },
        ];
      }
      if (
        query.includes('from "SubmissionHandoff"') &&
        query.includes("for update")
      ) {
        return [
          {
            id: handoffId,
            projectId,
            targetKind: "managed_school_application",
            targetId: target,
            revision: 1,
            status: "requested",
          },
        ];
      }
      if (query.trim().startsWith("select")) {
        return [];
      }
      writes.push(query);
      throw new Error("REACHED_WRITE");
    },
  };
  const database = {
    transaction: async (callback: (value: typeof tx) => Promise<unknown>) =>
      callback(tx),
  };
  return {
    store: createPostgresSubmissionAuthorizationStore({
      database: database as never,
    }),
    writes,
  };
}
const guard = {
  actorUserId: owner,
  allowAssignedStaff: false,
  requireActiveProject: true,
};
const operation = {
  actorUserId: owner,
  operationId: "op",
  requestSha256: "a".repeat(64),
};

test("PostgreSQL M8 mutation boundary blocks school authorization, handoff and external action while channel binding is unavailable", async () => {
  const { store, writes } = fixture();
  await assert.rejects(
    () =>
      store.insertAuthorization({
        projectId,
        guard,
        operation,
        values: {
          id: target,
          targetKind: "managed_school_application",
          targetId: target,
          packageVersionId: packageId,
          packageVersion: 1,
          targetVersion: 1,
          manifestSha256: "a".repeat(64),
          authorizationType: "managed_service_professional_handoff",
          disclosurePolicyVersion: "test",
          acknowledgedDisclosures: [],
          bindingSha256: "b".repeat(64),
        },
      }),
    { code: "source_unavailable" }
  );
  await assert.rejects(
    () =>
      store.insertHandoff({
        projectId,
        guard,
        operation,
        values: {
          id: handoffId,
          targetKind: "managed_school_application",
          targetId: target,
          packageVersionId: packageId,
          packageVersion: 1,
          manifestSha256: "a".repeat(64),
          authorizationId: target,
          recipientUserId: null,
        },
      }),
    { code: "source_unavailable" }
  );
  await assert.rejects(
    () =>
      store.transitionHandoff({
        projectId,
        guard,
        handoffId,
        expectedRevision: 1,
        toStatus: "accepted",
        actorUserId: owner,
        reasonCode: null,
        eventId: target,
      }),
    { code: "source_unavailable" }
  );
  await assert.rejects(
    () =>
      store.insertExternalRecord({
        projectId,
        guard,
        operation,
        values: {
          id: target,
          targetKind: "managed_school_application",
          targetId: target,
          handoffId,
          packageVersionId: packageId,
          kind: "external_submission",
          channel: "email",
          outcomeCode: null,
          reference: null,
          provenance: "customer_reported",
          verification: "unverified",
          verifierCode: null,
          occurredAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    { code: "source_unavailable" }
  );
  assert.equal(writes.length, 0);
});

test("the school guard does not intercept the existing Student 500 write path", async () => {
  const { store, writes } = fixture();
  await assert.rejects(
    () =>
      store.insertAuthorization({
        projectId,
        guard,
        operation,
        values: {
          id: target,
          targetKind: "student_500_visa_application",
          targetId: target,
          packageVersionId: packageId,
          packageVersion: 1,
          targetVersion: 1,
          manifestSha256: "a".repeat(64),
          authorizationType: "managed_service_professional_handoff",
          disclosurePolicyVersion: "test",
          acknowledgedDisclosures: [],
          bindingSha256: "b".repeat(64),
        },
      }),
    { message: "REACHED_WRITE" }
  );
  assert.equal(writes.length, 1);
});
