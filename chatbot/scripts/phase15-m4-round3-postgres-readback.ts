// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard a separately authorized readback process.
/**
 * Read-only child process used by the guarded M4 Round 3 PostgreSQL runner.
 * It independently verifies the approved target and migration ledger before it
 * rebuilds the authorized M1/M2 Project context from persisted business state.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type postgres from "postgres";
import { assertPhase15M4Round3Environment } from "./phase15-m4-round3-postgres-guard";

let stage = "environment_guard";

function safeCode(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : "unexpected_error";
  return /^[a-z0-9_:-]{1,96}$/iu.test(code) ? code : "unexpected_error";
}

async function main(): Promise<void> {
  const { expectedSystemIdentifier, ownerUserId } =
    assertPhase15M4Round3Environment(process.env);
  const projectId = process.env.PHASE15_M4_READBACK_PROJECT_ID ?? "";
  const schoolAId = process.env.PHASE15_M4_READBACK_SCHOOL_A_ID ?? "";
  const student500Id = process.env.PHASE15_M4_READBACK_STUDENT500_ID ?? "";
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  assert.ok(uuid.test(projectId), "readback_project_required");
  assert.ok(uuid.test(schoolAId), "readback_school_required");
  assert.ok(uuid.test(student500Id), "readback_student500_required");

  const { getLazyDatabase, closeLazyDatabase } = await import(
    "../lib/db/runtime-client"
  );
  const database = getLazyDatabase() as unknown as {
    _: { session: { client: ReturnType<typeof postgres> } };
  };
  const client = database._.session.client;
  assert.equal(
    client.options.path,
    "/home/rico/.local/state/immigration-ai/phase15-m1-socket/.s.PGSQL.55432"
  );
  assert.equal(client.options.database, "immigration_ai_phase15_m1_test");
  assert.equal(client.options.user, "phase15_m1_runner");

  try {
    stage = "separate_process_identity_and_ledger";
    const [identity] = await client`
      select current_database() as database,
             current_user as role,
             current_schema() as schema,
             current_setting('port')::int as port,
             current_setting('server_version_num')::int as version,
             inet_client_addr()::text as client_address,
             (select system_identifier::text from pg_control_system()) as system_identifier,
             r.rolsuper as superuser,
             r.rolcreaterole as create_role,
             r.rolcreatedb as create_database,
             r.rolreplication as replication
        from pg_roles r where r.rolname = current_user
    `;
    assert.ok(identity);
    assert.deepEqual(
      [
        identity.database,
        identity.role,
        identity.schema,
        identity.port,
        identity.version,
        identity.client_address,
        identity.system_identifier,
        identity.superuser,
        identity.create_role,
        identity.create_database,
        identity.replication,
      ],
      [
        "immigration_ai_phase15_m1_test",
        "phase15_m1_runner",
        "public",
        55_432,
        170_012,
        null,
        expectedSystemIdentifier,
        false,
        false,
        false,
        false,
      ]
    );

    const journal = JSON.parse(
      await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
    ) as { entries: { idx: number; tag: string; when: number }[] };
    assert.equal(journal.entries.length, 56);
    assert.equal(
      journal.entries.at(-1)?.tag,
      "0055_phase15_m4_exact_engagement"
    );
    const ledger = await client`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at
    `;
    assert.equal(ledger.length, journal.entries.length);
    for (let index = 0; index < journal.entries.length; index += 1) {
      const entry = journal.entries[index];
      const row = ledger[index];
      assert.ok(entry && row);
      const expectedHash = createHash("sha256")
        .update(await readFile(resolve(`lib/db/migrations/${entry.tag}.sql`)))
        .digest("hex");
      assert.equal(Number(row.created_at), entry.when);
      assert.equal(row.hash, expectedHash);
    }

    stage = "separate_process_state_readback";
    const [{ loadProjectStateForActor }, { buildProjectAssistantContext }] =
      await Promise.all([
        import("../lib/workspace/project-state-server"),
        import("../lib/projects/project-assistant-context"),
      ]);
    const loaded = await loadProjectStateForActor({
      actorUserId: ownerUserId,
      actorType: "regular",
      projectId,
    });
    assert.equal(loaded.kind, "ok");
    if (loaded.kind !== "ok") {
      throw new Error("project_state_unavailable");
    }
    const packet = buildProjectAssistantContext(
      loaded.state,
      "project_state_unavailable",
      "What is the service status?"
    );
    assert.equal(packet.availability, "available");
    const school = packet.indexes.schoolApplications?.find(
      (entry) => entry.applicationId === schoolAId
    );
    const student = packet.indexes.student500Applications?.find(
      (entry) => entry.applicationId === student500Id
    );
    assert.equal(school?.commercial.sourceState, "available");
    assert.equal(student?.commercial.sourceState, "available");
    if (school?.commercial.sourceState === "available") {
      assert.equal(school.commercial.intent.value, "self_service");
    }
    if (student?.commercial.sourceState === "available") {
      assert.equal(student.commercial.intent.value, "managed_requested");
    }

    process.stdout.write(
      `${JSON.stringify({
        result: "PASS",
        checks: [
          "exact database identity and migration ledger",
          "fresh-process authorized M1/M2 context readback",
          "School A self-service intent and Student 500 managed intent remain target-scoped",
        ],
      })}\n`
    );
  } finally {
    await closeLazyDatabase();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ result: "FAIL", stage, code: safeCode(error) })}\n`
  );
  process.exitCode = 1;
});
