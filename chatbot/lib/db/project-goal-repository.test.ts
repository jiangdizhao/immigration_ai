// biome-ignore-all lint/suspicious/noMisplacedAssertion: the transaction double asserts touched tables and columns on behalf of the tests below.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProjectFoundationRepository,
  ProjectFoundationError,
} from "./project-foundation";
import {
  projectEvent,
  projectOperation,
  studyJourneyProject,
  user,
} from "./schema";

type Row = Record<string, unknown>;
type Database = NonNullable<
  Parameters<typeof createProjectFoundationRepository>[0]
>["database"];

function fixture(status: "active" | "closed" = "active", failAudit = false) {
  const data = {
    project: {
      id: "project",
      ownerUserId: "owner",
      status,
      revision: 4,
      goal: null,
    } as Row,
    operations: [] as Row[],
    events: [] as Row[],
  };
  const database = {
    async transaction(run: (tx: unknown) => Promise<unknown>) {
      const pending = structuredClone(data);
      const tx = {
        insert(table: unknown) {
          return {
            values(row: Row) {
              if (table === projectEvent) {
                if (failAudit) {
                  throw new Error("audit insert failed");
                }
                pending.events.push(row);
                return Promise.resolve([]);
              }
              assert.equal(table, projectOperation);
              return {
                onConflictDoNothing: () => ({
                  returning: () => {
                    if (
                      pending.operations.some(
                        (entry) =>
                          entry.actorUserId === row.actorUserId &&
                          entry.operationType === row.operationType &&
                          entry.operationId === row.operationId
                      )
                    ) {
                      return Promise.resolve([]);
                    }
                    const claimed = {
                      ...row,
                      id: `operation-${pending.operations.length + 1}`,
                    };
                    pending.operations.push(claimed);
                    return Promise.resolve([claimed]);
                  },
                }),
              };
            },
          };
        },
        select() {
          return {
            from(table: unknown) {
              if (table === user) {
                return {
                  where: () => ({ limit: async () => [{ id: "actor" }] }),
                };
              }
              assert.ok(
                table === projectOperation || table === studyJourneyProject
              );
              return {
                where: () => ({
                  for: () => ({
                    limit: async () =>
                      table === projectOperation
                        ? pending.operations
                        : [pending.project],
                  }),
                }),
              };
            },
          };
        },
        update(table: unknown) {
          assert.equal(table, studyJourneyProject);
          return {
            set(change: Row) {
              assert.deepEqual(Object.keys(change).sort(), [
                "goal",
                "revision",
                "updatedAt",
              ]);
              Object.assign(pending.project, change);
              return {
                where: () => ({ returning: async () => [pending.project] }),
              };
            },
          };
        },
      };
      const result = await run(tx);
      Object.assign(data, pending);
      return result;
    },
  } as unknown as Database;
  return { data, repo: createProjectFoundationRepository({ database }) };
}

const request = {
  actorUserId: "owner",
  projectId: "project",
  expectedRevision: 4,
  operationId: "choose-goal",
  goal: "undecided",
} as const;

function rejectsCode(run: () => unknown, code: string) {
  return assert.rejects(
    async () => run(),
    (error: unknown) =>
      error instanceof ProjectFoundationError && error.code === code
  );
}

test("goal saves one Project revision and audit event, with no second write on replay", async () => {
  const { data, repo } = fixture();
  const first = await repo.setProjectGoal(request);
  assert.equal(first.replayed, false);
  assert.equal(first.project.goal, "undecided");
  assert.equal(first.project.revision, 5);

  const replay = await repo.setProjectGoal(request);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.project, first.project);
  assert.deepEqual(
    data.operations.map((row) => row.operationType),
    ["project_goal_set"]
  );
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].eventType, "project_goal_changed");
  assert.equal(data.events[0].projectId, request.projectId);
  assert.equal(data.events[0].subjectId, request.projectId);
  assert.equal(data.events[0].actorUserId, request.actorUserId);
  assert.equal(data.events[0].projectRevision, 5);
  assert.equal(data.events[0].operationRecordId, data.operations[0].id);

  await rejectsCode(
    () => repo.setProjectGoal({ ...request, goal: "school" }),
    "idempotency_conflict"
  );
  await rejectsCode(
    () => repo.setProjectGoal({ ...request, projectId: "other-project" }),
    "idempotency_conflict"
  );
  assert.equal(data.events.length, 1);
  assert.equal(data.operations.length, 1);
  assert.equal(data.project.revision, 5);
});

test("goal rejects ineligible updates and rolls back if the audit insert fails", async () => {
  const { data, repo } = fixture();
  await rejectsCode(
    () => repo.setProjectGoal({ ...request, actorUserId: "member" }),
    "project_forbidden"
  );
  await rejectsCode(
    () => repo.setProjectGoal({ ...request, expectedRevision: 3 }),
    "revision_conflict"
  );
  await rejectsCode(
    () => repo.setProjectGoal({ ...request, goal: "external_coe" as never }),
    "invalid_request"
  );
  const closed = fixture("closed");
  await rejectsCode(
    () => closed.repo.setProjectGoal(request),
    "project_closed"
  );
  const auditError = fixture("active", true);
  await assert.rejects(
    () => auditError.repo.setProjectGoal(request),
    /audit insert failed/u
  );
  for (const result of [data, closed.data, auditError.data]) {
    assert.equal(result.project.goal, null);
    assert.equal(result.project.revision, 4);
    assert.deepEqual(result.operations, []);
    assert.deepEqual(result.events, []);
  }
});
