export const PHASE15_M4_ROUND3_DATABASE = "immigration_ai_phase15_m1_test";
export const PHASE15_M4_ROUND3_ROLE = "phase15_m1_runner";
export const PHASE15_M4_ROUND3_SOCKET =
  "/home/rico/.local/state/immigration-ai/phase15-m1-socket";
export const PHASE15_M4_ROUND3_APPROVAL =
  "phase15-m4-round3-synthetic-acceptance-authorized";
export const PHASE15_M4_ROUND3_MIGRATION_APPROVAL =
  "phase15-m4-migration-0055-authorized";

export type Phase15M4Round3Environment = Record<string, string | undefined>;

function assertFixedDatabaseCoordinates(env: Phase15M4Round3Environment) {
  if (
    env.NODE_ENV !== "test" ||
    env.POSTGRES_URL !== `postgres:///${PHASE15_M4_ROUND3_DATABASE}` ||
    env.PGHOST !== PHASE15_M4_ROUND3_SOCKET ||
    env.PGPORT !== "55432" ||
    env.PGUSER !== PHASE15_M4_ROUND3_ROLE ||
    env.DATABASE_URL !== undefined
  ) {
    throw new Error("invalid_database_target");
  }

  const pgKeys = Object.keys(env).filter((key) => key.startsWith("PG"));
  if (pgKeys.some((key) => !["PGHOST", "PGPORT", "PGUSER"].includes(key))) {
    throw new Error("unexpected_postgres_environment");
  }

  const expectedSystemIdentifier =
    env.PHASE15_M4_EXPECTED_SYSTEM_IDENTIFIER ?? "";
  if (!/^\d{10,20}$/u.test(expectedSystemIdentifier)) {
    throw new Error("system_identifier_approval_required");
  }
  return { expectedSystemIdentifier };
}

export function assertPhase15M4Round3Environment(
  env: Phase15M4Round3Environment
): { ownerUserId: string; expectedSystemIdentifier: string } {
  if (env.PHASE15_M4_PG_ACCEPTANCE !== PHASE15_M4_ROUND3_APPROVAL) {
    throw new Error("synthetic_write_approval_required");
  }
  const { expectedSystemIdentifier } = assertFixedDatabaseCoordinates(env);
  const ownerUserId = env.PHASE15_M4_SYNTHETIC_OWNER_ID ?? "";
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      ownerUserId
    )
  ) {
    throw new Error("synthetic_owner_required");
  }
  return { expectedSystemIdentifier, ownerUserId };
}

export function assertPhase15M4Round3MigrationEnvironment(
  env: Phase15M4Round3Environment
): { expectedSystemIdentifier: string } {
  if (
    env.PHASE15_M4_MIGRATION_APPROVAL !== PHASE15_M4_ROUND3_MIGRATION_APPROVAL
  ) {
    throw new Error("migration_approval_required");
  }
  return assertFixedDatabaseCoordinates(env);
}
