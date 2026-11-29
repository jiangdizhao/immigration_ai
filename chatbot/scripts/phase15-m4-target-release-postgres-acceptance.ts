// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard this standalone synthetic acceptance process.
/**
 * Opt-in, separately authorized synthetic PostgreSQL acceptance probe.
 * Requires a pre-existing marked synthetic Project with a v2 engagement, one
 * individually released target and one reserved target. Never applies a
 * migration, creates fixtures, resets data, or commits the attempted mutation.
 * Do not run against a retained scope unless its owner has approved this probe.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type postgres from "postgres";

const databaseName = "immigration_ai_phase15_m1_test";
const role = "phase15_m1_runner";
const socket = "/home/rico/.local/state/immigration-ai/phase15-m1-socket";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(
    process.env.PHASE15_M4_SYNTHETIC_WRITE_APPROVAL,
    "phase15-m4-target-release-reuse"
  );
  assert.equal(process.env.POSTGRES_URL, `postgres:///${databaseName}`);
  assert.equal(process.env.PGHOST, socket);
  assert.equal(process.env.PGPORT, "55432");
  assert.equal(process.env.PGUSER, role);
  assert.equal(process.env.DATABASE_URL, undefined);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("PG") && !["PGHOST", "PGPORT", "PGUSER"].includes(key)) {
      throw new Error("Unexpected PostgreSQL environment");
    }
  }
  const projectId = process.env.PHASE15_M4_SYNTHETIC_PROJECT_ID ?? "";
  const engagementId = process.env.PHASE15_M4_SYNTHETIC_ENGAGEMENT_ID ?? "";
  assert.match(projectId, uuid);
  assert.match(engagementId, uuid);

  const { getLazyDatabase, closeLazyDatabase } = await import(
    "../lib/db/runtime-client"
  );
  const database = getLazyDatabase() as unknown as {
    _: { session: { client: ReturnType<typeof postgres> } };
  };
  const client = database._.session.client;
  assert.equal(client.options.path, `${socket}/.s.PGSQL.55432`);
  assert.equal(client.options.database, databaseName);
  assert.equal(client.options.user, role);
  try {
    // First database query verifies the actual shared-runtime connection.
    const [identity] =
      await client`select current_database() as db, current_user as role, current_schema() as schema, current_setting('port')::int as port, current_setting('server_version_num')::int as version, inet_client_addr()::text as client, (select rolsuper from pg_roles where rolname = current_user) as superuser`;
    assert.deepEqual(
      [
        identity.db,
        identity.role,
        identity.schema,
        identity.port,
        identity.version,
        identity.client,
        identity.superuser,
      ],
      [databaseName, role, "public", 55_432, 170_012, null, false]
    );
    const journal = JSON.parse(
      await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
    ) as { entries: { tag: string; when: number }[] };
    const head = journal.entries.at(-1);
    assert.equal(head?.tag, "0055_phase15_m4_exact_engagement");
    const ledger =
      await client`select hash, created_at from drizzle.__drizzle_migrations order by created_at`;
    assert.equal(ledger.length, 56);
    const expected = createHash("sha256")
      .update(await readFile(resolve(`lib/db/migrations/${head.tag}.sql`)))
      .digest("hex");
    assert.equal(String(ledger.at(-1)?.created_at), String(head.when));
    assert.equal(ledger.at(-1)?.hash, expected);
    const schemas =
      await client`select schema_name from information_schema.schemata where schema_name <> 'information_schema' and schema_name not like 'pg\_%' order by schema_name`;
    assert.deepEqual(
      schemas.map((row) => String(row.schema_name)),
      ["drizzle", "public"]
    );

    // One owner-marked synthetic fixture only. Never use the owner's M2 fixture.
    const scope =
      await client`select p."revision" as project_revision, p."ownerUserId" as owner_id, e."status" as engagement_status from "StudyJourneyProject" p join "User" u on u."id" = p."ownerUserId" join "ServiceEngagement" e on e."projectId" = p."id" where p."id" = ${projectId} and e."id" = ${engagementId} and p."status" = 'active' and p."displayName" like 'P15 M4 Synthetic %' and u."email" like '%@example.test' and e."scopeModel" = 'exact_targets_v2' and e."customerOwnerUserId" = p."ownerUserId"`;
    assert.equal(scope.length, 1, "exact marked synthetic scope required");
    assert.notEqual(scope[0]?.engagement_status, "terminated");
    const targets =
      await client`select "id", "status", "releaseKind", "releasedOperationRecordId", "releasedProjectRevision", "releasedAt" from "ServiceEngagementTarget" where "projectId" = ${projectId} and "engagementId" = ${engagementId} order by "id"`;
    const released = targets.filter(
      (row) => row.status === "released" && row.releaseKind === "individual"
    );
    const reserved = targets.filter((row) => row.status === "reserved");
    assert.equal(
      released.length,
      1,
      "one consumed individual operation required"
    );
    assert.ok(reserved.length >= 1, "a second reserved target is required");
    const old = released[0];
    const other = reserved[0];
    assert.ok(old && other);
    assert.equal(
      Number(old.releasedProjectRevision),
      Number(scope[0]?.project_revision),
      "fixture must be unchanged since its release"
    );
    const events =
      await client`select o."actorUserId", o."operationType", ev."projectId", ev."projectRevision", ev."subjectId" from "ProjectOperation" o join "ProjectEvent" ev on ev."operationRecordId" = o."id" where o."id" = ${old.releasedOperationRecordId}`;
    assert.equal(events.length, 1);
    assert.deepEqual(
      [
        events[0]?.actorUserId,
        events[0]?.operationType,
        events[0]?.projectId,
        Number(events[0]?.projectRevision),
        events[0]?.subjectId,
      ],
      [
        scope[0]?.owner_id,
        "service_engagement_target_release",
        projectId,
        Number(old.releasedProjectRevision),
        engagementId,
      ]
    );

    let denied = false;
    try {
      await client.begin(async (tx) => {
        await tx`update "ServiceEngagementTarget" set "status" = 'released', "revision" = 2, "releaseKind" = 'individual', "releasedAt" = ${old.releasedAt}, "releasedOperationRecordId" = ${old.releasedOperationRecordId}, "releasedProjectRevision" = ${old.releasedProjectRevision} where "id" = ${other.id} and "projectId" = ${projectId} and "engagementId" = ${engagementId} and "status" = 'reserved'`;
        throw new Error("REUSED_RELEASE_UNEXPECTEDLY_SUCCEEDED");
      });
    } catch (error) {
      const pgError = error as { code?: string; constraint_name?: string };
      if (
        pgError.code === "23505" &&
        pgError.constraint_name ===
          "ServiceEngagementTarget_individual_release_unique"
      ) {
        denied = true;
      } else {
        throw new Error(
          "Operation reuse was not rejected by the expected database constraint"
        );
      }
    }
    assert.equal(denied, true);
    const [unchanged] =
      await client`select "status", "releasedOperationRecordId" from "ServiceEngagementTarget" where "id" = ${other.id} and "projectId" = ${projectId}`;
    assert.equal(unchanged?.status, "reserved");
    assert.equal(unchanged?.releasedOperationRecordId, null);
    process.stdout.write(
      "PASS: consumed individual release cannot release a second synthetic target\n"
    );
  } finally {
    await closeLazyDatabase();
  }
}

main().catch(() => {
  process.stderr.write(
    "M4 synthetic PostgreSQL guard or acceptance check failed; no details or connection values logged.\n"
  );
  process.exitCode = 1;
});
