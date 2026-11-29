// biome-ignore-all lint/suspicious/noMisplacedAssertion: the owner-authorized lab migration operator is assertion guarded.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import {
  assertM4T3LabClientCoordinates,
  assertM4T3LabEnvironment,
  type M4T3LabStage,
  PHASE15_M4_T3_LAB,
} from "./phase15-m4-t3-lab-guard";

type Journal = {
  readonly [key: string]: unknown;
  entries: { idx: number; tag: string; when: number }[];
};
const BASE_COMMIT = "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60";
const BASELINE_FOLDER = "/tmp/phase15-m4-lab-migrations-0054";
const MIGRATION_0055_SHA256 =
  "aa01eb369ebff837905168fc2d8942cd941b90081497e206cbb7d49e26938184";

function sha256(value: Uint8Array | string) {
  return createHash("sha256").update(value).digest("hex");
}

async function journalAt(folder: string): Promise<Journal> {
  return JSON.parse(
    await readFile(resolve(folder, "meta/_journal.json"), "utf8")
  ) as Journal;
}

async function assertLedger(
  client: ReturnType<typeof postgres>,
  folder: string,
  expectedCount: number
) {
  const journal = await journalAt(folder);
  assert.equal(journal.entries.length, expectedCount);
  await assertLedgerRows(client, journal.entries, folder);
  return journal;
}

async function assertLedgerRows(
  client: ReturnType<typeof postgres>,
  entries: Journal["entries"],
  folder: string
) {
  const rows = await client`
    select hash, created_at from drizzle.__drizzle_migrations order by created_at
  `;
  assert.equal(rows.length, entries.length, "migration ledger row count");
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const row = rows[index];
    assert.ok(entry && row);
    assert.equal(
      Number(row.created_at),
      entry.when,
      `ledger timestamp ${entry.tag}`
    );
    assert.equal(
      row.hash,
      sha256(await readFile(resolve(folder, `${entry.tag}.sql`))),
      `ledger SQL hash ${entry.tag}`
    );
  }
}

async function migrationPrefixFolder(sourceFolder: string, entryCount: number) {
  const sourceJournal = await journalAt(sourceFolder);
  assert.ok(entryCount > 0 && entryCount <= sourceJournal.entries.length);
  const entries = sourceJournal.entries.slice(0, entryCount);
  const stagedFolder = await mkdtemp(
    resolve(tmpdir(), "phase15-m4-t3-migrations-")
  );
  await mkdir(resolve(stagedFolder, "meta"), { recursive: true });
  await writeFile(
    resolve(stagedFolder, "meta/_journal.json"),
    JSON.stringify({ ...sourceJournal, entries })
  );
  for (const entry of entries) {
    await copyFile(
      resolve(sourceFolder, `${entry.tag}.sql`),
      resolve(stagedFolder, `${entry.tag}.sql`)
    );
  }
  return stagedFolder;
}

async function assertIdentity(
  client: ReturnType<typeof postgres>,
  expectedSystemIdentifier: string,
  role: string
) {
  const [identity] = await client`
    select current_database() as database, current_user as role,
           current_schema() as schema, current_setting('port')::int as port,
           current_setting('server_version_num')::int as server_version_num,
           inet_client_addr()::text as client_address,
           (select system_identifier::text from pg_control_system()) as system_identifier,
           r.rolsuper as superuser, r.rolcreatedb as create_database,
           r.rolcreaterole as create_role, r.rolreplication as replication,
           r.rolcanlogin as can_login
      from pg_roles r where r.rolname = current_user
  `;
  assert.deepEqual(
    [
      identity?.database,
      identity?.role,
      identity?.schema,
      identity?.port,
      identity?.server_version_num,
      identity?.client_address,
      identity?.system_identifier,
      identity?.superuser,
      identity?.create_database,
      identity?.create_role,
      identity?.replication,
      identity?.can_login,
    ],
    [
      PHASE15_M4_T3_LAB.database,
      role,
      "public",
      Number(PHASE15_M4_T3_LAB.port),
      170_012,
      null,
      expectedSystemIdentifier,
      false,
      false,
      false,
      false,
      true,
    ]
  );
}

function sanitizedFailure(error: unknown, stage: string) {
  const value = error as {
    code?: unknown;
    constraint_name?: unknown;
    constraint?: unknown;
  };
  const code =
    typeof value?.code === "string" && /^[0-9A-Z]{5}$/u.test(value.code)
      ? value.code
      : "migration_operator_error";
  const constraint = [value?.constraint_name, value?.constraint].find(
    (entry) => typeof entry === "string" && /^[A-Za-z0-9_]{1,63}$/u.test(entry)
  );
  process.stderr.write(
    `${JSON.stringify({ result: "FAIL", stage, sqlstate: code, ...(constraint ? { constraint } : {}) })}\n`
  );
}

async function main() {
  const stage = process.env.PHASE15_M4_T3_LAB_MIGRATION_STAGE as M4T3LabStage;
  assert.ok(
    stage === "baseline" ||
      stage === "migration_0055" ||
      stage === "migration_0056"
  );
  const { expectedSystemIdentifier, role } = assertM4T3LabEnvironment(
    process.env,
    stage
  );
  const actualHead = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  assert.equal(actualHead, BASE_COMMIT, "committed migration base changed");

  const sourceFolder = resolve("lib/db/migrations");
  const sourceJournal = await journalAt(sourceFolder);
  assert.equal(
    sourceJournal.entries.length,
    57,
    "unexpected migration journal size"
  );
  assert.equal(
    sourceJournal.entries.at(54)?.tag,
    "0054_phase14_project_display_name"
  );
  assert.equal(
    sourceJournal.entries.at(55)?.tag,
    "0055_phase15_m4_exact_engagement"
  );
  assert.equal(
    sourceJournal.entries.at(56)?.tag,
    "0056_phase15_m4_engagement_scope_array_cast"
  );
  assert.equal(
    sha256(
      await readFile(
        resolve(sourceFolder, "0055_phase15_m4_exact_engagement.sql")
      )
    ),
    MIGRATION_0055_SHA256,
    "0055 migration source must remain byte-for-byte unchanged"
  );
  const folder =
    stage === "baseline"
      ? BASELINE_FOLDER
      : stage === "migration_0055"
        ? await migrationPrefixFolder(sourceFolder, 56)
        : sourceFolder;
  const journal = await journalAt(folder);
  const expectedAppliedCount =
    stage === "baseline" ? 55 : stage === "migration_0055" ? 56 : 57;
  assert.equal(journal.entries.length, expectedAppliedCount);
  assert.equal(
    journal.entries.at(-1)?.tag,
    stage === "baseline"
      ? "0054_phase14_project_display_name"
      : stage === "migration_0055"
        ? "0055_phase15_m4_exact_engagement"
        : "0056_phase15_m4_engagement_scope_array_cast"
  );

  const connectionString = process.env.POSTGRES_URL;
  assert.ok(connectionString);
  const client = postgres(connectionString, {
    max: 1,
    connect_timeout: 5,
    connection: { TimeZone: "UTC" },
  });
  assertM4T3LabClientCoordinates(client, role);
  let phase = "pre_migration_identity";
  try {
    await assertIdentity(client, expectedSystemIdentifier, role);
    if (stage === "baseline") {
      phase = "assert_empty_lab_database";
      const [drizzleSchema] = await client`
        select to_regnamespace('drizzle')::text as name
      `;
      const publicTables = await client`
        select tablename from pg_tables where schemaname='public'
      `;
      assert.equal(drizzleSchema?.name ?? null, null);
      assert.equal(publicTables.length, 0);
    } else if (stage === "migration_0055") {
      phase = "verify_committed_0054_baseline";
      const baseline = await journalAt(BASELINE_FOLDER);
      assert.equal(baseline.entries.length, 55);
      assert.deepEqual(sourceJournal.entries.slice(0, 55), baseline.entries);
      await assertLedgerRows(client, baseline.entries, BASELINE_FOLDER);
      assert.equal(sourceJournal.entries.at(55)?.idx, 55);
      const committedHead = baseline.entries.at(-1);
      assert.equal(committedHead?.idx, 54);
    } else {
      phase = "verify_installed_0055_before_0056";
      assert.equal(
        sourceJournal.entries.at(55)?.tag,
        "0055_phase15_m4_exact_engagement"
      );
      assert.equal(sourceJournal.entries.at(56)?.idx, 56);
      await assertLedgerRows(
        client,
        sourceJournal.entries.slice(0, 56),
        sourceFolder
      );
    }

    phase =
      stage === "baseline"
        ? "apply_committed_migrations_0000_0054"
        : stage === "migration_0055"
          ? "apply_migration_0055"
          : "apply_migration_0056";
    await migrate(drizzle(client), { migrationsFolder: folder });
    phase = "verify_migration_ledger";
    const ledger = await assertLedger(client, folder, expectedAppliedCount);
    const installedObjects = await client`
      select count(*)::int as count from pg_tables where schemaname='public'
    `;
    process.stdout.write(
      `${JSON.stringify({
        result: "PASS",
        stage,
        database: PHASE15_M4_T3_LAB.database,
        role,
        port: Number(PHASE15_M4_T3_LAB.port),
        systemIdentifier: expectedSystemIdentifier,
        migrationRows: ledger.entries.length,
        migrationHead: ledger.entries.at(-1)?.tag,
        publicTableCount: installedObjects[0]?.count,
        migrationSqlSha256:
          stage === "migration_0055" || stage === "migration_0056"
            ? sha256(
                await readFile(
                  resolve(
                    folder,
                    stage === "migration_0055"
                      ? "0055_phase15_m4_exact_engagement.sql"
                      : "0056_phase15_m4_engagement_scope_array_cast.sql"
                  )
                )
              )
            : undefined,
      })}\n`
    );
  } catch (error) {
    sanitizedFailure(error, phase);
    process.exitCode = 1;
  } finally {
    await client.end({ timeout: 2 });
  }
}

main().catch((error: unknown) => {
  sanitizedFailure(error, "environment_or_module_setup");
  process.exitCode = 1;
});
