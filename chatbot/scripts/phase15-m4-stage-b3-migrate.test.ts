import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAcceptanceRoleAttributes,
  assertCanonicalCatalogObjects,
  assertInstalledTableInventory,
  assertMigrationApproval,
  assertPinnedClusterManifest,
  canonicalPgIdentifier,
  deriveExpectedTableInventory,
  hasPostgresDataDirectoryArgument,
  inspectMigrationSources,
  parsePostmasterIdentity,
  STAGE_B3_TARGET,
  selectMigratorPassword,
  splitPgpassRecord,
} from "./phase15-m4-stage-b3-migrate";

test("Stage B3 source manifest contains 57 ordered migrations with pinned 0055 and 0056", async () => {
  const source = await inspectMigrationSources();
  assert.equal(source.entries.length, 57);
  assert.equal(source.entries[0]?.idx, 0);
  assert.equal(source.entries[54]?.tag, "0054_phase14_project_display_name");
  assert.equal(source.entries[55]?.tag, "0055_phase15_m4_exact_engagement");
  assert.equal(source.entries[55]?.sha256, STAGE_B3_TARGET.expected0055Sha256);
  assert.equal(source.entries[55]?.when, STAGE_B3_TARGET.expected0055When);
  assert.equal(
    source.entries[56]?.tag,
    "0056_phase15_m4_engagement_scope_array_cast"
  );
  assert.equal(source.entries[56]?.sha256, STAGE_B3_TARGET.expected0056Sha256);
  assert.equal(source.entries[56]?.when, STAGE_B3_TARGET.expected0056When);
  assert.ok(source.expectedTableNames.length > 0);
  assert.ok(source.m4Tables.includes("ServiceEngagementTarget"));
  assert.ok(
    source.m4Functions.includes("phase15_m4_engagement_target_complete")
  );
  assert.ok(source.m4Triggers.includes("ServiceEngagementTarget_guard"));
});

test("complete table inventory combines SQL declarations with the Drizzle snapshot", async () => {
  const source = await inspectMigrationSources();
  assert.equal(source.snapshotTableNames.length, 114);
  assert.equal(source.expectedTableNames.length, 124);
  assert.deepEqual(source.migrationOnlyTableNames, [
    "Student500EditorialReview",
    "Student500GsRevisionProposal",
    "SubmissionAuthorization",
    "SubmissionExternalRecord",
    "SubmissionHandoff",
    "SubmissionHandoffEvent",
    "SubmissionPackage",
    "SubmissionPackageConfirmation",
    "SubmissionPackageConfirmationFinalization",
    "SubmissionPackageInvalidation",
  ]);
  assertInstalledTableInventory(
    source.expectedTableNames,
    source.expectedTableNames
  );
  assert.throws(
    () =>
      assertInstalledTableInventory(
        [...source.expectedTableNames, "UnexpectedPublicTable"],
        source.expectedTableNames
      ),
    /installed_table_set_mismatch/u
  );
  assert.throws(
    () =>
      assertInstalledTableInventory(
        source.expectedTableNames.slice(1),
        source.expectedTableNames
      ),
    /installed_table_set_mismatch/u
  );
});

test("table inventory rejects unsupported declarations and orphan snapshot names", () => {
  assert.throws(
    () =>
      deriveExpectedTableInventory([], ['CREATE TABLE "untracked_shape" ()']),
    /migration_table_declaration_unrecognized/u
  );
  assert.throws(
    () => deriveExpectedTableInventory(["SnapshotOnlyTable"], []),
    /snapshot_table_not_created_by_migration/u
  );
});

test("B2 LOGIN NOINHERIT least-privilege roles pass and escalated attributes fail", () => {
  const approved = {
    role: STAGE_B3_TARGET.migratorRole,
    canLogin: true,
    superuser: false,
    createDatabase: false,
    createRole: false,
    replication: false,
    bypassRls: false,
    inherit: false,
  };
  assert.doesNotThrow(() => assertAcceptanceRoleAttributes(approved));
  assert.doesNotThrow(() =>
    assertAcceptanceRoleAttributes({
      ...approved,
      role: STAGE_B3_TARGET.runnerRole,
    })
  );

  const forbidden = [
    ["canLogin", false, "acceptance_role_login_mismatch"],
    ["superuser", true, "acceptance_role_superuser_forbidden"],
    ["createDatabase", true, "acceptance_role_createdb_forbidden"],
    ["createRole", true, "acceptance_role_createrole_forbidden"],
    ["replication", true, "acceptance_role_replication_forbidden"],
    ["bypassRls", true, "acceptance_role_bypassrls_forbidden"],
    ["inherit", true, "acceptance_role_noinherit_required"],
  ] as const;
  for (const [key, value, code] of forbidden) {
    assert.throws(
      () =>
        assertAcceptanceRoleAttributes({
          ...approved,
          [key]: value,
        }),
      new RegExp(code, "u")
    );
  }
});

test("pinned cluster identity rejects changes to exact Stage B coordinates", () => {
  assertPinnedClusterManifest({
    stage: "B1_CLUSTER_PROVISIONED_IDENTITY_PINNED",
    clusterSystemIdentifier: STAGE_B3_TARGET.systemIdentifier,
    serverVersion: "17.12",
    database: { name: STAGE_B3_TARGET.database },
    roles: {
      migrator: STAGE_B3_TARGET.migratorRole,
      runner: STAGE_B3_TARGET.runnerRole,
    },
    port: STAGE_B3_TARGET.port,
    socketDirectory: STAGE_B3_TARGET.socket,
    dataDirectory: STAGE_B3_TARGET.pgdata,
    listenAddresses: "",
    checksumsEnabled: true,
    forbiddenT3SystemIdentifier: STAGE_B3_TARGET.t3Forbidden.systemIdentifier,
    sourceBase: STAGE_B3_TARGET.baseCommit,
  });
  assert.throws(
    () =>
      assertPinnedClusterManifest({
        stage: "B1_CLUSTER_PROVISIONED_IDENTITY_PINNED",
        clusterSystemIdentifier: "7713271070106139275",
      }),
    /pinned_cluster_system_identifier_mismatch/u
  );
});

test("postmaster identity parsing binds process, PGDATA, port and socket", () => {
  assert.deepEqual(
    parsePostmasterIdentity(
      `3242766\n${STAGE_B3_TARGET.pgdata}\n1795983087\n${STAGE_B3_TARGET.port}\n${STAGE_B3_TARGET.socket}\n\n`
    ),
    {
      pid: 3_242_766,
      dataDirectory: STAGE_B3_TARGET.pgdata,
      port: STAGE_B3_TARGET.port,
      socketDirectory: STAGE_B3_TARGET.socket,
    }
  );
  assert.equal(
    hasPostgresDataDirectoryArgument(
      ["/usr/lib/postgresql/17/bin/postgres", "-D", STAGE_B3_TARGET.pgdata],
      STAGE_B3_TARGET.pgdata
    ),
    true
  );
  assert.equal(
    hasPostgresDataDirectoryArgument(
      ["/usr/lib/postgresql/17/bin/postgres", "-D", "/wrong/pgdata"],
      STAGE_B3_TARGET.pgdata
    ),
    false
  );
  assert.throws(
    () => parsePostmasterIdentity("not-a-pid\n/wrong\n0\n5432\n/tmp\n"),
    /postmaster_pid_invalid/u
  );
});

test("pgpass parser handles escaped delimiters without exposing secrets", () => {
  const parsed = splitPgpassRecord(
    "/tmp/socket:55458:stage_db:stage_role:pass\\:part\\\\tail"
  );
  assert.deepEqual(parsed, [
    "/tmp/socket",
    "55458",
    "stage_db",
    "stage_role",
    "pass:part\\tail",
  ]);
  assert.equal(splitPgpassRecord("# ignored comment"), null);
  assert.equal(splitPgpassRecord("malformed:record"), null);
});

test("credential lookup accepts exactly the task target and rejects wildcard rows", () => {
  const targetLine = `${STAGE_B3_TARGET.socket}:${STAGE_B3_TARGET.port}:${STAGE_B3_TARGET.database}:${STAGE_B3_TARGET.migratorRole}:not-logged`;
  assert.equal(selectMigratorPassword(targetLine), "not-logged");
  assert.throws(
    () =>
      selectMigratorPassword(
        `*:${STAGE_B3_TARGET.port}:${STAGE_B3_TARGET.database}:${STAGE_B3_TARGET.migratorRole}:not-logged`
      ),
    /task_credential_exact_entry_required/u
  );
});

test("migration authorization is a single exact-target argument", () => {
  assertMigrationApproval([
    `--approve-stage-b3=${STAGE_B3_TARGET.expectedApproval}`,
  ]);
  assert.throws(
    () => assertMigrationApproval(["--approve-stage-b3=wrong-target"]),
    /exact_stage_b3_migration_approval_required/u
  );
  assert.throws(
    () =>
      assertMigrationApproval([
        `--approve-stage-b3=${STAGE_B3_TARGET.expectedApproval}`,
        "--extra",
      ]),
    /exact_stage_b3_migration_approval_required/u
  );
});

test("PostgreSQL identifier canonicalization is UTF-8 byte-aware", () => {
  const longIndex =
    "PolicyIntelligenceAnalysisRevision_snapshot_analysis_fingerprint_unique";
  assert.equal(Buffer.byteLength(longIndex, "utf8"), 71);
  assert.equal(
    canonicalPgIdentifier(longIndex, 63),
    "PolicyIntelligenceAnalysisRevision_snapshot_analysis_fingerprin"
  );
  assert.equal(canonicalPgIdentifier("α".repeat(35), 63), "α".repeat(31));
  assert.throws(
    () => canonicalPgIdentifier("example", 0),
    /postgres_identifier_length_invalid/u
  );
});

test("catalog verifier checks relation, kind and truncation collisions", () => {
  const table = "PolicyIntelligenceAnalysisRevision";
  const name =
    "PolicyIntelligenceAnalysisRevision_snapshot_analysis_fingerprint_unique";
  const expected = [{ table, kind: "i" as const, name }];
  const actual = [
    {
      table,
      kind: "i" as const,
      name: canonicalPgIdentifier(name, 63),
    },
  ];
  assert.doesNotThrow(() =>
    assertCanonicalCatalogObjects(
      expected,
      actual,
      63,
      "snapshot_index_missing"
    )
  );
  assert.throws(
    () =>
      assertCanonicalCatalogObjects(
        expected,
        [{ ...actual[0], table: "WrongTable" }],
        63,
        "snapshot_index_missing"
      ),
    /snapshot_index_missing/u
  );
  assert.throws(
    () =>
      assertCanonicalCatalogObjects(
        expected,
        [{ ...actual[0], kind: "f" }],
        63,
        "snapshot_index_missing"
      ),
    /snapshot_index_missing/u
  );
  assert.throws(
    () =>
      assertCanonicalCatalogObjects(
        [
          { table: "T", kind: "f", name: `${"x".repeat(63)}a` },
          { table: "T", kind: "f", name: `${"x".repeat(63)}b` },
        ],
        [{ table: "T", kind: "f", name: "x".repeat(63) }],
        63,
        "snapshot_constraint_missing"
      ),
    /snapshot_identifier_truncation_collision/u
  );
});

test("snapshot has one overlength index and 44 overlength FKs", async () => {
  const source = await inspectMigrationSources();
  assert.equal(source.expectedIndexObjects.length, 252);
  assert.equal(
    source.expectedConstraintObjects.filter((obj) => obj.kind === "f").length,
    284
  );
  assert.equal(
    source.expectedIndexObjects.filter(
      (obj) => Buffer.byteLength(obj.name, "utf8") > 63
    ).length,
    1
  );
  assert.equal(
    source.expectedConstraintObjects.filter(
      (obj) => obj.kind === "f" && Buffer.byteLength(obj.name, "utf8") > 63
    ).length,
    44
  );
});
