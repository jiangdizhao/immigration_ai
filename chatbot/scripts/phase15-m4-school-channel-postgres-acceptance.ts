// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard a standalone synthetic acceptance process.
/**
 * Separately authorized, isolated PostgreSQL acceptance of existing synthetic M8
 * handoff identities. Every attempted INSERT is rolled back, including success.
 * This runner creates no fixture, applies no migration, and never cleans up data.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import type postgres from "postgres";
import { schoolChannelBindingSchema } from "../lib/school-commercial/binding";
import { assertSchoolChannelBindingCurrent } from "../lib/school-commercial/transaction-binding";

const dbName = "immigration_ai_phase15_m1_test";
const role = "phase15_m1_runner";
const socket = "/home/rico/.local/state/immigration-ai/phase15-m1-socket";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(
    process.env.PHASE15_M4_SYNTHETIC_WRITE_APPROVAL,
    "phase15-m4-school-channel-rollback-only"
  );
  assert.equal(process.env.POSTGRES_URL, `postgres:///${dbName}`);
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
  const schoolId = process.env.PHASE15_M4_SYNTHETIC_SCHOOL_ID ?? "";
  const otherSchoolId = process.env.PHASE15_M4_SYNTHETIC_OTHER_SCHOOL_ID ?? "";
  const handoffId = process.env.PHASE15_M4_SYNTHETIC_HANDOFF_ID ?? "";
  for (const value of [projectId, schoolId, otherSchoolId, handoffId]) {
    assert.match(value, uuid);
  }
  assert.notEqual(schoolId, otherSchoolId);

  const { getLazyDatabase, closeLazyDatabase } = await import(
    "../lib/db/runtime-client"
  );
  const database = getLazyDatabase();
  const client = (
    database as unknown as {
      _: { session: { client: ReturnType<typeof postgres> } };
    }
  )._.session.client;
  assert.equal(client.options.path, `${socket}/.s.PGSQL.55432`);
  assert.equal(client.options.database, dbName);
  assert.equal(client.options.user, role);
  try {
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
      [dbName, role, "public", 55_432, 170_012, null, false]
    );
    const schemas =
      await client`select schema_name from information_schema.schemata where schema_name <> 'information_schema' and schema_name not like 'pg\_%' order by schema_name`;
    assert.deepEqual(
      schemas.map((row) => String(row.schema_name)),
      ["drizzle", "public"]
    );
    const journal = JSON.parse(
      await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
    ) as { entries: { tag: string; when: number }[] };
    const head = journal.entries.at(-1);
    assert.equal(head?.tag, "0055_phase15_m4_exact_engagement");
    const ledger =
      await client`select hash, created_at from drizzle.__drizzle_migrations order by created_at`;
    assert.equal(ledger.length, 56);
    const hash = createHash("sha256")
      .update(await readFile(resolve(`lib/db/migrations/${head.tag}.sql`)))
      .digest("hex");
    assert.equal(String(ledger.at(-1)?.created_at), String(head.when));
    assert.equal(ledger.at(-1)?.hash, hash);

    const rows =
      await client`select h."id", h."recipientUserId" as recipient, h."packageVersionId" as package, h."manifestSha256" as manifest, b."bindingPayload" as payload, b."bindingSha256" as digest from "StudyJourneyProject" p join "User" owner on owner."id" = p."ownerUserId" join "SchoolApplication" a on a."projectId" = p."id" and a."id" = ${schoolId} and a."ownerUserId" = p."ownerUserId" join "SchoolApplication" other on other."projectId" = p."id" and other."id" = ${otherSchoolId} and other."ownerUserId" = p."ownerUserId" join "SubmissionHandoff" h on h."projectId" = p."id" and h."id" = ${handoffId} and h."targetId" = a."id" and h."targetKind" = 'managed_school_application' and h."status" = 'accepted' join "User" recipient on recipient."id" = h."recipientUserId" join "SchoolSubmissionAuthorizationBinding" b on b."projectId" = p."id" and b."authorizationId" = h."authorizationId" where p."id" = ${projectId} and p."status" = 'active' and p."displayName" like 'P15 M4 Synthetic %' and owner."email" like '%@example.test' and recipient."email" like '%@example.test' and a."status" <> 'archived' and other."status" <> 'archived'`;
    assert.equal(
      rows.length,
      1,
      "one accepted, synthetic exact-target handoff is required"
    );
    const row = rows[0];
    assert.ok(row);
    assert.equal(
      createHash("sha256").update(String(row.payload)).digest("hex"),
      row.digest
    );
    const binding = schoolChannelBindingSchema.parse(
      JSON.parse(String(row.payload))
    );
    assert.match(binding.policyVersion, /^synthetic[-_.:]/u);
    assert.deepEqual(
      [
        binding.projectId,
        binding.targetId,
        binding.packageVersionId,
        binding.manifestSha256,
        binding.recipientUserId,
      ],
      [projectId, schoolId, row.package, row.manifest, row.recipient]
    );

    // Exercise the real transaction validator under an explicitly synthetic
    // authority; it never grants a production decision and always rolls back.
    const rollbackValidation = new Error("ROLLBACK_SYNTHETIC_VALIDATION");
    try {
      await database.transaction(async (tx) => {
        await tx.execute(
          sql`select "id" from "StudyJourneyProject" where "id" = ${projectId} for update`
        );
        const authority = { revalidate: async () => true };
        await assertSchoolChannelBindingCurrent({
          tx,
          rawBinding: binding,
          actorUserId: binding.recipientUserId,
          action: "record_external_evidence",
          authority,
        });
        await assert.rejects(
          () =>
            assertSchoolChannelBindingCurrent({
              tx,
              rawBinding: {
                ...binding,
                routeRevision: binding.routeRevision + 1,
              },
              actorUserId: binding.recipientUserId,
              action: "record_external_evidence",
              authority,
            }),
          { code: "source_unavailable" }
        );
        await assert.rejects(
          () =>
            assertSchoolChannelBindingCurrent({
              tx,
              rawBinding: binding,
              actorUserId: binding.recipientUserId,
              action: "record_external_evidence",
              authority: { revalidate: async () => false },
            }),
          { code: "source_unavailable" }
        );
        throw rollbackValidation;
      });
    } catch (error) {
      if (error !== rollbackValidation) {
        throw error;
      }
    }

    async function attempt(input: {
      targetId: string;
      stage: "school_acknowledgement" | "first_tier_acknowledgement";
      recipientKind: "institution" | "first_tier";
      recipientId: string;
      shouldPass: boolean;
    }) {
      const rollback = new Error("ROLLBACK_SYNTHETIC_ACCEPTANCE");
      try {
        await client.begin(async (tx) => {
          await tx`insert into "SubmissionExternalRecord" ("id","projectId","targetKind","targetId","handoffId","packageVersionId","kind","channel","outcomeCode","reference","provenance","verification","verifierCode","occurredAt","reportedByUserId","operationId","requestSha256","schoolStage","schoolRecipientKind","schoolRecipientId","schoolBindingSha256","schoolOutcomeId") values (${randomUUID()},${projectId},'managed_school_application',${input.targetId},${handoffId},${row.package},'external_outcome',null,'receipt_received',null,'staff_attested','unverified',null,'2026-11-28T00:00:00.000Z',${row.recipient},${`m4-channel-probe-${randomUUID()}`},${"a".repeat(64)},${input.stage},${input.recipientKind},${input.recipientId},${row.digest},null)`;
          if (!input.shouldPass) {
            throw new Error("INVALID_RECORD_ACCEPTED");
          }
          throw rollback;
        });
      } catch (error) {
        if (input.shouldPass && error === rollback) {
          return;
        }
        const code = (error as { code?: string }).code;
        if (!input.shouldPass && (code === "23503" || code === "23514")) {
          return;
        }
        throw new Error(
          "School channel acceptance did not match expected result"
        );
      }
      throw new Error("Acceptance transaction unexpectedly committed");
    }
    await attempt({
      targetId: schoolId,
      stage: "school_acknowledgement",
      recipientKind: "institution",
      recipientId: binding.institutionId,
      shouldPass: true,
    });
    await attempt({
      targetId: schoolId,
      stage: "school_acknowledgement",
      recipientKind: "first_tier",
      recipientId: binding.recipientOrganizationId,
      shouldPass: false,
    });
    await attempt({
      targetId: otherSchoolId,
      stage: "school_acknowledgement",
      recipientKind: "institution",
      recipientId: binding.institutionId,
      shouldPass: false,
    });
    if (binding.routeMode === "managed_first_tier") {
      await attempt({
        targetId: schoolId,
        stage: "first_tier_acknowledgement",
        recipientKind: "first_tier",
        recipientId: binding.recipientOrganizationId,
        shouldPass: true,
      });
      await attempt({
        targetId: schoolId,
        stage: "first_tier_acknowledgement",
        recipientKind: "institution",
        recipientId: binding.institutionId,
        shouldPass: false,
      });
    }
    process.stdout.write(
      "PASS: synthetic M8 school stage identity checks; every insert was rolled back\n"
    );
  } finally {
    await closeLazyDatabase();
  }
}
main().catch(() => {
  process.stderr.write(
    "M4 synthetic school-channel guard or acceptance check failed; no connection or fixture values logged.\n"
  );
  process.exitCode = 1;
});
