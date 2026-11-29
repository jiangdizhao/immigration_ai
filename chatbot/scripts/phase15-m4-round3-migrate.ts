// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard the separately approved standalone migration operator.
/**
 * Separately approved Migration 0055 operator. Never invoke during implementation
 * review. The explicit owner token, exact socket identity, cluster identifier,
 * role privileges and exact pre-migration ledger are all mandatory.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type postgres from "postgres";
import { assertPhase15M4Round3MigrationEnvironment } from "./phase15-m4-round3-postgres-guard";

let stage = "environment_guard";
function safeCode(error: unknown) {
  const value =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : "unexpected_error";
  return /^[a-z0-9_:-]{1,96}$/iu.test(value) ? value : "unexpected_error";
}

async function main() {
  const { expectedSystemIdentifier } =
    assertPhase15M4Round3MigrationEnvironment(process.env);
  const { getLazyDatabase, closeLazyDatabase } = await import(
    "../lib/db/runtime-client"
  );
  const lazy = getLazyDatabase() as unknown as {
    _: { session: { client: ReturnType<typeof postgres> } };
  };
  const client = lazy._.session.client;
  assert.equal(
    client.options.path,
    "/home/rico/.local/state/immigration-ai/phase15-m1-socket/.s.PGSQL.55432"
  );
  assert.equal(client.options.database, "immigration_ai_phase15_m1_test");
  assert.equal(client.options.user, "phase15_m1_runner");
  try {
    stage = "pre_migration_identity_and_ledger";
    const [identity] = await client`
      select current_database() as database, current_user as role,
             current_schema() as schema, current_setting('port')::int as port,
             current_setting('server_version_num')::int as version,
             inet_client_addr()::text as client_address,
             (select system_identifier::text from pg_control_system()) as system_identifier,
             r.rolsuper as superuser, r.rolcreaterole as create_role,
             r.rolcreatedb as create_database, r.rolreplication as replication,
             r.rolcanlogin as can_login,
             has_database_privilege(current_user, current_database(), 'CONNECT') as may_connect,
             has_schema_privilege(current_user, 'public', 'USAGE') as public_usage,
             has_schema_privilege(current_user, 'public', 'CREATE') as public_create
        from pg_roles r where r.rolname = current_user
    `;
    assert.deepEqual(
      [
        identity?.database,
        identity?.role,
        identity?.schema,
        identity?.port,
        identity?.version,
        identity?.client_address,
        identity?.system_identifier,
        identity?.superuser,
        identity?.create_role,
        identity?.create_database,
        identity?.replication,
        identity?.can_login,
        identity?.may_connect,
        identity?.public_usage,
        identity?.public_create,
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
        true,
        true,
        true,
        true,
      ]
    );
    const schemas = await client`
      select schema_name from information_schema.schemata
       where schema_name <> 'information_schema' and schema_name not like 'pg\_%'
       order by schema_name
    `;
    assert.deepEqual(
      schemas.map((row) => String(row.schema_name)),
      ["drizzle", "public"]
    );

    const journal = JSON.parse(
      await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
    ) as { entries: { idx: number; tag: string; when: number }[] };
    assert.equal(journal.entries.length, 56);
    assert.equal(
      journal.entries.at(-1)?.tag,
      "0055_phase15_m4_exact_engagement"
    );
    const previous = journal.entries.at(-2);
    assert.equal(previous?.idx, 54);
    assert.equal(previous?.tag, "0054_phase14_project_display_name");
    const previousHash = createHash("sha256")
      .update(await readFile(resolve(`lib/db/migrations/${previous.tag}.sql`)))
      .digest("hex");
    const ledger = await client`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at
    `;
    assert.equal(
      ledger.length,
      55,
      "expected exact pre-M4 ledger; no auto-repair"
    );
    for (let index = 0; index < journal.entries.length - 1; index += 1) {
      const entry = journal.entries[index];
      const row = ledger[index];
      assert.ok(entry && row);
      const expectedHash = createHash("sha256")
        .update(await readFile(resolve(`lib/db/migrations/${entry.tag}.sql`)))
        .digest("hex");
      assert.equal(
        Number(row.created_at),
        entry.when,
        `ledger timestamp at ${entry.tag}`
      );
      assert.equal(row.hash, expectedHash, `ledger hash at ${entry.tag}`);
    }
    assert.equal(String(ledger.at(-1)?.created_at), String(previous.when));
    assert.equal(ledger.at(-1)?.hash, previousHash);

    const migrationSql = await readFile(
      resolve("lib/db/migrations/0055_phase15_m4_exact_engagement.sql"),
      "utf8"
    );
    const createdTables = new Set(
      [...migrationSql.matchAll(/CREATE TABLE IF NOT EXISTS "([^"]+)"/gu)].map(
        (match) => match[1] ?? ""
      )
    );
    const alteredExistingTables = [
      ...new Set(
        [...migrationSql.matchAll(/ALTER TABLE "([^"]+)"/gu)]
          .map((match) => match[1] ?? "")
          .filter((table) => table && !createdTables.has(table))
      ),
    ];
    const tableOwners = await client`
      select c.relname, pg_get_userbyid(c.relowner) as owner
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = any(${alteredExistingTables}::text[])
    `;
    assert.equal(tableOwners.length, alteredExistingTables.length);
    assert.ok(tableOwners.every((row) => row.owner === "phase15_m1_runner"));

    stage = "apply_migration_0055";
    await migrate(drizzle(client), { migrationsFolder: "./lib/db/migrations" });

    stage = "post_migration_identity_and_ledger";
    const finalLedger = await client`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at
    `;
    const head = journal.entries.at(-1);
    assert.equal(finalLedger.length, 56);
    for (let index = 0; index < journal.entries.length; index += 1) {
      const entry = journal.entries[index];
      const row = finalLedger[index];
      assert.ok(entry && row);
      const expectedHash = createHash("sha256")
        .update(await readFile(resolve(`lib/db/migrations/${entry.tag}.sql`)))
        .digest("hex");
      assert.equal(
        Number(row.created_at),
        entry.when,
        `ledger timestamp at ${entry.tag}`
      );
      assert.equal(row.hash, expectedHash, `ledger hash at ${entry.tag}`);
    }
    assert.equal(String(finalLedger.at(-1)?.created_at), String(head?.when));
    assert.equal(
      finalLedger.at(-1)?.hash,
      createHash("sha256")
        .update(await readFile(resolve(`lib/db/migrations/${head?.tag}.sql`)))
        .digest("hex")
    );
    process.stdout.write(
      `${JSON.stringify({
        result: "PASS",
        identityVerified: true,
        database: "immigration_ai_phase15_m1_test",
        role: "phase15_m1_runner",
        port: 55_432,
        migration: "0055_phase15_m4_exact_engagement",
        ledgerRows: finalLedger.length,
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
