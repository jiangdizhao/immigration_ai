import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  readdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

type Client = ReturnType<typeof postgres>;
type JournalEntry = {
  idx: number;
  tag: string;
  when: number;
  breakpoints: boolean;
};
type MigrationJournal = {
  version: string;
  dialect: string;
  entries: JournalEntry[];
};
export type SnapshotNamedObject = {
  table: string;
  name: string;
  kind: "i" | "f" | "u" | "p";
};

type MigrationSource = {
  entries: Array<JournalEntry & { sha256: string }>;
  journalSha256: string;
  sourcesSha256: string;
  expectedTableNames: string[];
  snapshotTableNames: string[];
  migrationOnlyTableNames: string[];
  expectedIndexNames: string[];
  expectedForeignKeyNames: string[];
  expectedConstraintNames: string[];
  expectedIndexObjects: SnapshotNamedObject[];
  expectedConstraintObjects: SnapshotNamedObject[];
  m4Tables: string[];
  m4Indexes: string[];
  m4Constraints: string[];
  m4Functions: string[];
  m4Triggers: string[];
};

export const STAGE_B3_TARGET = Object.freeze({
  baseCommit: "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60",
  branch: "phase15-guided-project-workflows",
  database: "immigration_ai_phase15_m4_acceptance_lab",
  systemIdentifier: "7713271070106139274",
  postgresVersionNum: 170_012,
  postgresMajor: 17,
  port: 55_458,
  socket: "/tmp/phase15-m4-acceptance-socket",
  pgdata:
    "/home/rico/immigration_ai/.local-acceptance/phase15-m4/acceptance-lab/pgdata",
  repositoryRoot: "/home/rico/immigration_ai",
  chatbotRoot: "/home/rico/immigration_ai/chatbot",
  bootstrapRole: "rico",
  migratorRole: "phase15_m4_acceptance_migrator",
  runnerRole: "phase15_m4_acceptance_runner",
  credentialFile:
    "/home/rico/immigration_ai/.local-acceptance/phase15-m4/acceptance-lab/acceptance.pgpass",
  evidenceDirectory:
    "/home/rico/immigration_ai/.local-acceptance/phase15-m4/acceptance-lab",
  migrationDirectory: "/home/rico/immigration_ai/chatbot/lib/db/migrations",
  pgControlData: "/usr/lib/postgresql/17/bin/pg_controldata",
  expectedApproval:
    "phase15-m4-stage-b3-authorized:immigration_ai_phase15_m4_acceptance_lab:7713271070106139274",
  expected0055Sha256:
    "aa01eb369ebff837905168fc2d8942cd941b90081497e206cbb7d49e26938184",
  expected0055When: 1_795_804_044_879,
  // This digest pins the currently reviewed 0056 bytes. The missing original
  // Stage B addendum contained the earlier freeze evidence, so the host report
  // calls out that no independent historical 0056 digest was available here.
  expected0056Sha256:
    "267c62b7452f7b61463dc0beeaba69dd36ed4fe224600a554f2d8368795ccacd",
  expected0056When: 1_795_844_372_545,
  t3Forbidden: {
    database: "immigration_ai_phase15_m4_lab",
    systemIdentifier: "7713053283141533707",
    port: 55_457,
    socket: "/tmp/phase15-m4-lab-socket",
  },
  oneTimeLockFile:
    "/home/rico/immigration_ai/.local-acceptance/phase15-m4/acceptance-lab/STAGE_B3_MIGRATION_STARTED.json",
});

type PinnedClusterManifest = {
  stage?: string;
  clusterSystemIdentifier?: string;
  serverVersion?: string;
  database?: { name?: string };
  roles?: { migrator?: string; runner?: string };
  port?: number;
  socketDirectory?: string;
  dataDirectory?: string;
  listenAddresses?: string;
  checksumsEnabled?: boolean;
  forbiddenT3SystemIdentifier?: string;
  sourceBase?: string;
};

const B3_SCHEMA = 27_115;
const B3_ADVISORY_KEY = 3303;
const SQLSTATE = /^[0-9A-Z]{5}$/u;
const _SAFE_CODE = /^[a-z0-9_:-]{1,96}$/iu;

class GuardFailure extends Error {
  readonly safeCode: string;
  readonly safeStage?: string;

  constructor(safeCode: string, safeStage?: string) {
    super(safeCode);
    this.safeCode = safeCode;
    this.safeStage = safeStage;
  }
}

function fail(code: string): never {
  throw new GuardFailure(code);
}

function currentUid(): number {
  const getuid = process.getuid;
  if (typeof getuid !== "function") {
    fail("host_user_identity_unavailable");
  }
  return getuid.call(process);
}

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function requireEqual<T>(actual: T, expected: T, code: string): void {
  if (actual !== expected) {
    fail(code);
  }
}

function requireDifferent<T>(actual: T, forbidden: T, code: string): void {
  if (actual === forbidden) {
    fail(code);
  }
}

function requireSetEqual(actual: string[], expected: string[], code: string) {
  const left = [...new Set(actual)].sort();
  const right = [...new Set(expected)].sort();
  if (
    left.length !== right.length ||
    left.some((value, index) => value !== right[index])
  ) {
    fail(code);
  }
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort();
}

// PostgreSQL stores at most max_identifier_length UTF-8 bytes for a quoted
// identifier, never splitting a multi-byte code point.
export function canonicalPgIdentifier(name: string, maxBytes: number): string {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 1024) {
    fail("postgres_identifier_length_invalid");
  }
  let result = "";
  let bytes = 0;
  for (const char of name) {
    const nextBytes = Buffer.byteLength(char, "utf8");
    if (bytes + nextBytes > maxBytes) {
      break;
    }
    result += char;
    bytes += nextBytes;
  }
  return result;
}

// A name must exist on its OWN relation and in its OWN catalog object class.
// Fail closed if two source declarations would collide after PG truncation.
export function assertCanonicalCatalogObjects(
  expected: SnapshotNamedObject[],
  actual: SnapshotNamedObject[],
  maxBytes: number,
  missingCode: string
): void {
  const actualKeys = new Set<string>();
  for (const object of actual) {
    if (Buffer.byteLength(object.name, "utf8") > maxBytes) {
      fail("catalog_identifier_exceeds_server_limit");
    }
    actualKeys.add(JSON.stringify([object.table, object.kind, object.name]));
  }
  const expectedKeys = new Set<string>();
  for (const object of expected) {
    const canonical = canonicalPgIdentifier(object.name, maxBytes);
    const key = JSON.stringify([object.table, object.kind, canonical]);
    if (expectedKeys.has(key)) {
      fail("snapshot_identifier_truncation_collision");
    }
    expectedKeys.add(key);
    if (!actualKeys.has(key)) {
      fail(missingCode);
    }
  }
}

function tagsFromSnapshot(snapshot: Record<string, unknown>): {
  tables: string[];
  indexes: string[];
  foreignKeys: string[];
  constraints: string[];
  indexObjects: SnapshotNamedObject[];
  constraintObjects: SnapshotNamedObject[];
} {
  const tablesValue = snapshot.tables;
  if (!tablesValue || typeof tablesValue !== "object") {
    fail("snapshot_tables_missing");
  }
  const tables = Object.entries(tablesValue as Record<string, unknown>);
  const tableNames: string[] = [];
  const indexNames: string[] = [];
  const foreignKeyNames: string[] = [];
  const constraintNames: string[] = [];
  const indexObjects: SnapshotNamedObject[] = [];
  const constraintObjects: SnapshotNamedObject[] = [];
  for (const [tableKey, rawTable] of tables) {
    if (!rawTable || typeof rawTable !== "object") {
      fail("snapshot_table_invalid");
    }
    const table = rawTable as Record<string, unknown>;
    if (
      !tableKey.startsWith("public.") ||
      typeof table.name !== "string" ||
      (table.schema !== "" && table.schema !== "public")
    ) {
      fail("snapshot_table_identity_invalid");
    }
    tableNames.push(table.name);
    for (const key of [
      "indexes",
      "foreignKeys",
      "uniqueConstraints",
      "compositePrimaryKeys",
    ]) {
      const raw = table[key];
      if (raw === undefined || raw === null) {
        continue;
      }
      if (typeof raw !== "object") {
        fail("snapshot_table_objects_invalid");
      }
      const map = raw as Record<string, unknown>;
      for (const [mapName, value] of Object.entries(map)) {
        const candidate =
          value && typeof value === "object" && "name" in value
            ? (value as { name?: unknown }).name
            : undefined;
        const name = typeof candidate === "string" ? candidate : mapName;
        if (key === "indexes") {
          indexNames.push(name);
          indexObjects.push({ table: table.name, name, kind: "i" });
        } else {
          const kind =
            key === "foreignKeys"
              ? "f"
              : key === "uniqueConstraints"
                ? "u"
                : "p";
          constraintNames.push(name);
          constraintObjects.push({ table: table.name, name, kind });
          if (key === "foreignKeys") {
            foreignKeyNames.push(name);
          }
        }
      }
    }
  }
  return {
    tables: uniqueSorted(tableNames),
    indexes: uniqueSorted(indexNames),
    foreignKeys: uniqueSorted(foreignKeyNames),
    constraints: uniqueSorted(constraintNames),
    indexObjects,
    constraintObjects,
  };
}

function captureNames(source: string, pattern: RegExp): string[] {
  return uniqueSorted(
    [...source.matchAll(pattern)].map((match) => match[1] ?? "").filter(Boolean)
  );
}

export function deriveExpectedTableInventory(
  snapshotTableNames: readonly string[],
  migrationSqlSources: readonly string[]
): {
  expectedTableNames: string[];
  snapshotTableNames: string[];
  migrationOnlyTableNames: string[];
} {
  const declaredTableNames: string[] = [];
  for (const sql of migrationSqlSources) {
    const tableStatements = [
      ...sql.matchAll(
        /^\s*CREATE\s+(?:(?:TEMPORARY|TEMP|UNLOGGED)\s+)?TABLE\b/gimu
      ),
    ];
    const supportedDeclarations = [
      ...sql.matchAll(
        /^\s*CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+"([A-Za-z0-9_]+)"\s*\(/gimu
      ),
    ];
    if (tableStatements.length !== supportedDeclarations.length) {
      fail("migration_table_declaration_unrecognized");
    }
    declaredTableNames.push(
      ...supportedDeclarations.map((match) => match[1] as string)
    );
  }

  const expectedTableNames = uniqueSorted(declaredTableNames);
  if (expectedTableNames.length !== declaredTableNames.length) {
    fail("migration_table_declaration_duplicate");
  }
  const snapshotNames = uniqueSorted([...snapshotTableNames]);
  const expectedSet = new Set(expectedTableNames);
  if (snapshotNames.some((name) => !expectedSet.has(name))) {
    fail("snapshot_table_not_created_by_migration");
  }
  const snapshotSet = new Set(snapshotNames);

  return {
    expectedTableNames,
    snapshotTableNames: snapshotNames,
    migrationOnlyTableNames: expectedTableNames.filter(
      (name) => !snapshotSet.has(name)
    ),
  };
}

export function assertInstalledTableInventory(
  actualTableNames: string[],
  expectedTableNames: string[]
): void {
  requireSetEqual(
    actualTableNames,
    expectedTableNames,
    "installed_table_set_mismatch"
  );
}

export async function inspectMigrationSources(
  migrationDirectory = STAGE_B3_TARGET.migrationDirectory
): Promise<MigrationSource> {
  const journalPath = resolve(migrationDirectory, "meta/_journal.json");
  const journalBytes = await readFile(journalPath);
  const journal = JSON.parse(journalBytes.toString("utf8")) as MigrationJournal;
  requireEqual(journal.version, "7", "migration_journal_version_mismatch");
  requireEqual(
    journal.dialect,
    "postgresql",
    "migration_journal_dialect_mismatch"
  );
  if (!Array.isArray(journal.entries) || journal.entries.length !== 57) {
    fail("migration_journal_count_mismatch");
  }

  const sqlFiles = (await readdir(migrationDirectory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const expectedFileNames = journal.entries
    .map((entry) => `${entry.tag}.sql`)
    .sort();
  if (
    sqlFiles.length !== 57 ||
    expectedFileNames.length !== 57 ||
    new Set(expectedFileNames).size !== 57
  ) {
    fail("migration_sql_file_count_or_duplicate_mismatch");
  }
  requireSetEqual(
    sqlFiles,
    expectedFileNames,
    "migration_sql_file_set_mismatch"
  );

  const entries: MigrationSource["entries"] = [];
  const migrationSqlSources: string[] = [];
  let previousWhen = 0;
  for (let index = 0; index < journal.entries.length; index += 1) {
    const entry = journal.entries[index];
    if (!entry) {
      fail("migration_journal_entry_missing");
    }
    requireEqual(entry.idx, index, "migration_journal_order_mismatch");
    if (
      !entry.tag.startsWith(`${String(index).padStart(4, "0")}_`) ||
      !Number.isSafeInteger(entry.when) ||
      entry.when <= previousWhen ||
      typeof entry.breakpoints !== "boolean"
    ) {
      fail("migration_journal_entry_invalid");
    }
    previousWhen = entry.when;
    const sql = await readFile(resolve(migrationDirectory, `${entry.tag}.sql`));
    migrationSqlSources.push(sql.toString("utf8"));
    entries.push({ ...entry, sha256: sha256(sql) });
  }

  const entry0055 = entries[55];
  const entry0056 = entries[56];
  requireEqual(
    entry0055?.tag,
    "0055_phase15_m4_exact_engagement",
    "migration_0055_tag_mismatch"
  );
  requireEqual(
    entry0055?.when,
    STAGE_B3_TARGET.expected0055When,
    "migration_0055_timestamp_pin_mismatch"
  );
  requireEqual(
    entry0055?.sha256,
    STAGE_B3_TARGET.expected0055Sha256,
    "migration_0055_frozen_hash_mismatch"
  );
  requireEqual(
    entry0056?.tag,
    "0056_phase15_m4_engagement_scope_array_cast",
    "migration_0056_tag_mismatch"
  );
  requireEqual(
    entry0056?.when,
    STAGE_B3_TARGET.expected0056When,
    "migration_0056_timestamp_pin_mismatch"
  );
  requireEqual(
    entry0056?.sha256,
    STAGE_B3_TARGET.expected0056Sha256,
    "migration_0056_review_hash_mismatch"
  );

  const snapshotBytes = await readFile(
    resolve(migrationDirectory, "meta/0056_snapshot.json")
  );
  const snapshot = JSON.parse(snapshotBytes.toString("utf8")) as Record<
    string,
    unknown
  >;
  const snapshotObjects = tagsFromSnapshot(snapshot);
  const tableInventory = deriveExpectedTableInventory(
    snapshotObjects.tables,
    migrationSqlSources
  );
  const m4Sql = `${await readFile(resolve(migrationDirectory, `${entry0055.tag}.sql`), "utf8")}\n${await readFile(resolve(migrationDirectory, `${entry0056.tag}.sql`), "utf8")}`;
  const m4Tables = captureNames(
    m4Sql,
    /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+"([^"]+)"/giu
  );
  const m4Indexes = captureNames(
    m4Sql,
    /CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+"([^"]+)"/giu
  );
  const m4Constraints = captureNames(m4Sql, /\bCONSTRAINT\s+"([^"]+)"/giu);
  const m4Functions = captureNames(
    m4Sql,
    /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+"?([A-Za-z_][A-Za-z0-9_]*)"?\s*\(/giu
  );
  const m4Triggers = captureNames(
    m4Sql,
    /CREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+"([^"]+)"/giu
  );
  const canonicalSourceRecord = JSON.stringify({
    journalSha256: sha256(journalBytes),
    entries,
    snapshotSha256: sha256(snapshotBytes),
  });
  return {
    entries,
    journalSha256: sha256(journalBytes),
    sourcesSha256: sha256(canonicalSourceRecord),
    expectedTableNames: tableInventory.expectedTableNames,
    snapshotTableNames: tableInventory.snapshotTableNames,
    migrationOnlyTableNames: tableInventory.migrationOnlyTableNames,
    expectedIndexNames: snapshotObjects.indexes,
    expectedForeignKeyNames: snapshotObjects.foreignKeys,
    expectedConstraintNames: snapshotObjects.constraints,
    expectedIndexObjects: snapshotObjects.indexObjects,
    expectedConstraintObjects: snapshotObjects.constraintObjects,
    m4Tables,
    m4Indexes,
    m4Constraints,
    m4Functions,
    m4Triggers,
  };
}

export function verifyCommittedMigrationPrefix(
  currentEntries: MigrationSource["entries"]
): void {
  const committedJournalBytes = execFileSync("git", [
    "-C",
    STAGE_B3_TARGET.repositoryRoot,
    "show",
    "HEAD:chatbot/lib/db/migrations/meta/_journal.json",
  ]);
  const committedJournal = JSON.parse(
    committedJournalBytes.toString("utf8")
  ) as MigrationJournal;
  requireEqual(
    committedJournal.entries.length,
    55,
    "committed_migration_prefix_count_mismatch"
  );
  for (let index = 0; index < 55; index += 1) {
    const current = currentEntries[index];
    const committed = committedJournal.entries[index];
    if (!current || !committed) {
      fail("committed_migration_prefix_missing");
    }
    requireEqual(
      current.idx,
      committed.idx,
      `committed_migration_index_mismatch_${index}`
    );
    requireEqual(
      current.tag,
      committed.tag,
      `committed_migration_tag_mismatch_${index}`
    );
    requireEqual(
      current.when,
      committed.when,
      `committed_migration_timestamp_mismatch_${index}`
    );
    requireEqual(
      current.breakpoints,
      committed.breakpoints,
      `committed_migration_breakpoint_mismatch_${index}`
    );
    const committedSql = execFileSync("git", [
      "-C",
      STAGE_B3_TARGET.repositoryRoot,
      "show",
      `HEAD:chatbot/lib/db/migrations/${committed.tag}.sql`,
    ]);
    requireEqual(
      sha256(committedSql),
      current.sha256,
      `committed_migration_source_mismatch_${index}`
    );
  }
}

export function splitPgpassRecord(line: string): string[] | null {
  if (!line || line.startsWith("#")) {
    return null;
  }
  const fields: string[] = [];
  let current = "";
  let escaped = false;
  for (const char of line) {
    if (escaped) {
      current += char;
      escaped = false;
    } else if (char === "\\") {
      escaped = true;
    } else if (char === ":") {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (escaped) {
    current += "\\";
  }
  fields.push(current);
  return fields.length === 5 ? fields : null;
}

export function selectMigratorPassword(
  pgpassContents: string,
  host = STAGE_B3_TARGET.socket,
  port = String(STAGE_B3_TARGET.port),
  database = STAGE_B3_TARGET.database,
  username = STAGE_B3_TARGET.migratorRole
): string {
  const matches = pgpassContents
    .split(/\r?\n/u)
    .map(splitPgpassRecord)
    .filter(
      (record): record is string[] =>
        record !== null &&
        record[0] === host &&
        record[1] === port &&
        record[2] === database &&
        record[3] === username
    );
  if (matches.length !== 1 || !matches[0]?.[4]) {
    fail("task_credential_exact_entry_required");
  }
  return matches[0][4];
}

export function assertMigrationApproval(args: string[]): void {
  const expected = `--approve-stage-b3=${STAGE_B3_TARGET.expectedApproval}`;
  if (args.length !== 1 || args[0] !== expected) {
    fail("exact_stage_b3_migration_approval_required");
  }
}

export function assertPinnedClusterManifest(value: unknown): void {
  if (!value || typeof value !== "object") {
    fail("pinned_cluster_manifest_invalid");
  }
  const manifest = value as PinnedClusterManifest;
  requireEqual(
    manifest.stage,
    "B1_CLUSTER_PROVISIONED_IDENTITY_PINNED",
    "pinned_cluster_stage_mismatch"
  );
  requireEqual(
    manifest.clusterSystemIdentifier,
    STAGE_B3_TARGET.systemIdentifier,
    "pinned_cluster_system_identifier_mismatch"
  );
  requireEqual(
    manifest.serverVersion,
    "17.12",
    "pinned_cluster_version_mismatch"
  );
  requireEqual(
    manifest.database?.name,
    STAGE_B3_TARGET.database,
    "pinned_cluster_database_mismatch"
  );
  requireEqual(
    manifest.roles?.migrator,
    STAGE_B3_TARGET.migratorRole,
    "pinned_cluster_migrator_mismatch"
  );
  requireEqual(
    manifest.roles?.runner,
    STAGE_B3_TARGET.runnerRole,
    "pinned_cluster_runner_mismatch"
  );
  requireEqual(
    manifest.port,
    STAGE_B3_TARGET.port,
    "pinned_cluster_port_mismatch"
  );
  requireEqual(
    manifest.socketDirectory,
    STAGE_B3_TARGET.socket,
    "pinned_cluster_socket_mismatch"
  );
  requireEqual(
    manifest.dataDirectory,
    STAGE_B3_TARGET.pgdata,
    "pinned_cluster_pgdata_mismatch"
  );
  requireEqual(
    manifest.listenAddresses,
    "",
    "pinned_cluster_listener_mismatch"
  );
  requireEqual(
    manifest.checksumsEnabled,
    true,
    "pinned_cluster_checksum_setting_mismatch"
  );
  requireEqual(
    manifest.forbiddenT3SystemIdentifier,
    STAGE_B3_TARGET.t3Forbidden.systemIdentifier,
    "pinned_cluster_t3_exclusion_mismatch"
  );
  requireEqual(
    manifest.sourceBase,
    STAGE_B3_TARGET.baseCommit,
    "pinned_cluster_source_base_mismatch"
  );
}

function assertNoForeignDatabaseEnvironment(): void {
  const forbidden = [
    "POSTGRES_URL",
    "DATABASE_URL",
    "PGHOST",
    "PGPORT",
    "PGDATABASE",
    "PGUSER",
    "PGUSERNAME",
    "PGPASSWORD",
    "PGPASSFILE",
    "PGSERVICE",
    "PGSERVICEFILE",
    "PGTARGETSESSIONATTRS",
  ];
  if (forbidden.some((name) => process.env[name] !== undefined)) {
    fail("database_environment_override_present");
  }
}

function assertHostExecutionContext(): void {
  requireEqual(
    resolve(process.cwd()),
    STAGE_B3_TARGET.chatbotRoot,
    "run_from_chatbot_root"
  );
  requireEqual(
    userInfo().username,
    STAGE_B3_TARGET.bootstrapRole,
    "run_as_authorized_bootstrap_os_user"
  );
  if (currentUid() < 1) {
    fail("host_user_identity_unavailable");
  }
  assertNoForeignDatabaseEnvironment();
  const root = execFileSync(
    "git",
    ["-C", STAGE_B3_TARGET.repositoryRoot, "rev-parse", "--show-toplevel"],
    { encoding: "utf8" }
  ).trim();
  requireEqual(
    root,
    STAGE_B3_TARGET.repositoryRoot,
    "repository_root_mismatch"
  );
  const branch = execFileSync(
    "git",
    ["-C", STAGE_B3_TARGET.repositoryRoot, "branch", "--show-current"],
    { encoding: "utf8" }
  ).trim();
  requireEqual(branch, STAGE_B3_TARGET.branch, "branch_mismatch");
  const head = execFileSync(
    "git",
    ["-C", STAGE_B3_TARGET.repositoryRoot, "rev-parse", "HEAD"],
    { encoding: "utf8" }
  ).trim();
  requireEqual(head, STAGE_B3_TARGET.baseCommit, "committed_baseline_mismatch");
}

async function assertPrivateEvidenceDirectory(): Promise<void> {
  const directory = STAGE_B3_TARGET.evidenceDirectory;
  const stat = await lstat(directory);
  if (
    !stat.isDirectory() ||
    (stat.mode & 0o077) !== 0 ||
    stat.uid !== currentUid()
  ) {
    fail("private_evidence_directory_permissions_invalid");
  }
  requireEqual(
    await realpath(directory),
    directory,
    "private_evidence_directory_realpath_mismatch"
  );
}

async function assertPinnedClusterIdentity(): Promise<void> {
  await assertPrivateEvidenceDirectory();
  const pinPath = resolve(
    STAGE_B3_TARGET.evidenceDirectory,
    "cluster_identity_pinned.json"
  );
  const stat = await lstat(pinPath);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o777) !== 0o600 ||
    stat.uid !== currentUid()
  ) {
    fail("pinned_cluster_manifest_permissions_invalid");
  }
  const value = JSON.parse(await readFile(pinPath, "utf8")) as unknown;
  assertPinnedClusterManifest(value);
}

function parseControlSystemIdentifier(output: string): string {
  const line = output
    .split(/\r?\n/u)
    .find((entry) => entry.startsWith("Database system identifier:"));
  const identifier = line?.split(":", 2)[1]?.trim();
  if (!identifier || !/^\d{10,20}$/u.test(identifier)) {
    fail("on_disk_system_identifier_unavailable");
  }
  return identifier;
}

async function assertOnDiskIdentity(): Promise<void> {
  const actualPath = await realpath(STAGE_B3_TARGET.pgdata);
  requireEqual(actualPath, STAGE_B3_TARGET.pgdata, "pgdata_realpath_mismatch");
  const pgdataStat = await lstat(actualPath);
  if (
    !pgdataStat.isDirectory() ||
    (pgdataStat.mode & 0o077) !== 0 ||
    pgdataStat.uid !== currentUid()
  ) {
    fail("pgdata_permissions_or_owner_mismatch");
  }
  const pgVersion = (
    await readFile(resolve(actualPath, "PG_VERSION"), "utf8")
  ).trim();
  requireEqual(
    pgVersion,
    String(STAGE_B3_TARGET.postgresMajor),
    "pgdata_major_version_mismatch"
  );
  const control = execFileSync(STAGE_B3_TARGET.pgControlData, [actualPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024,
  });
  const actualIdentifier = parseControlSystemIdentifier(control);
  requireEqual(
    actualIdentifier,
    STAGE_B3_TARGET.systemIdentifier,
    "on_disk_system_identifier_mismatch"
  );
  requireDifferent(
    actualIdentifier,
    STAGE_B3_TARGET.t3Forbidden.systemIdentifier,
    "forbidden_t3_system_identifier"
  );
  await assertRunningPostmasterIdentity(actualPath);
}

export function parsePostmasterIdentity(pidFile: string): {
  pid: number;
  dataDirectory: string;
  port: number;
  socketDirectory: string;
} {
  const fields = pidFile.split(/\r?\n/u);
  const pid = Number(fields[0]);
  const dataDirectory = fields[1] ?? "";
  const port = Number(fields[3]);
  const socketDirectory = fields[4] ?? "";
  if (
    !Number.isSafeInteger(pid) ||
    pid < 1 ||
    !Number.isSafeInteger(port) ||
    !dataDirectory ||
    !socketDirectory
  ) {
    fail("postmaster_pid_invalid");
  }
  return { pid, dataDirectory, port, socketDirectory };
}

export function hasPostgresDataDirectoryArgument(
  args: string[],
  dataDirectory: string
): boolean {
  return (
    args.some(
      (arg, index) => arg === "-D" && args[index + 1] === dataDirectory
    ) || args.includes(`-D${dataDirectory}`)
  );
}

async function assertRunningPostmasterIdentity(
  actualPgdata: string
): Promise<void> {
  const pidFile = await readFile(
    resolve(actualPgdata, "postmaster.pid"),
    "utf8"
  );
  const identity = parsePostmasterIdentity(pidFile);
  requireEqual(
    identity.dataDirectory,
    actualPgdata,
    "postmaster_pgdata_mismatch"
  );
  requireEqual(identity.port, STAGE_B3_TARGET.port, "postmaster_port_mismatch");
  requireEqual(
    identity.socketDirectory,
    STAGE_B3_TARGET.socket,
    "postmaster_socket_mismatch"
  );
  try {
    process.kill(identity.pid, 0);
  } catch {
    fail("postmaster_process_not_running");
  }
  const commandLine = (
    await readFile(`/proc/${identity.pid}/cmdline`)
  ).toString("utf8");
  const args = commandLine.split("\0").filter(Boolean);
  if (
    !hasPostgresDataDirectoryArgument(args, actualPgdata) ||
    !args[0]?.toLowerCase().includes("postgres")
  ) {
    fail("postmaster_process_identity_mismatch");
  }
}

type IdentityRow = {
  database: string;
  role: string;
  schema: string | null;
  dataDirectory?: string;
  port: number;
  serverVersionNum: number;
  socketDirectories?: string;
  listenAddresses?: string;
  clientAddress: string | null;
  pid: number;
  systemIdentifier?: string;
};

type ClientShape = {
  options: {
    database?: string;
    path?: string;
    port?: number | readonly number[];
    user?: string;
  };
};

function assertClientCoordinates(client: Client, username: string): void {
  const shape = client as unknown as ClientShape;
  const port = shape.options.port;
  const portMatches = Array.isArray(port)
    ? port.length === 1 && port[0] === STAGE_B3_TARGET.port
    : port === STAGE_B3_TARGET.port;
  if (
    shape.options.database !== STAGE_B3_TARGET.database ||
    shape.options.path !==
      `${STAGE_B3_TARGET.socket}/.s.PGSQL.${STAGE_B3_TARGET.port}` ||
    !portMatches ||
    shape.options.user !== username
  ) {
    fail("postgres_client_coordinates_mismatch");
  }
}

function assertLiveIdentity(
  row: IdentityRow,
  username: string,
  requireSystemId: boolean
): void {
  requireEqual(
    row.database,
    STAGE_B3_TARGET.database,
    "live_database_mismatch"
  );
  requireEqual(row.role, username, "live_role_mismatch");
  requireEqual(row.port, STAGE_B3_TARGET.port, "live_port_mismatch");
  requireEqual(
    row.serverVersionNum,
    STAGE_B3_TARGET.postgresVersionNum,
    "live_postgres_version_mismatch"
  );
  if (row.socketDirectories !== undefined) {
    requireEqual(
      row.socketDirectories,
      STAGE_B3_TARGET.socket,
      "live_socket_mismatch"
    );
  }
  if (row.dataDirectory !== undefined) {
    requireEqual(
      row.dataDirectory,
      STAGE_B3_TARGET.pgdata,
      "live_pgdata_mismatch"
    );
  }
  if (row.listenAddresses !== undefined) {
    requireEqual(row.listenAddresses, "", "live_tcp_listener_enabled");
  }
  requireEqual(row.clientAddress, null, "connection_not_unix_socket");
  if (requireSystemId) {
    requireEqual(
      row.systemIdentifier,
      STAGE_B3_TARGET.systemIdentifier,
      "live_system_identifier_mismatch"
    );
    requireDifferent(
      row.systemIdentifier,
      STAGE_B3_TARGET.t3Forbidden.systemIdentifier,
      "forbidden_t3_system_identifier"
    );
  }
}

function connectBootstrap(): Client {
  const client = postgres({
    host: STAGE_B3_TARGET.socket,
    port: STAGE_B3_TARGET.port,
    database: STAGE_B3_TARGET.database,
    username: STAGE_B3_TARGET.bootstrapRole,
    password: "",
    max: 1,
    connect_timeout: 5,
    prepare: false,
    connection: {
      application_name: "phase15_m4_stage_b3_bootstrap",
      TimeZone: "UTC",
    },
  });

  assertClientCoordinates(client, STAGE_B3_TARGET.bootstrapRole);
  return client;
}

function connectMigrator(password: string): Client {
  const client = postgres({
    host: STAGE_B3_TARGET.socket,
    port: STAGE_B3_TARGET.port,
    database: STAGE_B3_TARGET.database,
    username: STAGE_B3_TARGET.migratorRole,
    password,
    max: 1,
    connect_timeout: 5,
    prepare: false,
    connection: {
      application_name: "phase15_m4_stage_b3_migrator",
      TimeZone: "UTC",
    },
  });
  assertClientCoordinates(client, STAGE_B3_TARGET.migratorRole);
  return client;
}

async function readIdentity(
  client: Client,
  includeSystemIdentifier: boolean
): Promise<IdentityRow> {
  if (includeSystemIdentifier) {
    const [row] = await client<IdentityRow[]>`
      SELECT current_database() AS database,
             current_user AS role,
             current_schema() AS schema,
             current_setting('data_directory') AS "dataDirectory",
             current_setting('port')::int AS port,
             current_setting('server_version_num')::int AS "serverVersionNum",
             current_setting('unix_socket_directories') AS "socketDirectories",
             current_setting('listen_addresses') AS "listenAddresses",
             inet_client_addr()::text AS "clientAddress",
             pg_backend_pid()::int AS pid,
             (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) AS "systemIdentifier"
    `;
    if (!row) {
      fail("live_identity_unavailable");
    }
    assertLiveIdentity(row, STAGE_B3_TARGET.bootstrapRole, true);
    return row;
  }
  const [row] = await client<IdentityRow[]>`
    SELECT current_database() AS database,
           current_user AS role,
           current_schema() AS schema,
           current_setting('port')::int AS port,
           current_setting('server_version_num')::int AS "serverVersionNum",
           inet_client_addr()::text AS "clientAddress",
           pg_backend_pid()::int AS pid
  `;
  if (!row) {
    fail("live_identity_unavailable");
  }
  return row;
}

type RoleRow = {
  role: string;
  canLogin: boolean;
  superuser: boolean;
  createDatabase: boolean;
  createRole: boolean;
  replication: boolean;
  bypassRls: boolean;
  inherit: boolean;
};

export function assertAcceptanceRoleAttributes(role: RoleRow): void {
  // B2 deliberately creates LOGIN NOINHERIT roles with no memberships.
  requireEqual(role.canLogin, true, "acceptance_role_login_mismatch");
  requireEqual(role.superuser, false, "acceptance_role_superuser_forbidden");
  requireEqual(
    role.createDatabase,
    false,
    "acceptance_role_createdb_forbidden"
  );
  requireEqual(role.createRole, false, "acceptance_role_createrole_forbidden");
  requireEqual(
    role.replication,
    false,
    "acceptance_role_replication_forbidden"
  );
  requireEqual(role.bypassRls, false, "acceptance_role_bypassrls_forbidden");
  requireEqual(role.inherit, false, "acceptance_role_noinherit_required");
}

type DatabasePermissionRow = {
  database: string;
  owner: string;
  allowConnections: boolean;
  publicPrivileges: string[];
  migratorConnect: boolean;
  migratorCreate: boolean;
  migratorTemporary: boolean;
  runnerConnect: boolean;
  runnerCreate: boolean;
  runnerTemporary: boolean;
};

type PermissionSummary = {
  migrator: RoleRow;
  runner: RoleRow;
  database: DatabasePermissionRow;
  roleMembershipCount: number;
  publicSchemaOwner: string;
  migratorPublicUsage: boolean;
  migratorPublicCreate: boolean;
  runnerPublicUsage: boolean;
  runnerPublicCreate: boolean;
  runnerOwnedObjects: number;
};

async function readPermissionSummary(
  client: Client
): Promise<PermissionSummary> {
  const roles = await client<RoleRow[]>`
    SELECT rolname AS role,
           rolcanlogin AS "canLogin",
           rolsuper AS superuser,
           rolcreatedb AS "createDatabase",
           rolcreaterole AS "createRole",
           rolreplication AS replication,
           rolbypassrls AS "bypassRls",
           rolinherit AS inherit
      FROM pg_catalog.pg_roles
     WHERE rolname = ANY(${[STAGE_B3_TARGET.migratorRole, STAGE_B3_TARGET.runnerRole]}::text[])
     ORDER BY rolname
  `;
  requireEqual(roles.length, 2, "acceptance_role_missing");
  const byName = new Map(roles.map((role) => [role.role, role]));
  const migrator = byName.get(STAGE_B3_TARGET.migratorRole);
  const runner = byName.get(STAGE_B3_TARGET.runnerRole);
  if (!migrator || !runner) {
    fail("acceptance_role_missing");
  }

  for (const role of [migrator, runner]) {
    assertAcceptanceRoleAttributes(role);
  }

  const [database] = await client<DatabasePermissionRow[]>`
    SELECT d.datname AS database,
           pg_catalog.pg_get_userbyid(d.datdba) AS owner,
           d.datallowconn AS "allowConnections",
           COALESCE((
             SELECT array_agg(DISTINCT x.privilege_type ORDER BY x.privilege_type)
               FROM pg_catalog.aclexplode(COALESCE(d.datacl, pg_catalog.acldefault('d', d.datdba))) AS x
              WHERE x.grantee = 0
           ), ARRAY[]::text[]) AS "publicPrivileges",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.migratorRole}, d.oid, 'CONNECT') AS "migratorConnect",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.migratorRole}, d.oid, 'CREATE') AS "migratorCreate",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.migratorRole}, d.oid, 'TEMPORARY') AS "migratorTemporary",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.runnerRole}, d.oid, 'CONNECT') AS "runnerConnect",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.runnerRole}, d.oid, 'CREATE') AS "runnerCreate",
           pg_catalog.has_database_privilege(${STAGE_B3_TARGET.runnerRole}, d.oid, 'TEMPORARY') AS "runnerTemporary"
      FROM pg_catalog.pg_database d
     WHERE d.datname = current_database()
  `;
  if (!database) {
    fail("target_database_catalog_missing");
  }
  requireEqual(
    database.database,
    STAGE_B3_TARGET.database,
    "target_database_name_mismatch"
  );
  requireEqual(
    database.owner,
    STAGE_B3_TARGET.migratorRole,
    "target_database_owner_mismatch"
  );
  requireEqual(
    database.allowConnections,
    true,
    "target_database_connections_disabled"
  );
  requireEqual(
    database.publicPrivileges.length,
    0,
    "public_database_grants_present"
  );
  requireEqual(database.migratorConnect, true, "migrator_connect_missing");
  requireEqual(
    database.migratorCreate,
    true,
    "migrator_database_create_missing"
  );
  requireEqual(database.migratorTemporary, true, "migrator_temporary_missing");
  requireEqual(database.runnerConnect, true, "runner_connect_missing");
  requireEqual(
    database.runnerCreate,
    false,
    "runner_database_create_forbidden"
  );
  requireEqual(database.runnerTemporary, true, "runner_temporary_missing");

  const [membership] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles role_to ON role_to.oid = m.roleid
      JOIN pg_catalog.pg_roles member_role ON member_role.oid = m.member
     WHERE role_to.rolname = ANY(${[STAGE_B3_TARGET.migratorRole, STAGE_B3_TARGET.runnerRole]}::text[])
        OR member_role.rolname = ANY(${[STAGE_B3_TARGET.migratorRole, STAGE_B3_TARGET.runnerRole]}::text[])
  `;
  requireEqual(membership?.count, 0, "acceptance_role_membership_present");

  const [schema] = await client<
    {
      owner: string;
      migratorUsage: boolean;
      migratorCreate: boolean;
      runnerUsage: boolean;
      runnerCreate: boolean;
    }[]
  >`
    SELECT pg_catalog.pg_get_userbyid(n.nspowner) AS owner,
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.migratorRole}, n.oid, 'USAGE') AS "migratorUsage",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.migratorRole}, n.oid, 'CREATE') AS "migratorCreate",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.runnerRole}, n.oid, 'USAGE') AS "runnerUsage",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.runnerRole}, n.oid, 'CREATE') AS "runnerCreate"
      FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'
  `;
  if (!schema) {
    fail("public_schema_missing");
  }
  requireEqual(schema.migratorUsage, true, "migrator_public_usage_missing");
  requireEqual(schema.migratorCreate, true, "migrator_public_create_missing");
  requireEqual(schema.runnerCreate, false, "runner_public_create_forbidden");
  requireDifferent(
    schema.owner,
    STAGE_B3_TARGET.runnerRole,
    "runner_public_schema_owner_forbidden"
  );

  const [runnerOwned] = await client<{ count: number }[]>`
    SELECT (
      (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relowner = (SELECT oid FROM pg_roles WHERE rolname=${STAGE_B3_TARGET.runnerRole})) +
      (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.proowner = (SELECT oid FROM pg_roles WHERE rolname=${STAGE_B3_TARGET.runnerRole})) +
      (SELECT count(*) FROM pg_catalog.pg_namespace n WHERE n.nspowner = (SELECT oid FROM pg_roles WHERE rolname=${STAGE_B3_TARGET.runnerRole}))
    )::int AS count
  `;
  requireEqual(runnerOwned?.count, 0, "runner_owns_database_objects");

  return {
    migrator,
    runner,
    database,
    roleMembershipCount: membership?.count ?? -1,
    publicSchemaOwner: schema.owner,
    migratorPublicUsage: schema.migratorUsage,
    migratorPublicCreate: schema.migratorCreate,
    runnerPublicUsage: schema.runnerUsage,
    runnerPublicCreate: schema.runnerCreate,
    runnerOwnedObjects: runnerOwned?.count ?? -1,
  };
}

async function assertEmptyPreMigrationDatabase(
  client: Client,
  allowedOtherSessions: Array<{ pid: number; role: string }>
): Promise<{ roles: PermissionSummary; backendPid: number }> {
  const identity = await readIdentity(client, true);
  const databases = await client<{ name: string }[]>`
    SELECT datname AS name FROM pg_catalog.pg_database ORDER BY datname
  `;
  requireSetEqual(
    databases.map((row) => row.name),
    [
      "immigration_ai_phase15_m4_acceptance_lab",
      "postgres",
      "template0",
      "template1",
    ],
    "isolated_cluster_database_set_mismatch"
  );
  const [schemas] = await client<{ names: string[] }[]>`
    SELECT COALESCE(array_agg(nspname ORDER BY nspname), ARRAY[]::text[]) AS names
      FROM pg_catalog.pg_namespace
     WHERE nspname <> 'information_schema' AND left(nspname, 3) <> 'pg_'
  `;
  requireSetEqual(
    schemas?.names ?? [],
    ["public"],
    "empty_database_schema_set_mismatch"
  );
  const [relations] = await client<
    { total: number; publicRelations: number }[]
  >`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE n.nspname = 'public')::int AS "publicRelations"
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname <> 'information_schema'
       AND left(n.nspname, 3) <> 'pg_'
       AND c.relkind IN ('r','p','v','m','S','f')
  `;
  requireEqual(relations?.total, 0, "target_database_not_empty");
  requireEqual(
    relations?.publicRelations,
    0,
    "target_public_relations_present"
  );
  const [publicObjects] = await client<
    {
      classes: number;
      functions: number;
      types: number;
      operators: number;
      collations: number;
      conversions: number;
      operatorClasses: number;
      operatorFamilies: number;
    }[]
  >`
    SELECT
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') AS classes,
      (SELECT count(*)::int FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
      (SELECT count(*)::int FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public') AS types,
      (SELECT count(*)::int FROM pg_catalog.pg_operator o WHERE o.oprnamespace='public'::regnamespace) AS operators,
      (SELECT count(*)::int FROM pg_catalog.pg_collation c WHERE c.collnamespace='public'::regnamespace) AS collations,
      (SELECT count(*)::int FROM pg_catalog.pg_conversion c WHERE c.connamespace='public'::regnamespace) AS conversions,
      (SELECT count(*)::int FROM pg_catalog.pg_opclass c WHERE c.opcnamespace='public'::regnamespace) AS "operatorClasses",
      (SELECT count(*)::int FROM pg_catalog.pg_opfamily f WHERE f.opfnamespace='public'::regnamespace) AS "operatorFamilies"
  `;
  if (
    !publicObjects ||
    Object.values(publicObjects).some((count) => count !== 0)
  ) {
    fail("target_public_schema_contains_unexpected_objects");
  }
  const [ledger] = await client<
    { schemaExists: boolean; relation: string | null }[]
  >`
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'drizzle') AS "schemaExists",
           pg_catalog.to_regclass('drizzle.__drizzle_migrations')::text AS relation
  `;
  requireEqual(ledger?.schemaExists, false, "drizzle_schema_already_exists");
  requireEqual(
    ledger?.relation ?? null,
    null,
    "migration_ledger_already_exists"
  );
  const migrationLocks = await client<{ pid: number }[]>`
    SELECT pid::int AS pid
      FROM pg_catalog.pg_locks
     WHERE locktype = 'advisory'
       AND database = (SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database())
       AND classid = ${B3_SCHEMA}::oid
       AND objid = ${B3_ADVISORY_KEY}::oid
       AND objsubid = 2
       AND granted
     ORDER BY pid
  `;
  requireSetEqual(
    migrationLocks.map((row) => String(row.pid)),
    allowedOtherSessions.map((session) => String(session.pid)),
    "conflicting_stage_b3_advisory_lock"
  );
  await assertTargetSessions(client, identity.pid, allowedOtherSessions);
  const roles = await readPermissionSummary(client);
  return { roles, backendPid: identity.pid };
}

async function assertTargetSessions(
  client: Client,
  ownPid: number,
  expectedOther: Array<{ pid: number; role: string }>
): Promise<void> {
  const sessions = await client<
    { pid: number; role: string; application: string | null }[]
  >`
    SELECT pid::int AS pid, usename AS role, application_name AS application
      FROM pg_catalog.pg_stat_activity
     WHERE datname = current_database() AND pid <> ${ownPid}
     ORDER BY pid
  `;
  const actual = sessions.map((row) => `${row.pid}:${row.role}`);
  const expected = expectedOther.map((row) => `${row.pid}:${row.role}`);
  requireSetEqual(actual, expected, "unexpected_target_database_session");
  for (const expectedSession of expectedOther) {
    const row = sessions.find((session) => session.pid === expectedSession.pid);
    if (!row || row.application !== "phase15_m4_stage_b3_migrator") {
      fail("unexpected_target_database_session");
    }
  }
}

async function assertMigratorIdentity(client: Client): Promise<number> {
  const row = await readIdentity(client, false);
  assertLiveIdentity(row, STAGE_B3_TARGET.migratorRole, false);
  requireEqual(row.schema, "public", "migrator_default_schema_mismatch");
  return row.pid;
}

// Read-only B3 verification diagnostic checkpoint. Never log SQL or credentials.
let b3VerifyCheckpoint = "initial";
function markB3VerifyCheckpoint(step: string): void {
  if (process.argv[2] === "verify") {
    b3VerifyCheckpoint = step;
  }
}

async function assertInstalledSchema(
  client: Client,
  source: MigrationSource
): Promise<Record<string, number>> {
  markB3VerifyCheckpoint("schema_ledger");
  const ledger = await client<
    { id: number; hash: string; createdAt: string | number }[]
  >`
    SELECT id::int AS id, hash, created_at AS "createdAt"
      FROM drizzle.__drizzle_migrations ORDER BY id
  `;
  requireEqual(ledger.length, 57, "installed_migration_ledger_count_mismatch");
  for (let index = 0; index < source.entries.length; index += 1) {
    const expected = source.entries[index];
    const actual = ledger[index];
    if (!expected || !actual) {
      fail("installed_migration_ledger_row_missing");
    }
    requireEqual(
      actual.id,
      index + 1,
      "installed_migration_ledger_order_mismatch"
    );
    requireEqual(
      actual.hash,
      expected.sha256,
      `installed_migration_hash_mismatch_${expected.idx}`
    );
    requireEqual(
      Number(actual.createdAt),
      expected.when,
      `installed_migration_timestamp_mismatch_${expected.idx}`
    );
  }

  markB3VerifyCheckpoint("schema_tables");
  const tables = await client<{ name: string }[]>`
    SELECT c.relname AS name
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
     ORDER BY c.relname
  `;
  assertInstalledTableInventory(
    tables.map((row) => row.name),
    source.expectedTableNames
  );
  requireSetEqual(
    source.m4Tables.filter((name) =>
      tables.some((table) => table.name === name)
    ),
    source.m4Tables,
    "m4_table_missing"
  );

  markB3VerifyCheckpoint("schema_identifier_limit");
  const [identifierLimit] = await client<{ bytes: number }[]>`
    SELECT current_setting('max_identifier_length')::int AS bytes
  `;
  if (!identifierLimit) {
    fail("postgres_identifier_length_unavailable");
  }
  requireEqual(
    identifierLimit.bytes,
    63,
    "postgres_identifier_length_mismatch"
  );
  const maxIdentifierBytes = identifierLimit.bytes;

  markB3VerifyCheckpoint("schema_indexes");
  const indexes = await client<
    { tableName: string; name: string; valid: boolean; ready: boolean }[]
  >`
    SELECT t.relname AS "tableName", i.relname AS name,
           x.indisvalid AS valid, x.indisready AS ready
      FROM pg_catalog.pg_index x
      JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
      JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
     ORDER BY t.relname, i.relname
  `;
  const indexNames = indexes.map((row) => row.name);
  assertCanonicalCatalogObjects(
    source.expectedIndexObjects,
    indexes.map((row) => ({
      table: row.tableName,
      name: row.name,
      kind: "i",
    })),
    maxIdentifierBytes,
    "snapshot_index_missing"
  );
  requireSetEqual(
    source.m4Indexes.filter((name) => indexNames.includes(name)),
    source.m4Indexes,
    "m4_index_missing"
  );
  if (indexes.some((row) => !row.valid || !row.ready)) {
    fail("invalid_or_unready_index_present");
  }

  markB3VerifyCheckpoint("schema_constraints");
  const constraints = await client<
    { tableName: string; name: string; kind: string; validated: boolean }[]
  >`
    SELECT t.relname AS "tableName", c.conname AS name,
           c.contype AS kind, c.convalidated AS validated
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
  `;
  const constraintNames = constraints.map((row) => row.name);
  assertCanonicalCatalogObjects(
    source.expectedConstraintObjects,
    constraints.map((row) => ({
      table: row.tableName,
      name: row.name,
      kind: row.kind as SnapshotNamedObject["kind"],
    })),
    maxIdentifierBytes,
    "snapshot_constraint_missing"
  );
  requireSetEqual(
    source.m4Constraints.filter((name) => constraintNames.includes(name)),
    source.m4Constraints,
    "m4_constraint_missing"
  );
  if (constraints.some((row) => !row.validated)) {
    fail("unvalidated_constraint_present");
  }

  markB3VerifyCheckpoint("schema_functions");
  const functions = await client<{ name: string }[]>`
    SELECT p.proname AS name
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f'
  `;
  const functionNames = functions.map((row) => row.name);
  requireSetEqual(
    source.m4Functions.filter((name) => functionNames.includes(name)),
    source.m4Functions,
    "m4_function_missing"
  );

  markB3VerifyCheckpoint("schema_triggers");
  const triggers = await client<{ name: string; enabled: string }[]>`
    SELECT t.tgname AS name, t.tgenabled AS enabled
      FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND NOT t.tgisinternal
  `;
  const triggerNames = triggers.map((row) => row.name);
  requireSetEqual(
    source.m4Triggers.filter((name) => triggerNames.includes(name)),
    source.m4Triggers,
    "m4_trigger_missing"
  );
  if (
    triggers.some(
      (row) =>
        source.m4Triggers.includes(row.name) &&
        !["O", "A"].includes(row.enabled)
    )
  ) {
    fail("m4_trigger_disabled");
  }

  markB3VerifyCheckpoint("schema_names");
  const [schemas] = await client<{ names: string[] }[]>`
    SELECT COALESCE(array_agg(nspname ORDER BY nspname), ARRAY[]::text[]) AS names
      FROM pg_catalog.pg_namespace
     WHERE nspname <> 'information_schema' AND left(nspname, 3) <> 'pg_'
  `;
  requireSetEqual(
    schemas?.names ?? [],
    ["drizzle", "public"],
    "installed_schema_set_mismatch"
  );
  markB3VerifyCheckpoint("schema_drizzle_owner");
  const [drizzleOwner] = await client<{ owner: string }[]>`
    SELECT pg_catalog.pg_get_userbyid(nspowner) AS owner
      FROM pg_catalog.pg_namespace WHERE nspname = 'drizzle'
  `;
  requireEqual(
    drizzleOwner?.owner,
    STAGE_B3_TARGET.migratorRole,
    "drizzle_schema_owner_mismatch"
  );

  markB3VerifyCheckpoint("schema_counts");
  const counts = await client<
    {
      tables: number;
      indexes: number;
      foreignKeys: number;
      checks: number;
      allConstraints: number;
      functions: number;
      enabledTriggers: number;
    }[]
  >`
    SELECT
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')) AS tables,
      (SELECT count(*)::int FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid JOIN pg_catalog.pg_namespace n ON n.oid=i.relnamespace WHERE n.nspname='public') AS indexes,
      (SELECT count(*)::int FROM pg_catalog.pg_constraint c WHERE c.connamespace='public'::regnamespace AND c.contype='f') AS "foreignKeys",
      (SELECT count(*)::int FROM pg_catalog.pg_constraint c WHERE c.connamespace='public'::regnamespace AND c.contype='c') AS checks,
      (SELECT count(*)::int FROM pg_catalog.pg_constraint c WHERE c.connamespace='public'::regnamespace) AS "allConstraints",
      (SELECT count(*)::int FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f') AS functions,
      (SELECT count(*)::int FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled IN ('O','A')) AS "enabledTriggers"
  `;
  const summary = counts[0];
  if (!summary) {
    fail("installed_schema_summary_unavailable");
  }
  return {
    ledgerRows: ledger.length,
    tables: summary.tables,
    indexes: summary.indexes,
    foreignKeys: summary.foreignKeys,
    checkConstraints: summary.checks,
    constraints: summary.allConstraints,
    functions: summary.functions,
    enabledTriggers: summary.enabledTriggers,
  };
}

async function readObjectPrivileges(
  client: Client,
  roleName: string
): Promise<Record<string, number | boolean>> {
  const [summary] = await client<
    {
      tableSelect: number;
      tableInsert: number;
      tableUpdate: number;
      tableDelete: number;
      tableTruncate: number;
      tableReferences: number;
      tableTrigger: number;
      tableMaintain: number;
      sequenceUsage: number;
      sequenceSelect: number;
      sequenceUpdate: number;
      functionExecute: number;
      ownedRelationObjects: number;
      ownedFunctions: number;
      ownedSchemas: number;
    }[]
  >`
    SELECT
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'SELECT') ELSE FALSE END) AS "tableSelect",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'INSERT') ELSE FALSE END) AS "tableInsert",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'UPDATE') ELSE FALSE END) AS "tableUpdate",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'DELETE') ELSE FALSE END) AS "tableDelete",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'TRUNCATE') ELSE FALSE END) AS "tableTruncate",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'REFERENCES') ELSE FALSE END) AS "tableReferences",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'TRIGGER') ELSE FALSE END) AS "tableTrigger",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(${roleName}, c.oid, 'MAINTAIN') ELSE FALSE END) AS "tableMaintain",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind='S' THEN pg_catalog.has_sequence_privilege(${roleName}, c.oid, 'USAGE') ELSE FALSE END) AS "sequenceUsage",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind='S' THEN pg_catalog.has_sequence_privilege(${roleName}, c.oid, 'SELECT') ELSE FALSE END) AS "sequenceSelect",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND CASE WHEN c.relkind='S' THEN pg_catalog.has_sequence_privilege(${roleName}, c.oid, 'UPDATE') ELSE FALSE END) AS "sequenceUpdate",
      (SELECT count(*)::int FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','drizzle') AND pg_catalog.has_function_privilege(${roleName}, p.oid, 'EXECUTE')) AS "functionExecute",
      (SELECT count(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','drizzle') AND pg_catalog.pg_get_userbyid(c.relowner)=${roleName}) AS "ownedRelationObjects",
      (SELECT count(*)::int FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','drizzle') AND pg_catalog.pg_get_userbyid(p.proowner)=${roleName}) AS "ownedFunctions",
      (SELECT count(*)::int FROM pg_catalog.pg_namespace n WHERE n.nspname='public' AND pg_catalog.pg_get_userbyid(n.nspowner)=${roleName}) AS "ownedSchemas"
  `;
  if (!summary) {
    fail("object_privilege_summary_unavailable");
  }
  return summary;
}

async function readDrizzleSchemaPrivileges(
  client: Client
): Promise<Record<string, string | boolean>> {
  const [summary] = await client<
    {
      owner: string;
      migratorUsage: boolean;
      migratorCreate: boolean;
      runnerUsage: boolean;
      runnerCreate: boolean;
    }[]
  >`
    SELECT pg_catalog.pg_get_userbyid(n.nspowner) AS owner,
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.migratorRole}, n.oid, 'USAGE') AS "migratorUsage",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.migratorRole}, n.oid, 'CREATE') AS "migratorCreate",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.runnerRole}, n.oid, 'USAGE') AS "runnerUsage",
           pg_catalog.has_schema_privilege(${STAGE_B3_TARGET.runnerRole}, n.oid, 'CREATE') AS "runnerCreate"
      FROM pg_catalog.pg_namespace n
     WHERE n.nspname = 'drizzle'
  `;
  if (!summary) {
    fail("drizzle_schema_privileges_unavailable");
  }
  requireEqual(
    summary.owner,
    STAGE_B3_TARGET.migratorRole,
    "drizzle_schema_owner_mismatch"
  );
  requireEqual(summary.migratorUsage, true, "migrator_drizzle_usage_missing");
  requireEqual(summary.migratorCreate, true, "migrator_drizzle_create_missing");
  requireEqual(summary.runnerUsage, false, "runner_drizzle_usage_forbidden");
  requireEqual(summary.runnerCreate, false, "runner_drizzle_create_forbidden");
  return summary;
}

function redactSource(source: MigrationSource): Record<string, unknown> {
  return {
    journalSha256: source.journalSha256,
    sourcesSha256: source.sourcesSha256,
    count: source.entries.length,
    migrations: source.entries.map(({ idx, tag, when, sha256: hash }) => ({
      idx,
      tag,
      when,
      sha256: hash,
    })),
    trustedHashBasis: {
      migration0055:
        "matches existing frozen constant in phase15-m4-t3-lab-migrate.ts",
      migration0056:
        "pinned to current reviewed source; no independent historical digest found in checkout",
    },
  };
}

async function writePrivateEvidence(
  name: string,
  value: Record<string, unknown>,
  exclusive = false
): Promise<string> {
  const directory = STAGE_B3_TARGET.evidenceDirectory;
  await assertPrivateEvidenceDirectory();
  const target = resolve(directory, name);
  await writeFile(target, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
    flag: exclusive ? "wx" : "w",
  });
  return target;
}

async function assertNoPreviousMigrationAttempt(): Promise<void> {
  const priorAttemptFiles = [
    STAGE_B3_TARGET.oneTimeLockFile,
    resolve(
      STAGE_B3_TARGET.evidenceDirectory,
      "STAGE_B3_MIGRATION_FAILURE.json"
    ),
    resolve(
      STAGE_B3_TARGET.evidenceDirectory,
      "STAGE_B3_MIGRATION_RETURNED.json"
    ),
  ];
  for (const file of priorAttemptFiles) {
    try {
      await lstat(file);
      fail("prior_stage_b3_migration_attempt_blocks_retry");
    } catch (error) {
      if (error instanceof GuardFailure) {
        throw error;
      }
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }
}

async function writePreflightEvidence(
  source: MigrationSource,
  roles: PermissionSummary,
  identity: IdentityRow,
  mode: "preflight" | "verify",
  schemaCounts?: Record<string, number>,
  effectivePrivileges?: {
    migrator: Record<string, number | boolean>;
    runner: Record<string, number | boolean>;
  },
  schemaPrivileges?: Record<string, string | boolean>
): Promise<void> {
  const stamp = new Date().toISOString().replace(/[-:.]/gu, "");
  const fileName =
    mode === "preflight"
      ? `STAGE_B3_PREFLIGHT_${stamp}.json`
      : "STAGE_B3_VERIFICATION.json";
  const evidence = {
    record:
      mode === "preflight"
        ? "PHASE15_M4_STAGE_B3_PREFLIGHT"
        : "PHASE15_M4_STAGE_B3_VERIFICATION",
    result:
      mode === "preflight"
        ? "READY_FOR_OWNER_AUTHORIZED_MIGRATION"
        : "MIGRATION_VERIFICATION_PASS",
    branch: STAGE_B3_TARGET.branch,
    baseCommit: STAGE_B3_TARGET.baseCommit,
    identity: {
      systemIdentifier: identity.systemIdentifier,
      database: identity.database,
      connectedRole: identity.role,
      port: identity.port,
      serverVersionNum: identity.serverVersionNum,
      dataDirectory: identity.dataDirectory,
      unixSocketDirectory: identity.socketDirectories,
      unixSocketConnection: identity.clientAddress === null,
      listenAddresses: identity.listenAddresses,
    },
    permissions: roles,
    source: redactSource(source),
    ...(schemaCounts ? { schemaCounts } : {}),
    ...(effectivePrivileges ? { effectivePrivileges } : {}),
    ...(schemaPrivileges ? { drizzleSchemaPrivileges: schemaPrivileges } : {}),
    observedAt: new Date().toISOString(),
  };
  await writePrivateEvidence(fileName, evidence, true);
}

async function preflight(): Promise<void> {
  assertHostExecutionContext();
  await assertPinnedClusterIdentity();
  const source = await inspectMigrationSources();
  verifyCommittedMigrationPrefix(source.entries);
  await assertOnDiskIdentity();
  const bootstrap = connectBootstrap();
  try {
    const identity = await readIdentity(bootstrap, true);
    const { roles } = await assertEmptyPreMigrationDatabase(bootstrap, []);
    await writePreflightEvidence(source, roles, identity, "preflight");
    process.stdout.write(
      `${JSON.stringify({
        result: "PASS_READ_ONLY_PREFLIGHT",
        database: identity.database,
        role: identity.role,
        port: identity.port,
        systemIdentifier: identity.systemIdentifier,
        migrationCount: source.entries.length,
        migrationHead: source.entries.at(-1)?.tag,
        sourceManifestSha256: source.sourcesSha256,
      })}\n`
    );
  } finally {
    await bootstrap.end({ timeout: 2 });
  }
}

async function migration(): Promise<void> {
  const approvalArg = process.argv.slice(3);
  assertMigrationApproval(approvalArg);
  assertHostExecutionContext();
  await assertPinnedClusterIdentity();
  await assertNoPreviousMigrationAttempt();
  const sourceBefore = await inspectMigrationSources();
  verifyCommittedMigrationPrefix(sourceBefore.entries);
  await assertOnDiskIdentity();

  const lockPath = STAGE_B3_TARGET.oneTimeLockFile;
  try {
    await lstat(lockPath);
    fail("stage_b3_migration_lock_already_exists_no_resume");
  } catch (error) {
    if (error instanceof GuardFailure) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  let bootstrap: Client | undefined;
  let migrator: Client | undefined;
  let migrationInvoked = false;
  let migrationClaimed = false;
  let stage = "read_only_pre_migration_guard";
  try {
    bootstrap = connectBootstrap();
    await assertEmptyPreMigrationDatabase(bootstrap, []);

    const pgpass = await lstat(STAGE_B3_TARGET.credentialFile);
    if (
      !pgpass.isFile() ||
      pgpass.isSymbolicLink() ||
      (pgpass.mode & 0o777) !== 0o600 ||
      pgpass.uid !== currentUid()
    ) {
      fail("task_credential_file_permissions_invalid");
    }
    const password = selectMigratorPassword(
      await readFile(STAGE_B3_TARGET.credentialFile, "utf8")
    );
    migrator = connectMigrator(password);
    const migratorPid = await assertMigratorIdentity(migrator);
    const [lock] = await migrator<{ acquired: boolean }[]>`
      SELECT pg_catalog.pg_try_advisory_lock(${B3_SCHEMA}, ${B3_ADVISORY_KEY}) AS acquired
    `;
    requireEqual(lock?.acquired, true, "stage_b3_advisory_lock_unavailable");

    const lockRecord = {
      record: "PHASE15_M4_STAGE_B3_MIGRATION_STARTED",
      systemIdentifier: STAGE_B3_TARGET.systemIdentifier,
      database: STAGE_B3_TARGET.database,
      migratorRole: STAGE_B3_TARGET.migratorRole,
      sourceManifestSha256: sourceBefore.sourcesSha256,
      authorization: "exact_target_approval_flag_verified",
      createdAt: new Date().toISOString(),
      noRetry: true,
    };
    await writePrivateEvidence(
      "STAGE_B3_MIGRATION_STARTED.json",
      lockRecord,
      true
    );
    migrationClaimed = true;

    stage = "final_identity_ledger_and_session_revalidation";
    const sourceImmediatelyBefore = await inspectMigrationSources();
    requireEqual(
      sourceImmediatelyBefore.sourcesSha256,
      sourceBefore.sourcesSha256,
      "migration_sources_changed_after_preflight"
    );
    verifyCommittedMigrationPrefix(sourceImmediatelyBefore.entries);
    const finalIdentity = await readIdentity(bootstrap, true);
    assertLiveIdentity(finalIdentity, STAGE_B3_TARGET.bootstrapRole, true);
    await assertEmptyPreMigrationDatabase(bootstrap, [
      { pid: migratorPid, role: STAGE_B3_TARGET.migratorRole },
    ]);

    stage = "drizzle_migrations_0000_0056_single_invocation";
    migrationInvoked = true;
    await migrate(drizzle(migrator), {
      migrationsFolder: STAGE_B3_TARGET.migrationDirectory,
    });
    await writePrivateEvidence(
      "STAGE_B3_MIGRATION_RETURNED.json",
      {
        record: "PHASE15_M4_STAGE_B3_MIGRATION_RETURNED",
        result: "DRIZZLE_CALL_RETURNED_VERIFICATION_REQUIRED",
        systemIdentifier: STAGE_B3_TARGET.systemIdentifier,
        database: STAGE_B3_TARGET.database,
        migrationCount: 57,
        sourceManifestSha256: sourceBefore.sourcesSha256,
        completedAt: new Date().toISOString(),
        automaticRetry: false,
      },
      true
    );
    process.stdout.write(
      `${JSON.stringify({
        result: "DRIZZLE_CALL_RETURNED_RUN_SEPARATE_VERIFY_COMMAND",
        database: STAGE_B3_TARGET.database,
        migrationCount: 57,
        sourceManifestSha256: sourceBefore.sourcesSha256,
      })}\n`
    );
  } catch (error) {
    const code = safeErrorCode(error);
    if (migrationClaimed || migrationInvoked) {
      try {
        await writePrivateEvidence(
          "STAGE_B3_MIGRATION_FAILURE.json",
          {
            record: "PHASE15_M4_STAGE_B3_MIGRATION_FAILURE",
            stage,
            code,
            migrationWasInvoked: migrationInvoked,
            retryAllowed: false,
            recordedAt: new Date().toISOString(),
          },
          true
        );
      } catch {
        // The primary failure remains the only emitted diagnostic.
      }
    }
    throw new GuardFailure(code, stage);
  } finally {
    await migrator?.end({ timeout: 2 });
    await bootstrap?.end({ timeout: 2 });
  }
}

async function verify(): Promise<void> {
  markB3VerifyCheckpoint("host_execution_context");
  assertHostExecutionContext();
  markB3VerifyCheckpoint("cluster_manifest");
  await assertPinnedClusterIdentity();
  markB3VerifyCheckpoint("source_manifest");
  const source = await inspectMigrationSources();
  markB3VerifyCheckpoint("committed_prefix");
  verifyCommittedMigrationPrefix(source.entries);
  markB3VerifyCheckpoint("disk_identity");
  await assertOnDiskIdentity();
  try {
    await lstat(
      resolve(
        STAGE_B3_TARGET.evidenceDirectory,
        "STAGE_B3_MIGRATION_FAILURE.json"
      )
    );
    fail("prior_stage_b3_migration_failure_blocks_verification");
  } catch (error) {
    if (error instanceof GuardFailure) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  const started = JSON.parse(
    await readFile(STAGE_B3_TARGET.oneTimeLockFile, "utf8")
  ) as {
    record?: string;
    sourceManifestSha256?: string;
    database?: string;
    systemIdentifier?: string;
    authorization?: string;
    noRetry?: boolean;
  };
  requireEqual(
    started.record,
    "PHASE15_M4_STAGE_B3_MIGRATION_STARTED",
    "migration_start_record_invalid"
  );
  requireEqual(
    started.sourceManifestSha256,
    source.sourcesSha256,
    "migration_source_manifest_changed"
  );
  requireEqual(
    started.database,
    STAGE_B3_TARGET.database,
    "migration_start_database_mismatch"
  );
  requireEqual(
    started.systemIdentifier,
    STAGE_B3_TARGET.systemIdentifier,
    "migration_start_system_identifier_mismatch"
  );
  requireEqual(
    started.authorization,
    "exact_target_approval_flag_verified",
    "migration_start_authorization_missing"
  );
  requireEqual(started.noRetry, true, "migration_start_retry_policy_missing");
  const returned = JSON.parse(
    await readFile(
      resolve(
        STAGE_B3_TARGET.evidenceDirectory,
        "STAGE_B3_MIGRATION_RETURNED.json"
      ),
      "utf8"
    )
  ) as { record?: string; sourceManifestSha256?: string; result?: string };
  requireEqual(
    returned.record,
    "PHASE15_M4_STAGE_B3_MIGRATION_RETURNED",
    "migration_return_record_invalid"
  );
  requireEqual(
    returned.sourceManifestSha256,
    source.sourcesSha256,
    "migration_source_manifest_changed"
  );
  requireEqual(
    returned.result,
    "DRIZZLE_CALL_RETURNED_VERIFICATION_REQUIRED",
    "drizzle_return_record_invalid"
  );
  markB3VerifyCheckpoint("bootstrap_connection");
  const bootstrap = connectBootstrap();
  try {
    markB3VerifyCheckpoint("database_identity");
    const identity = await readIdentity(bootstrap, true);
    assertLiveIdentity(identity, STAGE_B3_TARGET.bootstrapRole, true);
    markB3VerifyCheckpoint("session_guard");
    await assertTargetSessions(bootstrap, identity.pid, []);
    markB3VerifyCheckpoint("role_database_permissions");
    const roles = await readPermissionSummary(bootstrap);
    markB3VerifyCheckpoint("schema_entry");
    const schemaCounts = await assertInstalledSchema(bootstrap, source);
    markB3VerifyCheckpoint("drizzle_schema_permissions");
    const schemaPrivileges = await readDrizzleSchemaPrivileges(bootstrap);
    markB3VerifyCheckpoint("migrator_object_permissions");
    const migratorPrivileges = await readObjectPrivileges(
      bootstrap,
      STAGE_B3_TARGET.migratorRole
    );
    markB3VerifyCheckpoint("runner_object_permissions");
    const runnerPrivileges = await readObjectPrivileges(
      bootstrap,
      STAGE_B3_TARGET.runnerRole
    );
    requireEqual(
      runnerPrivileges.ownedRelationObjects,
      0,
      "runner_object_ownership_forbidden"
    );
    requireEqual(
      runnerPrivileges.ownedFunctions,
      0,
      "runner_function_ownership_forbidden"
    );
    requireEqual(
      runnerPrivileges.ownedSchemas,
      0,
      "runner_schema_ownership_forbidden"
    );
    requireEqual(
      roles.runnerOwnedObjects,
      0,
      "runner_database_object_ownership_forbidden"
    );
    markB3VerifyCheckpoint("write_private_verification_evidence");
    await writePreflightEvidence(
      source,
      roles,
      identity,
      "verify",
      schemaCounts,
      { migrator: migratorPrivileges, runner: runnerPrivileges },
      schemaPrivileges
    );
    process.stdout.write(
      `${JSON.stringify({
        result: "PASS_POST_MIGRATION_VERIFICATION",
        database: identity.database,
        role: identity.role,
        systemIdentifier: identity.systemIdentifier,
        schemaCounts,
        schemaPrivileges,
        migratorPrivileges,
        runnerPrivileges,
      })}\n`
    );
  } finally {
    await bootstrap.end({ timeout: 2 });
  }
}

function safeErrorCode(error: unknown): string {
  if (error instanceof GuardFailure) {
    return error.safeCode;
  }
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  return SQLSTATE.test(code) ? `postgres_${code}` : "stage_b3_unexpected_error";
}

function safeErrorStage(error: unknown): string {
  if (
    error instanceof GuardFailure &&
    error.safeStage &&
    _SAFE_CODE.test(error.safeStage)
  ) {
    return error.safeStage;
  }
  const mode = process.argv[2];
  if (mode === "verify" && _SAFE_CODE.test(b3VerifyCheckpoint)) {
    return `stage_b3_verify_${b3VerifyCheckpoint}`;
  }
  return mode && _SAFE_CODE.test(mode) ? `stage_b3_${mode}` : "stage_b3_runner";
}

async function main(): Promise<void> {
  const [mode] = process.argv.slice(2);
  if (mode !== "preflight" && mode !== "migrate" && mode !== "verify") {
    fail("usage_requires_preflight_migrate_or_verify");
  }
  if (mode !== "migrate" && process.argv.slice(3).length > 0) {
    fail("unexpected_stage_b3_arguments");
  }
  if (mode === "preflight") {
    await preflight();
  } else if (mode === "migrate") {
    await migration();
  } else {
    await verify();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    process.stderr.write(
      `${JSON.stringify({
        result: "FAIL",
        stage: safeErrorStage(error),
        code: safeErrorCode(error),
      })}\n`
    );
    process.exitCode = 1;
  });
}
