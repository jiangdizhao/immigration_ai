import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertPhase15M4Round3Environment,
  assertPhase15M4Round3MigrationEnvironment,
  PHASE15_M4_ROUND3_APPROVAL,
  PHASE15_M4_ROUND3_DATABASE,
  PHASE15_M4_ROUND3_MIGRATION_APPROVAL,
  PHASE15_M4_ROUND3_ROLE,
  PHASE15_M4_ROUND3_SOCKET,
} from "./phase15-m4-round3-postgres-guard";

const valid = {
  NODE_ENV: "test",
  PHASE15_M4_PG_ACCEPTANCE: PHASE15_M4_ROUND3_APPROVAL,
  POSTGRES_URL: `postgres:///${PHASE15_M4_ROUND3_DATABASE}`,
  PGHOST: PHASE15_M4_ROUND3_SOCKET,
  PGPORT: "55432",
  PGUSER: PHASE15_M4_ROUND3_ROLE,
  PHASE15_M4_EXPECTED_SYSTEM_IDENTIFIER: "7654321098765432109",
  PHASE15_M4_SYNTHETIC_OWNER_ID: "11111111-1111-4111-8111-111111111111",
};

test("M4 round 3 guard accepts only the approved socket identity and explicit scope", () => {
  assert.deepEqual(assertPhase15M4Round3Environment(valid), {
    expectedSystemIdentifier: valid.PHASE15_M4_EXPECTED_SYSTEM_IDENTIFIER,
    ownerUserId: valid.PHASE15_M4_SYNTHETIC_OWNER_ID,
  });
});

test("M4 round 3 guard rejects TCP, alternate database and credentials aliases", () => {
  for (const override of [
    { PGHOST: "127.0.0.1" },
    {
      POSTGRES_URL:
        "postgres://phase15_m1_runner@localhost:5432/immigration_legal",
    },
    { DATABASE_URL: valid.POSTGRES_URL },
    { PGOPTIONS: "-c search_path=public" },
  ]) {
    assert.throws(
      () => assertPhase15M4Round3Environment({ ...valid, ...override }),
      /invalid_database_target|unexpected_postgres_environment/u
    );
  }
});

test("M4 round 3 guard requires the actual cluster identifier and synthetic owner", () => {
  assert.throws(
    () =>
      assertPhase15M4Round3Environment({
        ...valid,
        PHASE15_M4_EXPECTED_SYSTEM_IDENTIFIER: "",
      }),
    { message: "system_identifier_approval_required" }
  );
  assert.throws(
    () =>
      assertPhase15M4Round3Environment({
        ...valid,
        PHASE15_M4_SYNTHETIC_OWNER_ID: "not-a-uuid",
      }),
    { message: "synthetic_owner_required" }
  );
});

test("migration requires a separate explicit authorization", () => {
  assert.throws(() => assertPhase15M4Round3MigrationEnvironment(valid), {
    message: "migration_approval_required",
  });
  assert.deepEqual(
    assertPhase15M4Round3MigrationEnvironment({
      ...valid,
      PHASE15_M4_MIGRATION_APPROVAL: PHASE15_M4_ROUND3_MIGRATION_APPROVAL,
    }),
    { expectedSystemIdentifier: valid.PHASE15_M4_EXPECTED_SYSTEM_IDENTIFIER }
  );
});
