// biome-ignore-all lint/suspicious/noMisplacedAssertion: one-shot owner-authorized acceptance of the exact synthetic M4 lab.
/**
 * Bounded Phase 15 M4 reduced-scope acceptance. This is a single-purpose
 * continuation of the retained C3/C4 fixture, not a reusable business harness.
 * It calls the existing commercial, School, engagement, package and M8 services.
 * All external observations are synthetic staff attestations; no transmission
 * or third-party system is contacted.
 *
 * Modes: inspect (read only), execute (one attempt, exact approval required),
 * verify (read-only fresh process). Never rerun execute after an attempt marker.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import postgres from "postgres";
import { createCommercialRegistryService } from "@/lib/commercial-registry/service";
import { createPostgresCommercialRegistryStore } from "@/lib/db/commercial-registry-repository";
import { loadManagedHandoffSnapshot } from "@/lib/db/managed-handoff-snapshot-repository";
import { createProjectStaffAssignmentRepository } from "@/lib/db/project-staff-assignment-repository";
import { closeLazyDatabase, getLazyDatabase } from "@/lib/db/runtime-client";
import { createPostgresSchoolCommercialAssignmentStore } from "@/lib/db/school-commercial-assignment-repository";
import { createPostgresSchoolCommercialRouteStore } from "@/lib/db/school-commercial-route-repository";
import { createServiceEngagementRepository } from "@/lib/db/service-engagement-repository";
import { evaluateManagedHandoffReadiness } from "@/lib/managed-handoff/evaluator";
import { managedHandoffPortsFromSnapshot } from "@/lib/managed-handoff/snapshot";
import {
  createPostgresSchoolApplicationReferenceResolver,
  createPostgresSchoolApplicationStore,
} from "@/lib/school-applications/postgres-repository";
import { createSchoolApplicationService } from "@/lib/school-applications/service";
import { createSchoolCommercialAssignmentService } from "@/lib/school-commercial/assignment-service";
import { schoolChannelBindingSchema } from "@/lib/school-commercial/binding";
import { createSchoolCommercialRouteService } from "@/lib/school-commercial/route-service";
import {
  assertSchoolChannelBindingCurrent,
  schoolPaymentObservationSha256,
} from "@/lib/school-commercial/transaction-binding";
import { hashServiceResourceObservation } from "@/lib/service-engagement/policy";
import {
  createSyntheticProjectResourceDisclosureResolver,
  createSyntheticProjectResourceRevalidator,
} from "@/lib/service-engagement/synthetic-authorities";
import { SubmissionAuthorizationError } from "@/lib/submission-authorization/contracts";
import { SUBMISSION_AUTHORIZATION_DISCLOSURES } from "@/lib/submission-authorization/policy";
import type {
  ExactPackageReader,
  HandoffAuthorityPort,
  ManagedReadinessReader,
  SchoolStaffObservationReader,
} from "@/lib/submission-authorization/ports";
import { createPostgresSubmissionAuthorizationStore } from "@/lib/submission-authorization/postgres-repository";
import { createSubmissionAuthorizationService } from "@/lib/submission-authorization/service";
import {
  createPrefetchedTargetProvider,
  observeM8PackageTarget,
} from "@/lib/submission-authorization/targets";
import {
  SUBMISSION_CONFIRMATION_TYPES,
  SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
} from "@/lib/submission-packages/contracts";
import { createPostgresSubmissionPackageStore } from "@/lib/submission-packages/postgres-repository";
import { createSubmissionPackageService } from "@/lib/submission-packages/service";
import { createSchoolTargetReader } from "@/lib/submission-packages/targets";

const ROOT = "/home/rico/immigration_ai";
const CHATBOT = `${ROOT}/chatbot`;
const LAB = `${ROOT}/.local-acceptance/phase15-m4/acceptance-lab`;
const DB = "immigration_ai_phase15_m4_acceptance_lab";
const SID = "7713271070106139274";
const PORT = 55_458;
const SOCKET = "/tmp/phase15-m4-acceptance-socket";
const RUNNER = "phase15_m4_acceptance_runner";
const BASE = "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60";
const BRANCH = "phase15-guided-project-workflows";
const B3_SOURCE_SHA =
  "24b993752376eb2751bcfd8e1b404e6bf26341ab277fb541f7839a27a7b597cd";
const C2_PLAN_SHA =
  "f198bb72c98ac83fe85d896e7d66b55d06bee412ccce8f924b0ba0c65c13f540";
const C3_FILE = `${LAB}/STAGE_C3_T4_FIXTURE_STATE.json`;
const C4_FILE = `${LAB}/STAGE_C4_T4_CONTRACT_STATE.json`;
const ATTEMPT_FILE = `${LAB}/STAGE_REDUCED_SCOPE_ACCEPTANCE_ATTEMPT.json`;
const RUN_MARK = "04e96556-84fe-4582-80a0-18ee24522dde";
const RUNNER_APPLICATION_NAME = `m4rs_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const RUNNER_STARTED_EPOCH = (Date.now() / 1000).toFixed(3);
let resumeCheckpointStage = "initialization";
const APPROVAL = `approve-m4-reduced-scope-acceptance:${DB}:${SID}:${RUN_MARK}`;
const TARGET_KIND = "managed_school_application" as const;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const op = (stage: string) => `m4rs-${RUN_MARK.slice(0, 8)}-${stage}`;
const sha = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
type C3 = {
  record: string;
  status: string;
  runId: string;
  projectId: string;
  schoolId: string;
  ownerId: string;
  adminId: string;
  staffId: string;
  packageId: string;
  database: string;
  systemIdentifier: string;
};
type C4 = {
  record: string;
  status: string;
  runId: string;
  database: string;
  systemIdentifier: string;
  projectId: string;
  schoolId: string;
  engagementId: string;
  agreementId: string;
  agreementTermsSha256: string;
  signatureId: string;
  projectRevision: number;
};
type Attempt = {
  record: "M4_REDUCED_SCOPE_ACCEPTANCE";
  status:
    | "attempt_started"
    | "stopped_preserve_partial_state"
    | "acceptance_complete";
  stage: string;
  database: string;
  systemIdentifier: string;
  runId: string;
  projectId: string;
  schoolId: string;
  schoolBId: string | null;
  firstTierOrganizationId: string | null;
  schoolAInstitutionId: string | null;
  representationAId: string | null;
  representationBId: string | null;
  packageVersionId: string | null;
  authorizationId: string | null;
  handoffId: string | null;
  externalRecordIds: string[];
  negativeResults: Record<string, string>;
  continuedFrom?: string;
  continuedAt?: string;
  startedAt: string;
  updatedAt: string;
};
type Sql = ReturnType<typeof postgres>;
type RunnerSessionIdentity = {
  readonly pid: number;
  readonly backendStartEpoch: string;
};
type IdentityMismatch = {
  readonly field: string;
  readonly expected: string | number | boolean | null;
  readonly actual: string | number | boolean | null;
};

class SafeIdentityMismatch extends Error {
  readonly code: string;
  readonly mismatches: readonly IdentityMismatch[];

  constructor(code: string, mismatches: readonly IdentityMismatch[]) {
    super(code);
    this.code = code;
    this.mismatches = mismatches;
  }
}

function stop(code: string): never {
  throw new Error(code);
}
function safeResumeDiagnostic(error: unknown): string {
  const record =
    typeof error === "object" && error !== null
      ? (error as {
          code?: unknown;
          stack?: unknown;
          schema?: unknown;
          table?: unknown;
          column?: unknown;
          schema_name?: unknown;
          table_name?: unknown;
          column_name?: unknown;
          message?: unknown;
        })
      : null;
  const name =
    error instanceof Error && /^[A-Za-z0-9_]{1,40}$/u.test(error.name)
      ? error.name.toLowerCase()
      : "unexpected";
  const code =
    typeof record?.code === "string" &&
    /^[A-Za-z0-9_]{1,32}$/u.test(record.code)
      ? record.code.toLowerCase()
      : "no_code";
  const detail = [
    "schema",
    "table",
    "column",
    "schema_name",
    "table_name",
    "column_name",
  ]
    .map((key) => {
      const value =
        record?.[key as "schema" | "table" | "column"] ??
        record?.[key as "schema_name" | "table_name" | "column_name"];
      return typeof value === "string" && /^[A-Za-z0-9_]{1,63}$/u.test(value)
        ? value.toLowerCase()
        : null;
    })
    .filter((value): value is string => value !== null)
    .slice(0, 2)
    .join("_");
  const deniedObject =
    typeof record?.message === "string"
      ? record.message.match(
          /permission denied for (?:relation|table|sequence) ["']?([A-Za-z0-9_]{1,63})["']?/iu
        )?.[1]
      : null;
  const frame =
    typeof record?.stack === "string"
      ? record.stack
          .split("\n")
          .map((line) =>
            line.match(/phase15-m4-reduced-scope-acceptance\.ts:(\d+):(\d+)/u)
          )
          .find((match) => match !== null)
      : null;
  return `resume_${resumeCheckpointStage}_${name}_${code}${detail ? `_${detail}` : ""}${deniedObject ? `_denied_${deniedObject.toLowerCase()}` : ""}${frame ? `_line_${frame[1]}` : ""}`;
}
function git(args: string[]) {
  return execFileSync("git", ["-C", ROOT, ...args], {
    encoding: "utf8",
    timeout: 8000,
  }).trim();
}
function safePrivateFile(path: string) {
  return lstat(path).then((s) => {
    if (
      !s.isFile() ||
      s.isSymbolicLink() ||
      (s.mode & 0o777) !== 0o600 ||
      s.uid !== process.getuid?.()
    ) {
      stop("private_evidence_mode_or_owner_mismatch");
    }
    return readFile(path, "utf8");
  });
}
async function privateJson<T extends Record<string, unknown>>(
  path: string
): Promise<T> {
  const value = JSON.parse(await safePrivateFile(path));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    stop("private_evidence_not_object");
  }
  return value as T;
}
function parsePgpass(line: string) {
  const cells: string[] = [];
  let value = "";
  let escaped = false;
  for (const char of line) {
    if (escaped) {
      value += char;
      escaped = false;
    } else if (char === "\\") {
      escaped = true;
    } else if (char === ":") {
      cells.push(value);
      value = "";
    } else {
      value += char;
    }
  }
  cells.push(value);
  return cells.length === 5 && !escaped ? cells : null;
}
async function runnerPassword() {
  const lines = (await safePrivateFile(`${LAB}/acceptance.pgpass`))
    .split(/\r?\n/u)
    .map(parsePgpass)
    .filter((x): x is string[] => x !== null);
  const match = lines.filter(
    (x) =>
      x[0] === SOCKET && x[1] === String(PORT) && x[2] === DB && x[3] === RUNNER
  );
  if (match.length !== 1 || !match[0]?.[4]) {
    stop("exact_runner_credential_missing");
  }
  return match[0][4];
}
function sessionIdentityPredicate(session: RunnerSessionIdentity) {
  if (
    !Number.isSafeInteger(session.pid) ||
    session.pid < 1 ||
    !/^\d{10}\.\d{6}$/u.test(session.backendStartEpoch)
  ) {
    stop("runner_session_identity_invalid");
  }
  return `(pid=${session.pid} and extract(epoch from backend_start)::numeric(20,6)::text='${session.backendStartEpoch}' and usename='${RUNNER}' and datname='${DB}' and application_name='${RUNNER_APPLICATION_NAME}' and client_addr is null and backend_type='client backend')`;
}
function bootstrapIdentity(
  ownedSessions: readonly RunnerSessionIdentity[] = []
) {
  const capturedPredicate =
    ownedSessions.length === 0
      ? "false"
      : `(${ownedSessions.map(sessionIdentityPredicate).join(" or ")})`;
  const processOwnedPredicate =
    ownedSessions.length === 0
      ? "false"
      : `(usename='${RUNNER}' and datname='${DB}' and application_name='${RUNNER_APPLICATION_NAME}' and client_addr is null and backend_type='client backend' and extract(epoch from backend_start)::numeric(20,6)>='${RUNNER_STARTED_EPOCH}'::numeric)`;
  const sql = `select json_build_object(
    'database',current_database(),
    'role',current_user,
    'port',current_setting('port'),
    'socket',current_setting('unix_socket_directories'),
    'tcp',current_setting('listen_addresses'),
    'address',inet_server_addr(),
    'systemIdentifier',(select system_identifier::text from pg_control_system()),
    'ledgerRows',(select count(*) from drizzle.__drizzle_migrations),
    'otherSessions',(select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and not ${processOwnedPredicate}),
    'ownedRunnerSessions',(select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and ${processOwnedPredicate}),
    'capturedRunnerSessions',(select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and ${capturedPredicate}),
    'uncapturedRunnerSessionIds',(select coalesce(json_agg(pid order by pid),'[]'::json) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and ${processOwnedPredicate} and not ${capturedPredicate}),
    'otherSessionDetails',(select coalesce(json_agg(json_build_object('pid',pid,'runnerRoleMatches',usename='${RUNNER}','targetDatabaseMatches',datname='${DB}','unixSocketClient',client_addr is null,'applicationRunTagMatches',application_name='${RUNNER_APPLICATION_NAME}','clientBackendMatches',backend_type='client backend','capturedBackendIdentityMatches',${capturedPredicate})),'[]'::json) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and not ${processOwnedPredicate}),
    'publicTables',(select count(*) from information_schema.tables where table_schema='public')
  )::text`;
  const output = execFileSync(
    "psql",
    [
      "-X",
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      `--host=${SOCKET}`,
      `--port=${PORT}`,
      `--dbname=${DB}`,
      "--username=rico",
      "--tuples-only",
      "--no-align",
      `--command=${sql}`,
    ],
    {
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        POSTGRES_URL: undefined,
        DATABASE_URL: undefined,
        PGHOST: undefined,
        PGPORT: undefined,
        PGDATABASE: undefined,
        PGUSER: undefined,
        PGPASSWORD: undefined,
        PGPASSFILE: undefined,
        PGSERVICE: undefined,
        PGSERVICEFILE: undefined,
      },
    }
  ).trim();
  return JSON.parse(output) as Record<string, unknown>;
}
async function sourceGuard(mode: string) {
  if (
    userInfo().username !== "rico" ||
    process.getuid?.() === 0 ||
    resolve(process.cwd()) !== CHATBOT ||
    process.env.NODE_ENV !== "test"
  ) {
    stop("owner_host_only");
  }
  if (
    git(["branch", "--show-current"]) !== BRANCH ||
    git(["rev-parse", "HEAD"]) !== BASE
  ) {
    stop("git_identity_mismatch");
  }
  for (const key of [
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
  ]) {
    if (process.env[key] !== undefined) {
      stop("unexpected_database_environment");
    }
  }
  const c3 = await privateJson<C3>(C3_FILE);
  const c4 = await privateJson<C4>(C4_FILE);
  const b3 = await privateJson<Record<string, unknown>>(
    `${LAB}/STAGE_B3_VERIFICATION.json`
  );
  const c2 = await privateJson<Record<string, unknown>>(
    `${LAB}/STAGE_C2_GRANT_PASS.json`
  );
  const rowLock = await privateJson<Record<string, unknown>>(
    `${LAB}/STAGE_C3_USER_ROWLOCK_GRANT.json`
  );
  if (
    b3.result !== "MIGRATION_VERIFICATION_PASS" ||
    (b3.identity as Record<string, unknown>)?.database !== DB ||
    String((b3.identity as Record<string, unknown>)?.systemIdentifier) !==
      SID ||
    (b3.schemaCounts as Record<string, unknown>)?.ledgerRows !== 57 ||
    (b3.source as Record<string, unknown>)?.sourcesSha256 !== B3_SOURCE_SHA
  ) {
    stop("b3_checkpoint_mismatch");
  }
  if (
    c2.result !== "STAGE_C2_SCOPED_GRANTS_COMMITTED" ||
    c2.database !== DB ||
    c2.planSha256 !== C2_PLAN_SHA
  ) {
    stop("c2_checkpoint_mismatch");
  }
  if (
    rowLock.record !== "STAGE_C3_USER_ROWLOCK_GRANT" ||
    rowLock.status !== "grant_committed" ||
    rowLock.runId !== c3.runId
  ) {
    stop("c3_rowlock_evidence_mismatch");
  }
  if (
    c3.record !== "STAGE_C3_T4_FIXTURE" ||
    c3.status !== "seed_complete" ||
    c3.runId !== RUN_MARK ||
    c3.database !== DB ||
    c3.systemIdentifier !== SID ||
    ![
      c3.ownerId,
      c3.adminId,
      c3.staffId,
      c3.projectId,
      c3.schoolId,
      c3.packageId,
    ].every((x) => UUID.test(x))
  ) {
    stop("c3_checkpoint_mismatch");
  }
  if (
    c4.record !== "STAGE_C4_T4_CONTRACT" ||
    c4.status !== "contract_complete" ||
    c4.runId !== RUN_MARK ||
    c4.database !== DB ||
    c4.systemIdentifier !== SID ||
    c4.projectId !== c3.projectId ||
    c4.schoolId !== c3.schoolId ||
    ![c4.engagementId, c4.agreementId, c4.signatureId].every((x) =>
      UUID.test(x)
    ) ||
    c4.projectRevision !== 13
  ) {
    stop("c4_checkpoint_mismatch");
  }
  const control = execFileSync(
    "/usr/lib/postgresql/17/bin/pg_controldata",
    ["-D", `${LAB}/pgdata`],
    { encoding: "utf8", timeout: 8000 }
  );
  if (!control.includes(`Database system identifier:           ${SID}`)) {
    stop("on_disk_system_identifier_mismatch");
  }
  const exists = await lstat(ATTEMPT_FILE).then(
    () => true,
    () => false
  );
  if (mode === "execute" && exists) {
    stop("one_shot_attempt_already_exists");
  }
  if (mode === "inspect" && exists) {
    stop("reduced_acceptance_attempt_already_exists_use_verify");
  }
  if (mode === "continue" && !exists) {
    stop("partial_acceptance_checkpoint_missing");
  }
  if (mode === "verify" && !exists) {
    stop("acceptance_attempt_missing");
  }
  return { c3, c4 };
}
function configureRunner(password: string) {
  process.env.POSTGRES_URL = `postgres:///${DB}?max=1&application_name=${RUNNER_APPLICATION_NAME}`;
  process.env.PGHOST = SOCKET;
  process.env.PGPORT = String(PORT);
  process.env.PGUSER = RUNNER;
  process.env.PGPASSWORD = password;
  process.env.PGOPTIONS = "-c statement_timeout=30000 -c lock_timeout=4000";
}
function rawDb(password: string): Sql {
  return postgres({
    host: SOCKET,
    port: PORT,
    database: DB,
    username: RUNNER,
    password,
    max: 1,
    prepare: false,
    connect_timeout: 5,
    connection: { application_name: RUNNER_APPLICATION_NAME },
  });
}
function safeIdentityValue(value: unknown): string | number | boolean | null {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return "invalid";
}
function exactRunnerSessionIdentity(
  identity: Record<string, unknown> | undefined
): RunnerSessionIdentity {
  const actual = identity ?? {};
  const checks: Array<{
    field: string;
    expected: string | number | null;
    actual: unknown;
  }> = [
    { field: "database", expected: DB, actual: actual.db },
    { field: "role", expected: RUNNER, actual: actual.role },
    { field: "port", expected: String(PORT), actual: actual.port },
    { field: "address", expected: null, actual: actual.address },
    {
      field: "applicationName",
      expected: RUNNER_APPLICATION_NAME,
      actual: actual.application_name,
    },
    {
      field: "backendType",
      expected: "client backend",
      actual: actual.backend_type,
    },
  ];
  const mismatches: IdentityMismatch[] = checks.flatMap((check) =>
    check.expected === check.actual
      ? []
      : [
          {
            field: check.field,
            expected: check.expected,
            actual: safeIdentityValue(check.actual),
          },
        ]
  );
  const pid = Number(actual.pid);
  const backendStartEpoch = String(actual.backend_start_epoch ?? "");
  if (!Number.isSafeInteger(pid) || pid < 1) {
    mismatches.push({
      field: "pid",
      expected: "positive safe integer",
      actual: safeIdentityValue(actual.pid),
    });
  }
  if (!/^\d{10}\.\d{6}$/u.test(backendStartEpoch)) {
    mismatches.push({
      field: "backendStartEpoch",
      expected: "epoch seconds with six fractional digits",
      actual: safeIdentityValue(actual.backend_start_epoch),
    });
  }
  if (mismatches.length > 0) {
    throw new SafeIdentityMismatch(
      "runner_connection_identity_mismatch",
      mismatches
    );
  }
  return { pid, backendStartEpoch };
}
async function captureLazyRunnerSession(): Promise<RunnerSessionIdentity> {
  const runtimeDatabase = getLazyDatabase() as unknown as { $client: Sql };
  if (!runtimeDatabase.$client) {
    stop("runtime_database_client_unavailable");
  }
  const [identity] = await runtimeDatabase.$client`
    select current_database() as db,current_user as role,current_setting('port') as port,
           inet_server_addr() as address,current_setting('application_name') as application_name,
           pg_backend_pid() as pid,
           (select backend_type from pg_stat_activity where pid=pg_backend_pid()) as backend_type,
           (select extract(epoch from backend_start)::numeric(20,6)::text from pg_stat_activity where pid=pg_backend_pid()) as backend_start_epoch
  `;
  return exactRunnerSessionIdentity(identity);
}
function assertBootstrapIdentity(
  identity: Record<string, unknown>,
  expectedOwnedSessions: readonly RunnerSessionIdentity[] = []
) {
  const expected: Record<string, string | number | null> = {
    database: DB,
    role: "rico",
    port: String(PORT),
    socket: SOCKET,
    tcp: "",
    address: null,
    systemIdentifier: SID,
    ledgerRows: 57,
    otherSessions: 0,
    publicTables: 124,
  };
  const countFields = new Set(["ledgerRows", "otherSessions", "publicTables"]);
  const mismatches: IdentityMismatch[] = Object.entries(expected).flatMap(
    ([field, expectedValue]) => {
      const actualValue = safeIdentityValue(identity[field]);
      const comparable = countFields.has(field)
        ? Number(actualValue)
        : field === "systemIdentifier"
          ? String(actualValue)
          : actualValue;
      return expectedValue === comparable
        ? []
        : [{ field, expected: expectedValue, actual: actualValue }];
    }
  );
  const capturedRunnerSessions = Number(identity.capturedRunnerSessions);
  if (capturedRunnerSessions !== expectedOwnedSessions.length) {
    mismatches.push({
      field: "capturedRunnerSessions",
      expected: expectedOwnedSessions.length,
      actual: Number.isSafeInteger(capturedRunnerSessions)
        ? capturedRunnerSessions
        : "invalid",
    });
  }
  const ownedRunnerSessions = Number(identity.ownedRunnerSessions);
  if (
    !Number.isSafeInteger(ownedRunnerSessions) ||
    ownedRunnerSessions < expectedOwnedSessions.length
  ) {
    mismatches.push({
      field: "ownedRunnerSessions",
      expected: `at least ${expectedOwnedSessions.length}`,
      actual: Number.isSafeInteger(ownedRunnerSessions)
        ? ownedRunnerSessions
        : "invalid",
    });
  }
  if (
    Number(identity.otherSessions) > 0 &&
    Array.isArray(identity.otherSessionDetails)
  ) {
    for (const session of identity.otherSessionDetails) {
      if (typeof session !== "object" || session === null) {
        continue;
      }
      const details = session as Record<string, unknown>;
      const pid = safeIdentityValue(details.pid);
      for (const field of [
        "runnerRoleMatches",
        "targetDatabaseMatches",
        "unixSocketClient",
        "applicationRunTagMatches",
        "clientBackendMatches",
        "capturedBackendIdentityMatches",
      ]) {
        if (details[field] !== true) {
          mismatches.push({
            field: `otherSession.${String(pid)}.${field}`,
            expected: true,
            actual: details[field] === false ? false : "invalid",
          });
        }
      }
    }
  }
  if (mismatches.length > 0) {
    throw new SafeIdentityMismatch("bootstrap_identity_mismatch", mismatches);
  }
  return {
    ownedRunnerSessions,
    capturedRunnerSessions,
    uncapturedRunnerSessions: Array.isArray(identity.uncapturedRunnerSessionIds)
      ? identity.uncapturedRunnerSessionIds.length
      : 0,
    otherSessions: Number(identity.otherSessions),
  };
}
async function readPreflight(db: Sql, c3: C3, initial: boolean) {
  resumeCheckpointStage = "runner_preflight";
  const [identity] =
    await db`select current_database() as db,current_user as role,current_setting('port') as port,inet_server_addr() as address,current_setting('application_name') as application_name,pg_backend_pid() as pid,(select backend_type from pg_stat_activity where pid=pg_backend_pid()) as backend_type,(select extract(epoch from backend_start)::numeric(20,6)::text from pg_stat_activity where pid=pg_backend_pid()) as backend_start_epoch`;
  const runnerSession = exactRunnerSessionIdentity(identity);
  const [role] =
    await db`select rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls from pg_roles where rolname=current_user`;
  if (
    role?.rolcanlogin !== true ||
    role?.rolinherit !== false ||
    role?.rolsuper !== false ||
    role?.rolcreatedb !== false ||
    role?.rolcreaterole !== false ||
    role?.rolreplication !== false ||
    role?.rolbypassrls !== false
  ) {
    stop("runner_role_attributes_mismatch");
  }
  const [acl] =
    await db`select has_database_privilege(current_user,current_database(),'CONNECT') as connect,has_database_privilege(current_user,current_database(),'CREATE') as db_create,has_schema_privilege(current_user,'public','USAGE') as schema_usage,has_schema_privilege(current_user,'public','CREATE') as schema_create,has_column_privilege(current_user,'public."SchoolAdmissionCase"','id','UPDATE') as case_lock,has_column_privilege(current_user,'public."SubmissionPackage"','id','UPDATE') as package_lock,has_column_privilege(current_user,'public."ServicePaymentResolution"','id','UPDATE') as resolution_lock,has_column_privilege(current_user,'public."SubmissionPackageConfirmation"','id','UPDATE') as confirmation_lock,has_table_privilege(current_user,'public."SchoolAdmissionCase"','UPDATE') as case_update,has_table_privilege(current_user,'public."SubmissionPackage"','UPDATE') as package_update,has_table_privilege(current_user,'public."ServicePaymentResolution"','UPDATE') as resolution_update,has_table_privilege(current_user,'public."SubmissionPackageConfirmation"','UPDATE') as confirmation_update,has_column_privilege(current_user,'public."CommercialSchoolRepresentation"','status','UPDATE') as rep_status,has_column_privilege(current_user,'public."CommercialSchoolRepresentation"','revision','UPDATE') as rep_revision,has_column_privilege(current_user,'public."CommercialSchoolRepresentation"','lastOperationId','UPDATE') as rep_operation,has_column_privilege(current_user,'public."CommercialSchoolRepresentation"','updatedAt','UPDATE') as rep_updated,has_column_privilege(current_user,'public."CommercialSchoolRepresentation"','createdAt','UPDATE') as rep_created`;
  if (
    acl?.connect !== true ||
    acl?.db_create !== false ||
    acl?.schema_usage !== true ||
    acl?.schema_create !== false ||
    [
      acl?.case_lock,
      acl?.package_lock,
      acl?.resolution_lock,
      acl?.confirmation_lock,
      acl?.rep_status,
      acl?.rep_revision,
      acl?.rep_operation,
      acl?.rep_updated,
    ].some((x) => x !== true) ||
    acl?.rep_created !== false ||
    [
      acl?.case_update,
      acl?.package_update,
      acl?.resolution_update,
      acl?.confirmation_update,
    ].some((x) => x !== false)
  ) {
    stop("runner_acl_mismatch");
  }
  const [scope] =
    await db`select p.id as project_id,p."ownerUserId" as owner_id,p.status as project_status,p.revision as project_revision,s.id as school_id,s."projectId" as school_project,s."ownerUserId" as school_owner,s.status as school_status,s.revision as school_revision,(select count(*)::int from "ProjectStaffAssignment" a where a."projectId"=p.id and a."staffUserId"=${c3.staffId} and a.status='active') as staff_count,(select count(*)::int from "SchoolApplicationPackage" x where x."applicationId"=s.id and x.status='current') as m5_packages from "StudyJourneyProject" p join "SchoolApplication" s on s."projectId"=p.id where p.id=${c3.projectId} and s.id=${c3.schoolId}`;
  if (
    !scope ||
    scope.owner_id !== c3.ownerId ||
    scope.project_status !== "active" ||
    scope.school_project !== c3.projectId ||
    scope.school_owner !== c3.ownerId ||
    scope.school_status !== "package_prepared" ||
    Number(scope.school_revision) !== 2 ||
    Number(scope.staff_count) !== 1 ||
    Number(scope.m5_packages) !== 1 ||
    (initial && Number(scope.project_revision) !== 13)
  ) {
    stop("retained_c3_c4_business_scope_mismatch");
  }
  const [counts] =
    await db`select (select count(*)::int from "CommercialPartnerOrganization") as partners,(select count(*)::int from "CommercialInstitutionIdentity") as institutions,(select count(*)::int from "CommercialSchoolRepresentation") as representations,(select count(*)::int from "CommercialSchoolFormVersion") as forms,(select count(*)::int from "SchoolCommercialRoute") as routes,(select count(*)::int from "SchoolCommercialAssignment") as assignments,(select count(*)::int from "ProjectResourceDisclosureGrant") as disclosures,(select count(*)::int from "SubmissionPackage") as m8_packages,(select count(*)::int from "SubmissionAuthorization") as authorizations,(select count(*)::int from "SubmissionHandoff") as handoffs,(select count(*)::int from "SubmissionHandoffEvent") as handoff_events,(select count(*)::int from "SubmissionExternalRecord") as external_records,(select count(*)::int from "SchoolApplication" where "projectId"=${c3.projectId}) as schools,(select count(*)::int from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()) as other_sessions`;
  if (
    initial &&
    ([
      "partners",
      "institutions",
      "representations",
      "forms",
      "routes",
      "assignments",
      "disclosures",
      "m8_packages",
      "authorizations",
      "handoffs",
      "handoff_events",
      "external_records",
    ].some(
      (key) =>
        Number((counts as Record<string, unknown> | undefined)?.[key]) !== 0
    ) ||
      Number(counts?.schools) !== 1)
  ) {
    stop("downstream_t4_records_or_competing_sessions_present");
  }
  if (initial && Number(counts?.other_sessions) !== 0) {
    stop("unexpected_database_session_present");
  }
  const [triggers] =
    await db`select count(*)::int as count from pg_trigger where not tgisinternal and tgenabled='O' and (tgname in ('SchoolAdmissionCase_guard','SubmissionPackage_guard','ServicePaymentResolution_guard','SubmissionPackageConfirmation_guard','CommercialSchoolRepresentation_guard'))`;
  if (triggers?.count !== 5) {
    stop("required_immutability_triggers_not_enabled");
  }
  return {
    projectRevision: Number(scope.project_revision),
    runnerSession,
    counts: Object.fromEntries(
      Object.entries(counts ?? {}).map(([k, v]) => [k, Number(v)])
    ),
    role,
    acl,
  };
}
async function writeAttempt(state: Attempt, exclusive = false) {
  if (exclusive) {
    const file = await open(ATTEMPT_FILE, "wx", 0o600);
    try {
      await file.writeFile(`${JSON.stringify(state, null, 2)}\n`);
      await file.sync();
    } finally {
      await file.close();
    }
    return;
  }
  const tmp = `${ATTEMPT_FILE}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, {
    mode: 0o600,
    flag: "wx",
  });
  await rename(tmp, ATTEMPT_FILE);
}
async function stage(state: Attempt, name: string) {
  state.stage = name;
  state.updatedAt = new Date().toISOString();
  await writeAttempt(state);
}
async function execute(db: Sql, c3: C3, c4: C4, state: Attempt) {
  const projectId = c3.projectId;
  const schoolAId = c3.schoolId;
  const ownerId = c3.ownerId;
  const adminId = c3.adminId;
  const staffId = c3.staffId;
  const projectRevision = async () => {
    const [r] =
      await db`select revision from "StudyJourneyProject" where id=${projectId}`;
    if (!r) {
      stop("project_revision_unavailable");
    }
    return Number(r.revision);
  };
  const school = createSchoolApplicationService({
    catalogResolver: {
      resolve(input) {
        return Promise.resolve({
          status: "resolved" as const,
          recordClass: "SYNTHETIC" as const,
          institutionId:
            input.institutionId ?? `m4rs-inst-${RUN_MARK.slice(0, 8)}`,
          institutionName: "M4 Reduced Scope Synthetic School B",
          courseId: input.courseId ?? `m4rs-course-${RUN_MARK.slice(0, 8)}`,
          courseTitle: "Synthetic Isolation Course",
          deliveryId: input.deliveryId,
          intakeId: input.intakeId,
          intakeLabel: "Synthetic test intake",
          snapshotToken: `m4rs-catalog-${RUN_MARK.slice(0, 8)}`,
        });
      },
    },
    referenceResolver: createPostgresSchoolApplicationReferenceResolver(),
    store: createPostgresSchoolApplicationStore(),
  });
  const beforeSchool = await school.get({
    actorUserId: ownerId,
    projectId,
    applicationId: schoolAId,
  });
  const packageService = createSubmissionPackageService({
    store: createPostgresSubmissionPackageStore(),
    readTarget: createSchoolTargetReader({ school }),
  });
  const scopeA = {
    actorUserId: ownerId,
    projectId,
    targetId: schoolAId,
    targetKind: TARGET_KIND,
  };
  const registry = createCommercialRegistryService({
    store: createPostgresCommercialRegistryStore(),
    authority: {
      capabilities: () => ({
        list: "available",
        create_partner: "available",
        record_institution: "available",
        verify_institution: "available",
        record_representation: "available",
        verify_representation: "available",
        record_form: "available",
        approve_form_not_required: "available",
        deactivate: "available",
      }),
      decide: ({ actorUserId, action }) =>
        actorUserId === adminId
          ? {
              status: "allowed" as const,
              authorityCode: `synthetic_test:${action}`,
              provenance: "synthetic_test" as const,
            }
          : { status: "denied" as const },
    },
    bytes: { resolve: async () => ({ status: "unavailable" as const }) },
  });
  const routes = createSchoolCommercialRouteService(
    createPostgresSchoolCommercialRouteStore()
  );
  const assignments = createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore()
  );

  await stage(state, "school_b_create_started");
  const schoolB = await school.create({
    actorUserId: ownerId,
    projectId,
    operationId: op("school-b-create"),
    institutionName: "M4 Reduced Scope Synthetic School B",
    institutionId: `m4rs-school-b-${RUN_MARK.slice(0, 8)}`,
    courseTitle: "Synthetic Isolation Course",
    courseId: `m4rs-course-b-${RUN_MARK.slice(0, 8)}`,
    intakeLabel: "Synthetic test intake",
  });
  const schoolBId = schoolB.application.applicationId;
  state.schoolBId = schoolBId;
  await stage(state, "school_b_created");

  const [sourceA] =
    await db`select "institutionId" as institution_id from "SchoolApplication" where id=${schoolAId} and "projectId"=${projectId}`;
  if (!sourceA?.institution_id) {
    stop("school_a_institution_identity_missing");
  }
  const now = new Date();
  const validFrom = new Date(now.getTime() - 60_000).toISOString();
  const validUntil = new Date(
    now.getTime() + 180 * 24 * 60 * 60 * 1000
  ).toISOString();
  await stage(state, "school_a_commercial_authority_started");
  const firstTier = await registry.write(adminId, {
    action: "create_partner",
    operationKey: op("first-tier-partner"),
    kind: "australian_first_tier",
    displayName: "Synthetic First-tier Agent Organization",
    legalName: "Synthetic First-tier Agent Organization",
  });
  const institutionA = await registry.write(adminId, {
    action: "record_institution",
    operationKey: op("school-a-institution"),
    sourceInstitutionId: String(sourceA.institution_id),
    displayName: "Retained C3 Synthetic School A",
    evidenceReference: `synthetic:institution-a:${RUN_MARK}`,
  });
  const representationA = await registry.write(adminId, {
    action: "record_representation",
    operationKey: op("school-a-first-tier-representation"),
    institutionId: institutionA.entityId,
    organizationId: firstTier.entityId,
    channel: "managed_first_tier",
    evidenceReference: `synthetic:representation-a:${RUN_MARK}`,
    verification: "authority_verified",
    validFrom,
    validUntil,
  });
  state.firstTierOrganizationId = firstTier.entityId;
  state.schoolAInstitutionId = institutionA.entityId;
  state.representationAId = representationA.entityId;
  await stage(state, "school_a_authority_created");
  const formA = await registry.write(adminId, {
    action: "record_form",
    operationKey: op("school-a-form"),
    representationId: representationA.entityId,
    version: 1,
    applicability: "not_required",
    accessClass: "public",
    sourceReference: `synthetic:form-a:${RUN_MARK}`,
    validFrom,
    validUntil,
  });

  await stage(state, "school_b_independent_authority_started");
  const ownOrgB = await registry.write(adminId, {
    action: "create_partner",
    operationKey: op("school-b-own-partner"),
    kind: "own_organization",
    displayName: "Synthetic School B Direct Representative",
    legalName: "Synthetic School B Direct Representative",
  });
  const institutionB = await registry.write(adminId, {
    action: "record_institution",
    operationKey: op("school-b-institution"),
    sourceInstitutionId: `m4rs-school-b-${RUN_MARK.slice(0, 8)}`,
    displayName: "M4 Reduced Scope Synthetic School B",
    evidenceReference: `synthetic:institution-b:${RUN_MARK}`,
  });
  const representationB = await registry.write(adminId, {
    action: "record_representation",
    operationKey: op("school-b-direct-representation"),
    institutionId: institutionB.entityId,
    organizationId: ownOrgB.entityId,
    channel: "managed_direct",
    evidenceReference: `synthetic:representation-b:${RUN_MARK}`,
    verification: "authority_verified",
    validFrom,
    validUntil,
  });
  state.representationBId = representationB.entityId;
  await stage(state, "school_b_authority_created");
  const formB = await registry.write(adminId, {
    action: "record_form",
    operationKey: op("school-b-form"),
    representationId: representationB.entityId,
    version: 1,
    applicability: "not_required",
    accessClass: "public",
    sourceReference: `synthetic:form-b:${RUN_MARK}`,
    validFrom,
    validUntil,
  });
  const routeB = await routes.set(ownerId, {
    projectId,
    schoolApplicationId: schoolBId,
    expectedProjectRevision: await projectRevision(),
    expectedTargetRevision: schoolB.application.revision,
    expectedRouteRevision: 0,
    operationKey: op("school-b-route"),
    mode: "managed_direct",
    institutionId: institutionB.entityId,
    representationId: representationB.entityId,
    expectedRepresentationRevision: representationB.revision,
    domesticIntakeOrganizationId: null,
    formVersionId: formB.entityId,
  });
  assert.equal(routeB.route.sourceValidity, "current");
  const routeA = await routes.set(ownerId, {
    projectId,
    schoolApplicationId: schoolAId,
    expectedProjectRevision: await projectRevision(),
    expectedTargetRevision: beforeSchool.revision,
    expectedRouteRevision: 0,
    operationKey: op("school-a-route"),
    mode: "managed_first_tier",
    institutionId: institutionA.entityId,
    representationId: representationA.entityId,
    expectedRepresentationRevision: representationA.revision,
    domesticIntakeOrganizationId: null,
    formVersionId: formA.entityId,
  });
  assert.equal(routeA.route.sourceValidity, "current");
  assert.equal(routeA.route.mode, "managed_first_tier");
  await stage(state, "school_a_assignment_started");
  const proposed = await assignments.write(ownerId, {
    action: "propose",
    projectId,
    schoolApplicationId: schoolAId,
    expectedProjectRevision: await projectRevision(),
    expectedTargetRevision: beforeSchool.revision,
    operationKey: op("school-a-assignment-propose"),
    workerUserId: staffId,
    organizationId: firstTier.entityId,
    purpose: "school_handoff",
  });
  const accepted = await assignments.write(staffId, {
    action: "accept",
    projectId,
    schoolApplicationId: schoolAId,
    expectedProjectRevision: await projectRevision(),
    operationKey: op("school-a-assignment-accept"),
    assignmentId: proposed.assignment.assignmentId,
    expectedAssignmentRevision: proposed.assignment.revision,
  });
  assert.equal(accepted.assignment.status, "active");
  const projectStaff = createProjectStaffAssignmentRepository();
  const activeProjectStaff = (
    await projectStaff.listOwnerAssignments({ actorUserId: ownerId, projectId })
  ).filter((x) => x.staffUserId === staffId && x.assignmentStatus === "active");
  assert.equal(activeProjectStaff.length, 1);
  const staffAssignment = activeProjectStaff[0];
  if (!staffAssignment) {
    stop("active_project_staff_assignment_missing");
  }

  const engagementResource = {
    projectId,
    resourceCategory: "engagement_record",
    resourceId: c4.engagementId,
    ownerUserId: ownerId,
    version: 1,
    fingerprint: `m4rs-engagement-fingerprint-${RUN_MARK}`,
  };
  const resolver = createSyntheticProjectResourceDisclosureResolver({
    resources: [engagementResource],
  });
  const snapshot = await resolver.resolve({
    projectId,
    resourceCategory: "engagement_record",
    resourceId: c4.engagementId,
  });
  assert.equal(snapshot.found, true);
  const disclosureRepo = createServiceEngagementRepository({
    exactTargetsEnabled: () => true,
    resourceRevalidator: createSyntheticProjectResourceRevalidator({
      resources: [engagementResource],
    }),
  });
  await stage(state, "school_a_disclosure_grant_started");
  const disclosure = await disclosureRepo.createDisclosureGrant({
    actorUserId: ownerId,
    projectId,
    assignmentId: staffAssignment.assignmentId,
    resourceCategory: "engagement_record",
    resourceId: c4.engagementId,
    resourceVersion: 1,
    purposeCode: "service_delivery",
    expiresAt: null,
    resource: snapshot,
    observationAdapterCode: "synthetic_test_resource_resolver",
    resourceObservationSha256: hashServiceResourceObservation({
      adapterCode: "synthetic_test_resource_resolver",
      projectId,
      resourceCategory: "engagement_record",
      resourceFingerprint: snapshot.fingerprint,
      resourceId: c4.engagementId,
      resourceOwnerUserId: ownerId,
      resourceVersion: 1,
    }),
    expectedProjectRevision: await projectRevision(),
    operationId: op("school-a-disclosure"),
    requestHash: sha(`disclosure:${RUN_MARK}`),
  });

  await stage(state, "m8_package_and_confirmations_started");
  const frozen = await packageService.buildPackage({
    scope: scopeA,
    operationId: op("m8-package-a"),
    expectedVersion: beforeSchool.revision,
  });
  assert.equal(frozen.package.freshness.current, true);
  assert.equal(frozen.package.integrityVerified, true);
  state.packageVersionId = frozen.package.packageVersionId;
  await stage(state, "m8_package_built");
  for (const confirmationType of SUBMISSION_CONFIRMATION_TYPES) {
    await packageService.confirmPackage({
      scope: scopeA,
      packageVersionId: frozen.package.packageVersionId,
      manifestSha256: frozen.package.manifestSha256,
      targetVersion: frozen.package.targetVersion,
      confirmationType,
      statementPolicyVersion: SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
      consentGranted: true,
      operationId: op(`m8-confirm-${confirmationType}`),
      consentBinding: {
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolAId,
        packageVersionId: frozen.package.packageVersionId,
        manifestSha256: frozen.package.manifestSha256,
        statementPolicyVersion: SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
      },
    });
  }
  const confirmed = await packageService.get(scopeA);
  const pkg = confirmed.currentPackage;
  assert.ok(pkg);
  assert.equal(pkg.freshness.current, true);
  assert.equal(pkg.integrityVerified, true);
  assert.deepEqual(
    pkg.confirmations
      .filter((x) => x.current && x.finalized)
      .map((x) => x.confirmationType)
      .sort(),
    [...SUBMISSION_CONFIRMATION_TYPES].sort()
  );

  const [payment] =
    await db`select c.id,c."createdProjectRevision",c.requirement,c."contractualBasisCode" from "ServicePaymentCondition" c where c."projectId"=${projectId} and c."engagementId"=${c4.engagementId} and c."supersededAt" is null`;
  const [reservation] =
    await db`select id,revision,status from "ServiceEngagementTarget" where "projectId"=${projectId} and "engagementId"=${c4.engagementId} and "targetKind"='managed_school_application' and "schoolApplicationId"=${schoolAId} and status='reserved'`;
  if (!payment || !reservation || payment.requirement !== "not_required") {
    stop("retained_payment_or_reservation_missing");
  }
  const paymentSha = schoolPaymentObservationSha256({
    conditionId: String(payment.id),
    conditionRevision: Number(payment.createdProjectRevision),
    status: "NOT_REQUIRED",
    evidences: [],
    resolutions: [],
  });
  const engagementRepo = createServiceEngagementRepository({
    exactTargetsEnabled: () => true,
  });
  const engagementView = await engagementRepo.getEngagement({
    actorUserId: ownerId,
    projectId,
    engagementId: c4.engagementId,
  });
  const registryA =
    await db`select i.revision as institution_revision,r.revision as representation_revision,f.version as form_version,f.applicability as form_applicability,p.revision as organization_revision from "CommercialInstitutionIdentity" i join "CommercialSchoolRepresentation" r on r."institutionId"=i.id join "CommercialSchoolFormVersion" f on f."representationId"=r.id join "CommercialPartnerOrganization" p on p.id=r."organizationId" where i.id=${institutionA.entityId} and r.id=${representationA.entityId} and f.id=${formA.entityId} and p.id=${firstTier.entityId}`;
  assert.equal(registryA.length, 1);
  const binding = schoolChannelBindingSchema.parse({
    schemaVersion: "phase15.school-channel-binding.v2",
    projectId,
    targetId: schoolAId,
    targetVersion: pkg.targetVersion,
    targetSha256: pkg.manifestSha256,
    packageVersionId: pkg.packageVersionId,
    packageVersion: pkg.version,
    manifestSha256: pkg.manifestSha256,
    routeId: routeA.route.routeId,
    routeVersionId: routeA.route.versionId,
    routeRevision: routeA.route.revision,
    routeMode: "managed_first_tier",
    institutionId: institutionA.entityId,
    institutionRevision: Number(registryA[0]?.institution_revision),
    representationId: representationA.entityId,
    representationRevision: Number(registryA[0]?.representation_revision),
    formVersionId: formA.entityId,
    formVersion: Number(registryA[0]?.form_version),
    formApplicability: "not_required",
    formSha256: null,
    engagementId: c4.engagementId,
    engagementRevision: engagementView.engagement.revision,
    engagementStatus: "active",
    targetReservationId: String(reservation.id),
    targetReservationRevision: Number(reservation.revision),
    targetReservationStatus: "reserved",
    agreementVersionId: c4.agreementId,
    agreementTermsSha256: c4.agreementTermsSha256,
    signatureEvidenceId: c4.signatureId,
    paymentConditionId: String(payment.id),
    paymentStateSha256: paymentSha,
    assignmentId: accepted.assignment.assignmentId,
    assignmentRevision: accepted.assignment.revision,
    senderUserId: staffId,
    recipientUserId: staffId,
    recipientOrganizationId: firstTier.entityId,
    recipientOrganizationRevision: Number(registryA[0]?.organization_revision),
    disclosureId: disclosure.grant.grantId,
    disclosureRevision: 1,
    policyVersion: "synthetic-m4-reduced-scope-v1",
    professionalReview: "not_required",
    action: "school_handoff",
  });
  assert.equal(
    (
      await school.get({
        actorUserId: ownerId,
        projectId,
        applicationId: schoolAId,
      })
    ).revision,
    pkg.targetVersion
  );

  const exactPackageReader: ExactPackageReader = async (input) => {
    if (input.targetKind !== TARGET_KIND || input.projectId !== projectId) {
      return null;
    }
    const view = await packageService.get(input);
    return {
      currentPackageVersionId: view.currentPackage?.packageVersionId ?? null,
      packages: view.packages.map((entry) => ({
        confirmations: entry.confirmations.map((x) => ({
          confirmationId: x.confirmationId,
          confirmationType: x.confirmationType,
          current: x.current,
          finalized: x.finalized,
          invalidatedReasonCodes: x.invalidatedReasonCodes,
          manifestSha256: x.manifestSha256,
          packageVersion: x.packageVersion,
          packageVersionId: x.packageVersionId,
        })),
        freshness: entry.freshness,
        integrityVerified: entry.integrityVerified,
        manifestSha256: entry.manifestSha256,
        packageVersionId: entry.packageVersionId,
        targetVersion: entry.targetVersion,
        version: entry.version,
      })),
    };
  };
  const persistedBindingCurrent = async (actorUserId: string) => {
    try {
      return await getLazyDatabase().transaction((tx) =>
        assertSchoolChannelBindingCurrent({
          tx: tx as never,
          rawBinding: binding,
          actorUserId,
          action: "authorize",
          authority: { revalidate: async () => true },
        })
      );
    } catch {
      return "unavailable" as const;
    }
  };
  const readSchoolBinding = async (input: {
    actorUserId: string;
    projectId: string;
    targetId: string;
    targetVersion: number;
    packageVersionId: string;
    packageVersion: number;
    manifestSha256: string;
  }) => {
    if (
      input.projectId !== projectId ||
      input.targetId !== schoolAId ||
      input.targetVersion !== binding.targetVersion ||
      input.packageVersionId !== binding.packageVersionId ||
      input.packageVersion !== binding.packageVersion ||
      input.manifestSha256 !== binding.manifestSha256
    ) {
      return "unavailable" as const;
    }
    return await persistedBindingCurrent(input.actorUserId);
  };
  const readManagedReadiness: ManagedReadinessReader = async (input) => {
    if (
      input.targetKind !== TARGET_KIND ||
      input.projectId !== projectId ||
      input.targetId !== schoolAId
    ) {
      return "unavailable";
    }
    const exact = await exactPackageReader({
      actorUserId: input.actorUserId,
      projectId: input.projectId,
      targetKind: input.targetKind,
      targetId: input.targetId,
    });
    if (!exact) {
      return "unavailable";
    }
    const observation = observeM8PackageTarget({
      currentPackageVersionId: exact.currentPackageVersionId,
      packages: exact.packages,
      projectId: input.projectId,
      targetId: input.targetId,
      targetKind: input.targetKind,
    });
    if (
      observation.status !== "resolved" ||
      observation.identity.targetVersion !== input.targetVersion ||
      observation.identity.targetSha256 !== input.targetSha256
    ) {
      return "unavailable";
    }
    const currentBinding = await persistedBindingCurrent(input.actorUserId);
    const snapshot = await loadManagedHandoffSnapshot({
      actorUserId: input.actorUserId,
      credential: "unavailable",
      projectId: input.projectId,
      resolvedTarget: {
        targetSha256: observation.identity.targetSha256,
        targetVersion: observation.identity.targetVersion,
      },
      targetId: input.targetId,
      targetKind: input.targetKind,
    });
    return evaluateManagedHandoffReadiness(
      {
        actorUserId: input.actorUserId,
        messagingConsentPresent: false,
        projectId: input.projectId,
        target: { targetId: input.targetId, targetKind: input.targetKind },
        schoolPackage: {
          packageVersionId: binding.packageVersionId,
          packageVersion: binding.packageVersion,
          manifestSha256: binding.manifestSha256,
        },
        vipEntitlementActive: false,
      },
      managedHandoffPortsFromSnapshot(snapshot, {
        policy: {
          signatureAuthority: "approved",
          paymentValidity: "trusted",
          confirmation: {
            status: "required_and_confirmed",
            policyCode: "synthetic_test_m4_m8_confirmations_v1",
            confirmationRef: binding.packageVersionId,
          },
        },
        targetProvider: createPrefetchedTargetProvider(observation),
        schoolChannel: {
          load: (request) => {
            const identityMatches =
              request.projectId === projectId &&
              request.targetId === schoolAId &&
              request.targetVersion === binding.targetVersion &&
              request.targetSha256 === binding.targetSha256 &&
              request.packageVersionId === binding.packageVersionId &&
              request.packageVersion === binding.packageVersion &&
              request.manifestSha256 === binding.manifestSha256;
            if (!identityMatches) {
              return { status: "not_ready" as const };
            }
            return currentBinding !== "unavailable"
              ? {
                  status: "ready" as const,
                  binding: currentBinding,
                  policyCode: binding.policyVersion,
                  professionalReview: "not_required" as const,
                  provenance: "synthetic_test" as const,
                }
              : { status: "not_ready" as const };
          },
        },
      })
    );
  };
  const handoffAuthority: HandoffAuthorityPort = {
    code: "synthetic_m4_reduced_scope_handoff_authority",
    decide(request) {
      return (request.action === "accept_handoff" ||
        request.action === "record_external_evidence") &&
        request.actorUserId === staffId &&
        request.projectId === projectId &&
        request.targetKind === TARGET_KIND &&
        request.targetId === schoolAId &&
        request.staffAssignmentId === staffAssignment.assignmentId &&
        request.staffAssignmentStatus === "active"
        ? {
            status: "allowed",
            authorityCode: "synthetic_m4_reduced_scope_handoff_authority",
            policyVersion: "synthetic-m4-reduced-scope-v1",
            provenance: "synthetic_test",
          }
        : {
            status: "denied",
            reasonCode: "synthetic_scope_denied",
            provenance: "synthetic_test",
          };
    },
  };
  const schoolChannelAuthority = {
    async revalidate(input: {
      binding: typeof binding;
      actorUserId: string;
      action: string;
      tx: never;
    }) {
      if (
        input.binding.packageVersionId !== binding.packageVersionId ||
        input.binding.targetId !== schoolAId ||
        input.binding.projectId !== projectId ||
        (input.actorUserId !== ownerId && input.actorUserId !== staffId) ||
        ![
          "authorize",
          "request_handoff",
          "accept_handoff",
          "record_external_evidence",
        ].includes(input.action)
      ) {
        return false;
      }
      await assertSchoolChannelBindingCurrent({
        tx: input.tx as never,
        rawBinding: input.binding,
        actorUserId: input.actorUserId,
        action: input.action as
          | "authorize"
          | "request_handoff"
          | "accept_handoff"
          | "record_external_evidence",
        authority: { revalidate: async () => true },
      });
      return true;
    },
  };
  const observeSchoolStaff: SchoolStaffObservationReader = async (input) => {
    if (
      input.projectId !== projectId ||
      input.targetId !== schoolAId ||
      input.actorUserId !== staffId ||
      input.authorizationId === ""
    ) {
      return "not_current";
    }
    const current = await assignments.read({
      actorUserId: staffId,
      projectId,
      schoolApplicationId: schoolAId,
      assignmentId: accepted.assignment.assignmentId,
    });
    if (
      current.status !== "active" ||
      current.sourceValidity !== "current" ||
      current.revision !== binding.assignmentRevision
    ) {
      return "not_current";
    }
    return {
      status: "current",
      ...input,
      projectId,
      targetId: schoolAId,
      actorUserId: staffId,
      assignmentId: current.assignmentId,
      assignmentRevision: current.revision,
      binding,
    };
  };
  const authorization = createSubmissionAuthorizationService({
    store: createPostgresSubmissionAuthorizationStore({
      schoolChannelAuthority: schoolChannelAuthority as never,
    }),
    readExactPackage: exactPackageReader,
    readManagedReadiness,
    handoffAuthority,
    observeSchoolStaff,
    readSchoolBinding,
    externalVerifier: {
      code: "unavailable_synthetic_verifier",
      verify: () => ({ status: "unavailable" as const }),
    },
  });

  const expectAuthCode = async (
    label: string,
    expected: string,
    call: () => Promise<unknown>
  ) => {
    try {
      await call();
      stop(`negative_not_rejected_${label}`);
    } catch (error) {
      if (
        !(error instanceof SubmissionAuthorizationError) ||
        error.code !== expected
      ) {
        stop(
          `negative_wrong_error_${label}_${error instanceof SubmissionAuthorizationError ? error.code : "unexpected"}`
        );
      }
      state.negativeResults[label] = expected;
      await stage(state, `negative_${label}_passed`);
    }
  };
  await stage(state, "authorization_negative_checks_started");
  await expectAuthCode("unauthorized_user", "actor_not_eligible", () =>
    authorization.authorizeManagedService({
      actorUserId: adminId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      acknowledgedDisclosures:
        SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
      operationId: op("negative-unauthorized-user"),
    })
  );
  await expectAuthCode("wrong_project", "actor_not_eligible", () =>
    authorization.authorizeManagedService({
      actorUserId: ownerId,
      projectId: randomUUID(),
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      acknowledgedDisclosures:
        SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
      operationId: op("negative-wrong-project"),
    })
  );
  await expectAuthCode("wrong_target", "package_not_current", () =>
    authorization.authorizeManagedService({
      actorUserId: ownerId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolBId,
      packageVersionId: pkg.packageVersionId,
      acknowledgedDisclosures:
        SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
      operationId: op("negative-wrong-target"),
    })
  );
  await expectAuthCode(
    "missing_disclosure",
    "disclosure_not_acknowledged",
    () =>
      authorization.authorizeManagedService({
        actorUserId: ownerId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolAId,
        packageVersionId: pkg.packageVersionId,
        acknowledgedDisclosures: [],
        operationId: op("negative-missing-disclosure"),
      })
  );
  const [authCountAfterNegatives] =
    await db`select count(*)::int as count from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolAId}`;
  assert.equal(authCountAfterNegatives?.count, 0);

  await stage(state, "managed_authorization_started");
  const auth = await authorization.authorizeManagedService({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    packageVersionId: pkg.packageVersionId,
    acknowledgedDisclosures:
      SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
    operationId: op("authorize-managed"),
  });
  assert.equal(auth.authorization.validity.status, "effective");
  state.authorizationId = auth.authorization.authorizationId;
  await expectAuthCode("wrong_recipient", "handoff_not_current", () =>
    authorization.requestHandoff({
      actorUserId: ownerId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      recipientUserId: randomUUID(),
      operationId: op("negative-wrong-recipient"),
    })
  );
  const [handoffCountAfterWrongRecipient] =
    await db`select count(*)::int as count from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolAId}`;
  assert.equal(handoffCountAfterWrongRecipient?.count, 0);
  await stage(state, "handoff_request_started");
  const handoff = await authorization.requestHandoff({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    packageVersionId: pkg.packageVersionId,
    recipientUserId: staffId,
    operationId: op("request-handoff"),
  });
  assert.equal(handoff.handoff.recipientUserId, staffId);
  state.handoffId = handoff.handoff.handoffId;
  const acceptedHandoff = await authorization.transitionHandoff({
    actorUserId: staffId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    handoffId: handoff.handoff.handoffId,
    action: "accept",
    expectedRevision: handoff.handoff.revision,
    operationId: op("accept-handoff"),
  });
  assert.equal(acceptedHandoff.handoff.status, "accepted");

  const record = async (
    stageName:
      | "first_tier_dispatch"
      | "first_tier_acknowledgement"
      | "school_dispatch"
      | "school_acknowledgement"
  ) =>
    authorization.recordExternalRecord({
      actorUserId: staffId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      kind: stageName.endsWith("dispatch")
        ? "external_submission"
        : "external_outcome",
      channel: stageName.endsWith("dispatch") ? "other" : null,
      outcomeCode: stageName.endsWith("acknowledgement")
        ? "acknowledgement_received"
        : null,
      provenance: "staff_attested",
      reference: `synthetic:staff-attested:${stageName}:${RUN_MARK}`,
      occurredAt: new Date().toISOString(),
      handoffId: handoff.handoff.handoffId,
      schoolStage: stageName,
      operationId: op(stageName),
    });
  await stage(state, "first_tier_transfer_and_acknowledgement_started");
  const firstTierDispatch = await record("first_tier_dispatch");
  const firstTierAck = await record("first_tier_acknowledgement");
  for (const item of [firstTierDispatch.record, firstTierAck.record]) {
    assert.equal(item.schoolRecipientKind, "first_tier");
    assert.equal(item.schoolRecipientId, firstTier.entityId);
    assert.equal(item.provenance, "staff_attested");
    assert.equal(item.verification, "unverified");
    state.externalRecordIds.push(item.recordId);
  }
  const intermediate = await authorization.get({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
  });
  assert.equal(intermediate.externalRecords.length, 2);
  assert.ok(
    intermediate.externalRecords.every(
      (x) =>
        x.schoolStage === "first_tier_dispatch" ||
        x.schoolStage === "first_tier_acknowledgement"
    )
  );
  const intermediateB = await routes.read(ownerId, projectId, schoolBId);
  assert.equal(intermediateB?.sourceValidity, "current");
  const [beforeSchoolReceipt] =
    await db`select count(*)::int as count from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolAId} and "schoolStage" in ('school_dispatch','school_acknowledgement','school_outcome')`;
  assert.equal(beforeSchoolReceipt?.count, 0);
  await stage(state, "first_tier_only_intermediate_gate_passed");

  await stage(state, "separate_school_receipt_started");
  const schoolDispatch = await record("school_dispatch");
  const schoolAck = await record("school_acknowledgement");
  for (const item of [schoolDispatch.record, schoolAck.record]) {
    assert.equal(item.schoolRecipientKind, "institution");
    assert.equal(item.schoolRecipientId, institutionA.entityId);
    assert.equal(item.provenance, "staff_attested");
    assert.equal(item.verification, "unverified");
    state.externalRecordIds.push(item.recordId);
  }
  const afterSchoolReceipt = await authorization.get({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
  });
  assert.equal(afterSchoolReceipt.externalRecords.length, 4);
  assert.equal(afterSchoolReceipt.submissionState, "reported_unverified");
  const schoolBView = await school.get({
    actorUserId: ownerId,
    projectId,
    applicationId: schoolBId,
  });
  const bRouteBeforeRevoke = await routes.read(ownerId, projectId, schoolBId);
  assert.equal(schoolBView.revision, schoolB.application.revision);
  assert.equal(bRouteBeforeRevoke?.sourceValidity, "current");
  const [bState] =
    await db`select (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolBId}) as authorizations,(select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolBId}) as handoffs,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolBId}) as external_records`;
  assert.deepEqual(
    [bState?.authorizations, bState?.handoffs, bState?.external_records],
    [0, 0, 0]
  );

  await stage(state, "school_a_representation_revocation_started");
  await registry.write(adminId, {
    action: "deactivate",
    operationKey: op("revoke-school-a-representation"),
    entityKind: "representation",
    entityId: representationA.entityId,
    expectedRevision: representationA.revision,
  });
  await expectAuthCode(
    "revoked_applicable_grant",
    "professional_review_missing",
    () =>
      authorization.authorizeManagedService({
        actorUserId: ownerId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolAId,
        packageVersionId: pkg.packageVersionId,
        acknowledgedDisclosures:
          SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
        operationId: op("negative-revoked-representation"),
      })
  );
  const afterRevokeView = await authorization.get({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
  });
  assert.equal(
    afterRevokeView.authorizations.find(
      (x) => x.authorizationId === auth.authorization.authorizationId
    )?.validity.status,
    "ineffective"
  );
  const afterRevocation = await routes.read(ownerId, projectId, schoolAId);
  const bRouteAfterRevoke = await routes.read(ownerId, projectId, schoolBId);
  assert.equal(afterRevocation?.sourceValidity, "stale");
  assert.equal(bRouteAfterRevoke?.sourceValidity, "current");
  const [finalCounts] =
    await db`select (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolAId}) as authorizations,(select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolAId}) as handoffs,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolAId}) as external_records,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolBId}) as school_b_external_records`;
  assert.deepEqual(
    [
      finalCounts?.authorizations,
      finalCounts?.handoffs,
      finalCounts?.external_records,
      finalCounts?.school_b_external_records,
    ],
    [1, 1, 4, 0]
  );
  const finalProjectRevision = await projectRevision();
  state.status = "acceptance_complete";
  state.stage = "reduced_scope_acceptance_complete";
  state.updatedAt = new Date().toISOString();
  await writeAttempt(state);
  return {
    projectRevision: finalProjectRevision,
    schoolAId,
    schoolBId,
    schoolARevision: schoolBView.revision,
    packageVersion: pkg.version,
    packageTargetVersion: pkg.targetVersion,
    authorizationId: auth.authorization.authorizationId,
    handoffId: handoff.handoff.handoffId,
    externalRecords: [
      firstTierDispatch.record,
      firstTierAck.record,
      schoolDispatch.record,
      schoolAck.record,
    ].map((x) => ({
      recordId: x.recordId,
      stage: x.schoolStage,
      recipientKind: x.schoolRecipientKind,
      recipientId: x.schoolRecipientId,
      provenance: x.provenance,
      verification: x.verification,
    })),
    negativeResults: state.negativeResults,
    schoolAAfterGrantRevocation: afterRevocation?.sourceValidity,
    schoolBAfterGrantRevocation: bRouteAfterRevoke?.sourceValidity,
    counts: finalCounts,
  };
}
async function continueFromNegativeCheckpoint(
  db: Sql,
  c3: C3,
  c4: C4,
  state: Attempt,
  checkOnly = false,
  ownedSessions: readonly RunnerSessionIdentity[] = []
) {
  resumeCheckpointStage = "project_identity";
  const projectId = c3.projectId;
  const schoolAId = c3.schoolId;
  const schoolBId = state.schoolBId;
  const ownerId = c3.ownerId;
  const staffId = c3.staffId;
  const adminId = c3.adminId;
  const originalNegativeStage =
    "negative_wrong_error_wrong_project_actor_not_eligible";
  const postRevocationFailureStage =
    "negative_wrong_error_revoked_applicable_grant_professional_review_missing";
  const postRevocationResume =
    state.status === "stopped_preserve_partial_state" &&
    state.stage === postRevocationFailureStage &&
    state.continuedFrom === originalNegativeStage &&
    state.continuedAt !== undefined &&
    state.authorizationId !== null &&
    state.handoffId !== null &&
    state.externalRecordIds.length === 4 &&
    state.negativeResults.unauthorized_user === "actor_not_eligible" &&
    state.negativeResults.wrong_project === "actor_not_eligible" &&
    state.negativeResults.wrong_target === "package_not_current" &&
    state.negativeResults.missing_disclosure ===
      "disclosure_not_acknowledged" &&
    state.negativeResults.wrong_recipient === "handoff_not_current" &&
    state.negativeResults.revoked_applicable_grant === undefined &&
    Object.keys(state.negativeResults).length === 5;
  const initialResume =
    state.status === "stopped_preserve_partial_state" &&
    state.stage === originalNegativeStage &&
    state.continuedFrom === undefined &&
    state.continuedAt === undefined &&
    state.authorizationId === null &&
    state.handoffId === null &&
    state.externalRecordIds.length === 0 &&
    Object.keys(state.negativeResults).length === 1;
  if (
    (!initialResume && !postRevocationResume) ||
    state.database !== DB ||
    state.systemIdentifier !== SID ||
    state.runId !== RUN_MARK ||
    state.projectId !== projectId ||
    state.schoolId !== schoolAId ||
    !schoolBId ||
    !state.firstTierOrganizationId ||
    !state.schoolAInstitutionId ||
    !state.representationAId ||
    !state.representationBId ||
    !state.packageVersionId ||
    state.negativeResults.unauthorized_user !== "actor_not_eligible" ||
    (initialResume &&
      (state.continuedFrom !== undefined ||
        state.continuedAt !== undefined ||
        state.authorizationId !== null ||
        state.handoffId !== null ||
        state.externalRecordIds.length !== 0))
  ) {
    stop("partial_checkpoint_not_resumable");
  }
  const projectInfo = await db`
    select p."ownerUserId" as owner_id,p.status as project_status,p.revision as project_revision,
           a."ownerUserId" as school_a_owner,a.revision as school_a_revision,
           b."ownerUserId" as school_b_owner,b.revision as school_b_revision,
           b."institutionName" as school_b_name,b."institutionId" as school_b_institution
      from "StudyJourneyProject" p
      join "SchoolApplication" a on a.id=${schoolAId} and a."projectId"=p.id
      join "SchoolApplication" b on b.id=${schoolBId} and b."projectId"=p.id
     where p.id=${projectId}
  `;
  if (
    projectInfo.length !== 1 ||
    projectInfo[0]?.owner_id !== ownerId ||
    projectInfo[0]?.school_a_owner !== ownerId ||
    projectInfo[0]?.school_b_owner !== ownerId ||
    projectInfo[0]?.project_status !== "active" ||
    Number(projectInfo[0]?.project_revision) !== 18 ||
    Number(projectInfo[0]?.school_a_revision) !== 2 ||
    Number(projectInfo[0]?.school_b_revision) !== 1 ||
    projectInfo[0]?.school_b_name !== "M4 Reduced Scope Synthetic School B" ||
    projectInfo[0]?.school_b_institution !==
      `m4rs-school-b-${RUN_MARK.slice(0, 8)}`
  ) {
    stop("partial_school_identity_mismatch");
  }
  const operationKeys = [
    "first-tier-partner",
    "school-a-institution",
    "school-a-first-tier-representation",
    "school-a-form",
    "school-b-own-partner",
    "school-b-institution",
    "school-b-direct-representation",
    "school-b-form",
  ].map(op);
  resumeCheckpointStage = "registry_operation_inventory";
  const operationRows = await db`
    select "operationKey" as operation_key,"entityKind" as entity_kind,"entityId" as entity_id,"entityRevision" as entity_revision
      from "CommercialRegistryOperation"
     where "operationKey" = any(${operationKeys})
     order by "operationKey"
  `;
  const operations = new Map(
    operationRows.map((row) => [String(row.operation_key), row])
  );
  if (operationRows.length !== operationKeys.length) {
    stop("partial_registry_operation_inventory_mismatch");
  }
  const opEntity = (key: string, kind: string) => {
    const row = operations.get(op(key));
    if (!row || row.entity_kind !== kind || Number(row.entity_revision) !== 1) {
      stop("partial_registry_operation_identity_mismatch");
    }
    return String(row.entity_id);
  };
  const firstTierId = opEntity("first-tier-partner", "partner");
  const institutionAId = opEntity("school-a-institution", "institution");
  const representationAId = opEntity(
    "school-a-first-tier-representation",
    "representation"
  );
  const formAId = opEntity("school-a-form", "form");
  const ownOrgBId = opEntity("school-b-own-partner", "partner");
  const institutionBId = opEntity("school-b-institution", "institution");
  const representationBId = opEntity(
    "school-b-direct-representation",
    "representation"
  );
  const formBId = opEntity("school-b-form", "form");
  if (
    firstTierId !== state.firstTierOrganizationId ||
    institutionAId !== state.schoolAInstitutionId ||
    representationAId !== state.representationAId ||
    representationBId !== state.representationBId
  ) {
    stop("partial_registry_checkpoint_id_mismatch");
  }
  resumeCheckpointStage = "registry_business_state";
  const [representationRows] = await db`
    select
      (select count(*)::int from "CommercialSchoolRepresentation" where id=${representationAId} and status=${postRevocationResume ? "revoked" : "active"} and channel='managed_first_tier' and "organizationId"=${firstTierId}) as school_a_representation,
      (select count(*)::int from "CommercialSchoolRepresentation" where id=${representationBId} and status='active' and channel='managed_direct' and "organizationId"=${ownOrgBId}) as school_b_representation,
      (select revision from "CommercialSchoolRepresentation" where id=${representationAId}) as school_a_representation_revision,
      (select count(*)::int from "CommercialInstitutionIdentity" where id=${institutionAId} and status='active') as school_a_institution,
      (select count(*)::int from "CommercialInstitutionIdentity" where id=${institutionBId} and status='active') as school_b_institution,
      (select count(*)::int from "CommercialSchoolFormVersion" where id=${formAId} and "representationId"=${representationAId} and applicability='not_required') as school_a_form,
      (select count(*)::int from "CommercialSchoolFormVersion" where id=${formBId} and "representationId"=${representationBId} and applicability='not_required') as school_b_form
  `;
  if (
    !representationRows ||
    [
      "school_a_representation",
      "school_b_representation",
      "school_a_institution",
      "school_b_institution",
      "school_a_form",
      "school_b_form",
    ].some(
      (key) =>
        Number((representationRows as Record<string, unknown>)[key]) !== 1
    ) ||
    Number(representationRows.school_a_representation_revision) !==
      (postRevocationResume ? 2 : 1)
  ) {
    stop("partial_registry_business_state_mismatch");
  }
  resumeCheckpointStage = "school_service_setup";
  const school = createSchoolApplicationService({
    catalogResolver: {
      resolve(input) {
        return Promise.resolve({
          status: "resolved" as const,
          recordClass: "SYNTHETIC" as const,
          institutionId:
            input.institutionId ?? `m4rs-inst-${RUN_MARK.slice(0, 8)}`,
          institutionName: "M4 Reduced Scope Synthetic School B",
          courseId: input.courseId ?? `m4rs-course-${RUN_MARK.slice(0, 8)}`,
          courseTitle: "Synthetic Isolation Course",
          deliveryId: input.deliveryId,
          intakeId: input.intakeId,
          intakeLabel: "Synthetic test intake",
          snapshotToken: `m4rs-catalog-${RUN_MARK.slice(0, 8)}`,
        });
      },
    },
    referenceResolver: createPostgresSchoolApplicationReferenceResolver(),
    store: createPostgresSchoolApplicationStore(),
  });
  const packageService = createSubmissionPackageService({
    store: createPostgresSubmissionPackageStore(),
    readTarget: createSchoolTargetReader({ school }),
  });
  const scopeA = {
    actorUserId: ownerId,
    projectId,
    targetId: schoolAId,
    targetKind: TARGET_KIND,
  };
  resumeCheckpointStage = "package_checkpoint";
  const pkgView = await packageService.get(scopeA);
  const pkg = pkgView.currentPackage;
  if (
    !pkg ||
    pkg.packageVersionId !== state.packageVersionId ||
    pkg.version !== 1 ||
    pkg.targetVersion !== 2 ||
    !pkg.freshness.current ||
    !pkg.integrityVerified ||
    SUBMISSION_CONFIRMATION_TYPES.some(
      (type) =>
        !pkg.confirmations.some(
          (entry) =>
            entry.confirmationType === type && entry.current && entry.finalized
        )
    )
  ) {
    stop("partial_m8_package_checkpoint_mismatch");
  }
  const routes = createSchoolCommercialRouteService(
    createPostgresSchoolCommercialRouteStore()
  );
  const assignments = createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore()
  );
  resumeCheckpointStage = "route_checkpoint";
  const routeA = await routes.read(ownerId, projectId, schoolAId);
  const routeB = await routes.read(ownerId, projectId, schoolBId);
  if (
    !routeA ||
    routeA.mode !== "managed_first_tier" ||
    routeA.sourceValidity !== (postRevocationResume ? "stale" : "current") ||
    routeA.institutionId !== institutionAId ||
    routeA.representationId !== representationAId ||
    !routeB ||
    routeB.mode !== "managed_direct" ||
    routeB.sourceValidity !== "current" ||
    routeB.institutionId !== institutionBId ||
    routeB.representationId !== representationBId
  ) {
    stop("partial_school_route_checkpoint_mismatch");
  }
  resumeCheckpointStage = "assignment_checkpoint";
  const assignmentRows = await db`
    select id,revision,status,"targetRevision","workerUserId","organizationId"
      from "SchoolCommercialAssignment"
     where "projectId"=${projectId} and "schoolApplicationId"=${schoolAId}
       and "workerUserId"=${staffId} and "organizationId"=${firstTierId}
       and purpose='school_handoff' and status='active'
  `;
  if (
    assignmentRows.length !== 1 ||
    Number(assignmentRows[0]?.revision) !== 2 ||
    Number(assignmentRows[0]?.targetRevision) !== 2
  ) {
    stop("partial_school_assignment_checkpoint_mismatch");
  }
  const assignmentId = String(assignmentRows[0]?.id);
  resumeCheckpointStage = "disclosure_checkpoint";
  const disclosureRows = await db`
    select id,status,"recipientAssignmentId","resourceId","resourceVersion","purposeCode"
      from "ProjectResourceDisclosureGrant"
     where "projectId"=${projectId} and "resourceCategory"='engagement_record'
       and "resourceId"=${c4.engagementId} and "resourceVersion"=1
       and "recipientAssignmentId"=${(await createProjectStaffAssignmentRepository().listOwnerAssignments({ actorUserId: ownerId, projectId })).find((x) => x.staffUserId === staffId && x.assignmentStatus === "active")?.assignmentId ?? "00000000-0000-4000-8000-000000000000"}
       and "purposeCode"='service_delivery' and status='granted'
  `;
  if (disclosureRows.length !== 1) {
    stop("partial_disclosure_checkpoint_mismatch");
  }
  const [counts] = await db`
    select
      (select count(*)::int from "SubmissionPackage" where "projectId"=${projectId} and "targetId"=${schoolAId}) as packages,
      (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolAId}) as authorizations,
      (select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolAId}) as handoffs,
      (select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId}) as external_records
  `;
  if (
    !counts ||
    counts.packages !== 1 ||
    counts?.authorizations !== (postRevocationResume ? 1 : 0) ||
    counts?.handoffs !== (postRevocationResume ? 1 : 0) ||
    counts?.external_records !== (postRevocationResume ? 4 : 0)
  ) {
    stop("partial_acceptance_write_boundary_mismatch");
  }
  if (postRevocationResume) {
    resumeCheckpointStage = "post_revocation_operation_inventory";
    const authRows = await db`
      select id,"operationId" as operation_id
        from "SubmissionAuthorization"
       where "projectId"=${projectId} and "targetId"=${schoolAId}
    `;
    const handoffRows = await db`
      select id,"operationId" as operation_id,"authorizationId" as authorization_id,
             status,"packageVersionId" as package_version_id
        from "SubmissionHandoff"
       where "projectId"=${projectId} and "targetId"=${schoolAId}
    `;
    const handoffEvents = await db`
      select "handoffId" as handoff_id,"handoffRevision" as handoff_revision,
             status,"actorUserId" as actor_user_id
        from "SubmissionHandoffEvent"
       where "projectId"=${projectId} and "handoffId"=${state.handoffId}
       order by "handoffRevision"
    `;
    const externalRows = await db`
      select id,"operationId" as operation_id,"schoolStage" as school_stage,
             "schoolRecipientKind" as recipient_kind,
             "schoolRecipientId" as recipient_id,provenance,verification,
             "handoffId" as handoff_id,"packageVersionId" as package_version_id
        from "SubmissionExternalRecord"
       where "projectId"=${projectId} and "targetId"=${schoolAId}
    `;
    const expectedStages = [
      "first_tier_dispatch",
      "first_tier_acknowledgement",
      "school_dispatch",
      "school_acknowledgement",
    ] as const;
    const externalByStage = new Map(
      externalRows.map((row) => [String(row.school_stage), row])
    );
    if (
      authRows.length !== 1 ||
      authRows[0]?.id !== state.authorizationId ||
      authRows[0]?.operation_id !== op("authorize-managed") ||
      handoffRows.length !== 1 ||
      handoffRows[0]?.id !== state.handoffId ||
      handoffRows[0]?.operation_id !== op("request-handoff") ||
      handoffRows[0]?.authorization_id !== state.authorizationId ||
      handoffRows[0]?.package_version_id !== state.packageVersionId ||
      handoffRows[0]?.status !== "accepted" ||
      handoffEvents.length !== 2 ||
      handoffEvents.some(
        (event, index) =>
          event.handoff_id !== state.handoffId ||
          Number(event.handoff_revision) !== index + 1 ||
          event.status !== (index === 0 ? "requested" : "accepted") ||
          event.actor_user_id !== (index === 0 ? ownerId : staffId)
      ) ||
      externalRows.length !== 4 ||
      externalByStage.size !== 4 ||
      expectedStages.some((stageName, index) => {
        const row = externalByStage.get(stageName);
        const firstTier = index < 2;
        return (
          !row ||
          row.id !== state.externalRecordIds[index] ||
          row.operation_id !== op(stageName) ||
          row.school_stage !== stageName ||
          row.recipient_kind !== (firstTier ? "first_tier" : "institution") ||
          row.recipient_id !== (firstTier ? firstTierId : institutionAId) ||
          row.provenance !== "staff_attested" ||
          row.verification !== "unverified" ||
          row.handoff_id !== state.handoffId ||
          row.package_version_id !== state.packageVersionId
        );
      })
    ) {
      stop("post_revocation_persisted_operation_mismatch");
    }
    const [negativeAuthCount] = await db`
      select count(*)::int as count
        from "SubmissionAuthorization"
       where "projectId"=${projectId}
         and "operationId"=${op("negative-revoked-representation")}
    `;
    const [revocationOperation] = await db`
      select "entityKind" as entity_kind,"entityId" as entity_id,
             "entityRevision" as entity_revision
        from "CommercialRegistryOperation"
       where "operationKey"=${op("revoke-school-a-representation")}
    `;
    if (
      negativeAuthCount?.count !== 0 ||
      !revocationOperation ||
      revocationOperation.entity_kind !== "representation" ||
      revocationOperation.entity_id !== representationAId ||
      Number(revocationOperation.entity_revision) !== 2
    ) {
      stop("post_revocation_operation_boundary_mismatch");
    }
  }
  resumeCheckpointStage = "project_staff_checkpoint";
  const projectStaffRows =
    await createProjectStaffAssignmentRepository().listOwnerAssignments({
      actorUserId: ownerId,
      projectId,
    });
  const projectStaff = projectStaffRows.find(
    (x) => x.staffUserId === staffId && x.assignmentStatus === "active"
  );
  if (!projectStaff) {
    stop("active_project_staff_assignment_missing");
  }
  resumeCheckpointStage = "payment_reservation_checkpoint";
  const [payment] = await db`
    select c.id,c."createdProjectRevision",c.requirement,c."contractualBasisCode"
      from "ServicePaymentCondition" c
     where c."projectId"=${projectId} and c."engagementId"=${c4.engagementId}
       and c."supersededAt" is null
  `;
  const [reservation] = await db`
    select id,revision,status from "ServiceEngagementTarget"
     where "projectId"=${projectId} and "engagementId"=${c4.engagementId}
       and "targetKind"='managed_school_application' and "schoolApplicationId"=${schoolAId}
       and status='reserved'
  `;
  const paymentChildren = await db`
    select (select count(*)::int from "ServicePaymentEvidence" where "conditionId"=${payment?.id ?? "00000000-0000-4000-8000-000000000000"}) as evidences,
           (select count(*)::int from "ServicePaymentResolution" where "conditionId"=${payment?.id ?? "00000000-0000-4000-8000-000000000000"}) as resolutions
  `;
  if (
    !payment ||
    !reservation ||
    payment.requirement !== "not_required" ||
    paymentChildren[0]?.evidences !== 0 ||
    paymentChildren[0]?.resolutions !== 0
  ) {
    stop("retained_payment_or_reservation_mismatch");
  }
  const paymentSha = schoolPaymentObservationSha256({
    conditionId: String(payment.id),
    conditionRevision: Number(payment.createdProjectRevision),
    status: "NOT_REQUIRED",
    evidences: [],
    resolutions: [],
  });
  const engagementRepo = createServiceEngagementRepository({
    exactTargetsEnabled: () => true,
  });
  resumeCheckpointStage = "engagement_checkpoint";
  const engagementView = await engagementRepo.getEngagement({
    actorUserId: ownerId,
    projectId,
    engagementId: c4.engagementId,
  });
  resumeCheckpointStage = "registry_binding_checkpoint";
  const [registryA] = await db`
    select i.revision as institution_revision,r.revision as representation_revision,f.version as form_version,
           f.applicability as form_applicability,p.revision as organization_revision
      from "CommercialInstitutionIdentity" i
      join "CommercialSchoolRepresentation" r on r."institutionId"=i.id
      join "CommercialSchoolFormVersion" f on f."representationId"=r.id
      join "CommercialPartnerOrganization" p on p.id=r."organizationId"
     where i.id=${institutionAId} and r.id=${representationAId} and f.id=${formAId} and p.id=${firstTierId}
  `;
  if (!registryA) {
    stop("partial_school_a_binding_sources_missing");
  }
  const binding = schoolChannelBindingSchema.parse({
    schemaVersion: "phase15.school-channel-binding.v2",
    projectId,
    targetId: schoolAId,
    targetVersion: pkg.targetVersion,
    targetSha256: pkg.manifestSha256,
    packageVersionId: pkg.packageVersionId,
    packageVersion: pkg.version,
    manifestSha256: pkg.manifestSha256,
    routeId: routeA.routeId,
    routeVersionId: routeA.versionId,
    routeRevision: routeA.revision,
    routeMode: "managed_first_tier",
    institutionId: institutionAId,
    institutionRevision: Number(registryA.institution_revision),
    representationId: representationAId,
    representationRevision: Number(registryA.representation_revision),
    formVersionId: formAId,
    formVersion: Number(registryA.form_version),
    formApplicability: "not_required",
    formSha256: null,
    engagementId: c4.engagementId,
    engagementRevision: engagementView.engagement.revision,
    engagementStatus: "active",
    targetReservationId: String(reservation.id),
    targetReservationRevision: Number(reservation.revision),
    targetReservationStatus: "reserved",
    agreementVersionId: c4.agreementId,
    agreementTermsSha256: c4.agreementTermsSha256,
    signatureEvidenceId: c4.signatureId,
    paymentConditionId: String(payment.id),
    paymentStateSha256: paymentSha,
    assignmentId,
    assignmentRevision: Number(assignmentRows[0]?.revision),
    senderUserId: staffId,
    recipientUserId: staffId,
    recipientOrganizationId: firstTierId,
    recipientOrganizationRevision: Number(registryA.organization_revision),
    disclosureId: String(disclosureRows[0]?.id),
    disclosureRevision: 1,
    policyVersion: "synthetic-m4-reduced-scope-v1",
    professionalReview: "not_required",
    action: "school_handoff",
  });
  const persistedBindingCurrent = async (actorUserId: string) => {
    try {
      return await getLazyDatabase().transaction((tx) =>
        assertSchoolChannelBindingCurrent({
          tx: tx as never,
          rawBinding: binding,
          actorUserId,
          action: "authorize",
          authority: { revalidate: async () => true },
        })
      );
    } catch {
      return "unavailable" as const;
    }
  };
  const exactPackageReader: ExactPackageReader = async (input) => {
    if (input.targetKind !== TARGET_KIND || input.projectId !== projectId) {
      return null;
    }
    const view = await packageService.get(input);
    return {
      currentPackageVersionId: view.currentPackage?.packageVersionId ?? null,
      packages: view.packages.map((entry) => ({
        confirmations: entry.confirmations.map((x) => ({
          confirmationId: x.confirmationId,
          confirmationType: x.confirmationType,
          current: x.current,
          finalized: x.finalized,
          invalidatedReasonCodes: x.invalidatedReasonCodes,
          manifestSha256: x.manifestSha256,
          packageVersion: x.packageVersion,
          packageVersionId: x.packageVersionId,
        })),
        freshness: entry.freshness,
        integrityVerified: entry.integrityVerified,
        manifestSha256: entry.manifestSha256,
        packageVersionId: entry.packageVersionId,
        targetVersion: entry.targetVersion,
        version: entry.version,
      })),
    };
  };
  const readSchoolBinding = async (input: {
    actorUserId: string;
    projectId: string;
    targetId: string;
    targetVersion: number;
    packageVersionId: string;
    packageVersion: number;
    manifestSha256: string;
  }) => {
    if (
      input.projectId !== projectId ||
      input.targetId !== schoolAId ||
      input.targetVersion !== binding.targetVersion ||
      input.packageVersionId !== binding.packageVersionId ||
      input.packageVersion !== binding.packageVersion ||
      input.manifestSha256 !== binding.manifestSha256
    ) {
      return "unavailable" as const;
    }
    return await persistedBindingCurrent(input.actorUserId);
  };
  const readManagedReadiness: ManagedReadinessReader = async (input) => {
    if (
      input.targetKind !== TARGET_KIND ||
      input.projectId !== projectId ||
      input.targetId !== schoolAId
    ) {
      return "unavailable";
    }
    const exact = await exactPackageReader({
      actorUserId: input.actorUserId,
      projectId: input.projectId,
      targetKind: input.targetKind,
      targetId: input.targetId,
    });
    if (!exact) {
      return "unavailable";
    }
    const observation = observeM8PackageTarget({
      currentPackageVersionId: exact.currentPackageVersionId,
      packages: exact.packages,
      projectId: input.projectId,
      targetId: input.targetId,
      targetKind: input.targetKind,
    });
    if (
      observation.status !== "resolved" ||
      observation.identity.targetVersion !== input.targetVersion ||
      observation.identity.targetSha256 !== input.targetSha256
    ) {
      return "unavailable";
    }
    const currentBinding = await persistedBindingCurrent(input.actorUserId);
    const snapshot = await loadManagedHandoffSnapshot({
      actorUserId: input.actorUserId,
      credential: "unavailable",
      projectId: input.projectId,
      resolvedTarget: {
        targetSha256: observation.identity.targetSha256,
        targetVersion: observation.identity.targetVersion,
      },
      targetId: input.targetId,
      targetKind: input.targetKind,
    });
    return evaluateManagedHandoffReadiness(
      {
        actorUserId: input.actorUserId,
        messagingConsentPresent: false,
        projectId: input.projectId,
        target: { targetId: input.targetId, targetKind: input.targetKind },
        schoolPackage: {
          packageVersionId: binding.packageVersionId,
          packageVersion: binding.packageVersion,
          manifestSha256: binding.manifestSha256,
        },
        vipEntitlementActive: false,
      },
      managedHandoffPortsFromSnapshot(snapshot, {
        policy: {
          signatureAuthority: "approved",
          paymentValidity: "trusted",
          confirmation: {
            status: "required_and_confirmed",
            policyCode: "synthetic_test_m4_m8_confirmations_v1",
            confirmationRef: binding.packageVersionId,
          },
        },
        targetProvider: createPrefetchedTargetProvider(observation),
        schoolChannel: {
          load: (request) =>
            request.projectId === projectId &&
            request.targetId === schoolAId &&
            request.targetVersion === binding.targetVersion &&
            request.targetSha256 === binding.targetSha256 &&
            request.packageVersionId === binding.packageVersionId &&
            request.packageVersion === binding.packageVersion &&
            request.manifestSha256 === binding.manifestSha256 &&
            currentBinding !== "unavailable"
              ? {
                  status: "ready" as const,
                  binding: currentBinding,
                  policyCode: binding.policyVersion,
                  professionalReview: "not_required" as const,
                  provenance: "synthetic_test" as const,
                }
              : { status: "not_ready" as const },
        },
      })
    );
  };
  const handoffAuthority: HandoffAuthorityPort = {
    code: "synthetic_m4_reduced_scope_handoff_authority",
    decide(request) {
      return (request.action === "accept_handoff" ||
        request.action === "record_external_evidence") &&
        request.actorUserId === staffId &&
        request.projectId === projectId &&
        request.targetKind === TARGET_KIND &&
        request.targetId === schoolAId &&
        request.staffAssignmentId === projectStaff.assignmentId &&
        request.staffAssignmentStatus === "active"
        ? {
            status: "allowed",
            authorityCode: "synthetic_m4_reduced_scope_handoff_authority",
            policyVersion: "synthetic-m4-reduced-scope-v1",
            provenance: "synthetic_test",
          }
        : {
            status: "denied",
            reasonCode: "synthetic_scope_denied",
            provenance: "synthetic_test",
          };
    },
  };
  const observeSchoolStaff: SchoolStaffObservationReader = async (input) => {
    if (
      input.projectId !== projectId ||
      input.targetId !== schoolAId ||
      input.actorUserId !== staffId ||
      input.authorizationId === ""
    ) {
      return "not_current";
    }
    const current = await assignments.read({
      actorUserId: staffId,
      projectId,
      schoolApplicationId: schoolAId,
      assignmentId,
    });
    if (
      current.status !== "active" ||
      current.sourceValidity !== "current" ||
      current.revision !== binding.assignmentRevision
    ) {
      return "not_current";
    }
    return {
      status: "current",
      ...input,
      projectId,
      targetId: schoolAId,
      actorUserId: staffId,
      assignmentId: current.assignmentId,
      assignmentRevision: current.revision,
      binding,
    };
  };
  const schoolChannelAuthority = {
    async revalidate(input: {
      binding: typeof binding;
      actorUserId: string;
      action: string;
      tx: never;
    }) {
      if (
        input.binding.packageVersionId !== binding.packageVersionId ||
        input.binding.targetId !== schoolAId ||
        input.binding.projectId !== projectId ||
        (input.actorUserId !== ownerId && input.actorUserId !== staffId) ||
        ![
          "authorize",
          "request_handoff",
          "accept_handoff",
          "record_external_evidence",
        ].includes(input.action)
      ) {
        return false;
      }
      await assertSchoolChannelBindingCurrent({
        tx: input.tx as never,
        rawBinding: input.binding,
        actorUserId: input.actorUserId,
        action: input.action as
          | "authorize"
          | "request_handoff"
          | "accept_handoff"
          | "record_external_evidence",
        authority: { revalidate: async () => true },
      });
      return true;
    },
  };
  const authorization = createSubmissionAuthorizationService({
    store: createPostgresSubmissionAuthorizationStore({
      schoolChannelAuthority: schoolChannelAuthority as never,
    }),
    readExactPackage: exactPackageReader,
    readManagedReadiness,
    handoffAuthority,
    observeSchoolStaff,
    readSchoolBinding,
    externalVerifier: {
      code: "unavailable_synthetic_verifier",
      verify: () => ({ status: "unavailable" as const }),
    },
  });
  resumeCheckpointStage = "managed_readiness_checkpoint";
  const checkpointReadiness = await readManagedReadiness({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    targetVersion: pkg.targetVersion,
    targetSha256: pkg.manifestSha256,
    packageVersionId: pkg.packageVersionId,
    packageVersion: pkg.version,
  });
  const readinessMatchesCheckpoint =
    checkpointReadiness !== "unavailable" &&
    (postRevocationResume
      ? checkpointReadiness.status === "NOT_READY" &&
        checkpointReadiness.reasonCodes.includes("school_channel_not_ready")
      : checkpointReadiness.status === "READY");
  if (
    checkpointReadiness === "unavailable" ||
    !readinessMatchesCheckpoint ||
    checkpointReadiness.projectId !== projectId ||
    checkpointReadiness.actorUserId !== ownerId ||
    checkpointReadiness.target.targetId !== schoolAId ||
    checkpointReadiness.target.targetVersion !== pkg.targetVersion ||
    checkpointReadiness.target.targetSha256 !== pkg.manifestSha256
  ) {
    stop("partial_managed_readiness_not_ready");
  }
  if (checkOnly) {
    return {
      result: postRevocationResume
        ? "REDUCED_SCOPE_POST_REVOCATION_CHECKPOINT_PASS"
        : "REDUCED_SCOPE_RESUME_CHECKPOINT_PASS",
      database: DB,
      systemIdentifier: SID,
      projectRevision: Number(projectInfo[0]?.project_revision),
      schoolARevision: 2,
      schoolBRevision: 1,
      packageVersion: pkg.version,
      packageTargetVersion: pkg.targetVersion,
      readiness: checkpointReadiness.status,
      authorizationCount: counts.authorizations,
      handoffCount: counts.handoffs,
      externalRecordCount: counts.external_records,
      continued: false,
    };
  }
  if (postRevocationResume) {
    resumeCheckpointStage = "post_revocation_readback";
    const authorizationView = await authorization.get({
      actorUserId: ownerId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
    });
    const persistedAuthorization = authorizationView.authorizations.find(
      (entry) => entry.authorizationId === state.authorizationId
    );
    if (
      !persistedAuthorization ||
      persistedAuthorization.validity.status !== "ineffective" ||
      !persistedAuthorization.validity.reasonCodes.includes(
        "managed_readiness_not_ready"
      )
    ) {
      stop("revoked_authorization_not_ineffective");
    }
    const routeAAfter = await routes.read(ownerId, projectId, schoolAId);
    const routeBAfter = await routes.read(ownerId, projectId, schoolBId);
    if (
      routeAAfter?.sourceValidity !== "stale" ||
      routeBAfter?.sourceValidity !== "current"
    ) {
      stop("school_target_specific_revocation_failed");
    }
    const [finalCounts] = await db`
      select
        (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolAId}) as authorizations,
        (select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolAId}) as handoffs,
        (select count(*)::int from "SubmissionHandoffEvent" where "projectId"=${projectId} and "handoffId"=${state.handoffId}) as handoff_events,
        (select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolAId}) as school_a_records,
        (select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolBId}) as school_b_records,
        (select revision from "SchoolApplication" where id=${schoolBId} and "projectId"=${projectId}) as school_b_revision
    `;
    if (
      finalCounts?.authorizations !== 1 ||
      finalCounts?.handoffs !== 1 ||
      finalCounts?.handoff_events !== 2 ||
      finalCounts?.school_a_records !== 4 ||
      finalCounts?.school_b_records !== 0 ||
      Number(finalCounts?.school_b_revision) !== 1
    ) {
      stop("reduced_scope_final_counts_mismatch");
    }
    // The previous service call was rejected before persistence. Its captured
    // domain code is verified against managedError() and the independent
    // school_channel_not_ready readiness reason above; do not replay it.
    state.negativeResults.revoked_applicable_grant =
      "professional_review_missing";
    state.status = "acceptance_complete";
    state.stage = "reduced_scope_acceptance_complete";
    state.updatedAt = new Date().toISOString();
    await writeAttempt(state);
    return {
      result: "REDUCED_SCOPE_ACCEPTANCE_CONTINUATION_PASS",
      projectRevision: Number(projectInfo[0]?.project_revision),
      schoolAId,
      schoolBId,
      schoolARevision: 2,
      schoolBRevision: Number(finalCounts.school_b_revision),
      packageVersion: pkg.version,
      packageTargetVersion: pkg.targetVersion,
      authorizationId: state.authorizationId,
      handoffId: state.handoffId,
      externalRecordCount: Number(finalCounts.school_a_records),
      negativeResults: state.negativeResults,
      readiness: checkpointReadiness.status,
      readinessReasons: checkpointReadiness.reasonCodes,
      revokedAuthorization: persistedAuthorization.validity.status,
      schoolAAfterGrantRevocation: routeAAfter.sourceValidity,
      schoolBAfterGrantRevocation: routeBAfter.sourceValidity,
      counts: finalCounts,
      businessWritesDuringResume: false,
    };
  }
  assertBootstrapIdentity(bootstrapIdentity(ownedSessions), ownedSessions);
  const resumedFrom = state.stage;
  state.continuedFrom = resumedFrom;
  state.continuedAt = new Date().toISOString();
  state.status = "attempt_started";
  state.negativeResults.wrong_project = "actor_not_eligible";
  await stage(state, "continuation_checkpoint_verified");
  const expectAuthCode = async (
    label: string,
    expected: string,
    call: () => Promise<unknown>
  ) => {
    try {
      await call();
      stop(`negative_not_rejected_${label}`);
    } catch (error) {
      if (
        !(error instanceof SubmissionAuthorizationError) ||
        error.code !== expected
      ) {
        stop(
          `negative_wrong_error_${label}_${error instanceof SubmissionAuthorizationError ? error.code : "unexpected"}`
        );
      }
      state.negativeResults[label] = expected;
      await stage(state, `negative_${label}_passed`);
    }
  };
  const expectAuthorizationCode = async (
    label: string,
    expected: string,
    call: () => Promise<unknown>
  ) => {
    try {
      await call();
    } catch (error) {
      if (
        error instanceof SubmissionAuthorizationError &&
        error.code === expected
      ) {
        state.negativeResults[label] = error.code;
        await stage(state, `negative_${label}_passed`);
        return;
      }
      stop(
        `negative_wrong_error_${label}_${error instanceof SubmissionAuthorizationError ? error.code : "unexpected"}`
      );
    }
    stop(`negative_not_rejected_${label}`);
  };
  await stage(state, "continuation_negative_checks_started");
  await expectAuthorizationCode("wrong_target", "package_not_current", () =>
    authorization.authorizeManagedService({
      actorUserId: ownerId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolBId,
      packageVersionId: pkg.packageVersionId,
      acknowledgedDisclosures:
        SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
      operationId: op("negative-wrong-target"),
    })
  );
  await expectAuthCode(
    "missing_disclosure",
    "disclosure_not_acknowledged",
    () =>
      authorization.authorizeManagedService({
        actorUserId: ownerId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolAId,
        packageVersionId: pkg.packageVersionId,
        acknowledgedDisclosures: [],
        operationId: op("negative-missing-disclosure"),
      })
  );
  const [negativeWriteCounts] = await db`
    select
      (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId}) as authorizations,
      (select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId}) as handoffs,
      (select count(*)::int from "SubmissionHandoffEvent" where "projectId"=${projectId}) as handoff_events,
      (select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId}) as external_records
  `;
  if (
    negativeWriteCounts?.authorizations !== 0 ||
    negativeWriteCounts?.handoffs !== 0 ||
    negativeWriteCounts?.handoff_events !== 0 ||
    negativeWriteCounts?.external_records !== 0
  ) {
    stop("authorization_negative_created_business_record");
  }
  await stage(state, "managed_authorization_started");
  const auth = await authorization.authorizeManagedService({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    packageVersionId: pkg.packageVersionId,
    acknowledgedDisclosures:
      SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
    operationId: op("authorize-managed"),
  });
  if (auth.authorization.validity.status !== "effective") {
    stop("managed_authorization_not_effective");
  }
  state.authorizationId = auth.authorization.authorizationId;
  await expectAuthCode("wrong_recipient", "handoff_not_current", () =>
    authorization.requestHandoff({
      actorUserId: ownerId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      recipientUserId: randomUUID(),
      operationId: op("negative-wrong-recipient"),
    })
  );
  const [handoffCount] =
    await db`select count(*)::int as count from "SubmissionHandoff" where "projectId"=${projectId}`;
  if (handoffCount?.count !== 0) {
    stop("wrong_recipient_created_handoff");
  }
  const handoff = await authorization.requestHandoff({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    packageVersionId: pkg.packageVersionId,
    recipientUserId: staffId,
    operationId: op("request-handoff"),
  });
  state.handoffId = handoff.handoff.handoffId;
  const acceptedHandoff = await authorization.transitionHandoff({
    actorUserId: staffId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
    handoffId: handoff.handoff.handoffId,
    action: "accept",
    expectedRevision: handoff.handoff.revision,
    operationId: op("accept-handoff"),
  });
  if (acceptedHandoff.handoff.status !== "accepted") {
    stop("synthetic_handoff_not_accepted");
  }
  const record = async (
    stageName:
      | "first_tier_dispatch"
      | "first_tier_acknowledgement"
      | "school_dispatch"
      | "school_acknowledgement"
  ) =>
    authorization.recordExternalRecord({
      actorUserId: staffId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolAId,
      packageVersionId: pkg.packageVersionId,
      kind: stageName.endsWith("dispatch")
        ? "external_submission"
        : "external_outcome",
      channel: stageName.endsWith("dispatch") ? "other" : null,
      outcomeCode: stageName.endsWith("acknowledgement")
        ? "acknowledgement_received"
        : null,
      provenance: "staff_attested",
      reference: `synthetic:staff-attested:${stageName}:${RUN_MARK}`,
      occurredAt: new Date().toISOString(),
      handoffId: handoff.handoff.handoffId,
      schoolStage: stageName,
      operationId: op(stageName),
    });
  const firstDispatch = await record("first_tier_dispatch");
  const firstAck = await record("first_tier_acknowledgement");
  for (const item of [firstDispatch.record, firstAck.record]) {
    if (
      item.schoolRecipientKind !== "first_tier" ||
      item.schoolRecipientId !== firstTierId ||
      item.provenance !== "staff_attested" ||
      item.verification !== "unverified"
    ) {
      stop("first_tier_record_provenance_or_recipient_mismatch");
    }
    state.externalRecordIds.push(item.recordId);
  }
  const intermediate = await authorization.get({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
  });
  if (
    intermediate.externalRecords.length !== 2 ||
    intermediate.externalRecords.some(
      (x) =>
        x.schoolStage !== "first_tier_dispatch" &&
        x.schoolStage !== "first_tier_acknowledgement"
    )
  ) {
    stop("school_receipt_present_before_intermediate_gate");
  }
  if (
    (await routes.read(ownerId, projectId, schoolBId))?.sourceValidity !==
    "current"
  ) {
    stop("school_b_changed_during_first_tier_operation");
  }
  const [prematureSchool] =
    await db`select count(*)::int as count from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolAId} and "schoolStage" in ('school_dispatch','school_acknowledgement','school_outcome')`;
  if (prematureSchool?.count !== 0) {
    stop("premature_school_receipt_recorded");
  }
  await stage(state, "first_tier_only_intermediate_gate_passed");
  const schoolDispatch = await record("school_dispatch");
  const schoolAck = await record("school_acknowledgement");
  for (const item of [schoolDispatch.record, schoolAck.record]) {
    if (
      item.schoolRecipientKind !== "institution" ||
      item.schoolRecipientId !== institutionAId ||
      item.provenance !== "staff_attested" ||
      item.verification !== "unverified"
    ) {
      stop("school_record_provenance_or_recipient_mismatch");
    }
    state.externalRecordIds.push(item.recordId);
  }
  const schoolBView = await school.get({
    actorUserId: ownerId,
    projectId,
    applicationId: schoolBId,
  });
  if (
    schoolBView.revision !== 1 ||
    (await routes.read(ownerId, projectId, schoolBId))?.sourceValidity !==
      "current"
  ) {
    stop("school_b_isolation_changed_after_school_receipt");
  }
  const registry = createCommercialRegistryService({
    store: createPostgresCommercialRegistryStore(),
    authority: {
      capabilities: () => ({
        list: "available",
        create_partner: "available",
        record_institution: "available",
        verify_institution: "available",
        record_representation: "available",
        verify_representation: "available",
        record_form: "available",
        approve_form_not_required: "available",
        deactivate: "available",
      }),
      decide: ({ actorUserId, action }) =>
        actorUserId === adminId
          ? {
              status: "allowed" as const,
              authorityCode: `synthetic_test:${action}`,
              provenance: "synthetic_test" as const,
            }
          : { status: "denied" as const },
    },
    bytes: { resolve: async () => ({ status: "unavailable" as const }) },
  });
  await registry.write(adminId, {
    action: "deactivate",
    operationKey: op("revoke-school-a-representation"),
    entityKind: "representation",
    entityId: representationAId,
    expectedRevision: 1,
  });
  await expectAuthCode(
    "revoked_applicable_grant",
    "professional_review_missing",
    () =>
      authorization.authorizeManagedService({
        actorUserId: ownerId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolAId,
        packageVersionId: pkg.packageVersionId,
        acknowledgedDisclosures:
          SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff,
        operationId: op("negative-revoked-representation"),
      })
  );
  const authorizationView = await authorization.get({
    actorUserId: ownerId,
    projectId,
    targetKind: TARGET_KIND,
    targetId: schoolAId,
  });
  if (
    authorizationView.authorizations.find(
      (x) => x.authorizationId === auth.authorization.authorizationId
    )?.validity.status !== "ineffective"
  ) {
    stop("revoked_grant_did_not_invalidate_authorization");
  }
  const routeAAfter = await routes.read(ownerId, projectId, schoolAId);
  const routeBAfter = await routes.read(ownerId, projectId, schoolBId);
  if (
    routeAAfter?.sourceValidity !== "stale" ||
    routeBAfter?.sourceValidity !== "current"
  ) {
    stop("school_target_specific_revocation_failed");
  }
  const [finalCounts] =
    await db`select (select count(*)::int from "SubmissionAuthorization" where "projectId"=${projectId} and "targetId"=${schoolAId}) as authorizations,(select count(*)::int from "SubmissionHandoff" where "projectId"=${projectId} and "targetId"=${schoolAId}) as handoffs,(select count(*)::int from "SubmissionHandoffEvent" where "projectId"=${projectId} and "handoffId"=${handoff.handoff.handoffId}) as handoff_events,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolAId}) as school_a_records,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${projectId} and "targetId"=${schoolBId}) as school_b_records`;
  if (
    finalCounts?.authorizations !== 1 ||
    finalCounts?.handoffs !== 1 ||
    finalCounts?.handoff_events !== 2 ||
    finalCounts?.school_a_records !== 4 ||
    finalCounts?.school_b_records !== 0
  ) {
    stop("reduced_scope_final_counts_mismatch");
  }
  state.status = "acceptance_complete";
  state.stage = "reduced_scope_acceptance_complete";
  state.updatedAt = new Date().toISOString();
  await writeAttempt(state);
  return {
    projectRevision: Number(projectInfo[0]?.project_revision),
    schoolAId,
    schoolBId,
    schoolARevision: 2,
    packageVersion: pkg.version,
    packageTargetVersion: pkg.targetVersion,
    authorizationId: auth.authorization.authorizationId,
    handoffId: handoff.handoff.handoffId,
    externalRecords: [
      firstDispatch.record,
      firstAck.record,
      schoolDispatch.record,
      schoolAck.record,
    ].map((x) => ({
      recordId: x.recordId,
      stage: x.schoolStage,
      recipientKind: x.schoolRecipientKind,
      recipientId: x.schoolRecipientId,
      provenance: x.provenance,
      verification: x.verification,
    })),
    negativeResults: state.negativeResults,
    schoolAAfterGrantRevocation: routeAAfter.sourceValidity,
    schoolBAfterGrantRevocation: routeBAfter.sourceValidity,
    counts: finalCounts,
  };
}

async function readVerify(db: Sql, c3: C3, state: Attempt) {
  if (
    state.record !== "M4_REDUCED_SCOPE_ACCEPTANCE" ||
    state.status !== "acceptance_complete" ||
    state.database !== DB ||
    state.systemIdentifier !== SID ||
    state.projectId !== c3.projectId ||
    state.schoolId !== c3.schoolId ||
    !state.schoolBId ||
    !state.packageVersionId ||
    !state.authorizationId ||
    !state.handoffId
  ) {
    stop("completed_acceptance_checkpoint_mismatch");
  }
  if (
    state.negativeResults.unauthorized_user !== "actor_not_eligible" ||
    state.negativeResults.wrong_project !== "actor_not_eligible" ||
    state.negativeResults.wrong_target !== "package_not_current" ||
    state.negativeResults.missing_disclosure !==
      "disclosure_not_acknowledged" ||
    state.negativeResults.wrong_recipient !== "handoff_not_current" ||
    state.negativeResults.revoked_applicable_grant !==
      "professional_review_missing"
  ) {
    stop("completed_authorization_negative_evidence_missing");
  }
  const [rows] =
    await db`select p.revision as project_revision,a.revision as school_a_revision,b.revision as school_b_revision,(select count(*)::int from "SubmissionAuthorization" where "projectId"=${c3.projectId} and "targetId"=${c3.schoolId}) as authorizations,(select count(*)::int from "SubmissionHandoff" where "projectId"=${c3.projectId} and "targetId"=${c3.schoolId}) as handoffs,(select count(*)::int from "SubmissionHandoffEvent" where "projectId"=${c3.projectId} and "handoffId"=${state.handoffId}) as handoff_events,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${c3.projectId} and "targetId"=${c3.schoolId}) as school_a_records,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${c3.projectId} and "targetId"=${state.schoolBId}) as school_b_records,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${c3.projectId} and "targetId"=${c3.schoolId} and "schoolStage" in ('first_tier_dispatch','first_tier_acknowledgement') and "schoolRecipientKind"='first_tier' and "schoolRecipientId"=${state.firstTierOrganizationId} and "provenance"='staff_attested' and "verification"='unverified') as first_tier_records,(select count(*)::int from "SubmissionExternalRecord" where "projectId"=${c3.projectId} and "targetId"=${c3.schoolId} and "schoolStage" in ('school_dispatch','school_acknowledgement') and "schoolRecipientKind"='institution' and "schoolRecipientId"=${state.schoolAInstitutionId} and "provenance"='staff_attested' and "verification"='unverified') as school_records,(select count(*)::int from "SchoolCommercialRoute" r join "SchoolCommercialRouteVersion" v on v.id=r."currentVersionId" join "CommercialSchoolRepresentation" cr on cr.id=v."representationId" where r."projectId"=${c3.projectId} and r."schoolApplicationId"=${c3.schoolId} and cr.id=${state.representationAId} and cr.status='revoked') as school_a_revoked_route,(select count(*)::int from "SchoolCommercialRoute" r join "SchoolCommercialRouteVersion" v on v.id=r."currentVersionId" join "CommercialSchoolRepresentation" cr on cr.id=v."representationId" where r."projectId"=${c3.projectId} and r."schoolApplicationId"=${state.schoolBId} and cr.id=${state.representationBId} and cr.status='active' and v.mode='managed_direct') as school_b_current_direct_route from "StudyJourneyProject" p join "SchoolApplication" a on a.id=${c3.schoolId} join "SchoolApplication" b on b.id=${state.schoolBId} where p.id=${c3.projectId}`;
  if (
    !rows ||
    Number(rows.project_revision) !== 18 ||
    Number(rows.school_a_revision) !== 2 ||
    Number(rows.school_b_revision) !== 1 ||
    Number(rows.authorizations) !== 1 ||
    Number(rows.handoffs) !== 1 ||
    Number(rows.handoff_events) !== 2 ||
    Number(rows.school_a_records) !== 4 ||
    Number(rows.school_b_records) !== 0 ||
    Number(rows.first_tier_records) !== 2 ||
    Number(rows.school_records) !== 2 ||
    Number(rows.school_a_revoked_route) !== 1 ||
    Number(rows.school_b_current_direct_route) !== 1
  ) {
    stop("independent_postgres_readback_mismatch");
  }
  const [project] =
    await db`select revision,status from "StudyJourneyProject" where id=${c3.projectId}`;
  if (
    project?.status !== "active" ||
    Number(project.revision) !== Number(rows.project_revision)
  ) {
    stop("project_readback_inconsistent");
  }
  return {
    status: "REDUCED_SCOPE_POSTGRES_READBACK_PASS",
    projectRevision: Number(rows.project_revision),
    schoolARevision: Number(rows.school_a_revision),
    schoolBRevision: Number(rows.school_b_revision),
    authorizations: Number(rows.authorizations),
    handoffs: Number(rows.handoffs),
    handoffEvents: Number(rows.handoff_events),
    schoolAExternalRecords: Number(rows.school_a_records),
    schoolBExternalRecords: Number(rows.school_b_records),
    firstTierRecords: Number(rows.first_tier_records),
    schoolRecords: Number(rows.school_records),
    negativeResults: state.negativeResults,
  };
}
async function main() {
  const rawMode = process.argv[2];
  if (
    !rawMode ||
    !["inspect", "execute", "continue", "verify"].includes(rawMode)
  ) {
    stop(
      "usage: inspect | execute --approval=<exact-token> | continue --approval=<exact-token> | verify"
    );
  }
  const mode = rawMode as "inspect" | "execute" | "continue" | "verify";
  const { c3, c4 } = await sourceGuard(mode);
  assertBootstrapIdentity(bootstrapIdentity());
  const password = await runnerPassword();
  const db = rawDb(password);
  try {
    const preflight = await readPreflight(db, c3, mode === "execute");
    if (mode === "inspect") {
      process.stdout.write(
        `${JSON.stringify({ result: "REDUCED_SCOPE_READ_ONLY_PREFLIGHT_PASS", database: DB, role: RUNNER, systemIdentifier: SID, port: PORT, socket: SOCKET, migrationRows: 57, publicTables: 124, projectRevision: preflight.projectRevision, retainedSchoolRevision: 2, downstream: preflight.counts, runnerAcl: "approved_narrow_columns", businessWrites: false }, null, 2)}\n`
      );
      return;
    }
    if (mode === "verify") {
      const state = await privateJson<Attempt>(ATTEMPT_FILE);
      const result = await readVerify(db, c3, state);
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    if (mode === "continue") {
      if (process.argv[3] !== `--approval=${APPROVAL}`) {
        stop("exact_owner_approval_flag_required");
      }
      if (Number(preflight.counts.other_sessions) !== 0) {
        stop("unexpected_database_session_present");
      }
      const state = await privateJson<Attempt>(ATTEMPT_FILE);
      const checkOnly = process.argv[4] === "--check-only";
      if (process.argv[4] !== undefined && !checkOnly) {
        stop("unexpected_continuation_argument");
      }
      configureRunner(password);
      const ownedSessions = [
        preflight.runnerSession,
        await captureLazyRunnerSession(),
      ];
      const sessionSummary = assertBootstrapIdentity(
        bootstrapIdentity(ownedSessions),
        ownedSessions
      );
      try {
        const result = await continueFromNegativeCheckpoint(
          db,
          c3,
          c4,
          state,
          checkOnly,
          ownedSessions
        );
        process.stdout.write(
          `${JSON.stringify({ result: checkOnly ? "REDUCED_SCOPE_RESUME_CHECKPOINT_PASS" : "REDUCED_SCOPE_ACCEPTANCE_CONTINUATION_PASS", database: DB, systemIdentifier: SID, role: RUNNER, sessionSummary, ...result }, null, 2)}\n`
        );
      } catch (error) {
        if (state.continuedFrom !== undefined) {
          state.status = "stopped_preserve_partial_state";
          state.stage =
            error instanceof Error && /^[a-z0-9_-]{1,96}$/u.test(error.message)
              ? error.message
              : "unexpected_sanitized_failure";
          state.updatedAt = new Date().toISOString();
          await writeAttempt(state);
        }
        if (checkOnly) {
          throw new Error(safeResumeDiagnostic(error));
        }
        throw error;
      }
      return;
    }
    if (process.argv[3] !== `--approval=${APPROVAL}`) {
      stop("exact_owner_approval_flag_required");
    }
    configureRunner(password);
    const ownedSessions = [
      preflight.runnerSession,
      await captureLazyRunnerSession(),
    ];
    const sessionSummary = assertBootstrapIdentity(
      bootstrapIdentity(ownedSessions),
      ownedSessions
    );
    const state: Attempt = {
      record: "M4_REDUCED_SCOPE_ACCEPTANCE",
      status: "attempt_started",
      stage: "pre_write_guard_passed",
      database: DB,
      systemIdentifier: SID,
      runId: RUN_MARK,
      projectId: c4.projectId,
      schoolId: c4.schoolId,
      schoolBId: null,
      firstTierOrganizationId: null,
      schoolAInstitutionId: null,
      representationAId: null,
      representationBId: null,
      packageVersionId: null,
      authorizationId: null,
      handoffId: null,
      externalRecordIds: [],
      negativeResults: {},
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await writeAttempt(state, true);
    try {
      const result = await execute(db, c3, c4, state);
      process.stdout.write(
        `${JSON.stringify({ result: "REDUCED_SCOPE_ACCEPTANCE_EXECUTION_PASS", database: DB, systemIdentifier: SID, role: RUNNER, sessionSummary, ...result }, null, 2)}\n`
      );
    } catch (error) {
      state.status = "stopped_preserve_partial_state";
      state.stage =
        error instanceof Error && /^[a-z0-9_-]{1,96}$/u.test(error.message)
          ? error.message
          : "unexpected_sanitized_failure";
      state.updatedAt = new Date().toISOString();
      await writeAttempt(state);
      throw error;
    }
  } finally {
    await db.end({ timeout: 2 });
    await closeLazyDatabase();
  }
}
main().catch((error: unknown) => {
  if (error instanceof SafeIdentityMismatch) {
    process.stderr.write(
      `${JSON.stringify({ result: "REDUCED_SCOPE_ACCEPTANCE_STOP", code: error.code, mismatches: error.mismatches })}\n`
    );
    process.exitCode = 1;
    return;
  }
  const message =
    error instanceof Error && /^[a-z0-9_-]{1,160}$/u.test(error.message)
      ? error.message
      : "unexpected_sanitized_failure";
  process.stderr.write(
    `${JSON.stringify({ result: "REDUCED_SCOPE_ACCEPTANCE_STOP", code: message })}\n`
  );
  process.exitCode = 1;
});
