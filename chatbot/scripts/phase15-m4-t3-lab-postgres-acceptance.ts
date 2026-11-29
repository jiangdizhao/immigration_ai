// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard the owner-authorized isolated T3 laboratory runner.
/**
 * One append-only, service-backed M4 T3 scenario in the dedicated local lab.
 *
 * This process writes only to the separately authorized M4 lab. Synthetic
 * commercial, contract, signature, payment, handoff and school-channel decisions
 * are scoped to the generated target and are never imported by runtime code.
 * School dispatch/receipt are persisted as unverified staff attestations; this
 * runner performs no external transmission.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type postgres from "postgres";
import { createCommercialRegistryService } from "@/lib/commercial-registry/service";
import { createPostgresCommercialRegistryStore } from "@/lib/db/commercial-registry-repository";
import { loadManagedHandoffSnapshot } from "@/lib/db/managed-handoff-snapshot-repository";
import { createProjectFoundationRepository } from "@/lib/db/project-foundation";
import { createProjectStaffAssignmentRepository } from "@/lib/db/project-staff-assignment-repository";
import { closeLazyDatabase, getLazyDatabase } from "@/lib/db/runtime-client";
import { createPostgresSchoolCommercialAssignmentStore } from "@/lib/db/school-commercial-assignment-repository";
import { createPostgresSchoolCommercialRouteStore } from "@/lib/db/school-commercial-route-repository";
import { createServiceEngagementRepository } from "@/lib/db/service-engagement-repository";
import { createServicePaymentRepository } from "@/lib/db/service-payment-repository";
import { evaluateManagedHandoffReadiness } from "@/lib/managed-handoff/evaluator";
import { MANAGED_HANDOFF_REASON_CODES } from "@/lib/managed-handoff/policy";
import { managedHandoffPortsFromSnapshot } from "@/lib/managed-handoff/snapshot";
import type { SchoolApplicationCatalogResolver } from "@/lib/school-applications/ports";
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
import {
  EXACT_TARGET_TERMS_SCHEMA_VERSION,
  parseExactTargetAgreementTerms,
} from "@/lib/service-engagement/exact-target-terms";
import { createServiceEngagementHandlers } from "@/lib/service-engagement/http";
import {
  buildServiceSignaturePayload,
  hashServiceEngagementOperationRequest,
  hashServiceResourceObservation,
  hashServiceSignaturePayload,
  SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
} from "@/lib/service-engagement/policy";
import type {
  ServiceSignatureEvidenceVerifier,
  ServiceSignatureVerificationInput,
} from "@/lib/service-engagement/signature";
import {
  createSyntheticProjectResourceDisclosureResolver,
  createSyntheticProjectResourceRevalidator,
} from "@/lib/service-engagement/synthetic-authorities";
import {
  hashServicePaymentOperationRequest,
  servicePaymentConditionRequestIdentity,
} from "@/lib/service-payment/policy";
import { createSyntheticServicePaymentContractAuthority } from "@/lib/service-payment/synthetic-authorities";
import {
  SUBMISSION_AUTHORIZATION_ERROR_CODES,
  SubmissionAuthorizationError,
} from "@/lib/submission-authorization/contracts";
import { SUBMISSION_AUTHORIZATION_DISCLOSURES } from "@/lib/submission-authorization/policy";
import type {
  ExactPackageReader,
  HandoffAuthorityPort,
  ManagedReadinessReader,
  SchoolStaffObservationReader,
  SubmissionAuthorizationStore,
} from "@/lib/submission-authorization/ports";
import { createPostgresSubmissionAuthorizationStore } from "@/lib/submission-authorization/postgres-repository";
import { createSubmissionAuthorizationService } from "@/lib/submission-authorization/service";
import {
  createPrefetchedTargetProvider,
  observeM8PackageTarget,
} from "@/lib/submission-authorization/targets";
import {
  SUBMISSION_CONFIRMATION_TYPES,
  SUBMISSION_PACKAGE_ERROR_CODES,
  SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
  SubmissionPackageError,
} from "@/lib/submission-packages/contracts";
import { createPostgresSubmissionPackageStore } from "@/lib/submission-packages/postgres-repository";
import { createSubmissionPackageService } from "@/lib/submission-packages/service";
import { createSchoolTargetReader } from "@/lib/submission-packages/targets";
import {
  sanitizedRepositoryFailure,
  sanitizedSubmissionAuthorizationErrorCode,
} from "./phase15-m4-t3-lab-diagnostics";
import {
  assertM4T3LabClientCoordinates,
  assertM4T3LabEnvironment,
  assertM4T3LabPostAcceptedHandoffResumeRequest,
  assertM4T3LabPostDisclosureResumeRequest,
  assertM4T3LabPostM8Request,
  assertM4T3LabPostVerifiedResumeRequest,
  assertM4T3LabResumeRequest,
  assertM4T3LabSignatureResumeRequest,
  type M4T3PostAcceptedHandoffResumeRequest,
  type M4T3PostDisclosureResumeRequest,
  type M4T3PostVerifiedResumeRequest,
  type M4T3SignatureResumeRequest,
  m4T3ResumeEntryStage,
  PHASE15_M4_T3_LAB,
} from "./phase15-m4-t3-lab-guard";
import {
  m4T3PackageBuildTargetVersion,
  sanitizedM4T3PackageBuildPreconditionCode,
  sanitizedSubmissionPackageErrorCode,
} from "./phase15-m4-t3-package-build-guard";
import { createM4T3SyntheticSignatureVerifier } from "./phase15-m4-t3-signature-verifier";
import { normalizeDatabaseTimestamp } from "./phase15-m4-timestamp-normalization";

const BASE_COMMIT = "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60";
const MARKER = "P15 M4 T3 Lab Synthetic ";
const TARGET_KIND = "managed_school_application" as const;
const RETAINED_SIGNATURE_RESUME_SCOPE = {
  runId: "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
  projectId: "166944b4-b030-498c-b4ab-f02562501910",
  schoolId: "bd197d33-1312-490a-bb23-75b9261d6f27",
  engagementId: "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  agreementVersionId: "cda7ed69-824c-4b7c-948d-d9dd0444b0fb",
  rejectedEvidenceId: "91feee40-d9e2-4733-ad51-1ef626cff461",
  rejectedPayloadHash:
    "6ba1319fb7959ffa08f653a73cf0300c4245775a3b7407b0c4a2c756b34d8378",
  rejectedDeclaredSignedAt: "2026-11-28T06:05:10.906Z",
  rejectedVerifiedAt: "2026-11-28T06:05:10.927Z",
  rejectedSubmitRequestHash:
    "bd2faf0fd00ea80c2b681bb8f0fda1f21e4bd2e50a1c6cf5d6ea9b8ed7e3aa14",
} as const;
const RETAINED_POST_VERIFIED_RESUME_SCOPE = {
  runId: "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
  projectId: "166944b4-b030-498c-b4ab-f02562501910",
  schoolId: "bd197d33-1312-490a-bb23-75b9261d6f27",
  engagementId: "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  agreementVersionId: "cda7ed69-824c-4b7c-948d-d9dd0444b0fb",
  rejectedEvidenceId: "91feee40-d9e2-4733-ad51-1ef626cff461",
  rejectedPayloadHash:
    "6ba1319fb7959ffa08f653a73cf0300c4245775a3b7407b0c4a2c756b34d8378",
  rejectedDeclaredSignedAt: "2026-11-28T06:05:10.906Z",
  rejectedVerifiedAt: "2026-11-28T06:05:10.927Z",
  rejectedSubmitRequestHash:
    "bd2faf0fd00ea80c2b681bb8f0fda1f21e4bd2e50a1c6cf5d6ea9b8ed7e3aa14",
  retryAttemptId: "c58646ff-7d71-454d-a031-6ae407736738",
  retryEvidenceId: "bf31d7ca-67bd-44e6-bfe7-9ba8ebc1a4ed",
  projectRevision: 13,
  engagementRevision: 8,
  retryDeclaredSignedAt: "2026-11-28T07:00:20.702Z",
  retryVerifiedAt: "2026-11-28T07:00:20.750Z",
} as const;
const RETAINED_POST_DISCLOSURE_RESUME_SCOPE = {
  runId: "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
  projectId: "166944b4-b030-498c-b4ab-f02562501910",
  schoolId: "bd197d33-1312-490a-bb23-75b9261d6f27",
  engagementId: "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  agreementVersionId: "cda7ed69-824c-4b7c-948d-d9dd0444b0fb",
  retryAttemptId: "c58646ff-7d71-454d-a031-6ae407736738",
  retryEvidenceId: "bf31d7ca-67bd-44e6-bfe7-9ba8ebc1a4ed",
  projectRevision: 19,
  engagementRevision: 9,
  schoolRevision: 2,
  priorProjectRevision: 13,
  activationProjectRevision: 14,
  paymentProjectRevision: 15,
  routeProjectRevision: 16,
  assignmentProposalProjectRevision: 17,
  assignmentAcceptanceProjectRevision: 18,
  disclosureProjectRevision: 19,
} as const;
const RETAINED_CONFIRMED_M8_SCOPE = {
  packageId: "62c46b7f-0f37-4b8b-970c-2e71e42c8cbe",
  authorizationId: "e6fccb6c-7faa-49d3-8e44-c947d2c4962a",
  handoffId: "96fd37bc-0cab-4064-bd52-7c1eefa3ab1d",
  packageVersion: 1,
  targetVersion: 2,
  manifestSha256:
    "953915c7c5440c88c102149a4e56758833fde3ca05611d19bd7b5c299a22914c",
} as const;
const MIGRATION_0055_SHA256 =
  "aa01eb369ebff837905168fc2d8942cd941b90081497e206cbb7d49e26938184";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const sha = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const operationKey = (run: string, name: string) => `m4t3-${run}-${name}`;
const signatureRetryOperationKey = (
  run: string,
  attemptId: string,
  action: "submit" | "verify"
) => operationKey(run, `sig-retry-${attemptId}-${action}`);
const signatureRetryEvidenceRef = (run: string, attemptId: string) =>
  `synthetic:m4t3:${run}:retry:${attemptId}`;
const signatureRetryEvidenceSha256 = (run: string, attemptId: string) =>
  sha(`synthetic-signature-bytes:${run}:retry:${attemptId}`);

type Journal = { entries: { idx: number; tag: string; when: number }[] };
type RawClient = ReturnType<typeof postgres>;

class SafeHttpStatusFailure extends Error {
  readonly expectedStatus: number;
  readonly actualStatus: number;
  readonly applicationErrorCode: string;
  readonly responseStage: string;

  constructor(input: {
    readonly expectedStatus: number;
    readonly actualStatus: number;
    readonly applicationErrorCode: string;
    readonly responseStage: string;
  }) {
    super("unexpected_sanitized_http_status");
    this.name = "SafeHttpStatusFailure";
    this.expectedStatus = input.expectedStatus;
    this.actualStatus = input.actualStatus;
    this.applicationErrorCode = input.applicationErrorCode;
    this.responseStage = input.responseStage;
  }
}

class M8DiagnosticWriteBoundary extends Error {
  constructor() {
    super("m8_diagnostic_write_boundary");
    this.name = "M8DiagnosticWriteBoundary";
  }
}

function safeM8DiagnosticError(error: unknown) {
  if (error instanceof SubmissionAuthorizationError) {
    return SUBMISSION_AUTHORIZATION_ERROR_CODES.includes(error.code)
      ? { category: "submission_authorization_error", code: error.code }
      : { category: "unexpected_exception" };
  }
  if (error instanceof SubmissionPackageError) {
    return SUBMISSION_PACKAGE_ERROR_CODES.includes(error.code)
      ? { category: "submission_package_error", code: error.code }
      : { category: "unexpected_exception" };
  }
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  if (typeof code === "string" && /^[0-9A-Z]{5}$/u.test(code)) {
    return { category: "postgres_error", code };
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AssertionError"
  ) {
    return { category: "assertion_failed" };
  }
  return { category: "unexpected_exception" };
}

function m8DiagnosticReasons(value: readonly string[]) {
  return value.filter((code) =>
    MANAGED_HANDOFF_REASON_CODES.includes(
      code as (typeof MANAGED_HANDOFF_REASON_CODES)[number]
    )
  );
}

function parseMigrationObjects(source: string) {
  const names = (pattern: RegExp) =>
    [...source.matchAll(pattern)].map((match) => match[1] as string);
  return {
    tables: names(/^CREATE TABLE IF NOT EXISTS "([A-Za-z0-9_]+)"/gmu),
    constraints: names(/\bCONSTRAINT "([A-Za-z0-9_]+)"/gu),
    indexes: names(
      /^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS "([A-Za-z0-9_]+)"/gmu
    ),
    functions: names(/^CREATE FUNCTION "([A-Za-z0-9_]+)"/gmu),
    triggers: names(/^CREATE (?:CONSTRAINT )?TRIGGER "([A-Za-z0-9_]+)"/gmu),
  };
}

async function auditDatabase(
  client: RawClient,
  expectedSystemIdentifier: string
) {
  const [identity] = await client`
    select current_database() as database, current_user as role,
           current_schema() as schema, current_setting('port')::int as port,
           current_setting('TimeZone') as timezone,
           current_setting('server_version_num')::int as server_version_num,
           inet_client_addr()::text as client_address,
           (select system_identifier::text from pg_control_system()) as system_identifier,
           r.rolsuper as superuser, r.rolcreatedb as create_database,
           r.rolcreaterole as create_role, r.rolreplication as replication,
           has_database_privilege(current_user, current_database(), 'CREATE') as database_create,
           has_schema_privilege(current_user, 'public', 'CREATE') as public_create,
           has_table_privilege(current_user, 'drizzle.__drizzle_migrations', 'TRUNCATE') as ledger_truncate
      from pg_roles r where r.rolname = current_user
  `;
  assert.deepEqual(
    [
      identity?.database,
      identity?.role,
      identity?.schema,
      identity?.port,
      identity?.timezone,
      identity?.server_version_num,
      identity?.client_address,
      identity?.system_identifier,
      identity?.superuser,
      identity?.create_database,
      identity?.create_role,
      identity?.replication,
      identity?.database_create,
      identity?.public_create,
      identity?.ledger_truncate,
    ],
    [
      PHASE15_M4_T3_LAB.database,
      PHASE15_M4_T3_LAB.runner,
      "public",
      Number(PHASE15_M4_T3_LAB.port),
      "UTC",
      170_012,
      null,
      expectedSystemIdentifier,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ],
    "m4_t3_lab_identity_mismatch"
  );

  const schemas = await client`
    select schema_name from information_schema.schemata
     where schema_name <> 'information_schema' and schema_name not like 'pg\\_%'
     order by schema_name
  `;
  assert.deepEqual(
    schemas.map((row) => String(row.schema_name)),
    ["drizzle", "public"],
    "m4_t3_lab_schema_mismatch"
  );
  const tableGrants = await client`
    select has_table_privilege(current_user, 'public."StudyJourneyProject"', 'SELECT') as can_select,
           has_table_privilege(current_user, 'public."StudyJourneyProject"', 'INSERT') as can_insert,
           has_table_privilege(current_user, 'public."StudyJourneyProject"', 'UPDATE') as can_update,
           has_table_privilege(current_user, 'public."StudyJourneyProject"', 'DELETE') as can_delete,
           has_table_privilege(current_user, 'public."StudyJourneyProject"', 'TRUNCATE') as can_truncate
  `;
  assert.deepEqual(
    [
      tableGrants[0]?.can_select,
      tableGrants[0]?.can_insert,
      tableGrants[0]?.can_update,
      tableGrants[0]?.can_delete,
      tableGrants[0]?.can_truncate,
    ],
    [true, true, true, true, false],
    "m4_t3_lab_project_privileges_mismatch"
  );

  const journal = JSON.parse(
    await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
  ) as Journal;
  const committedJournalText = execFileSync(
    "git",
    ["show", `${BASE_COMMIT}:chatbot/lib/db/migrations/meta/_journal.json`],
    { encoding: "utf8" }
  );
  const committedJournal = JSON.parse(committedJournalText) as Journal;
  assert.equal(
    journal.entries.length,
    57,
    "m4_t3_lab_working_journal_length_mismatch"
  );
  assert.equal(
    committedJournal.entries.length,
    55,
    "m4_t3_lab_committed_journal_length_mismatch"
  );
  assert.deepEqual(
    journal.entries.slice(0, 55),
    committedJournal.entries,
    "m4_t3_lab_migration_journal_prefix_mismatch"
  );
  assert.equal(
    journal.entries.at(55)?.idx,
    55,
    "m4_t3_lab_0055_journal_index_mismatch"
  );
  assert.equal(
    journal.entries.at(55)?.tag,
    "0055_phase15_m4_exact_engagement",
    "m4_t3_lab_0055_journal_tag_mismatch"
  );
  assert.equal(
    journal.entries.at(56)?.idx,
    56,
    "m4_t3_lab_0056_journal_index_mismatch"
  );
  assert.equal(
    journal.entries.at(56)?.tag,
    "0056_phase15_m4_engagement_scope_array_cast",
    "m4_t3_lab_0056_journal_tag_mismatch"
  );

  const ledger =
    await client`select hash, created_at from drizzle.__drizzle_migrations order by created_at`;
  assert.equal(ledger.length, 57, "m4_t3_lab_migration_ledger_length_mismatch");
  for (let i = 0; i < journal.entries.length; i += 1) {
    const entry = journal.entries[i];
    const row = ledger[i];
    assert.ok(entry && row, "m4_t3_lab_migration_ledger_entry_missing");
    assert.equal(
      Number(row.created_at),
      entry.when,
      `ledger timestamp ${entry.tag}`
    );
    const path = `lib/db/migrations/${entry.tag}.sql`;
    const workingSql = await readFile(resolve(path));
    if (i < 55) {
      const committedSql = execFileSync("git", [
        "show",
        `${BASE_COMMIT}:chatbot/${path}`,
      ]);
      assert.equal(
        sha(workingSql),
        sha(committedSql),
        `historical migration changed: ${entry.tag}`
      );
      assert.equal(
        row.hash,
        sha(committedSql),
        `committed migration ledger hash: ${entry.tag}`
      );
    } else {
      assert.equal(
        row.hash,
        sha(workingSql),
        `current migration ledger hash: ${entry.tag}`
      );
    }
  }
  assert.equal(
    sha(
      await readFile(
        resolve("lib/db/migrations/0055_phase15_m4_exact_engagement.sql")
      )
    ),
    MIGRATION_0055_SHA256,
    "0055 migration source must remain byte-for-byte unchanged"
  );

  const source = await readFile(
    resolve("lib/db/migrations/0055_phase15_m4_exact_engagement.sql"),
    "utf8"
  );
  const expected = parseMigrationObjects(source);
  const [tableRows, constraintRows, indexRows, functionRows, triggerRows] =
    await Promise.all([
      client`select tablename as name from pg_tables where schemaname='public'`,
      client`select conname as name, convalidated as valid from pg_constraint where connamespace='public'::regnamespace`,
      client`select indexname as name from pg_indexes where schemaname='public'`,
      client`select p.proname as name from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`,
      client`select t.tgname as name, t.tgenabled as enabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal`,
    ]);
  assert.equal(
    tableRows.length,
    124,
    "m4_t3_lab_unexpected_public_table_count"
  );
  const have = (rows: readonly Record<string, unknown>[]) =>
    new Set(rows.map((row) => String(row.name)));
  for (const name of expected.tables) {
    assert.ok(have(tableRows).has(name), `missing table ${name}`);
  }
  for (const name of expected.constraints) {
    assert.ok(have(constraintRows).has(name), `missing constraint ${name}`);
  }
  for (const name of expected.indexes) {
    assert.ok(have(indexRows).has(name), `missing index ${name}`);
  }
  for (const name of expected.functions) {
    assert.ok(have(functionRows).has(name), `missing function ${name}`);
  }
  const enabledTriggers = new Map(
    triggerRows.map((row) => [String(row.name), String(row.enabled)])
  );
  for (const name of expected.triggers) {
    assert.ok(
      ["O", "A"].includes(enabledTriggers.get(name) ?? ""),
      `missing/disabled trigger ${name}`
    );
  }
  assert.ok(
    constraintRows.every((row) => row.valid === true),
    "unvalidated public constraint"
  );

  const [scopeFunction] = await client`
    select pg_get_functiondef('public.phase15_m4_engagement_target_complete()'::regprocedure) as definition
  `;
  assert.match(
    String(scopeFunction?.definition ?? ""),
    /array_agg\(DISTINCT "scopeCode"::text ORDER BY "scopeCode"::text\)/u,
    "installed 0056 scope aggregate must be text[]"
  );

  const [targetPrivileges] = await client`
    select has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'SELECT') as select_ok,
           has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'INSERT') as insert_ok,
           has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'UPDATE') as update_ok,
           has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'DELETE') as delete_ok,
           has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'TRUNCATE') as truncate_ok
  `;
  assert.deepEqual(
    [
      targetPrivileges?.select_ok,
      targetPrivileges?.insert_ok,
      targetPrivileges?.update_ok,
      targetPrivileges?.delete_ok,
      targetPrivileges?.truncate_ok,
    ],
    [true, true, true, true, false],
    "m4_t3_lab_target_privileges_mismatch"
  );
  return {
    migrationRows: ledger.length,
    migrationHead: journal.entries.at(-1)?.tag,
    publicTables: tableRows.length,
    migrationObjects: {
      tables: expected.tables.length,
      constraints: expected.constraints.length,
      indexes: expected.indexes.length,
      functions: expected.functions.length,
      triggers: expected.triggers.length,
    },
  };
}

function sqlClientFromRuntime() {
  const database = getLazyDatabase() as unknown as {
    _: { session: { client: RawClient } };
  };
  return database._.session.client;
}

function responseRequest(body: unknown) {
  return new Request("http://phase15-m4-t3-lab.invalid/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function expectResponse<T>(
  response: Response,
  expected: number,
  stage: string
): Promise<T> {
  if (response.status !== expected) {
    let applicationErrorCode = "unavailable";
    try {
      const body = (await response.clone().json()) as Record<string, unknown>;
      const candidates = [body.code, body.errorCode, body.error];
      const found = candidates.find(
        (value) =>
          typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/u.test(value)
      );
      if (typeof found === "string") {
        applicationErrorCode = found;
      } else if (typeof body.error === "string") {
        const safeMessageCodes = new Map<string, string>([
          [
            "Service engagement state changed. Refresh and try again.",
            "state_conflict_or_revision_conflict",
          ],
          ["Invalid service engagement request.", "invalid_request"],
          ["Invalid engagement targets.", "invalid_targets"],
          [
            "Exact target engagement is unavailable.",
            "exact_target_unavailable",
          ],
          [
            "Required service authority is not available.",
            "authority_unavailable",
          ],
          ["Service engagement service is unavailable.", "service_unavailable"],
          ["Service engagement not found.", "not_found"],
        ]);
        applicationErrorCode =
          safeMessageCodes.get(body.error) ?? "unavailable";
      }
    } catch {
      // Do not echo an unrestricted error body in this synthetic runner.
    }
    throw new SafeHttpStatusFailure({
      expectedStatus: expected,
      actualStatus: response.status,
      applicationErrorCode,
      responseStage: stage,
    });
  }
  return (await response.json()) as T;
}

type RetainedT3Scope = {
  readonly runId: string;
  readonly ownerUserId: string;
  readonly adminUserId: string;
  readonly staffUserId: string;
  readonly projectId: string;
  readonly schoolId: string;
  readonly schoolRevision: number;
};

/**
 * Validate the exact, append-only prerequisite fixture left by the failed
 * create-engagement attempt. This is deliberately read-only and rejects any
 * unexpected row before the continuation is allowed to write.
 */
async function assertRetainedT3Scope(
  client: RawClient,
  request: { readonly runId: string; readonly projectId: string }
): Promise<RetainedT3Scope> {
  const { runId } = request;
  const expectedMarker = `${MARKER}${runId}`;
  const markerCount =
    await client`select count(*)::int as count from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}`;
  assert.equal(
    markerCount[0]?.count,
    1,
    "m4_t3_resume_global_marker_cardinality"
  );
  const projectRows = await client`
    select p.id, p."ownerUserId", p.status, p.revision, u.email as "ownerEmail", u.role as "ownerRole"
      from "StudyJourneyProject" p join "User" u on u.id=p."ownerUserId"
     where p."displayName"=${expectedMarker}
  `;
  assert.equal(projectRows.length, 1, "m4_t3_resume_project_cardinality");
  const project = projectRows[0];
  assert.ok(project);
  assert.equal(
    String(project.id),
    request.projectId,
    "m4_t3_resume_project_id"
  );
  assert.equal(String(project.status), "active", "m4_t3_resume_project_status");
  assert.equal(Number(project.revision), 5, "m4_t3_resume_project_revision");
  assert.equal(String(project.ownerRole), "user", "m4_t3_resume_owner_role");

  const users = await client`
    select id, email, role from "User"
     where email in (${`m4t3-owner-${runId}@example.test`},${`m4t3-admin-${runId}@example.test`},${`m4t3-staff-${runId}@example.test`})
  `;
  assert.equal(users.length, 3, "m4_t3_resume_user_cardinality");
  const owner = users.find(
    (row) => row.email === `m4t3-owner-${runId}@example.test`
  );
  const admin = users.find(
    (row) => row.email === `m4t3-admin-${runId}@example.test`
  );
  const staff = users.find(
    (row) => row.email === `m4t3-staff-${runId}@example.test`
  );
  assert.ok(owner && admin && staff, "m4_t3_resume_synthetic_users_missing");
  assert.equal(
    String(owner.id),
    String(project.ownerUserId),
    "m4_t3_resume_owner_binding"
  );
  assert.equal(String(owner.role), "user", "m4_t3_resume_owner_role");
  assert.equal(String(admin.role), "admin", "m4_t3_resume_admin_role");
  assert.equal(String(staff.role), "lawyer", "m4_t3_resume_staff_role");

  const schoolRows = await client`
    select id, "projectId", "ownerUserId", status, revision, "institutionName", "institutionId", "courseTitle", "courseId", "intakeLabel", "catalogRecordClass"
      from "SchoolApplication" where "projectId"=${request.projectId}
  `;
  assert.equal(schoolRows.length, 1, "m4_t3_resume_school_cardinality");
  const school = schoolRows[0];
  assert.ok(school);
  const expectedInstitutionId = `m4t3-inst-${runId}`;
  const expectedCourseId = `course-${runId}`;
  assert.equal(
    String(school.ownerUserId),
    String(owner.id),
    "m4_t3_resume_school_owner"
  );
  assert.equal(
    String(school.status),
    "package_prepared",
    "m4_t3_resume_school_status"
  );
  assert.equal(Number(school.revision), 2, "m4_t3_resume_school_revision");
  assert.equal(
    String(school.institutionName),
    "M4 T3 Synthetic Direct School",
    "m4_t3_resume_institution_name"
  );
  assert.equal(
    String(school.institutionId),
    expectedInstitutionId,
    "m4_t3_resume_institution_id"
  );
  assert.equal(
    String(school.courseTitle),
    "Synthetic Diploma for T3 Acceptance",
    "m4_t3_resume_course_title"
  );
  assert.equal(
    String(school.courseId),
    expectedCourseId,
    "m4_t3_resume_course_id"
  );
  assert.equal(
    String(school.intakeLabel),
    "Synthetic intake",
    "m4_t3_resume_intake"
  );
  assert.equal(
    String(school.catalogRecordClass),
    "SYNTHETIC",
    "m4_t3_resume_catalog_class"
  );

  const packages = await client`
    select id, version, status, "targetKind", "targetId", "targetVersion"
      from "SchoolApplicationPackage" where "projectId"=${request.projectId} and "applicationId"=${String(school.id)}
  `;
  assert.equal(packages.length, 1, "m4_t3_resume_package_cardinality");
  const currentPackage = packages[0];
  assert.ok(currentPackage);
  assert.equal(
    String(currentPackage.status),
    "current",
    "m4_t3_resume_package_status"
  );
  assert.equal(
    Number(currentPackage.version),
    1,
    "m4_t3_resume_package_version"
  );
  assert.equal(
    String(currentPackage.targetKind),
    TARGET_KIND,
    "m4_t3_resume_package_target_kind"
  );
  assert.equal(
    String(currentPackage.targetId),
    String(school.id),
    "m4_t3_resume_package_target"
  );
  assert.equal(
    Number(currentPackage.targetVersion),
    Number(school.revision) - 1,
    "m4_t3_resume_package_target_revision"
  );

  const intentRows = await client`
    select i.id, i."projectId", i."ownerUserId", i."targetKind", i."schoolApplicationId", i."student500ApplicationId", i.intent, i.revision,
           e.id as "eventId", e.revision as "eventRevision", e.intent as "eventIntent", e."actorUserId" as "eventActorUserId"
      from "ProjectServiceIntent" i
      left join "ProjectServiceIntentEvent" e on e."intentId"=i.id and e."projectId"=i."projectId"
     where i."projectId"=${request.projectId}
  `;
  assert.equal(intentRows.length, 1, "m4_t3_resume_intent_cardinality");
  const intent = intentRows[0];
  assert.ok(intent);
  assert.equal(
    String(intent.ownerUserId),
    String(owner.id),
    "m4_t3_resume_intent_owner"
  );
  assert.equal(
    String(intent.targetKind),
    TARGET_KIND,
    "m4_t3_resume_intent_target_kind"
  );
  assert.equal(
    String(intent.schoolApplicationId),
    String(school.id),
    "m4_t3_resume_intent_target"
  );
  assert.equal(
    intent.student500ApplicationId,
    null,
    "m4_t3_resume_intent_student_target"
  );
  assert.equal(
    String(intent.intent),
    "managed_requested",
    "m4_t3_resume_intent_value"
  );
  assert.equal(Number(intent.revision), 1, "m4_t3_resume_intent_revision");
  assert.ok(intent.eventId, "m4_t3_resume_intent_event_missing");
  assert.equal(
    Number(intent.eventRevision),
    1,
    "m4_t3_resume_intent_event_revision"
  );
  assert.equal(
    String(intent.eventIntent),
    "managed_requested",
    "m4_t3_resume_intent_event_value"
  );
  assert.equal(
    String(intent.eventActorUserId),
    String(owner.id),
    "m4_t3_resume_intent_event_actor"
  );

  const staffRows = await client`
    select a.id, a."staffUserId", a."proposedByAdminUserId", a.purpose, a."assignmentRole", a.status, a."ownerApprovedByUserId", a."lastProjectRevision", u.email as "staffEmail"
      from "ProjectStaffAssignment" a join "User" u on u.id=a."staffUserId"
     where a."projectId"=${request.projectId}
  `;
  assert.equal(staffRows.length, 1, "m4_t3_resume_assignment_cardinality");
  const assignment = staffRows[0];
  assert.ok(assignment);
  assert.equal(
    String(assignment.staffUserId),
    String(staff.id),
    "m4_t3_resume_staff_binding"
  );
  assert.equal(
    String(assignment.proposedByAdminUserId),
    String(admin.id),
    "m4_t3_resume_admin_binding"
  );
  assert.equal(
    String(assignment.staffEmail),
    `m4t3-staff-${runId}@example.test`,
    "m4_t3_resume_staff_email"
  );
  assert.equal(
    String(assignment.purpose),
    "project_staff_collaboration",
    "m4_t3_resume_assignment_purpose"
  );
  assert.equal(
    String(assignment.assignmentRole),
    "lawyer",
    "m4_t3_resume_assignment_role"
  );
  assert.equal(
    String(assignment.status),
    "active",
    "m4_t3_resume_assignment_status"
  );
  assert.equal(
    String(assignment.ownerApprovedByUserId),
    String(owner.id),
    "m4_t3_resume_assignment_approval"
  );
  assert.equal(
    Number(assignment.lastProjectRevision),
    4,
    "m4_t3_resume_assignment_revision"
  );

  const projectOperations = await client`
    select "operationId", "operationType", "actorUserId", "resultKind", "resultId"
      from "ProjectOperation" where "operationId" like ${`m4t3-${runId}-%`}
  `;
  const expectedProjectOperations = [
    [
      operationKey(runId, "project"),
      "project_create",
      String(owner.id),
      "project",
      request.projectId,
    ],
    [
      operationKey(runId, "staff-propose"),
      "project_staff_assignment_propose",
      String(admin.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationKey(runId, "staff-owner-approve"),
      "project_staff_assignment_owner_approve",
      String(owner.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationKey(runId, "staff-lawyer-accept"),
      "project_staff_assignment_lawyer_accept",
      String(staff.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationKey(runId, "intent"),
      "project_service_intent_set",
      String(owner.id),
      "project_service_intent",
      String(intent.id),
    ],
  ].map((row) => row.join("|"));
  assert.deepEqual(
    projectOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    expectedProjectOperations.sort(),
    "m4_t3_resume_project_operation_scope"
  );

  const schoolOperations = await client`
    select "operationId", "operationType", "actorUserId", "resultKind", "resultId"
      from "SchoolApplicationOperation" where "operationId" like ${`m4t3-${runId}-%`}
  `;
  assert.deepEqual(
    schoolOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    [
      [
        operationKey(runId, "school-create"),
        "school_application_create",
        String(owner.id),
        "school_application",
        String(school.id),
      ],
      [
        operationKey(runId, "school-package"),
        "school_application_package_build",
        String(owner.id),
        "school_application_package",
        String(currentPackage.id),
      ],
    ]
      .map((row) => row.join("|"))
      .sort(),
    "m4_t3_resume_school_operation_scope"
  );
  const schoolEvents = await client`
    select "applicationRevision", "eventType", "subjectKind", "subjectId"
      from "SchoolApplicationEvent" where "applicationId"=${String(school.id)} order by "applicationRevision"
  `;
  assert.deepEqual(
    schoolEvents.map((row) => [
      row.applicationRevision,
      row.eventType,
      row.subjectKind,
      row.subjectId,
    ]),
    [
      [
        1,
        "school_application_created",
        "school_application",
        String(school.id),
      ],
      [
        2,
        "school_application_package_built",
        "school_application_package",
        String(currentPackage.id),
      ],
    ],
    "m4_t3_resume_school_event_scope"
  );

  const relatedCounts = await client`
    select
      (select count(*) from "SchoolAdmissionCase" where "projectId"=${request.projectId}) as admissions,
      (select count(*) from "Student500Application" where "projectId"=${request.projectId}) as student500,
      (select count(*) from "ServiceEngagement" where "projectId"=${request.projectId}) as engagements,
      (select count(*) from "ServiceEngagementTarget" where "projectId"=${request.projectId}) as target_reservations,
      (select count(*) from "ServiceAgreementVersion" where "projectId"=${request.projectId}) as agreements,
      (select count(*) from "ServiceAgreementAcceptance" where "projectId"=${request.projectId}) as acceptances,
      (select count(*) from "ServiceSignatureEvidence" where "projectId"=${request.projectId}) as signatures,
      (select count(*) from "ServicePaymentCondition" where "projectId"=${request.projectId}) as payment_conditions,
      (select count(*) from "SchoolCommercialRoute" where "projectId"=${request.projectId}) as routes,
      (select count(*) from "SchoolCommercialAssignment" where "projectId"=${request.projectId}) as school_assignments,
      (select count(*) from "ProjectResourceDisclosureGrant" where "projectId"=${request.projectId}) as disclosures,
      (select count(*) from "SubmissionAuthorization" where "projectId"=${request.projectId}) as authorizations,
      (select count(*) from "SubmissionHandoff" where "projectId"=${request.projectId}) as handoffs,
      (select count(*) from "SubmissionExternalRecord" where "projectId"=${request.projectId}) as external_records,
      (select count(*) from "SubmissionPackage" where "projectId"=${request.projectId}) as submission_packages
  `;
  const related = relatedCounts[0];
  assert.ok(related, "m4_t3_resume_related_counts_missing");
  for (const [name, count] of Object.entries(related)) {
    assert.equal(Number(count), 0, `m4_t3_resume_unexpected_${name}`);
  }

  return {
    runId,
    ownerUserId: String(owner.id),
    adminUserId: String(admin.id),
    staffUserId: String(staff.id),
    projectId: request.projectId,
    schoolId: String(school.id),
    schoolRevision: Number(school.revision),
  };
}

type RetainedRejectedSignatureScope = RetainedT3Scope & {
  readonly projectRevision: number;
  readonly engagementId: string;
  readonly agreementVersionId: string;
  readonly termsSha256: string;
  readonly rejectedEvidence: {
    readonly evidenceId: string;
    readonly evidenceRef: string;
    readonly evidenceSha256: string;
    readonly signaturePayloadSha256: string;
    readonly declaredSignedAt: string;
    readonly verificationMethod: string;
    readonly verificationProviderCode: string;
    readonly verificationProvenance: string;
    readonly verifiedAt: string;
    readonly submittedByUserId: string;
    readonly submittedProjectRevision: number;
    readonly verificationProjectRevision: number;
    readonly rejectionReasonCode: string;
    readonly payloadMatchesStoredBinding: boolean;
    readonly submittedOperationRequestHash: string;
    readonly submittedOperationRequestMatchesFields: boolean;
    readonly submittedOperationRecordId: string;
    readonly verificationOperationRecordId: string;
  };
  readonly retryEvidenceRef: string;
  readonly retryEvidenceSha256: string;
};

/** Read-only guard for the one known retained state after rejected verification. */
async function assertRetainedRejectedSignatureScope(
  client: RawClient,
  request: M4T3SignatureResumeRequest
): Promise<RetainedRejectedSignatureScope> {
  const timestampSession = await client`
    select current_setting('TimeZone') as timezone
  `;
  assert.equal(
    String(timestampSession[0]?.timezone),
    "UTC",
    "m4_t3_lab_timestamp_session_must_be_utc"
  );
  assert.equal(
    request.projectId,
    RETAINED_SIGNATURE_RESUME_SCOPE.projectId,
    "m4_t3_signature_resume_project_not_owner_confirmed_fixture"
  );
  assert.equal(
    request.engagementId,
    RETAINED_SIGNATURE_RESUME_SCOPE.engagementId,
    "m4_t3_signature_resume_engagement_not_owner_confirmed_fixture"
  );
  const markerRows = await client`
    select id, "ownerUserId", status, revision, "displayName"
      from "StudyJourneyProject" where id=${request.projectId}
  `;
  assert.equal(
    markerRows.length,
    1,
    "m4_t3_signature_resume_project_cardinality"
  );
  const project = markerRows[0];
  assert.ok(project);
  const displayName = String(project.displayName);
  assert.ok(
    displayName.startsWith(MARKER),
    "m4_t3_signature_resume_marker_prefix"
  );
  const runId = displayName.slice(MARKER.length);
  assert.ok(uuid.test(runId), "m4_t3_signature_resume_marker_run_id");
  assert.equal(
    runId,
    RETAINED_SIGNATURE_RESUME_SCOPE.runId,
    "m4_t3_signature_resume_run_not_owner_confirmed_fixture"
  );
  if (request.runId !== undefined) {
    assert.equal(
      runId,
      request.runId,
      "m4_t3_signature_resume_requested_run_id"
    );
  }
  const matchingProjects = await client`
    select id from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}
  `;
  assert.equal(
    matchingProjects.length,
    1,
    "m4_t3_signature_resume_global_project_cardinality"
  );
  assert.equal(
    String(matchingProjects[0]?.id),
    request.projectId,
    "m4_t3_signature_resume_global_project_id"
  );
  const marker = `${MARKER}${runId}`;
  assert.equal(
    String(project.displayName),
    marker,
    "m4_t3_signature_resume_marker"
  );
  assert.equal(
    String(project.status),
    "active",
    "m4_t3_signature_resume_project_status"
  );

  const ownerEmail = `m4t3-owner-${runId}@example.test`;
  const adminEmail = `m4t3-admin-${runId}@example.test`;
  const staffEmail = `m4t3-staff-${runId}@example.test`;
  const users = await client`
    select id, email, role from "User"
     where email in (${ownerEmail},${adminEmail},${staffEmail})
  `;
  assert.equal(users.length, 3, "m4_t3_signature_resume_user_cardinality");
  const owner = users.find((row) => row.email === ownerEmail);
  const admin = users.find((row) => row.email === adminEmail);
  const staff = users.find((row) => row.email === staffEmail);
  assert.ok(owner && admin && staff, "m4_t3_signature_resume_users_missing");
  assert.equal(String(project.ownerUserId), String(owner.id));
  assert.equal(String(owner.role), "user");
  assert.equal(String(admin.role), "admin");
  assert.equal(String(staff.role), "lawyer");

  const schools = await client`
    select id, "ownerUserId", status, revision, "institutionName", "institutionId",
           "courseTitle", "courseId", "intakeLabel", "catalogRecordClass"
      from "SchoolApplication" where "projectId"=${request.projectId}
  `;
  assert.equal(schools.length, 1, "m4_t3_signature_resume_school_cardinality");
  const school = schools[0];
  assert.ok(school);
  assert.equal(
    String(school.id),
    RETAINED_SIGNATURE_RESUME_SCOPE.schoolId,
    "m4_t3_signature_resume_school_not_owner_confirmed_fixture"
  );
  assert.equal(String(school.ownerUserId), String(owner.id));
  assert.equal(String(school.status), "package_prepared");
  assert.equal(Number(school.revision), 2);
  assert.equal(String(school.institutionName), "M4 T3 Synthetic Direct School");
  assert.equal(String(school.institutionId), `m4t3-inst-${runId}`);
  assert.equal(
    String(school.courseTitle),
    "Synthetic Diploma for T3 Acceptance"
  );
  assert.equal(String(school.courseId), `course-${runId}`);
  assert.equal(String(school.intakeLabel), "Synthetic intake");
  assert.equal(String(school.catalogRecordClass), "SYNTHETIC");

  const otherSchoolTargets = await client`
    select id from "SchoolApplication"
     where "projectId"=${request.projectId} and id<>${String(school.id)}
  `;
  const nonSchoolTargets = await client`
    select
      (select count(*) from "SchoolAdmissionCase" where "projectId"=${request.projectId}) as admissions,
      (select count(*) from "Student500Application" where "projectId"=${request.projectId}) as student500
  `;
  assert.equal(
    otherSchoolTargets.length,
    0,
    "m4_t3_signature_resume_other_school_target"
  );
  assert.deepEqual(
    [
      Number(nonSchoolTargets[0]?.admissions),
      Number(nonSchoolTargets[0]?.student500),
    ],
    [0, 0],
    "m4_t3_signature_resume_other_business_targets"
  );

  const packages = await client`
    select id, version, status, "targetKind", "targetId", "targetVersion"
      from "SchoolApplicationPackage"
     where "projectId"=${request.projectId} and "applicationId"=${String(school.id)}
  `;
  assert.equal(
    packages.length,
    1,
    "m4_t3_signature_resume_package_cardinality"
  );
  const currentPackage = packages[0];
  assert.ok(currentPackage);
  assert.equal(String(currentPackage.status), "current");
  assert.equal(Number(currentPackage.version), 1);
  assert.equal(String(currentPackage.targetKind), TARGET_KIND);
  assert.equal(String(currentPackage.targetId), String(school.id));
  assert.equal(Number(currentPackage.targetVersion), 1);

  const intents = await client`
    select i.id, i."ownerUserId", i."targetKind", i."schoolApplicationId",
           i."student500ApplicationId", i.intent, i.revision,
           e.id as "eventId", e.revision as "eventRevision", e.intent as "eventIntent",
           e."actorUserId" as "eventActorUserId"
      from "ProjectServiceIntent" i
      left join "ProjectServiceIntentEvent" e
        on e."intentId"=i.id and e."projectId"=i."projectId"
     where i."projectId"=${request.projectId}
  `;
  assert.equal(intents.length, 1, "m4_t3_signature_resume_intent_cardinality");
  const intent = intents[0];
  assert.ok(intent);
  assert.equal(String(intent.ownerUserId), String(owner.id));
  assert.equal(String(intent.targetKind), TARGET_KIND);
  assert.equal(String(intent.schoolApplicationId), String(school.id));
  assert.equal(intent.student500ApplicationId, null);
  assert.equal(String(intent.intent), "managed_requested");
  assert.equal(Number(intent.revision), 1);
  assert.ok(intent.eventId);
  assert.equal(Number(intent.eventRevision), 1);
  assert.equal(String(intent.eventIntent), "managed_requested");
  assert.equal(String(intent.eventActorUserId), String(owner.id));

  const assignments = await client`
    select a.id, a."staffUserId", a."proposedByAdminUserId", a.purpose,
           a."assignmentRole", a.status, a."ownerApprovedByUserId",
           a."lastProjectRevision", u.email as "staffEmail"
      from "ProjectStaffAssignment" a join "User" u on u.id=a."staffUserId"
     where a."projectId"=${request.projectId}
  `;
  assert.equal(
    assignments.length,
    1,
    "m4_t3_signature_resume_assignment_cardinality"
  );
  const assignment = assignments[0];
  assert.ok(assignment);
  assert.equal(String(assignment.staffUserId), String(staff.id));
  assert.equal(String(assignment.proposedByAdminUserId), String(admin.id));
  assert.equal(String(assignment.staffEmail), staffEmail);
  assert.equal(String(assignment.purpose), "project_staff_collaboration");
  assert.equal(String(assignment.assignmentRole), "lawyer");
  assert.equal(String(assignment.status), "active");
  assert.equal(String(assignment.ownerApprovedByUserId), String(owner.id));
  assert.equal(Number(assignment.lastProjectRevision), 4);

  const projectOperations = await client`
    select id, "operationId", "operationType", "actorUserId", "requestHash", "resultKind", "resultId"
      from "ProjectOperation" where "operationId" like ${`m4t3-${runId}-%`}
  `;
  const engagementRows = await client`
    select id, "projectId", "customerOwnerUserId", "scopeModel", "initialTargets",
           "serviceMode", "scopeCodes", status, "currentAgreementVersionId", revision,
           "createdProjectRevision", "lastProjectRevision", "createdOperationRecordId",
           "lastOperationRecordId", "activatedAt", "activatedProjectRevision"
      from "ServiceEngagement" where "projectId"=${request.projectId}
  `;
  assert.equal(
    engagementRows.length,
    1,
    "m4_t3_signature_resume_engagement_cardinality"
  );
  const engagement = engagementRows[0];
  assert.ok(engagement);
  assert.equal(String(engagement.id), request.engagementId);
  assert.equal(String(engagement.customerOwnerUserId), String(owner.id));
  assert.equal(String(engagement.scopeModel), "exact_targets_v2");
  assert.equal(String(engagement.serviceMode), "managed");
  assert.deepEqual(engagement.scopeCodes, ["school_admissions"]);
  assert.deepEqual(engagement.initialTargets, [
    {
      targetKind: TARGET_KIND,
      targetId: String(school.id),
      scopeCode: "school_admissions",
    },
  ]);
  assert.equal(String(engagement.status), "awaiting_customer_action");
  assert.equal(engagement.activatedAt, null);
  assert.equal(engagement.activatedProjectRevision, null);
  assert.equal(Number(engagement.revision), 6);

  const reservations = await client`
    select id, "engagementId", "projectId", "targetKind", "schoolApplicationId",
           "student500ApplicationId", "scopeCode", status, "createdOperationRecordId",
           "releasedOperationRecordId", "releasedAt"
      from "ServiceEngagementTarget" where "projectId"=${request.projectId}
  `;
  assert.equal(
    reservations.length,
    1,
    "m4_t3_signature_resume_target_cardinality"
  );
  const reservation = reservations[0];
  assert.ok(reservation);
  assert.equal(String(reservation.engagementId), request.engagementId);
  assert.equal(String(reservation.targetKind), TARGET_KIND);
  assert.equal(String(reservation.schoolApplicationId), String(school.id));
  assert.equal(reservation.student500ApplicationId, null);
  assert.equal(String(reservation.scopeCode), "school_admissions");
  assert.equal(String(reservation.status), "reserved");
  assert.equal(reservation.releasedOperationRecordId, null);
  assert.equal(reservation.releasedAt, null);

  const versions = await client`
    select id, "projectId", "engagementId", "versionNumber", status,
           "termsSchemaVersion", "termsPayload", "termsSha256", "scopeCodes",
           "customerNoticeVersion", "issuedAt", "issuedProjectRevision",
           "issuedOperationRecordId", "supersededAt", "supersededByAgreementVersionId"
      from "ServiceAgreementVersion" where "projectId"=${request.projectId}
  `;
  assert.equal(
    versions.length,
    1,
    "m4_t3_signature_resume_agreement_cardinality"
  );
  const version = versions[0];
  assert.ok(version);
  assert.equal(
    String(version.id),
    String(engagement.currentAgreementVersionId)
  );
  assert.equal(
    String(version.id),
    RETAINED_SIGNATURE_RESUME_SCOPE.agreementVersionId,
    "m4_t3_signature_resume_agreement_not_owner_confirmed_fixture"
  );
  assert.equal(String(version.engagementId), request.engagementId);
  assert.equal(Number(version.versionNumber), 1);
  assert.equal(String(version.status), "issued");
  assert.equal(
    String(version.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.ok(version.issuedAt);
  assert.equal(version.supersededAt, null);
  assert.equal(version.supersededByAgreementVersionId, null);
  assert.deepEqual(version.scopeCodes, ["school_admissions"]);
  const termsValue = {
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId: request.projectId,
    title: "Synthetic T3 direct service agreement",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [
      {
        targetKind: TARGET_KIND,
        targetId: String(school.id),
        scopeCode: "school_admissions",
      },
    ],
    clauses: [
      {
        clauseId: "synthetic-scope",
        heading: "Synthetic target scope",
        body: "Synthetic integration fixture only; not an approved service agreement.",
      },
    ],
  };
  const expectedTerms = parseExactTargetAgreementTerms(termsValue);
  const persistedTerms = parseExactTargetAgreementTerms(
    JSON.parse(String(version.termsPayload)) as unknown
  );
  assert.ok(expectedTerms && persistedTerms);
  assert.equal(persistedTerms.payload, expectedTerms.payload);
  assert.equal(persistedTerms.termsSha256, String(version.termsSha256));
  assert.equal(
    String(version.termsSchemaVersion),
    EXACT_TARGET_TERMS_SCHEMA_VERSION
  );

  const acceptances = await client`
    select id, "agreementVersionId", "engagementId", "projectId", "termsSha256",
           "acceptedByUserId", "customerNoticeVersion", "acceptedProjectRevision",
           "operationRecordId"
      from "ServiceAgreementAcceptance" where "projectId"=${request.projectId}
  `;
  assert.equal(
    acceptances.length,
    1,
    "m4_t3_signature_resume_acceptance_cardinality"
  );
  const acceptance = acceptances[0];
  assert.ok(acceptance);
  assert.equal(String(acceptance.agreementVersionId), String(version.id));
  assert.equal(String(acceptance.engagementId), request.engagementId);
  assert.equal(String(acceptance.termsSha256), String(version.termsSha256));
  assert.equal(String(acceptance.acceptedByUserId), String(owner.id));
  assert.equal(
    String(acceptance.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.equal(Number(acceptance.acceptedProjectRevision), 9);
  assert.ok(acceptance.operationRecordId);

  const signatureRows = await client`
    select id, "engagementId", "projectId", "agreementVersionId", "termsSha256",
           "signerUserId", "signerRole", "evidenceRef", "evidenceSha256",
           "signaturePayloadSha256", "declaredSignedAt", "verificationStatus",
           "verificationMethod", "verificationProviderCode", "verificationProvenance",
           "submittedByUserId", "submittedProjectRevision", "submittedOperationRecordId",
           "verifiedAt", "verificationProjectRevision", "verificationOperationRecordId",
           "rejectionReasonCode"
      from "ServiceSignatureEvidence"
     where "projectId"=${request.projectId}
  `;
  assert.equal(
    signatureRows.length,
    1,
    "m4_t3_signature_resume_evidence_cardinality"
  );
  const rejected = signatureRows[0];
  assert.ok(rejected);
  assert.equal(
    String(rejected.id),
    RETAINED_SIGNATURE_RESUME_SCOPE.rejectedEvidenceId,
    "m4_t3_signature_resume_evidence_not_owner_confirmed_fixture"
  );
  assert.equal(String(rejected.agreementVersionId), String(version.id));
  assert.equal(String(rejected.engagementId), request.engagementId);
  assert.equal(String(rejected.termsSha256), String(version.termsSha256));
  assert.equal(String(rejected.signerUserId), String(owner.id));
  assert.equal(String(rejected.signerRole), "customer_owner");
  assert.equal(String(rejected.evidenceRef), `synthetic:m4t3:${runId}`);
  assert.equal(
    String(rejected.evidenceSha256),
    sha(`synthetic-signature-bytes:${runId}`)
  );
  assert.equal(String(rejected.verificationStatus), "rejected");
  assert.equal(String(rejected.verificationMethod), "manual_evidence_review");
  assert.equal(String(rejected.verificationProviderCode), "m4_t3_isolated_lab");
  assert.equal(
    String(rejected.verificationProvenance),
    "synthetic_test_only_not_legally_attested"
  );
  assert.equal(
    String(rejected.rejectionReasonCode),
    "synthetic_evidence_binding_mismatch"
  );
  assert.equal(String(rejected.submittedByUserId), String(owner.id));
  assert.ok(rejected.verifiedAt);
  assert.equal(
    normalizeDatabaseTimestamp(rejected.verifiedAt),
    RETAINED_SIGNATURE_RESUME_SCOPE.rejectedVerifiedAt
  );
  assert.ok(rejected.submittedOperationRecordId);
  assert.ok(rejected.verificationOperationRecordId);
  const declaredSignedAt = normalizeDatabaseTimestamp(
    rejected.declaredSignedAt
  );
  const originalPayloadHash = hashServiceSignaturePayload(
    buildServiceSignaturePayload({
      engagementId: request.engagementId,
      agreementVersionId: String(version.id),
      termsSha256: String(version.termsSha256),
      signerUserId: String(owner.id),
      evidenceRef: String(rejected.evidenceRef),
      evidenceSha256: String(rejected.evidenceSha256),
      signedAt: declaredSignedAt,
    })
  );
  assert.match(
    String(rejected.signaturePayloadSha256),
    /^[a-f0-9]{64}$/u,
    "m4_t3_signature_resume_original_payload_hash_shape"
  );
  assert.equal(
    String(rejected.signaturePayloadSha256),
    RETAINED_SIGNATURE_RESUME_SCOPE.rejectedPayloadHash,
    "m4_t3_signature_resume_original_payload_hash_changed"
  );
  assert.equal(
    declaredSignedAt,
    RETAINED_SIGNATURE_RESUME_SCOPE.rejectedDeclaredSignedAt,
    "m4_t3_signature_resume_original_signed_at_changed"
  );
  // This is the expected rejected historical row. Its exact stored hash is
  // retained and checked for immutability, while the retry uses a new identity
  // and a newly computed canonical hash.
  const payloadMatchesStoredBinding =
    String(rejected.signaturePayloadSha256) === originalPayloadHash;

  const schoolOperations = await client`
    select "operationId", "operationType", "actorUserId", "resultKind", "resultId"
      from "SchoolApplicationOperation" where "operationId" like ${`m4t3-${runId}-%`}
  `;
  assert.deepEqual(
    schoolOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    [
      [
        operationKey(runId, "school-create"),
        "school_application_create",
        String(owner.id),
        "school_application",
        String(school.id),
      ],
      [
        operationKey(runId, "school-package"),
        "school_application_package_build",
        String(owner.id),
        "school_application_package",
        String(currentPackage.id),
      ],
    ]
      .map((row) => row.join("|"))
      .sort(),
    "m4_t3_signature_resume_school_operations"
  );
  const schoolEvents = await client`
    select "applicationRevision", "eventType", "subjectKind", "subjectId"
      from "SchoolApplicationEvent" where "applicationId"=${String(school.id)}
     order by "applicationRevision"
  `;
  assert.deepEqual(
    schoolEvents.map((row) => [
      row.applicationRevision,
      row.eventType,
      row.subjectKind,
      row.subjectId,
    ]),
    [
      [
        1,
        "school_application_created",
        "school_application",
        String(school.id),
      ],
      [
        2,
        "school_application_package_built",
        "school_application_package",
        String(currentPackage.id),
      ],
    ],
    "m4_t3_signature_resume_school_events"
  );

  const operationId = (name: string) => operationKey(runId, name);
  const expectedProjectOperations = [
    [
      operationId("project"),
      "project_create",
      String(owner.id),
      "project",
      request.projectId,
    ],
    [
      operationId("staff-propose"),
      "project_staff_assignment_propose",
      String(admin.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationId("staff-owner-approve"),
      "project_staff_assignment_owner_approve",
      String(owner.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationId("staff-lawyer-accept"),
      "project_staff_assignment_lawyer_accept",
      String(staff.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationId("intent"),
      "project_service_intent_set",
      String(owner.id),
      "project_service_intent",
      String(intent.id),
    ],
    [
      operationId("engagement-create"),
      "service_engagement_create",
      String(owner.id),
      "service_engagement",
      request.engagementId,
    ],
    [
      operationId("agreement-draft"),
      "service_engagement_agreement_draft",
      String(staff.id),
      "service_agreement_version",
      String(version.id),
    ],
    [
      operationId("agreement-issue"),
      "service_engagement_agreement_issue",
      String(staff.id),
      "service_agreement_version",
      String(version.id),
    ],
    [
      operationId("agreement-accept"),
      "service_engagement_agreement_accept",
      String(owner.id),
      "service_agreement_acceptance",
      String(acceptance.id),
    ],
    [
      operationId("signature-submit"),
      "service_engagement_signature_submit",
      String(owner.id),
      "service_signature_evidence",
      String(rejected.id),
    ],
    [
      operationId("signature-verify"),
      "service_engagement_signature_verify",
      String(staff.id),
      "service_signature_evidence",
      String(rejected.id),
    ],
  ].map((row) => row.join("|"));
  assert.deepEqual(
    projectOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    expectedProjectOperations.sort(),
    "m4_t3_signature_resume_project_operation_history"
  );
  const projectOperation = (operationName: string) =>
    projectOperations.find(
      (row) => row.operationId === operationId(operationName)
    );
  const engagementCreateOperation = projectOperation("engagement-create");
  const agreementDraftOperation = projectOperation("agreement-draft");
  const agreementIssueOperation = projectOperation("agreement-issue");
  const acceptanceOperation = projectOperation("agreement-accept");
  const signatureSubmitOperation = projectOperation("signature-submit");
  const signatureVerifyOperation = projectOperation("signature-verify");
  assert.ok(
    engagementCreateOperation &&
      agreementDraftOperation &&
      agreementIssueOperation &&
      acceptanceOperation &&
      signatureSubmitOperation &&
      signatureVerifyOperation
  );
  assert.equal(
    String(engagement.createdOperationRecordId),
    String(engagementCreateOperation.id)
  );
  assert.equal(
    String(engagement.lastOperationRecordId),
    String(signatureVerifyOperation.id)
  );
  assert.equal(
    String(reservation.createdOperationRecordId),
    String(engagementCreateOperation.id)
  );
  assert.equal(
    String(version.issuedOperationRecordId),
    String(agreementIssueOperation.id)
  );
  assert.equal(
    String(acceptance.operationRecordId),
    String(acceptanceOperation.id)
  );
  assert.equal(
    String(rejected.submittedOperationRecordId),
    String(signatureSubmitOperation.id)
  );
  assert.equal(
    String(rejected.verificationOperationRecordId),
    String(signatureVerifyOperation.id)
  );
  const expectedOriginalSubmitRequestHash =
    hashServiceEngagementOperationRequest({
      action: "signature_submit",
      projectId: request.projectId,
      engagementId: request.engagementId,
      agreementVersionId: String(version.id),
      termsSha256: String(version.termsSha256),
      evidenceRef: String(rejected.evidenceRef),
      evidenceSha256: String(rejected.evidenceSha256),
      declaredSignedAt,
      expectedProjectRevision: 9,
    });
  // The exact retained fixture was submitted by the earlier runner and both
  // legacy hashes fail today's canonical builders. They are not reusable
  // verification evidence; pin and preserve them as rejected history only.
  assert.match(
    String(signatureSubmitOperation.requestHash),
    /^[a-f0-9]{64}$/u,
    "m4_t3_signature_resume_original_submit_request_hash_shape"
  );
  assert.equal(
    String(signatureSubmitOperation.requestHash),
    RETAINED_SIGNATURE_RESUME_SCOPE.rejectedSubmitRequestHash,
    "m4_t3_signature_resume_original_submit_operation_hash_changed"
  );
  const originalSubmitRequestHashMatches =
    String(signatureSubmitOperation.requestHash) ===
    expectedOriginalSubmitRequestHash;

  const projectRevision = Number(project.revision);
  assert.equal(projectRevision, 11, "m4_t3_signature_resume_project_revision");
  assert.equal(Number(engagement.createdProjectRevision), 6);
  assert.equal(Number(engagement.lastProjectRevision), projectRevision);
  assert.equal(Number(rejected.submittedProjectRevision), 10);
  assert.equal(Number(rejected.verificationProjectRevision), projectRevision);
  assert.equal(Number(acceptance.acceptedProjectRevision), 9);
  assert.equal(Number(version.issuedProjectRevision), 8);

  const attemptOperationIds = [
    signatureRetryOperationKey(runId, request.attemptId, "submit"),
    signatureRetryOperationKey(runId, request.attemptId, "verify"),
  ];
  assert.ok(attemptOperationIds.every((id) => id.length <= 128));
  const reusedOperations = await client`
    select id from "ProjectOperation" where "operationId" in (${attemptOperationIds[0]}, ${attemptOperationIds[1]})
  `;
  assert.equal(
    reusedOperations.length,
    0,
    "m4_t3_signature_resume_operation_id_reused"
  );
  const retryEvidenceRef = signatureRetryEvidenceRef(runId, request.attemptId);
  const retryEvidenceSha256 = signatureRetryEvidenceSha256(
    runId,
    request.attemptId
  );
  assert.notEqual(retryEvidenceRef, String(rejected.evidenceRef));
  assert.notEqual(retryEvidenceSha256, String(rejected.evidenceSha256));
  const reusedEvidence = await client`
    select id from "ServiceSignatureEvidence"
     where "projectId"=${request.projectId}
       and ("evidenceRef"=${retryEvidenceRef} or "evidenceSha256"=${retryEvidenceSha256})
  `;
  assert.equal(
    reusedEvidence.length,
    0,
    "m4_t3_signature_resume_evidence_identity_reused"
  );

  const downstream = await client`
    select
      (select count(*) from "SchoolAdmissionCase" where "projectId"=${request.projectId}) as admissions,
      (select count(*) from "Student500Application" where "projectId"=${request.projectId}) as student500,
      (select count(*) from "ServicePaymentCondition" where "projectId"=${request.projectId}) as payment_conditions,
      (select count(*) from "ServicePaymentEvidence" where "projectId"=${request.projectId}) as payment_evidence,
      (select count(*) from "ServicePaymentResolution" where "projectId"=${request.projectId}) as payment_resolutions,
      (select count(*) from "SchoolCommercialRoute" where "projectId"=${request.projectId}) as routes,
      (select count(*) from "SchoolCommercialAssignment" where "projectId"=${request.projectId}) as school_assignments,
      (select count(*) from "ProjectResourceDisclosureGrant" where "projectId"=${request.projectId}) as disclosures,
      (select count(*) from "SubmissionAuthorization" where "projectId"=${request.projectId}) as authorizations,
      (select count(*) from "SubmissionHandoff" where "projectId"=${request.projectId}) as handoffs,
      (select count(*) from "SubmissionExternalRecord" where "projectId"=${request.projectId}) as external_records,
      (select count(*) from "SubmissionPackage" where "projectId"=${request.projectId}) as submission_packages
  `;
  const downstreamState = downstream[0];
  assert.ok(downstreamState);
  for (const [name, count] of Object.entries(downstreamState)) {
    assert.equal(Number(count), 0, `m4_t3_signature_resume_unexpected_${name}`);
  }

  return {
    runId,
    ownerUserId: String(owner.id),
    adminUserId: String(admin.id),
    staffUserId: String(staff.id),
    projectId: request.projectId,
    schoolId: String(school.id),
    schoolRevision: Number(school.revision),
    projectRevision,
    engagementId: request.engagementId,
    agreementVersionId: String(version.id),
    termsSha256: String(version.termsSha256),
    rejectedEvidence: {
      evidenceId: String(rejected.id),
      evidenceRef: String(rejected.evidenceRef),
      evidenceSha256: String(rejected.evidenceSha256),
      signaturePayloadSha256: String(rejected.signaturePayloadSha256),
      declaredSignedAt,
      verificationMethod: String(rejected.verificationMethod),
      verificationProviderCode: String(rejected.verificationProviderCode),
      verificationProvenance: String(rejected.verificationProvenance),
      verifiedAt: normalizeDatabaseTimestamp(rejected.verifiedAt),
      submittedByUserId: String(rejected.submittedByUserId),
      submittedProjectRevision: Number(rejected.submittedProjectRevision),
      verificationProjectRevision: Number(rejected.verificationProjectRevision),
      rejectionReasonCode: String(rejected.rejectionReasonCode),
      payloadMatchesStoredBinding,
      submittedOperationRequestHash: String(
        signatureSubmitOperation.requestHash
      ),
      submittedOperationRequestMatchesFields: originalSubmitRequestHashMatches,
      submittedOperationRecordId: String(rejected.submittedOperationRecordId),
      verificationOperationRecordId: String(
        rejected.verificationOperationRecordId
      ),
    },
    retryEvidenceRef,
    retryEvidenceSha256,
  };
}

type RetainedPostVerifiedSignatureScope = RetainedRejectedSignatureScope & {
  readonly attemptId: string;
  readonly engagementRevision: number;
  readonly verifiedRetryEvidence: {
    readonly evidenceId: string;
    readonly evidenceRef: string;
    readonly evidenceSha256: string;
    readonly signaturePayloadSha256: string;
    readonly declaredSignedAt: string;
    readonly verifiedAt: string;
    readonly verificationMethod: string;
    readonly verificationProviderCode: string;
    readonly verificationProvenance: string;
    readonly submittedByUserId: string;
    readonly submittedProjectRevision: number;
    readonly verificationProjectRevision: number;
    readonly submittedOperationId: string;
    readonly verificationOperationId: string;
    readonly submittedOperationRecordId: string;
    readonly verificationOperationRecordId: string;
    readonly submittedOperationRequestHash: string;
    readonly verificationOperationRequestHash: string;
  };
};

/**
 * Read-only guard for the exact retained state after the signature retry has
 * already been verified. This is separate from the rejected-signature retry
 * guard: it requires the prior two evidence rows and revision 13 exactly.
 */
async function assertRetainedPostVerifiedSignatureScope(
  client: RawClient,
  request: M4T3PostVerifiedResumeRequest
): Promise<RetainedPostVerifiedSignatureScope> {
  const expected = RETAINED_POST_VERIFIED_RESUME_SCOPE;
  const timestampSession = await client`
    select current_setting('TimeZone') as timezone
  `;
  assert.equal(
    String(timestampSession[0]?.timezone),
    "UTC",
    "m4_t3_post_verified_timestamp_session_must_be_utc"
  );
  assert.deepEqual(request, {
    runId: expected.runId,
    projectId: expected.projectId,
    engagementId: expected.engagementId,
    attemptId: expected.retryAttemptId,
  });

  const markerRows = await client`
    select id from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}
  `;
  assert.equal(markerRows.length, 1, "m4_t3_post_verified_marker_cardinality");
  const projectRows = await client`
    select p.id, p."ownerUserId", p.status, p.revision, p."displayName",
           u.email as "ownerEmail", u.role as "ownerRole"
      from "StudyJourneyProject" p join "User" u on u.id=p."ownerUserId"
     where p.id=${request.projectId}
  `;
  assert.equal(
    projectRows.length,
    1,
    "m4_t3_post_verified_project_cardinality"
  );
  const project = projectRows[0];
  assert.ok(project);
  assert.equal(String(project.id), expected.projectId);
  assert.equal(String(project.displayName), `${MARKER}${expected.runId}`);
  assert.equal(String(project.status), "active");
  assert.equal(Number(project.revision), expected.projectRevision);
  assert.equal(String(project.ownerRole), "user");
  assert.equal(
    String(project.ownerEmail),
    `m4t3-owner-${expected.runId}@example.test`
  );

  const users = await client`
    select id, email, role from "User"
     where email in (
       ${`m4t3-owner-${expected.runId}@example.test`},
       ${`m4t3-admin-${expected.runId}@example.test`},
       ${`m4t3-staff-${expected.runId}@example.test`}
     )
  `;
  assert.equal(users.length, 3, "m4_t3_post_verified_user_cardinality");
  const owner = users.find(
    (row) => row.email === `m4t3-owner-${expected.runId}@example.test`
  );
  const admin = users.find(
    (row) => row.email === `m4t3-admin-${expected.runId}@example.test`
  );
  const staffUser = users.find(
    (row) => row.email === `m4t3-staff-${expected.runId}@example.test`
  );
  assert.ok(
    owner && admin && staffUser,
    "m4_t3_post_verified_synthetic_users_missing"
  );
  assert.equal(String(owner.id), String(project.ownerUserId));
  assert.equal(String(owner.role), "user");
  assert.equal(String(admin.role), "admin");
  assert.equal(String(staffUser.role), "lawyer");

  const schoolRows = await client`
    select id, "ownerUserId", status, revision, "institutionName", "institutionId",
           "courseTitle", "courseId", "intakeLabel", "catalogRecordClass"
      from "SchoolApplication" where "projectId"=${request.projectId}
  `;
  assert.equal(schoolRows.length, 1, "m4_t3_post_verified_school_cardinality");
  const school = schoolRows[0];
  assert.ok(school);
  assert.equal(String(school.id), expected.schoolId);
  assert.equal(String(school.ownerUserId), String(owner.id));
  assert.equal(String(school.status), "package_prepared");
  assert.equal(Number(school.revision), 2);
  assert.equal(String(school.institutionName), "M4 T3 Synthetic Direct School");
  assert.equal(String(school.institutionId), `m4t3-inst-${expected.runId}`);
  assert.equal(
    String(school.courseTitle),
    "Synthetic Diploma for T3 Acceptance"
  );
  assert.equal(String(school.courseId), `course-${expected.runId}`);
  assert.equal(String(school.intakeLabel), "Synthetic intake");
  assert.equal(String(school.catalogRecordClass), "SYNTHETIC");
  const otherSchools = await client`
    select id from "SchoolApplication"
     where "projectId"=${request.projectId} and id<>${expected.schoolId}
  `;
  assert.equal(otherSchools.length, 0, "m4_t3_post_verified_other_school");

  const packages = await client`
    select id, version, status, "targetKind", "targetId", "targetVersion"
      from "SchoolApplicationPackage"
     where "projectId"=${request.projectId} and "applicationId"=${expected.schoolId}
  `;
  assert.equal(packages.length, 1, "m4_t3_post_verified_package_cardinality");
  const schoolPackage = packages[0];
  assert.ok(schoolPackage);
  assert.equal(String(schoolPackage.status), "current");
  assert.equal(Number(schoolPackage.version), 1);
  assert.equal(String(schoolPackage.targetKind), TARGET_KIND);
  assert.equal(String(schoolPackage.targetId), expected.schoolId);
  assert.equal(Number(schoolPackage.targetVersion), 1);

  const intents = await client`
    select i.id, i."ownerUserId", i."targetKind", i."schoolApplicationId",
           i."student500ApplicationId", i.intent, i.revision,
           e.id as "eventId", e.revision as "eventRevision", e.intent as "eventIntent",
           e."actorUserId" as "eventActorUserId"
      from "ProjectServiceIntent" i
      left join "ProjectServiceIntentEvent" e
        on e."intentId"=i.id and e."projectId"=i."projectId"
     where i."projectId"=${request.projectId}
  `;
  assert.equal(intents.length, 1, "m4_t3_post_verified_intent_cardinality");
  const intent = intents[0];
  assert.ok(intent);
  assert.equal(String(intent.ownerUserId), String(owner.id));
  assert.equal(String(intent.targetKind), TARGET_KIND);
  assert.equal(String(intent.schoolApplicationId), expected.schoolId);
  assert.equal(intent.student500ApplicationId, null);
  assert.equal(String(intent.intent), "managed_requested");
  assert.equal(Number(intent.revision), 1);
  assert.ok(intent.eventId);
  assert.equal(Number(intent.eventRevision), 1);
  assert.equal(String(intent.eventIntent), "managed_requested");
  assert.equal(String(intent.eventActorUserId), String(owner.id));

  const assignments = await client`
    select a.id, a."staffUserId", a."proposedByAdminUserId", a.purpose,
           a."assignmentRole", a.status, a."ownerApprovedByUserId",
           a."lastProjectRevision", u.email as "staffEmail"
      from "ProjectStaffAssignment" a join "User" u on u.id=a."staffUserId"
     where a."projectId"=${request.projectId}
  `;
  assert.equal(
    assignments.length,
    1,
    "m4_t3_post_verified_assignment_cardinality"
  );
  const assignment = assignments[0];
  assert.ok(assignment);
  assert.equal(String(assignment.staffUserId), String(staffUser.id));
  assert.equal(String(assignment.proposedByAdminUserId), String(admin.id));
  assert.equal(
    String(assignment.staffEmail),
    `m4t3-staff-${expected.runId}@example.test`
  );
  assert.equal(String(assignment.purpose), "project_staff_collaboration");
  assert.equal(String(assignment.assignmentRole), "lawyer");
  assert.equal(String(assignment.status), "active");
  assert.equal(String(assignment.ownerApprovedByUserId), String(owner.id));
  assert.equal(Number(assignment.lastProjectRevision), 4);

  const schoolOperations = await client`
    select "operationId", "operationType", "actorUserId", "resultKind", "resultId"
      from "SchoolApplicationOperation" where "operationId" like ${`m4t3-${expected.runId}-%`}
  `;
  assert.deepEqual(
    schoolOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    [
      [
        operationKey(expected.runId, "school-create"),
        "school_application_create",
        String(owner.id),
        "school_application",
        expected.schoolId,
      ],
      [
        operationKey(expected.runId, "school-package"),
        "school_application_package_build",
        String(owner.id),
        "school_application_package",
        String(schoolPackage.id),
      ],
    ]
      .map((row) => row.join("|"))
      .sort(),
    "m4_t3_post_verified_school_operation_history"
  );
  const schoolEvents = await client`
    select "applicationRevision", "eventType", "subjectKind", "subjectId"
      from "SchoolApplicationEvent" where "applicationId"=${expected.schoolId}
     order by "applicationRevision"
  `;
  assert.deepEqual(
    schoolEvents.map((row) => [
      row.applicationRevision,
      row.eventType,
      row.subjectKind,
      row.subjectId,
    ]),
    [
      [
        1,
        "school_application_created",
        "school_application",
        expected.schoolId,
      ],
      [
        2,
        "school_application_package_built",
        "school_application_package",
        String(schoolPackage.id),
      ],
    ],
    "m4_t3_post_verified_school_event_history"
  );

  const engagementRows = await client`
    select id, "projectId", "customerOwnerUserId", "scopeModel", "initialTargets",
           "serviceMode", "scopeCodes", status, "currentAgreementVersionId", revision,
           "createdProjectRevision", "lastProjectRevision", "createdOperationRecordId",
           "lastOperationRecordId", "activatedAt", "activatedProjectRevision"
      from "ServiceEngagement" where "projectId"=${request.projectId}
  `;
  assert.equal(
    engagementRows.length,
    1,
    "m4_t3_post_verified_engagement_cardinality"
  );
  const engagement = engagementRows[0];
  assert.ok(engagement);
  assert.equal(String(engagement.id), expected.engagementId);
  assert.equal(String(engagement.customerOwnerUserId), String(owner.id));
  assert.equal(String(engagement.scopeModel), "exact_targets_v2");
  assert.equal(String(engagement.serviceMode), "managed");
  assert.deepEqual(engagement.scopeCodes, ["school_admissions"]);
  assert.deepEqual(engagement.initialTargets, [
    {
      targetKind: TARGET_KIND,
      targetId: expected.schoolId,
      scopeCode: "school_admissions",
    },
  ]);
  assert.equal(String(engagement.status), "awaiting_customer_action");
  assert.equal(Number(engagement.revision), expected.engagementRevision);
  assert.equal(Number(engagement.createdProjectRevision), 6);
  assert.equal(
    Number(engagement.lastProjectRevision),
    expected.projectRevision
  );
  assert.equal(engagement.activatedAt, null);
  assert.equal(engagement.activatedProjectRevision, null);

  const reservations = await client`
    select id, "engagementId", "projectId", "targetKind", "schoolApplicationId",
           "student500ApplicationId", "scopeCode", status, "createdOperationRecordId",
           "releasedOperationRecordId", "releasedAt"
      from "ServiceEngagementTarget" where "projectId"=${request.projectId}
  `;
  assert.equal(
    reservations.length,
    1,
    "m4_t3_post_verified_reservation_cardinality"
  );
  const reservation = reservations[0];
  assert.ok(reservation);
  assert.equal(String(reservation.engagementId), expected.engagementId);
  assert.equal(String(reservation.targetKind), TARGET_KIND);
  assert.equal(String(reservation.schoolApplicationId), expected.schoolId);
  assert.equal(reservation.student500ApplicationId, null);
  assert.equal(String(reservation.scopeCode), "school_admissions");
  assert.equal(String(reservation.status), "reserved");
  assert.equal(reservation.releasedOperationRecordId, null);
  assert.equal(reservation.releasedAt, null);

  const versions = await client`
    select id, "projectId", "engagementId", "versionNumber", status,
           "termsSchemaVersion", "termsPayload", "termsSha256", "scopeCodes",
           "customerNoticeVersion", "issuedAt", "issuedProjectRevision",
           "issuedOperationRecordId", "supersededAt", "supersededByAgreementVersionId"
      from "ServiceAgreementVersion" where "projectId"=${request.projectId}
  `;
  assert.equal(versions.length, 1, "m4_t3_post_verified_agreement_cardinality");
  const version = versions[0];
  assert.ok(version);
  assert.equal(String(version.id), expected.agreementVersionId);
  assert.equal(
    String(version.id),
    String(engagement.currentAgreementVersionId)
  );
  assert.equal(String(version.engagementId), expected.engagementId);
  assert.equal(Number(version.versionNumber), 1);
  assert.equal(String(version.status), "issued");
  assert.equal(
    String(version.termsSchemaVersion),
    EXACT_TARGET_TERMS_SCHEMA_VERSION
  );
  assert.equal(
    String(version.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.ok(version.issuedAt);
  assert.equal(Number(version.issuedProjectRevision), 8);
  assert.equal(version.supersededAt, null);
  assert.equal(version.supersededByAgreementVersionId, null);
  assert.deepEqual(version.scopeCodes, ["school_admissions"]);
  const termsValue = {
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId: expected.projectId,
    title: "Synthetic T3 direct service agreement",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [
      {
        targetKind: TARGET_KIND,
        targetId: expected.schoolId,
        scopeCode: "school_admissions",
      },
    ],
    clauses: [
      {
        clauseId: "synthetic-scope",
        heading: "Synthetic target scope",
        body: "Synthetic integration fixture only; not an approved service agreement.",
      },
    ],
  };
  const expectedTerms = parseExactTargetAgreementTerms(termsValue);
  const persistedTerms = parseExactTargetAgreementTerms(
    JSON.parse(String(version.termsPayload)) as unknown
  );
  assert.ok(expectedTerms && persistedTerms);
  assert.equal(persistedTerms.payload, expectedTerms.payload);
  assert.equal(String(version.termsSha256), expectedTerms.termsSha256);

  const acceptances = await client`
    select id, "agreementVersionId", "engagementId", "projectId", "termsSha256",
           "acceptedByUserId", "customerNoticeVersion", "acceptedProjectRevision",
           "operationRecordId"
      from "ServiceAgreementAcceptance" where "projectId"=${request.projectId}
  `;
  assert.equal(
    acceptances.length,
    1,
    "m4_t3_post_verified_acceptance_cardinality"
  );
  const acceptance = acceptances[0];
  assert.ok(acceptance);
  assert.equal(
    String(acceptance.agreementVersionId),
    expected.agreementVersionId
  );
  assert.equal(String(acceptance.engagementId), expected.engagementId);
  assert.equal(String(acceptance.termsSha256), expectedTerms.termsSha256);
  assert.equal(String(acceptance.acceptedByUserId), String(owner.id));
  assert.equal(
    String(acceptance.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.equal(Number(acceptance.acceptedProjectRevision), 9);

  const signatures = await client`
    select id, "engagementId", "projectId", "agreementVersionId", "termsSha256",
           "signerUserId", "signerRole", "evidenceRef", "evidenceSha256",
           "signaturePayloadSha256", "declaredSignedAt", "verificationStatus",
           "verificationMethod", "verificationProviderCode", "verificationProvenance",
           "submittedByUserId", "submittedAt", "submittedProjectRevision",
           "submittedOperationRecordId", "verifiedAt", "verificationProjectRevision",
           "verificationOperationRecordId", "rejectionReasonCode"
      from "ServiceSignatureEvidence"
     where "projectId"=${request.projectId}
     order by "submittedProjectRevision", id
  `;
  assert.equal(
    signatures.length,
    2,
    "m4_t3_post_verified_signature_count_not_two"
  );
  const rejected = signatures.find(
    (row) => String(row.id) === expected.rejectedEvidenceId
  );
  assert.ok(rejected, "m4_t3_post_verified_original_rejection_missing");
  const retryEvidenceRef = signatureRetryEvidenceRef(
    expected.runId,
    expected.retryAttemptId
  );
  const retryEvidenceSha256 = signatureRetryEvidenceSha256(
    expected.runId,
    expected.retryAttemptId
  );
  const retry = signatures.find(
    (row) => String(row.evidenceRef) === retryEvidenceRef
  );
  assert.ok(retry, "m4_t3_post_verified_retry_attempt_evidence_missing");
  assert.equal(String(retry.id), expected.retryEvidenceId);
  assert.notEqual(String(retry.id), String(rejected.id));

  const rejectedDeclaredSignedAt = normalizeDatabaseTimestamp(
    rejected.declaredSignedAt
  );
  assert.equal(String(rejected.verificationStatus), "rejected");
  assert.equal(
    String(rejected.rejectionReasonCode),
    "synthetic_evidence_binding_mismatch"
  );
  assert.equal(
    String(rejected.evidenceRef),
    `synthetic:m4t3:${expected.runId}`
  );
  assert.equal(
    String(rejected.evidenceSha256),
    sha(`synthetic-signature-bytes:${expected.runId}`)
  );
  assert.equal(
    String(rejected.signaturePayloadSha256),
    expected.rejectedPayloadHash
  );
  assert.equal(rejectedDeclaredSignedAt, expected.rejectedDeclaredSignedAt);
  assert.equal(String(rejected.verificationMethod), "manual_evidence_review");
  assert.equal(String(rejected.verificationProviderCode), "m4_t3_isolated_lab");
  assert.equal(
    String(rejected.verificationProvenance),
    "synthetic_test_only_not_legally_attested"
  );
  assert.equal(String(rejected.signerUserId), String(owner.id));
  assert.equal(String(rejected.signerRole), "customer_owner");
  assert.equal(String(rejected.submittedByUserId), String(owner.id));
  assert.equal(Number(rejected.submittedProjectRevision), 10);
  assert.equal(Number(rejected.verificationProjectRevision), 11);
  const rejectedVerifiedAt = normalizeDatabaseTimestamp(rejected.verifiedAt);
  assert.equal(rejectedVerifiedAt, expected.rejectedVerifiedAt);

  const rejectedPayloadHashRecomputed = hashServiceSignaturePayload(
    buildServiceSignaturePayload({
      engagementId: expected.engagementId,
      agreementVersionId: expected.agreementVersionId,
      termsSha256: expectedTerms.termsSha256,
      signerUserId: String(owner.id),
      evidenceRef: String(rejected.evidenceRef),
      evidenceSha256: String(rejected.evidenceSha256),
      signedAt: rejectedDeclaredSignedAt,
    })
  );
  const rejectedPayloadMatchesStoredBinding =
    String(rejected.signaturePayloadSha256) === rejectedPayloadHashRecomputed;
  // Payload parity is recorded only as historical diagnostic context. The
  // persisted status remains rejected and is never promoted by this guard.

  const retryDeclaredSignedAt = normalizeDatabaseTimestamp(
    retry.declaredSignedAt
  );
  const retryVerifiedAt = normalizeDatabaseTimestamp(retry.verifiedAt);
  assert.equal(String(retry.engagementId), expected.engagementId);
  assert.equal(String(retry.projectId), expected.projectId);
  assert.equal(String(retry.agreementVersionId), expected.agreementVersionId);
  assert.equal(String(retry.termsSha256), expectedTerms.termsSha256);
  assert.equal(String(retry.signerUserId), String(owner.id));
  assert.equal(String(retry.signerRole), "customer_owner");
  assert.equal(String(retry.evidenceRef), retryEvidenceRef);
  assert.equal(String(retry.evidenceSha256), retryEvidenceSha256);
  assert.equal(retryDeclaredSignedAt, expected.retryDeclaredSignedAt);
  assert.equal(retryVerifiedAt, expected.retryVerifiedAt);
  const expectedRetryPayloadHash = hashServiceSignaturePayload(
    buildServiceSignaturePayload({
      engagementId: expected.engagementId,
      agreementVersionId: expected.agreementVersionId,
      termsSha256: expectedTerms.termsSha256,
      signerUserId: String(owner.id),
      evidenceRef: retryEvidenceRef,
      evidenceSha256: retryEvidenceSha256,
      signedAt: retryDeclaredSignedAt,
    })
  );
  assert.equal(String(retry.signaturePayloadSha256), expectedRetryPayloadHash);
  assert.equal(String(retry.verificationStatus), "verified");
  assert.equal(String(retry.verificationMethod), "manual_evidence_review");
  assert.equal(String(retry.verificationProviderCode), "m4_t3_isolated_lab");
  assert.equal(
    String(retry.verificationProvenance),
    "synthetic_test_only_not_legally_attested"
  );
  assert.equal(String(retry.submittedByUserId), String(owner.id));
  assert.equal(Number(retry.submittedProjectRevision), 12);
  assert.equal(Number(retry.verificationProjectRevision), 13);
  assert.equal(retry.rejectionReasonCode, null);
  assert.ok(retry.submittedAt);
  assert.ok(retryVerifiedAt);
  assert.ok(Date.parse(retryVerifiedAt) >= Date.parse(retryDeclaredSignedAt));

  const retrySubmitOperationId = signatureRetryOperationKey(
    expected.runId,
    expected.retryAttemptId,
    "submit"
  );
  const retryVerifyOperationId = signatureRetryOperationKey(
    expected.runId,
    expected.retryAttemptId,
    "verify"
  );
  const projectOperations = await client`
    select id, "operationId", "operationType", "actorUserId", "requestHash", "resultKind", "resultId"
      from "ProjectOperation" where "operationId" like ${`m4t3-${expected.runId}-%`}
  `;
  const operationIdFor = (name: string) => operationKey(expected.runId, name);
  const expectedOperationTuples = [
    [
      operationIdFor("project"),
      "project_create",
      String(owner.id),
      "project",
      expected.projectId,
    ],
    [
      operationIdFor("staff-propose"),
      "project_staff_assignment_propose",
      String(admin.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationIdFor("staff-owner-approve"),
      "project_staff_assignment_owner_approve",
      String(owner.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationIdFor("staff-lawyer-accept"),
      "project_staff_assignment_lawyer_accept",
      String(staffUser.id),
      "project_staff_assignment",
      String(assignment.id),
    ],
    [
      operationIdFor("intent"),
      "project_service_intent_set",
      String(owner.id),
      "project_service_intent",
      String(intent.id),
    ],
    [
      operationIdFor("engagement-create"),
      "service_engagement_create",
      String(owner.id),
      "service_engagement",
      expected.engagementId,
    ],
    [
      operationIdFor("agreement-draft"),
      "service_engagement_agreement_draft",
      String(staffUser.id),
      "service_agreement_version",
      expected.agreementVersionId,
    ],
    [
      operationIdFor("agreement-issue"),
      "service_engagement_agreement_issue",
      String(staffUser.id),
      "service_agreement_version",
      expected.agreementVersionId,
    ],
    [
      operationIdFor("agreement-accept"),
      "service_engagement_agreement_accept",
      String(owner.id),
      "service_agreement_acceptance",
      String(acceptance.id),
    ],
    [
      operationIdFor("signature-submit"),
      "service_engagement_signature_submit",
      String(owner.id),
      "service_signature_evidence",
      String(rejected.id),
    ],
    [
      operationIdFor("signature-verify"),
      "service_engagement_signature_verify",
      String(staffUser.id),
      "service_signature_evidence",
      String(rejected.id),
    ],
    [
      retrySubmitOperationId,
      "service_engagement_signature_submit",
      String(owner.id),
      "service_signature_evidence",
      String(retry.id),
    ],
    [
      retryVerifyOperationId,
      "service_engagement_signature_verify",
      String(staffUser.id),
      "service_signature_evidence",
      String(retry.id),
    ],
  ].map((row) => row.join("|"));
  assert.deepEqual(
    projectOperations
      .map((row) =>
        [
          row.operationId,
          row.operationType,
          row.actorUserId,
          row.resultKind,
          row.resultId,
        ].join("|")
      )
      .sort(),
    expectedOperationTuples.sort(),
    "m4_t3_post_verified_project_operation_history"
  );
  const operationByKey = (key: string) =>
    projectOperations.find((row) => row.operationId === key);
  const initialSubmitOperation = operationByKey(
    operationIdFor("signature-submit")
  );
  const retrySubmitOperation = operationByKey(retrySubmitOperationId);
  const retryVerifyOperation = operationByKey(retryVerifyOperationId);
  assert.ok(
    initialSubmitOperation && retrySubmitOperation && retryVerifyOperation
  );
  assert.equal(
    String(initialSubmitOperation.requestHash),
    expected.rejectedSubmitRequestHash
  );
  const originalSubmitHashComputed = hashServiceEngagementOperationRequest({
    action: "signature_submit",
    projectId: expected.projectId,
    engagementId: expected.engagementId,
    agreementVersionId: expected.agreementVersionId,
    termsSha256: expectedTerms.termsSha256,
    evidenceRef: String(rejected.evidenceRef),
    evidenceSha256: String(rejected.evidenceSha256),
    declaredSignedAt: rejectedDeclaredSignedAt,
    expectedProjectRevision: 9,
  });
  const originalSubmitRequestMatchesFields =
    String(initialSubmitOperation.requestHash) === originalSubmitHashComputed;
  // Keep the original request hash byte-for-byte and report current parity as
  // diagnostic context; this rejected row is never promoted or reused.
  const retrySubmitHashExpected = hashServiceEngagementOperationRequest({
    action: "signature_submit",
    projectId: expected.projectId,
    engagementId: expected.engagementId,
    agreementVersionId: expected.agreementVersionId,
    termsSha256: expectedTerms.termsSha256,
    evidenceRef: retryEvidenceRef,
    evidenceSha256: retryEvidenceSha256,
    declaredSignedAt: retryDeclaredSignedAt,
    expectedProjectRevision: 11,
  });
  assert.equal(
    String(retrySubmitOperation.requestHash),
    retrySubmitHashExpected
  );
  assert.match(String(retryVerifyOperation.requestHash), /^[a-f0-9]{64}$/u);
  assert.equal(
    String(engagement.createdOperationRecordId),
    String(operationByKey(operationIdFor("engagement-create"))?.id)
  );
  assert.equal(
    String(engagement.lastOperationRecordId),
    String(retryVerifyOperation.id)
  );
  assert.equal(
    String(reservation.createdOperationRecordId),
    String(operationByKey(operationIdFor("engagement-create"))?.id)
  );
  assert.equal(
    String(version.issuedOperationRecordId),
    String(operationByKey(operationIdFor("agreement-issue"))?.id)
  );
  assert.equal(
    String(acceptance.operationRecordId),
    String(operationByKey(operationIdFor("agreement-accept"))?.id)
  );
  assert.equal(
    String(rejected.submittedOperationRecordId),
    String(operationByKey(operationIdFor("signature-submit"))?.id)
  );
  assert.equal(
    String(rejected.verificationOperationRecordId),
    String(operationByKey(operationIdFor("signature-verify"))?.id)
  );
  assert.equal(
    String(retry.submittedOperationRecordId),
    String(retrySubmitOperation.id)
  );
  assert.equal(
    String(retry.verificationOperationRecordId),
    String(retryVerifyOperation.id)
  );

  const downstream = await client`
    select
      (select count(*) from "SchoolAdmissionCase" where "projectId"=${request.projectId}) as admissions,
      (select count(*) from "Student500Application" where "projectId"=${request.projectId}) as student500,
      (select count(*) from "ServicePaymentCondition" where "projectId"=${request.projectId}) as payment_conditions,
      (select count(*) from "ServicePaymentEvidence" where "projectId"=${request.projectId}) as payment_evidence,
      (select count(*) from "ServicePaymentResolution" where "projectId"=${request.projectId}) as payment_resolutions,
      (select count(*) from "SchoolCommercialRoute" where "projectId"=${request.projectId}) as routes,
      (select count(*) from "SchoolCommercialAssignment" where "projectId"=${request.projectId}) as school_assignments,
      (select count(*) from "ProjectResourceDisclosureGrant" where "projectId"=${request.projectId}) as disclosures,
      (select count(*) from "SubmissionAuthorization" where "projectId"=${request.projectId}) as authorizations,
      (select count(*) from "SubmissionHandoff" where "projectId"=${request.projectId}) as handoffs,
      (select count(*) from "SubmissionExternalRecord" where "projectId"=${request.projectId}) as external_records,
      (select count(*) from "SubmissionPackage" where "projectId"=${request.projectId}) as submission_packages
  `;
  for (const [name, count] of Object.entries(downstream[0] ?? {})) {
    assert.equal(Number(count), 0, `m4_t3_post_verified_unexpected_${name}`);
  }
  const retryOperationIds = [retrySubmitOperationId, retryVerifyOperationId];
  assert.ok(retryOperationIds.every((id) => id.length <= 128));

  return {
    runId: expected.runId,
    ownerUserId: String(owner.id),
    adminUserId: String(admin.id),
    staffUserId: String(staffUser.id),
    projectId: expected.projectId,
    schoolId: expected.schoolId,
    schoolRevision: Number(school.revision),
    projectRevision: Number(project.revision),
    engagementId: expected.engagementId,
    agreementVersionId: expected.agreementVersionId,
    termsSha256: expectedTerms.termsSha256,
    rejectedEvidence: {
      evidenceId: String(rejected.id),
      evidenceRef: String(rejected.evidenceRef),
      evidenceSha256: String(rejected.evidenceSha256),
      signaturePayloadSha256: String(rejected.signaturePayloadSha256),
      declaredSignedAt: rejectedDeclaredSignedAt,
      verificationMethod: String(rejected.verificationMethod),
      verificationProviderCode: String(rejected.verificationProviderCode),
      verificationProvenance: String(rejected.verificationProvenance),
      verifiedAt: rejectedVerifiedAt,
      submittedByUserId: String(rejected.submittedByUserId),
      submittedProjectRevision: Number(rejected.submittedProjectRevision),
      verificationProjectRevision: Number(rejected.verificationProjectRevision),
      rejectionReasonCode: String(rejected.rejectionReasonCode),
      payloadMatchesStoredBinding: rejectedPayloadMatchesStoredBinding,
      submittedOperationRequestHash: String(initialSubmitOperation.requestHash),
      submittedOperationRequestMatchesFields:
        originalSubmitRequestMatchesFields,
      submittedOperationRecordId: String(rejected.submittedOperationRecordId),
      verificationOperationRecordId: String(
        rejected.verificationOperationRecordId
      ),
    },
    retryEvidenceRef,
    retryEvidenceSha256,
    attemptId: expected.retryAttemptId,
    engagementRevision: Number(engagement.revision),
    verifiedRetryEvidence: {
      evidenceId: String(retry.id),
      evidenceRef: String(retry.evidenceRef),
      evidenceSha256: String(retry.evidenceSha256),
      signaturePayloadSha256: String(retry.signaturePayloadSha256),
      declaredSignedAt: retryDeclaredSignedAt,
      verifiedAt: retryVerifiedAt,
      verificationMethod: String(retry.verificationMethod),
      verificationProviderCode: String(retry.verificationProviderCode),
      verificationProvenance: String(retry.verificationProvenance),
      submittedByUserId: String(retry.submittedByUserId),
      submittedProjectRevision: Number(retry.submittedProjectRevision),
      verificationProjectRevision: Number(retry.verificationProjectRevision),
      submittedOperationId: retrySubmitOperationId,
      verificationOperationId: retryVerifyOperationId,
      submittedOperationRecordId: String(retry.submittedOperationRecordId),
      verificationOperationRecordId: String(
        retry.verificationOperationRecordId
      ),
      submittedOperationRequestHash: String(retrySubmitOperation.requestHash),
      verificationOperationRequestHash: String(
        retryVerifyOperation.requestHash
      ),
    },
  };
}

type RetainedPostDisclosureScope = {
  readonly runId: string;
  readonly ownerUserId: string;
  readonly adminUserId: string;
  readonly staffUserId: string;
  readonly projectId: string;
  readonly projectRevision: number;
  readonly schoolId: string;
  readonly schoolRevision: number;
  readonly schoolPackage: {
    readonly packageId: string;
    readonly version: number;
    readonly targetVersion: number;
    readonly contentSha256: string;
  };
  readonly engagementId: string;
  readonly engagementRevision: number;
  readonly agreementVersionId: string;
  readonly termsSha256: string;
  readonly signatureEvidenceId: string;
  readonly paymentConditionId: string;
  readonly organizationId: string;
  readonly institutionId: string;
  readonly representationId: string;
  readonly formVersionId: string;
  readonly routeId: string;
  readonly routeRevision: number;
  readonly schoolAssignmentId: string;
  readonly schoolAssignmentRevision: number;
  readonly disclosureGrantId: string;
  readonly submissionPackage: {
    readonly packageId: string;
    readonly version: number;
    readonly targetVersion: number;
    readonly manifestSha256: string;
  } | null;
  readonly submissionAuthorizationId?: string;
  readonly acceptedHandoffId?: string;
};

/**
 * Exact read-only checkpoint after disclosure and before the first M8 write.
 * This is intentionally independent of the earlier signature-resume guards.
 */
async function assertRetainedPostDisclosureScope(
  client: RawClient,
  request:
    | M4T3PostDisclosureResumeRequest
    | M4T3PostAcceptedHandoffResumeRequest,
  expectM8State: boolean | "accepted_handoff" = false
): Promise<RetainedPostDisclosureScope> {
  const expected = RETAINED_POST_DISCLOSURE_RESUME_SCOPE;
  assert.deepEqual(request, {
    runId: expected.runId,
    projectId: expected.projectId,
    engagementId: expected.engagementId,
    ...(expectM8State === "accepted_handoff"
      ? {
          packageId: RETAINED_CONFIRMED_M8_SCOPE.packageId,
          authorizationId: RETAINED_CONFIRMED_M8_SCOPE.authorizationId,
          handoffId: RETAINED_CONFIRMED_M8_SCOPE.handoffId,
        }
      : {}),
  });
  const timezone = await client`select current_setting('TimeZone') as timezone`;
  assert.equal(String(timezone[0]?.timezone), "UTC");

  const markerRows = await client`
    select id from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}
  `;
  assert.deepEqual(
    markerRows.map((row) => String(row.id)),
    [expected.projectId]
  );
  const projectRows = await client`
    select p.id, p."ownerUserId", p.status, p.revision, p."displayName",
           u.email as "ownerEmail", u.role as "ownerRole"
      from "StudyJourneyProject" p join "User" u on u.id=p."ownerUserId"
     where p.id=${expected.projectId}
  `;
  assert.equal(
    projectRows.length,
    1,
    "m4_t3_post_disclosure_project_cardinality"
  );
  const project = projectRows[0];
  assert.ok(project);
  assert.equal(String(project.displayName), `${MARKER}${expected.runId}`);
  assert.equal(String(project.status), "active");
  assert.equal(Number(project.revision), expected.projectRevision);
  assert.equal(String(project.ownerRole), "user");
  assert.equal(
    String(project.ownerEmail),
    `m4t3-owner-${expected.runId}@example.test`
  );

  const users = await client`
    select id, email, role from "User"
     where email in (
       ${`m4t3-owner-${expected.runId}@example.test`},
       ${`m4t3-admin-${expected.runId}@example.test`},
       ${`m4t3-staff-${expected.runId}@example.test`}
     )
  `;
  assert.equal(users.length, 3, "m4_t3_post_disclosure_user_cardinality");
  const owner = users.find(
    (row) => row.email === `m4t3-owner-${expected.runId}@example.test`
  );
  const admin = users.find(
    (row) => row.email === `m4t3-admin-${expected.runId}@example.test`
  );
  const worker = users.find(
    (row) => row.email === `m4t3-staff-${expected.runId}@example.test`
  );
  assert.ok(owner && admin && worker);
  assert.equal(String(owner.id), String(project.ownerUserId));
  assert.equal(String(owner.role), "user");
  assert.equal(String(admin.role), "admin");
  assert.equal(String(worker.role), "lawyer");

  const schoolRows = await client`
    select id, "projectId", "ownerUserId", status, revision, "institutionName",
           "institutionId", "courseTitle", "courseId", "intakeLabel", "catalogRecordClass"
      from "SchoolApplication" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    schoolRows.length,
    1,
    "m4_t3_post_disclosure_school_cardinality"
  );
  const school = schoolRows[0];
  assert.ok(school);
  assert.equal(String(school.id), expected.schoolId);
  assert.equal(String(school.ownerUserId), String(owner.id));
  assert.equal(String(school.status), "package_prepared");
  assert.equal(Number(school.revision), expected.schoolRevision);
  assert.equal(String(school.institutionName), "M4 T3 Synthetic Direct School");
  assert.equal(String(school.institutionId), `m4t3-inst-${expected.runId}`);
  assert.equal(
    String(school.courseTitle),
    "Synthetic Diploma for T3 Acceptance"
  );
  assert.equal(String(school.courseId), `course-${expected.runId}`);
  assert.equal(String(school.intakeLabel), "Synthetic intake");
  assert.equal(String(school.catalogRecordClass), "SYNTHETIC");

  const schoolPackages = await client`
    select id, "applicationId", "projectId", version, status, "targetKind",
           "targetId", "targetVersion", "contentSha256", "createdByUserId"
      from "SchoolApplicationPackage"
     where "projectId"=${expected.projectId} and "applicationId"=${expected.schoolId}
  `;
  assert.equal(
    schoolPackages.length,
    1,
    "m4_t3_post_disclosure_m5_package_cardinality"
  );
  const schoolPackage = schoolPackages[0];
  assert.ok(schoolPackage);
  assert.equal(String(schoolPackage.projectId), expected.projectId);
  assert.equal(String(schoolPackage.applicationId), expected.schoolId);
  assert.equal(Number(schoolPackage.version), 1);
  assert.equal(String(schoolPackage.status), "current");
  assert.equal(String(schoolPackage.targetKind), TARGET_KIND);
  assert.equal(String(schoolPackage.targetId), expected.schoolId);
  assert.equal(Number(schoolPackage.targetVersion), 1);
  assert.equal(String(schoolPackage.createdByUserId), String(owner.id));
  assert.match(String(schoolPackage.contentSha256), /^[0-9a-f]{64}$/u);

  const schoolOperations = await client`
    select "operationId", "operationType", "actorUserId", "resultKind", "resultId"
      from "SchoolApplicationOperation"
     where "operationId" like ${`m4t3-${expected.runId}-%`}
  `;
  assert.deepEqual(
    schoolOperations
      .map((row) => [
        row.operationId,
        row.operationType,
        row.actorUserId,
        row.resultKind,
        row.resultId,
      ])
      .sort(),
    [
      [
        operationKey(expected.runId, "school-create"),
        "school_application_create",
        String(owner.id),
        "school_application",
        expected.schoolId,
      ],
      [
        operationKey(expected.runId, "school-package"),
        "school_application_package_build",
        String(owner.id),
        "school_application_package",
        String(schoolPackage.id),
      ],
    ].sort(),
    "m4_t3_post_disclosure_school_operation_lineage"
  );
  const schoolEvents = await client`
    select "applicationRevision", "eventType", "subjectKind", "subjectId", "actorUserId"
      from "SchoolApplicationEvent" where "applicationId"=${expected.schoolId}
     order by "applicationRevision"
  `;
  assert.deepEqual(
    schoolEvents.map((row) => [
      Number(row.applicationRevision),
      row.eventType,
      row.subjectKind,
      row.subjectId,
      row.actorUserId,
    ]),
    [
      [
        1,
        "school_application_created",
        "school_application",
        expected.schoolId,
        String(owner.id),
      ],
      [
        2,
        "school_application_package_built",
        "school_application_package",
        String(schoolPackage.id),
        String(owner.id),
      ],
    ],
    "m4_t3_post_disclosure_school_event_history"
  );

  const intents = await client`
    select i.id, i."ownerUserId", i."targetKind", i."schoolApplicationId", i.intent, i.revision,
           i."lastProjectRevision", i."lastOperationRecordId", e.revision as "eventRevision",
           e.intent as "eventIntent", e."actorUserId" as "eventActorUserId"
      from "ProjectServiceIntent" i
      join "ProjectServiceIntentEvent" e on e."intentId"=i.id and e."projectId"=i."projectId"
     where i."projectId"=${expected.projectId}
  `;
  assert.equal(intents.length, 1, "m4_t3_post_disclosure_intent_cardinality");
  const intent = intents[0];
  assert.ok(intent);
  assert.equal(String(intent.ownerUserId), String(owner.id));
  assert.equal(String(intent.targetKind), TARGET_KIND);
  assert.equal(String(intent.schoolApplicationId), expected.schoolId);
  assert.equal(String(intent.intent), "managed_requested");
  assert.equal(Number(intent.revision), 1);
  assert.equal(Number(intent.eventRevision), 1);
  assert.equal(String(intent.eventIntent), "managed_requested");
  assert.equal(String(intent.eventActorUserId), String(owner.id));

  const projectStaff = await client`
    select a.id, a."staffUserId", a."proposedByAdminUserId", a.purpose,
           a."assignmentRole", a.status, a."ownerApprovedByUserId",
           a."lastProjectRevision", u.email as "staffEmail"
      from "ProjectStaffAssignment" a join "User" u on u.id=a."staffUserId"
     where a."projectId"=${expected.projectId}
  `;
  assert.equal(
    projectStaff.length,
    1,
    "m4_t3_post_disclosure_project_staff_cardinality"
  );
  const projectAssignment = projectStaff[0];
  assert.ok(projectAssignment);
  assert.equal(String(projectAssignment.staffUserId), String(worker.id));
  assert.equal(
    String(projectAssignment.proposedByAdminUserId),
    String(admin.id)
  );
  assert.equal(
    String(projectAssignment.staffEmail),
    `m4t3-staff-${expected.runId}@example.test`
  );
  assert.equal(
    String(projectAssignment.purpose),
    "project_staff_collaboration"
  );
  assert.equal(String(projectAssignment.assignmentRole), "lawyer");
  assert.equal(String(projectAssignment.status), "active");
  assert.equal(
    String(projectAssignment.ownerApprovedByUserId),
    String(owner.id)
  );
  assert.equal(Number(projectAssignment.lastProjectRevision), 4);

  const engagementRows = await client`
    select id, "projectId", "customerOwnerUserId", "scopeModel", "initialTargets",
           "serviceMode", "scopeCodes", status, "currentAgreementVersionId", revision,
           "createdProjectRevision", "lastProjectRevision", "createdOperationRecordId",
           "lastOperationRecordId", "activatedAt", "activatedProjectRevision"
      from "ServiceEngagement" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    engagementRows.length,
    1,
    "m4_t3_post_disclosure_engagement_cardinality"
  );
  const engagement = engagementRows[0];
  assert.ok(engagement);
  assert.equal(String(engagement.id), expected.engagementId);
  assert.equal(String(engagement.customerOwnerUserId), String(owner.id));
  assert.equal(String(engagement.scopeModel), "exact_targets_v2");
  assert.equal(String(engagement.serviceMode), "managed");
  assert.deepEqual(engagement.scopeCodes, ["school_admissions"]);
  assert.deepEqual(engagement.initialTargets, [
    {
      targetKind: TARGET_KIND,
      targetId: expected.schoolId,
      scopeCode: "school_admissions",
    },
  ]);
  assert.equal(String(engagement.status), "active");
  assert.equal(Number(engagement.revision), expected.engagementRevision);
  assert.equal(
    String(engagement.currentAgreementVersionId),
    expected.agreementVersionId
  );
  assert.equal(Number(engagement.createdProjectRevision), 6);
  assert.equal(
    Number(engagement.lastProjectRevision),
    expected.activationProjectRevision
  );
  assert.equal(
    Number(engagement.activatedProjectRevision),
    expected.activationProjectRevision
  );
  assert.ok(engagement.activatedAt);

  const reservations = await client`
    select id, "engagementId", "projectId", "targetKind", "schoolApplicationId",
           "student500ApplicationId", "scopeCode", status, revision,
           "createdOperationRecordId", "releasedOperationRecordId", "releasedAt"
      from "ServiceEngagementTarget" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    reservations.length,
    1,
    "m4_t3_post_disclosure_reservation_cardinality"
  );
  const reservation = reservations[0];
  assert.ok(reservation);
  assert.equal(String(reservation.engagementId), expected.engagementId);
  assert.equal(String(reservation.targetKind), TARGET_KIND);
  assert.equal(String(reservation.schoolApplicationId), expected.schoolId);
  assert.equal(reservation.student500ApplicationId, null);
  assert.equal(String(reservation.scopeCode), "school_admissions");
  assert.equal(String(reservation.status), "reserved");
  assert.equal(Number(reservation.revision), 1);
  assert.equal(reservation.releasedOperationRecordId, null);
  assert.equal(reservation.releasedAt, null);

  const agreementRows = await client`
    select id, "projectId", "engagementId", "versionNumber", status,
           "termsSchemaVersion", "termsPayload", "termsSha256", "scopeCodes",
           "customerNoticeVersion", "issuedAt", "issuedProjectRevision",
           "issuedOperationRecordId", "supersededAt", "supersededByAgreementVersionId"
      from "ServiceAgreementVersion" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    agreementRows.length,
    1,
    "m4_t3_post_disclosure_agreement_cardinality"
  );
  const agreement = agreementRows[0];
  assert.ok(agreement);
  assert.equal(String(agreement.id), expected.agreementVersionId);
  assert.equal(String(agreement.engagementId), expected.engagementId);
  assert.equal(Number(agreement.versionNumber), 1);
  assert.equal(String(agreement.status), "issued");
  assert.equal(
    String(agreement.termsSchemaVersion),
    EXACT_TARGET_TERMS_SCHEMA_VERSION
  );
  assert.deepEqual(agreement.scopeCodes, ["school_admissions"]);
  assert.equal(
    String(agreement.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.equal(Number(agreement.issuedProjectRevision), 8);
  assert.equal(agreement.supersededAt, null);
  assert.equal(agreement.supersededByAgreementVersionId, null);
  const expectedTerms = parseExactTargetAgreementTerms({
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId: expected.projectId,
    title: "Synthetic T3 direct service agreement",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [
      {
        targetKind: TARGET_KIND,
        targetId: expected.schoolId,
        scopeCode: "school_admissions",
      },
    ],
    clauses: [
      {
        clauseId: "synthetic-scope",
        heading: "Synthetic target scope",
        body: "Synthetic integration fixture only; not an approved service agreement.",
      },
    ],
  });
  const persistedTerms = parseExactTargetAgreementTerms(
    JSON.parse(String(agreement.termsPayload)) as unknown
  );
  assert.ok(expectedTerms && persistedTerms);
  assert.equal(persistedTerms.payload, expectedTerms.payload);
  assert.equal(String(agreement.termsSha256), expectedTerms.termsSha256);

  const acceptances = await client`
    select id, "agreementVersionId", "engagementId", "projectId", "termsSha256",
           "acceptedByUserId", "customerNoticeVersion", "acceptedProjectRevision", "operationRecordId"
      from "ServiceAgreementAcceptance" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    acceptances.length,
    1,
    "m4_t3_post_disclosure_acceptance_cardinality"
  );
  const acceptance = acceptances[0];
  assert.ok(acceptance);
  assert.equal(
    String(acceptance.agreementVersionId),
    expected.agreementVersionId
  );
  assert.equal(String(acceptance.engagementId), expected.engagementId);
  assert.equal(String(acceptance.termsSha256), expectedTerms.termsSha256);
  assert.equal(String(acceptance.acceptedByUserId), String(owner.id));
  assert.equal(
    String(acceptance.customerNoticeVersion),
    SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION
  );
  assert.equal(Number(acceptance.acceptedProjectRevision), 9);

  const signatures = await client`
    select id, "engagementId", "projectId", "agreementVersionId", "termsSha256",
           "signerUserId", "signerRole", "evidenceRef", "evidenceSha256",
           "signaturePayloadSha256", "declaredSignedAt", "verificationStatus",
           "verificationMethod", "verificationProviderCode", "verificationProvenance",
           "submittedByUserId", "submittedProjectRevision", "submittedOperationRecordId",
           "verifiedAt", "verificationProjectRevision", "verificationOperationRecordId",
           "rejectionReasonCode"
      from "ServiceSignatureEvidence"
     where "projectId"=${expected.projectId} and "agreementVersionId"=${expected.agreementVersionId}
     order by "submittedProjectRevision", id
  `;
  assert.equal(
    signatures.length,
    2,
    "m4_t3_post_disclosure_signature_history_cardinality"
  );
  const rejected = signatures.find(
    (row) =>
      String(row.id) === RETAINED_POST_VERIFIED_RESUME_SCOPE.rejectedEvidenceId
  );
  const verified = signatures.find(
    (row) => String(row.id) === expected.retryEvidenceId
  );
  assert.ok(rejected && verified);
  assert.equal(String(rejected.verificationStatus), "rejected");
  assert.equal(
    String(rejected.rejectionReasonCode),
    "synthetic_evidence_binding_mismatch"
  );
  assert.equal(
    normalizeDatabaseTimestamp(rejected.declaredSignedAt),
    RETAINED_POST_VERIFIED_RESUME_SCOPE.rejectedDeclaredSignedAt
  );
  assert.equal(
    normalizeDatabaseTimestamp(rejected.verifiedAt),
    RETAINED_POST_VERIFIED_RESUME_SCOPE.rejectedVerifiedAt
  );
  assert.equal(String(verified.engagementId), expected.engagementId);
  assert.equal(String(verified.projectId), expected.projectId);
  assert.equal(
    String(verified.agreementVersionId),
    expected.agreementVersionId
  );
  assert.equal(String(verified.termsSha256), expectedTerms.termsSha256);
  assert.equal(String(verified.signerUserId), String(owner.id));
  assert.equal(String(verified.signerRole), "customer_owner");
  assert.equal(
    String(verified.evidenceRef),
    signatureRetryEvidenceRef(expected.runId, expected.retryAttemptId)
  );
  assert.equal(
    String(verified.evidenceSha256),
    signatureRetryEvidenceSha256(expected.runId, expected.retryAttemptId)
  );
  assert.equal(
    normalizeDatabaseTimestamp(verified.declaredSignedAt),
    RETAINED_POST_VERIFIED_RESUME_SCOPE.retryDeclaredSignedAt
  );
  assert.equal(String(verified.verificationStatus), "verified");
  assert.equal(String(verified.verificationMethod), "manual_evidence_review");
  assert.equal(String(verified.verificationProviderCode), "m4_t3_isolated_lab");
  assert.equal(
    String(verified.verificationProvenance),
    "synthetic_test_only_not_legally_attested"
  );
  assert.equal(String(verified.submittedByUserId), String(owner.id));
  assert.equal(Number(verified.submittedProjectRevision), 12);
  assert.equal(Number(verified.verificationProjectRevision), 13);
  assert.equal(
    normalizeDatabaseTimestamp(verified.verifiedAt),
    RETAINED_POST_VERIFIED_RESUME_SCOPE.retryVerifiedAt
  );
  const verifiedPayloadHash = hashServiceSignaturePayload(
    buildServiceSignaturePayload({
      engagementId: expected.engagementId,
      agreementVersionId: expected.agreementVersionId,
      termsSha256: expectedTerms.termsSha256,
      signerUserId: String(owner.id),
      evidenceRef: signatureRetryEvidenceRef(
        expected.runId,
        expected.retryAttemptId
      ),
      evidenceSha256: signatureRetryEvidenceSha256(
        expected.runId,
        expected.retryAttemptId
      ),
      signedAt: RETAINED_POST_VERIFIED_RESUME_SCOPE.retryDeclaredSignedAt,
    })
  );
  assert.equal(String(verified.signaturePayloadSha256), verifiedPayloadHash);

  const payments = await client`
    select id, "projectId", "engagementId", "agreementVersionId", "agreementTermsSha256",
           requirement, "amountMinor", currency, "contractualBasisCode", "contractualBasisRef",
           "createdByUserId", "createdProjectRevision", "supersededAt", "supersededByConditionId"
      from "ServicePaymentCondition" where "projectId"=${expected.projectId}
  `;
  assert.equal(payments.length, 1, "m4_t3_post_disclosure_payment_cardinality");
  const payment = payments[0];
  assert.ok(payment);
  assert.equal(String(payment.engagementId), expected.engagementId);
  assert.equal(String(payment.agreementVersionId), expected.agreementVersionId);
  assert.equal(String(payment.agreementTermsSha256), expectedTerms.termsSha256);
  assert.equal(String(payment.requirement), "not_required");
  assert.equal(payment.amountMinor, null);
  assert.equal(payment.currency, null);
  assert.equal(String(payment.contractualBasisCode), "explicit_no_advance_fee");
  assert.equal(
    String(payment.contractualBasisRef),
    "synthetic:agreement:no-advance-fee"
  );
  assert.equal(String(payment.createdByUserId), String(worker.id));
  assert.equal(
    Number(payment.createdProjectRevision),
    expected.paymentProjectRevision
  );
  assert.equal(payment.supersededAt, null);
  assert.equal(payment.supersededByConditionId, null);
  const paymentEvidence = await client`
    select id from "ServicePaymentEvidence" where "projectId"=${expected.projectId}
  `;
  const paymentResolutions = await client`
    select id from "ServicePaymentResolution" where "projectId"=${expected.projectId}
  `;
  assert.equal(paymentEvidence.length, 0);
  assert.equal(paymentResolutions.length, 0);

  const registryOperations = await client`
    select id, "actorUserId", "operationKey", "entityKind", "entityId", "entityRevision", "authorityCode"
      from "CommercialRegistryOperation"
     where "operationKey" like ${`${operationKey(expected.runId, "registry")}%`}
     order by "operationKey"
  `;
  const expectedRegistryKeys = [
    "registry-form",
    "registry-institution",
    "registry-org",
    "registry-representation",
  ]
    .map((name) => operationKey(expected.runId, name))
    .sort();
  assert.deepEqual(
    registryOperations.map((row) => String(row.operationKey)),
    expectedRegistryKeys
  );
  assert.deepEqual(
    registryOperations.map((row) => [
      String(row.actorUserId),
      String(row.entityKind),
      Number(row.entityRevision),
    ]),
    [
      [String(admin.id), "form", 1],
      [String(admin.id), "institution", 1],
      [String(admin.id), "partner", 1],
      [String(admin.id), "representation", 1],
    ]
  );
  const registryByKey = new Map(
    registryOperations.map((row) => [String(row.operationKey), row])
  );
  const registryId = (key: string) => {
    const row = registryByKey.get(operationKey(expected.runId, key));
    assert.ok(row, `m4_t3_post_disclosure_registry_${key}_operation_missing`);
    return String(row.entityId);
  };
  const organizationId = registryId("registry-org");
  const institutionId = registryId("registry-institution");
  const representationId = registryId("registry-representation");
  const formVersionId = registryId("registry-form");
  const organizationRows = await client`
    select id, kind, "displayName", "legalName", status, revision, "createdByUserId", "lastOperationId"
      from "CommercialPartnerOrganization" where id=${organizationId}
  `;
  assert.equal(organizationRows.length, 1);
  const organization = organizationRows[0];
  assert.ok(organization);
  assert.equal(String(organization.kind), "own_organization");
  assert.equal(
    String(organization.displayName),
    "Synthetic Internal Direct Agent"
  );
  assert.equal(
    String(organization.legalName),
    "Synthetic Internal Direct Agent"
  );
  assert.equal(String(organization.status), "active");
  assert.equal(Number(organization.revision), 1);
  assert.equal(String(organization.createdByUserId), String(admin.id));
  assert.equal(
    String(organization.lastOperationId),
    String(registryByKey.get(operationKey(expected.runId, "registry-org"))?.id)
  );
  const institutionRows = await client`
    select id, "sourceInstitutionId", "displayName", status, revision, "evidenceReference", "createdByUserId", "lastOperationId"
      from "CommercialInstitutionIdentity" where id=${institutionId}
  `;
  assert.equal(institutionRows.length, 1);
  const institution = institutionRows[0];
  assert.ok(institution);
  assert.equal(
    String(institution.sourceInstitutionId),
    `m4t3-inst-${expected.runId}`
  );
  assert.equal(
    String(institution.displayName),
    "M4 T3 Synthetic Direct School"
  );
  assert.equal(String(institution.status), "active");
  assert.equal(Number(institution.revision), 1);
  assert.equal(
    String(institution.evidenceReference),
    `synthetic:institution:${expected.runId}`
  );
  assert.equal(String(institution.createdByUserId), String(admin.id));
  assert.equal(
    String(institution.lastOperationId),
    String(
      registryByKey.get(operationKey(expected.runId, "registry-institution"))
        ?.id
    )
  );
  const representationRows = await client`
    select id, "institutionId", "organizationId", channel, status, verification, "validFrom", "validUntil",
           "evidenceReference", revision, "createdByUserId", "lastOperationId"
      from "CommercialSchoolRepresentation" where id=${representationId}
  `;
  assert.equal(representationRows.length, 1);
  const representation = representationRows[0];
  assert.ok(representation);
  assert.equal(String(representation.institutionId), institutionId);
  assert.equal(String(representation.organizationId), organizationId);
  assert.equal(String(representation.channel), "managed_direct");
  assert.equal(String(representation.status), "active");
  assert.equal(String(representation.verification), "authority_verified");
  assert.ok(representation.validFrom && representation.validUntil);
  assert.ok(Date.parse(String(representation.validFrom)) <= Date.now());
  assert.ok(Date.parse(String(representation.validUntil)) > Date.now());
  assert.equal(
    String(representation.evidenceReference),
    `synthetic:representation:${expected.runId}`
  );
  assert.equal(Number(representation.revision), 1);
  assert.equal(String(representation.createdByUserId), String(admin.id));
  assert.equal(
    String(representation.lastOperationId),
    String(
      registryByKey.get(operationKey(expected.runId, "registry-representation"))
        ?.id
    )
  );
  const formRows = await client`
    select id, "institutionId", "representationId", version, channel, applicability, availability,
           "accessClass", "sourceReference", "createdByUserId", "operationId"
      from "CommercialSchoolFormVersion" where id=${formVersionId}
  `;
  assert.equal(formRows.length, 1);
  const form = formRows[0];
  assert.ok(form);
  assert.equal(String(form.institutionId), institutionId);
  assert.equal(String(form.representationId), representationId);
  assert.equal(Number(form.version), 1);
  assert.equal(String(form.channel), "managed_direct");
  assert.equal(String(form.applicability), "not_required");
  assert.equal(String(form.availability), "unavailable");
  assert.equal(String(form.accessClass), "public");
  assert.equal(
    String(form.sourceReference),
    `synthetic:form-not-required:${expected.runId}`
  );
  assert.equal(String(form.createdByUserId), String(admin.id));
  assert.equal(
    String(form.operationId),
    String(registryByKey.get(operationKey(expected.runId, "registry-form"))?.id)
  );

  const routes = await client`
    select r.id, r."projectId", r."schoolApplicationId", r.revision, r."currentVersionId",
           r."lastProjectRevision", r."lastOperationRecordId", v.id as version_id, v.version,
           v."targetRevision", v.mode, v."institutionId", v."representationId",
           v."representationRevision", v."domesticIntakeOrganizationId", v."formVersionId",
           v."recipientOrganizationId", v."operationRecordId", v."actorUserId"
      from "SchoolCommercialRoute" r
      join "SchoolCommercialRouteVersion" v on v.id=r."currentVersionId" and v."routeId"=r.id
     where r."projectId"=${expected.projectId} and r."schoolApplicationId"=${expected.schoolId}
  `;
  assert.equal(routes.length, 1, "m4_t3_post_disclosure_route_cardinality");
  const route = routes[0];
  assert.ok(route);
  assert.equal(Number(route.revision), 1);
  assert.equal(String(route.currentVersionId), String(route.version_id));
  assert.equal(Number(route.version), 1);
  assert.equal(Number(route.targetRevision), expected.schoolRevision);
  assert.equal(String(route.mode), "managed_direct");
  assert.equal(String(route.institutionId), institutionId);
  assert.equal(String(route.representationId), representationId);
  assert.equal(Number(route.representationRevision), 1);
  assert.equal(route.domesticIntakeOrganizationId, null);
  assert.equal(String(route.formVersionId), formVersionId);
  assert.equal(String(route.recipientOrganizationId), organizationId);
  assert.equal(
    Number(route.lastProjectRevision),
    expected.routeProjectRevision
  );
  assert.equal(String(route.actorUserId), String(owner.id));
  assert.equal(
    String(route.operationRecordId),
    String(route.lastOperationRecordId)
  );

  const schoolAssignments = await client`
    select id, "projectId", "schoolApplicationId", "targetRevision", "workerUserId",
           "organizationId", purpose, status, revision, "lastProjectRevision", "lastOperationRecordId"
      from "SchoolCommercialAssignment" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    schoolAssignments.length,
    1,
    "m4_t3_post_disclosure_school_assignment_cardinality"
  );
  const schoolAssignment = schoolAssignments[0];
  assert.ok(schoolAssignment);
  assert.equal(String(schoolAssignment.schoolApplicationId), expected.schoolId);
  assert.equal(
    Number(schoolAssignment.targetRevision),
    expected.schoolRevision
  );
  assert.equal(String(schoolAssignment.workerUserId), String(worker.id));
  assert.equal(String(schoolAssignment.organizationId), organizationId);
  assert.equal(String(schoolAssignment.purpose), "school_handoff");
  assert.equal(String(schoolAssignment.status), "active");
  assert.equal(Number(schoolAssignment.revision), 2);
  assert.equal(
    Number(schoolAssignment.lastProjectRevision),
    expected.assignmentAcceptanceProjectRevision
  );
  const assignmentEvents = await client`
    select revision, "eventType", "actorUserId", "operationRecordId", "projectRevision"
      from "SchoolCommercialAssignmentEvent" where "projectId"=${expected.projectId} and "assignmentId"=${schoolAssignment.id}
     order by revision
  `;
  assert.deepEqual(
    assignmentEvents.map((row) => [
      Number(row.revision),
      row.eventType,
      String(row.actorUserId),
      Number(row.projectRevision),
    ]),
    [
      [
        1,
        "proposed",
        String(owner.id),
        expected.assignmentProposalProjectRevision,
      ],
      [
        2,
        "accepted",
        String(worker.id),
        expected.assignmentAcceptanceProjectRevision,
      ],
    ]
  );

  const disclosureRows = await client`
    select id, "projectId", "resourceOwnerUserId", "recipientAssignmentId", "recipientUserId",
           "resourceCategory", "resourceId", "resourceVersion", "resourceFingerprint",
           "purposeCode", "noticeVersion", status, "grantedByUserId", "grantedProjectRevision",
           "createdOperationRecordId", "expiresAt", "revokedAt"
      from "ProjectResourceDisclosureGrant" where "projectId"=${expected.projectId}
  `;
  assert.equal(
    disclosureRows.length,
    1,
    "m4_t3_post_disclosure_grant_cardinality"
  );
  const disclosure = disclosureRows[0];
  assert.ok(disclosure);
  assert.equal(String(disclosure.resourceOwnerUserId), String(owner.id));
  assert.equal(
    String(disclosure.recipientAssignmentId),
    String(projectAssignment.id)
  );
  assert.equal(String(disclosure.recipientUserId), String(worker.id));
  assert.equal(String(disclosure.resourceCategory), "engagement_record");
  assert.equal(String(disclosure.resourceId), expected.engagementId);
  assert.equal(Number(disclosure.resourceVersion), 1);
  assert.equal(
    String(disclosure.resourceFingerprint),
    `synthetic-engagement-fingerprint-${expected.runId}`
  );
  assert.equal(String(disclosure.purposeCode), "service_delivery");
  assert.equal(String(disclosure.status), "granted");
  assert.equal(String(disclosure.grantedByUserId), String(owner.id));
  assert.equal(
    Number(disclosure.grantedProjectRevision),
    expected.disclosureProjectRevision
  );
  assert.equal(disclosure.expiresAt, null);
  assert.equal(disclosure.revokedAt, null);

  const expectedOperations = [
    [
      "project",
      "project_create",
      "project",
      expected.projectId,
      String(owner.id),
    ],
    [
      "staff-propose",
      "project_staff_assignment_propose",
      "project_staff_assignment",
      String(projectAssignment.id),
      String(admin.id),
    ],
    [
      "staff-owner-approve",
      "project_staff_assignment_owner_approve",
      "project_staff_assignment",
      String(projectAssignment.id),
      String(owner.id),
    ],
    [
      "staff-lawyer-accept",
      "project_staff_assignment_lawyer_accept",
      "project_staff_assignment",
      String(projectAssignment.id),
      String(worker.id),
    ],
    [
      "intent",
      "project_service_intent_set",
      "project_service_intent",
      String(intent.id),
      String(owner.id),
    ],
    [
      "engagement-create",
      "service_engagement_create",
      "service_engagement",
      expected.engagementId,
      String(owner.id),
    ],
    [
      "agreement-draft",
      "service_engagement_agreement_draft",
      "service_agreement_version",
      expected.agreementVersionId,
      String(worker.id),
    ],
    [
      "agreement-issue",
      "service_engagement_agreement_issue",
      "service_agreement_version",
      expected.agreementVersionId,
      String(worker.id),
    ],
    [
      "agreement-accept",
      "service_engagement_agreement_accept",
      "service_agreement_acceptance",
      String(acceptance.id),
      String(owner.id),
    ],
    [
      "signature-submit",
      "service_engagement_signature_submit",
      "service_signature_evidence",
      String(rejected.id),
      String(owner.id),
    ],
    [
      "signature-verify",
      "service_engagement_signature_verify",
      "service_signature_evidence",
      String(rejected.id),
      String(worker.id),
    ],
    [
      `sig-retry-${expected.retryAttemptId}-submit`,
      "service_engagement_signature_submit",
      "service_signature_evidence",
      expected.retryEvidenceId,
      String(owner.id),
    ],
    [
      `sig-retry-${expected.retryAttemptId}-verify`,
      "service_engagement_signature_verify",
      "service_signature_evidence",
      expected.retryEvidenceId,
      String(worker.id),
    ],
    [
      "engagement-activate",
      "service_engagement_activate",
      "service_engagement",
      expected.engagementId,
      String(owner.id),
    ],
    [
      "payment-condition",
      "service_payment_condition_record",
      "service_payment_condition",
      String(payment.id),
      String(worker.id),
    ],
    [
      "route",
      "school_commercial_route_set",
      "school_commercial_route",
      String(route.id),
      String(owner.id),
    ],
    [
      "school-staff-propose",
      "school_commercial_assignment_propose",
      "school_commercial_assignment",
      String(schoolAssignment.id),
      String(owner.id),
    ],
    [
      "school-staff-accept",
      "school_commercial_assignment_accept",
      "school_commercial_assignment",
      String(schoolAssignment.id),
      String(worker.id),
    ],
    [
      "disclosure",
      "project_resource_disclosure_grant_create",
      "project_resource_disclosure_grant",
      String(disclosure.id),
      String(owner.id),
    ],
  ].map(([name, type, kind, id, actor]) => [
    operationKey(expected.runId, name),
    type,
    kind,
    id,
    actor,
  ]);
  const projectOperations = await client`
    select id, "operationId", "operationType", "resultKind", "resultId", "actorUserId", "requestHash"
      from "ProjectOperation"
     where id in (
       select "operationRecordId" from "ProjectEvent" where "projectId"=${expected.projectId}
     )
     order by "createdAt", id
  `;
  assert.equal(
    projectOperations.length,
    expectedOperations.length,
    "m4_t3_post_disclosure_project_operation_count"
  );
  assert.deepEqual(
    projectOperations.map((row) => [
      row.operationId,
      row.operationType,
      row.resultKind,
      String(row.resultId),
      String(row.actorUserId),
    ]),
    expectedOperations,
    "m4_t3_post_disclosure_project_operation_history"
  );
  assert.ok(
    projectOperations.every((row) =>
      /^[0-9a-f]{64}$/u.test(String(row.requestHash))
    )
  );
  const expectedEvents = [
    ["project_created", "project", expected.projectId],
    [
      "project_staff_assignment_proposed",
      "project_staff_assignment",
      String(projectAssignment.id),
    ],
    [
      "project_staff_assignment_owner_approved",
      "project_staff_assignment",
      String(projectAssignment.id),
    ],
    [
      "project_staff_assignment_lawyer_accepted",
      "project_staff_assignment",
      String(projectAssignment.id),
    ],
    [
      "project_service_intent_changed",
      "project_service_intent",
      String(intent.id),
    ],
    ["service_engagement_created", "service_engagement", expected.engagementId],
    [
      "service_engagement_agreement_version_drafted",
      "service_agreement_version",
      expected.agreementVersionId,
    ],
    [
      "service_engagement_agreement_version_issued",
      "service_agreement_version",
      expected.agreementVersionId,
    ],
    [
      "service_engagement_agreement_accepted",
      "service_agreement_acceptance",
      String(acceptance.id),
    ],
    [
      "service_engagement_signature_evidence_recorded",
      "service_signature_evidence",
      String(rejected.id),
    ],
    [
      "service_engagement_signature_evidence_rejected",
      "service_signature_evidence",
      String(rejected.id),
    ],
    [
      "service_engagement_signature_evidence_recorded",
      "service_signature_evidence",
      expected.retryEvidenceId,
    ],
    [
      "service_engagement_signature_evidence_verified",
      "service_signature_evidence",
      expected.retryEvidenceId,
    ],
    [
      "service_engagement_activated",
      "service_engagement",
      expected.engagementId,
    ],
    [
      "service_payment_condition_recorded",
      "service_payment_condition",
      String(payment.id),
    ],
    [
      "school_commercial_route_changed",
      "school_commercial_route",
      String(route.id),
    ],
    [
      "school_commercial_assignment_changed",
      "school_commercial_assignment",
      String(schoolAssignment.id),
    ],
    [
      "school_commercial_assignment_changed",
      "school_commercial_assignment",
      String(schoolAssignment.id),
    ],
    [
      "project_resource_disclosure_granted",
      "project_resource_disclosure_grant",
      String(disclosure.id),
    ],
  ];
  const eventRows = await client`
    select e."projectRevision", e."eventType", e."subjectKind", e."subjectId", e."actorUserId",
           o."operationId", o."operationType"
      from "ProjectEvent" e
      join "ProjectOperation" o on o.id=e."operationRecordId"
     where e."projectId"=${expected.projectId}
     order by e."projectRevision"
  `;
  assert.equal(
    eventRows.length,
    expected.projectRevision,
    "m4_t3_post_disclosure_project_event_count"
  );
  assert.deepEqual(
    eventRows.map((row) => [
      Number(row.projectRevision),
      row.eventType,
      row.subjectKind,
      String(row.subjectId),
      row.operationId,
    ]),
    expectedEvents.map(([eventType, subjectKind, subjectId], index) => [
      index + 1,
      eventType,
      subjectKind,
      subjectId,
      expectedOperations[index]?.[0],
    ]),
    "m4_t3_post_disclosure_project_event_history"
  );

  const downstream = await client`
    select
      (select count(*) from "SubmissionPackage" where "projectId"=${expected.projectId}) as packages,
      (select count(*) from "SubmissionPackageConfirmation" where "projectId"=${expected.projectId}) as confirmations,
      (select count(*) from "SubmissionPackageInvalidation" where "projectId"=${expected.projectId}) as invalidations,
      (select count(*) from "SubmissionPackageConfirmationFinalization" where "projectId"=${expected.projectId}) as finalizations,
      (select count(*) from "SubmissionAuthorization" where "projectId"=${expected.projectId}) as authorizations,
      (select count(*) from "SubmissionHandoff" where "projectId"=${expected.projectId}) as handoffs,
      (select count(*) from "SubmissionHandoffEvent" where "projectId"=${expected.projectId}) as handoff_events,
      (select count(*) from "SubmissionExternalRecord" where "projectId"=${expected.projectId}) as external_records,
      (select count(*) from "SchoolAdmissionCase" where "projectId"=${expected.projectId}) as admissions,
      (select count(*) from "Student500Application" where "projectId"=${expected.projectId}) as student500
  `;
  let submissionPackage: RetainedPostDisclosureScope["submissionPackage"] =
    null;
  let submissionAuthorizationId: string | undefined;
  let acceptedHandoffId: string | undefined;
  if (expectM8State) {
    const counts = downstream[0];
    assert.ok(counts);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(counts).map(([name, count]) => [name, Number(count)])
      ),
      {
        packages: 1,
        confirmations: 2,
        invalidations: 0,
        finalizations: 2,
        authorizations: expectM8State === "accepted_handoff" ? 1 : 0,
        handoffs: expectM8State === "accepted_handoff" ? 1 : 0,
        handoff_events: expectM8State === "accepted_handoff" ? 2 : 0,
        external_records: 0,
        admissions: 0,
        student500: 0,
      },
      "m4_t3_post_m8_exact_downstream_counts"
    );
    const m8Rows = await client`
      select id, "projectId", "targetKind", "targetId", version, status,
             "manifestSha256", "operationId", "createdByUserId",
             (manifest->>'targetVersion')::int as "targetVersion"
        from "SubmissionPackage"
       where "projectId"=${expected.projectId}
    `;
    assert.equal(m8Rows.length, 1, "m4_t3_post_m8_package_cardinality");
    const m8 = m8Rows[0];
    assert.ok(m8);
    assert.deepEqual(
      {
        id: String(m8.id),
        projectId: String(m8.projectId),
        targetKind: String(m8.targetKind),
        targetId: String(m8.targetId),
        version: Number(m8.version),
        targetVersion: Number(m8.targetVersion),
        status: String(m8.status),
        manifestSha256: String(m8.manifestSha256),
        operationId: String(m8.operationId),
        createdByUserId: String(m8.createdByUserId),
      },
      {
        id: RETAINED_CONFIRMED_M8_SCOPE.packageId,
        projectId: expected.projectId,
        targetKind: TARGET_KIND,
        targetId: expected.schoolId,
        version: RETAINED_CONFIRMED_M8_SCOPE.packageVersion,
        targetVersion: RETAINED_CONFIRMED_M8_SCOPE.targetVersion,
        status: "frozen",
        manifestSha256: RETAINED_CONFIRMED_M8_SCOPE.manifestSha256,
        operationId: operationKey(expected.runId, "m8-package"),
        createdByUserId: String(owner.id),
      },
      "m4_t3_post_m8_package_identity_mismatch"
    );
    const confirmations = await client`
      select c.id, c."projectId", c."packageVersionId", c."packageVersion",
             c."targetVersion", c."confirmationType", c."manifestSha256",
             c."actorUserId", f.id as "finalizationId"
        from "SubmissionPackageConfirmation" c
        left join "SubmissionPackageConfirmationFinalization" f
          on f."confirmationId"=c.id and f."packageVersionId"=c."packageVersionId"
       where c."projectId"=${expected.projectId}
         and c."packageVersionId"=${RETAINED_CONFIRMED_M8_SCOPE.packageId}
       order by c."confirmationType"
    `;
    assert.equal(
      confirmations.length,
      2,
      "m4_t3_post_m8_confirmation_cardinality"
    );
    assert.deepEqual(
      confirmations.map((row) => [
        String(row.confirmationType),
        String(row.projectId),
        String(row.packageVersionId),
        Number(row.packageVersion),
        Number(row.targetVersion),
        String(row.manifestSha256),
        String(row.actorUserId),
        typeof row.finalizationId === "string" ? "finalized" : "missing",
      ]),
      [
        [
          "customer_declarations",
          expected.projectId,
          RETAINED_CONFIRMED_M8_SCOPE.packageId,
          1,
          2,
          RETAINED_CONFIRMED_M8_SCOPE.manifestSha256,
          String(owner.id),
          "finalized",
        ],
        [
          "package_content_review",
          expected.projectId,
          RETAINED_CONFIRMED_M8_SCOPE.packageId,
          1,
          2,
          RETAINED_CONFIRMED_M8_SCOPE.manifestSha256,
          String(owner.id),
          "finalized",
        ],
      ],
      "m4_t3_post_m8_confirmation_identity_mismatch"
    );
    submissionPackage = {
      packageId: String(m8.id),
      version: Number(m8.version),
      targetVersion: Number(m8.targetVersion),
      manifestSha256: String(m8.manifestSha256),
    };
    if (expectM8State === "accepted_handoff") {
      const authorizations = await client`
        select id, "projectId", "targetKind", "targetId", "packageVersionId",
               "packageVersion", "targetVersion", "manifestSha256", "actorUserId"
          from "SubmissionAuthorization"
         where "projectId"=${expected.projectId}
      `;
      assert.equal(
        authorizations.length,
        1,
        "m4_t3_retained_m8_authorization_cardinality"
      );
      assert.deepEqual(
        {
          id: String(authorizations[0]?.id),
          projectId: String(authorizations[0]?.projectId),
          targetKind: String(authorizations[0]?.targetKind),
          targetId: String(authorizations[0]?.targetId),
          packageVersionId: String(authorizations[0]?.packageVersionId),
          packageVersion: Number(authorizations[0]?.packageVersion),
          targetVersion: Number(authorizations[0]?.targetVersion),
          manifestSha256: String(authorizations[0]?.manifestSha256),
          actorUserId: String(authorizations[0]?.actorUserId),
        },
        {
          id: RETAINED_CONFIRMED_M8_SCOPE.authorizationId,
          projectId: expected.projectId,
          targetKind: TARGET_KIND,
          targetId: expected.schoolId,
          packageVersionId: RETAINED_CONFIRMED_M8_SCOPE.packageId,
          packageVersion: RETAINED_CONFIRMED_M8_SCOPE.packageVersion,
          targetVersion: RETAINED_CONFIRMED_M8_SCOPE.targetVersion,
          manifestSha256: RETAINED_CONFIRMED_M8_SCOPE.manifestSha256,
          actorUserId: String(owner.id),
        },
        "m4_t3_retained_m8_authorization_identity_mismatch"
      );
      const handoffs = await client`
        select id, "projectId", "targetKind", "targetId", "packageVersionId",
               "authorizationId", status, revision, "requestedByUserId",
               "recipientUserId", "operationId"
          from "SubmissionHandoff"
         where "projectId"=${expected.projectId}
      `;
      assert.equal(handoffs.length, 1, "m4_t3_retained_m8_handoff_cardinality");
      assert.deepEqual(
        {
          id: String(handoffs[0]?.id),
          projectId: String(handoffs[0]?.projectId),
          targetKind: String(handoffs[0]?.targetKind),
          targetId: String(handoffs[0]?.targetId),
          packageVersionId: String(handoffs[0]?.packageVersionId),
          authorizationId: String(handoffs[0]?.authorizationId),
          status: String(handoffs[0]?.status),
          revision: Number(handoffs[0]?.revision),
          requestedByUserId: String(handoffs[0]?.requestedByUserId),
          recipientUserId: String(handoffs[0]?.recipientUserId),
          operationId: String(handoffs[0]?.operationId),
        },
        {
          id: RETAINED_CONFIRMED_M8_SCOPE.handoffId,
          projectId: expected.projectId,
          targetKind: TARGET_KIND,
          targetId: expected.schoolId,
          packageVersionId: RETAINED_CONFIRMED_M8_SCOPE.packageId,
          authorizationId: RETAINED_CONFIRMED_M8_SCOPE.authorizationId,
          status: "accepted",
          revision: 2,
          requestedByUserId: String(owner.id),
          recipientUserId: String(worker.id),
          operationId: operationKey(expected.runId, "m8-handoff-request"),
        },
        "m4_t3_retained_m8_handoff_identity_mismatch"
      );
      const handoffEvents = await client`
        select "handoffId", "handoffRevision", status, "actorUserId", "reasonCode"
          from "SubmissionHandoffEvent"
         where "projectId"=${expected.projectId}
         order by "handoffRevision"
      `;
      assert.deepEqual(
        handoffEvents.map((row) => [
          String(row.handoffId),
          Number(row.handoffRevision),
          String(row.status),
          String(row.actorUserId),
          row.reasonCode === null ? null : String(row.reasonCode),
        ]),
        [
          [
            RETAINED_CONFIRMED_M8_SCOPE.handoffId,
            1,
            "requested",
            String(owner.id),
            null,
          ],
          [
            RETAINED_CONFIRMED_M8_SCOPE.handoffId,
            2,
            "accepted",
            String(worker.id),
            null,
          ],
        ],
        "m4_t3_retained_m8_handoff_event_history_mismatch"
      );
      submissionAuthorizationId = RETAINED_CONFIRMED_M8_SCOPE.authorizationId;
      acceptedHandoffId = RETAINED_CONFIRMED_M8_SCOPE.handoffId;
    }
  } else {
    for (const [name, count] of Object.entries(downstream[0] ?? {})) {
      assert.equal(
        Number(count),
        0,
        `m4_t3_post_disclosure_unexpected_${name}`
      );
    }
    const packageOperation = await client`
      select id from "SubmissionPackage"
       where "projectId"=${expected.projectId} and "operationId"=${operationKey(expected.runId, "m8-package")}
    `;
    assert.equal(
      packageOperation.length,
      0,
      "m4_t3_post_disclosure_m8_build_operation_unconsumed"
    );
  }

  return {
    runId: expected.runId,
    ownerUserId: String(owner.id),
    adminUserId: String(admin.id),
    staffUserId: String(worker.id),
    projectId: expected.projectId,
    projectRevision: Number(project.revision),
    schoolId: expected.schoolId,
    schoolRevision: Number(school.revision),
    schoolPackage: {
      packageId: String(schoolPackage.id),
      version: Number(schoolPackage.version),
      targetVersion: Number(schoolPackage.targetVersion),
      contentSha256: String(schoolPackage.contentSha256),
    },
    engagementId: expected.engagementId,
    engagementRevision: Number(engagement.revision),
    agreementVersionId: expected.agreementVersionId,
    termsSha256: expectedTerms.termsSha256,
    signatureEvidenceId: String(verified.id),
    paymentConditionId: String(payment.id),
    organizationId,
    institutionId,
    representationId,
    formVersionId,
    routeId: String(route.id),
    routeRevision: Number(route.revision),
    schoolAssignmentId: String(schoolAssignment.id),
    schoolAssignmentRevision: Number(schoolAssignment.revision),
    disclosureGrantId: String(disclosure.id),
    submissionPackage,
    ...(submissionAuthorizationId ? { submissionAuthorizationId } : {}),
    ...(acceptedHandoffId ? { acceptedHandoffId } : {}),
  };
}

async function main() {
  const requestedStage =
    process.env.PHASE15_M4_T3_LAB_ACCEPTANCE_STAGE ?? "acceptance";
  assert.ok(
    [
      "acceptance",
      "inspection",
      "signature_resume",
      "post_verified_inspection",
      "post_verified_resume",
      "post_disclosure_inspection",
      "post_disclosure_resume",
      "m8_version_diagnostic",
      "post_confirmed_m8_resume",
      "post_accepted_handoff_resume",
    ].includes(requestedStage),
    "invalid_m4_t3_lab_acceptance_stage"
  );
  const stageMode = requestedStage as
    | "acceptance"
    | "inspection"
    | "signature_resume"
    | "post_verified_inspection"
    | "post_verified_resume"
    | "post_disclosure_inspection"
    | "post_disclosure_resume"
    | "m8_version_diagnostic"
    | "post_confirmed_m8_resume"
    | "post_accepted_handoff_resume";
  const { expectedSystemIdentifier } = assertM4T3LabEnvironment(
    process.env,
    stageMode
  );
  const resumeRequest =
    stageMode === "acceptance" ? assertM4T3LabResumeRequest(process.env) : null;
  const signatureResumeInput =
    stageMode === "inspection" || stageMode === "signature_resume"
      ? assertM4T3LabSignatureResumeRequest(process.env, stageMode)
      : null;
  const postVerifiedResumeInput =
    stageMode === "post_verified_inspection" ||
    stageMode === "post_verified_resume"
      ? assertM4T3LabPostVerifiedResumeRequest(process.env, stageMode)
      : null;
  const postDisclosureResumeInput =
    stageMode === "post_disclosure_inspection" ||
    stageMode === "post_disclosure_resume"
      ? assertM4T3LabPostDisclosureResumeRequest(process.env, stageMode)
      : null;
  const postM8ResumeInput =
    stageMode === "m8_version_diagnostic" ||
    stageMode === "post_confirmed_m8_resume"
      ? assertM4T3LabPostM8Request(process.env, stageMode)
      : null;
  const postAcceptedHandoffResumeInput =
    stageMode === "post_accepted_handoff_resume"
      ? assertM4T3LabPostAcceptedHandoffResumeRequest(process.env)
      : null;
  const actualHead = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  assert.equal(actualHead, BASE_COMMIT, "committed base changed");
  let client = sqlClientFromRuntime();
  assertM4T3LabClientCoordinates(client, PHASE15_M4_T3_LAB.runner);
  let stage = "connection_identity_and_migration_audit";
  const m8DiagnosticMode = stageMode === "m8_version_diagnostic";
  const m8Diagnostic: Record<string, unknown> = {
    package_observation: { status: "not_run" },
    target_identity_check: { status: "not_run" },
    managed_snapshot: { status: "not_run" },
    readiness_evaluation: { status: "not_run" },
    school_binding_evaluation: { status: "not_run" },
    prewrite_validation: { status: "not_run" },
    transactional_binding_validation: "NOT_RUN_NO_WRITE",
  };
  let m8DiagnosticError: ReturnType<typeof safeM8DiagnosticError> | null = null;
  let repositoryFailureDiagnostic: ReturnType<
    typeof sanitizedRepositoryFailure
  > | null = null;
  let submissionPackageErrorCode: string | null = null;
  try {
    let retainedSignatureScope: RetainedRejectedSignatureScope | null = null;
    let retainedPostVerifiedScope: RetainedPostVerifiedSignatureScope | null =
      null;
    let retainedPostDisclosureScope: RetainedPostDisclosureScope | null = null;
    let retainedConfirmedM8Scope: RetainedPostDisclosureScope | null = null;
    let signatureResumeRequest: M4T3SignatureResumeRequest | null = null;
    if (stageMode === "inspection") {
      assert.ok(signatureResumeInput);
      const inspected = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedRejectedSignatureScope(
          scopedTransaction,
          signatureResumeInput
        );
        return { audit, scope };
      });
      stage = "read_only_retained_signature_scope_inspection";
      process.stdout.write(
        `${JSON.stringify({
          result: "PASS",
          stage,
          database: PHASE15_M4_T3_LAB.database,
          role: PHASE15_M4_T3_LAB.runner,
          port: Number(PHASE15_M4_T3_LAB.port),
          systemIdentifier: expectedSystemIdentifier,
          migrationAudit: inspected.audit,
          runId: inspected.scope.runId,
          projectId: inspected.scope.projectId,
          projectRevision: inspected.scope.projectRevision,
          schoolId: inspected.scope.schoolId,
          schoolRevision: inspected.scope.schoolRevision,
          engagementId: inspected.scope.engagementId,
          agreementVersionId: inspected.scope.agreementVersionId,
          rejectedEvidenceId: inspected.scope.rejectedEvidence.evidenceId,
          rejectedPayloadHash:
            inspected.scope.rejectedEvidence.signaturePayloadSha256,
          rejectedDeclaredSignedAt:
            inspected.scope.rejectedEvidence.declaredSignedAt,
          rejectedVerificationStatus: "rejected",
          rejectedPayloadMatchesStoredBinding:
            inspected.scope.rejectedEvidence.payloadMatchesStoredBinding,
          rejectedSubmitOperationRequestHash:
            inspected.scope.rejectedEvidence.submittedOperationRequestHash,
          rejectedSubmitOperationRequestMatchesFields:
            inspected.scope.rejectedEvidence
              .submittedOperationRequestMatchesFields,
          attemptId: signatureResumeInput.attemptId,
          retryOperationIds: [
            signatureRetryOperationKey(
              inspected.scope.runId,
              signatureResumeInput.attemptId,
              "submit"
            ),
            signatureRetryOperationKey(
              inspected.scope.runId,
              signatureResumeInput.attemptId,
              "verify"
            ),
          ],
          retryEvidenceRef: inspected.scope.retryEvidenceRef,
          retryEvidenceSha256: inspected.scope.retryEvidenceSha256,
          writesPerformed: false,
        })}\n`
      );
      return;
    }

    if (stageMode === "post_verified_inspection") {
      assert.ok(postVerifiedResumeInput);
      const inspected = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostVerifiedSignatureScope(
          scopedTransaction,
          postVerifiedResumeInput
        );
        return { audit, scope };
      });
      stage = "read_only_post_verified_signature_scope_inspection";
      process.stdout.write(
        `${JSON.stringify({
          result: "PASS",
          stage,
          database: PHASE15_M4_T3_LAB.database,
          role: PHASE15_M4_T3_LAB.runner,
          port: Number(PHASE15_M4_T3_LAB.port),
          systemIdentifier: expectedSystemIdentifier,
          migrationAudit: inspected.audit,
          runId: inspected.scope.runId,
          projectId: inspected.scope.projectId,
          projectRevision: inspected.scope.projectRevision,
          schoolId: inspected.scope.schoolId,
          schoolRevision: inspected.scope.schoolRevision,
          engagementId: inspected.scope.engagementId,
          engagementRevision: inspected.scope.engagementRevision,
          agreementVersionId: inspected.scope.agreementVersionId,
          rejectedEvidenceId: inspected.scope.rejectedEvidence.evidenceId,
          rejectedEvidenceStatus: "rejected",
          rejectedPayloadHash:
            inspected.scope.rejectedEvidence.signaturePayloadSha256,
          rejectedDeclaredSignedAt:
            inspected.scope.rejectedEvidence.declaredSignedAt,
          rejectedPayloadMatchesStoredBinding:
            inspected.scope.rejectedEvidence.payloadMatchesStoredBinding,
          rejectedSubmitOperationRequestHash:
            inspected.scope.rejectedEvidence.submittedOperationRequestHash,
          rejectedSubmitOperationRequestMatchesFields:
            inspected.scope.rejectedEvidence
              .submittedOperationRequestMatchesFields,
          attemptId: inspected.scope.attemptId,
          verifiedRetryEvidence: inspected.scope.verifiedRetryEvidence,
          activationEntry: {
            operationId: operationKey(
              inspected.scope.runId,
              "engagement-activate"
            ),
            expectedProjectRevision: inspected.scope.projectRevision,
          },
          writesPerformed: false,
        })}\n`
      );
      return;
    }

    if (stageMode === "post_disclosure_inspection") {
      assert.ok(postDisclosureResumeInput);
      const inspected = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostDisclosureScope(
          scopedTransaction,
          postDisclosureResumeInput
        );
        return { audit, scope };
      });
      stage = "read_only_post_disclosure_scope_inspection";
      const school = createSchoolApplicationService({
        catalogResolver: {
          resolve: (
            input: Parameters<SchoolApplicationCatalogResolver["resolve"]>[0]
          ) =>
            Promise.resolve({
              status: "resolved" as const,
              recordClass: "SYNTHETIC" as const,
              institutionId:
                input.institutionId ?? `m4t3-inst-${inspected.scope.runId}`,
              institutionName: "M4 T3 Synthetic Direct School",
              courseId: input.courseId ?? `course-${inspected.scope.runId}`,
              courseTitle: "Synthetic Diploma for T3 Acceptance",
              deliveryId: input.deliveryId,
              intakeId: input.intakeId,
              intakeLabel: input.intakeId ? "Synthetic intake" : null,
              snapshotToken: `synthetic-catalog-${inspected.scope.runId}`,
            }),
        },
        referenceResolver: createPostgresSchoolApplicationReferenceResolver(),
        store: createPostgresSchoolApplicationStore(),
      });
      const m5Packages = await school.listPackages({
        actorUserId: inspected.scope.ownerUserId,
        projectId: inspected.scope.projectId,
        applicationId: inspected.scope.schoolId,
      });
      assert.equal(m5Packages.packages.length, 1);
      assert.equal(
        m5Packages.currentPackage?.packageId,
        inspected.scope.schoolPackage.packageId
      );
      assert.equal(
        m5Packages.currentPackage?.version,
        inspected.scope.schoolPackage.version
      );
      assert.equal(m5Packages.currentPackage?.usable, true);
      assert.equal(m5Packages.currentPackage?.integrityVerified, true);
      assert.ok(m5Packages.currentSnapshot);
      assert.deepEqual(m5Packages.snapshotUnavailableReasonCodes, []);
      const m5Snapshot = await school.readPackageSnapshot({
        actorUserId: inspected.scope.ownerUserId,
        projectId: inspected.scope.projectId,
        applicationId: inspected.scope.schoolId,
        packageId: inspected.scope.schoolPackage.packageId,
        version: inspected.scope.schoolPackage.version,
        contentSha256: inspected.scope.schoolPackage.contentSha256,
      });
      assert.equal(m5Snapshot.reasonCode, "ok");
      assert.ok(m5Snapshot.snapshot);
      process.stdout.write(
        `${JSON.stringify({
          result: "PASS",
          stage,
          database: PHASE15_M4_T3_LAB.database,
          role: PHASE15_M4_T3_LAB.runner,
          port: Number(PHASE15_M4_T3_LAB.port),
          systemIdentifier: expectedSystemIdentifier,
          migrationAudit: inspected.audit,
          runId: inspected.scope.runId,
          projectId: inspected.scope.projectId,
          projectRevision: inspected.scope.projectRevision,
          schoolApplicationId: inspected.scope.schoolId,
          schoolRevision: inspected.scope.schoolRevision,
          m5PackageId: inspected.scope.schoolPackage.packageId,
          m5PackageVersion: inspected.scope.schoolPackage.version,
          m5SnapshotReadable: true,
          engagementId: inspected.scope.engagementId,
          engagementRevision: inspected.scope.engagementRevision,
          engagementStatus: "active",
          routeId: inspected.scope.routeId,
          schoolAssignmentId: inspected.scope.schoolAssignmentId,
          disclosureGrantId: inspected.scope.disclosureGrantId,
          m8PackageBuildOperationId: operationKey(
            inspected.scope.runId,
            "m8-package"
          ),
          writesPerformed: false,
        })}\n`
      );
      return;
    }

    const migrationAudit = m8DiagnosticMode
      ? await client.begin(async (transaction) => {
          await transaction`set transaction read only`;
          return auditDatabase(
            transaction as unknown as RawClient,
            expectedSystemIdentifier
          );
        })
      : await auditDatabase(client, expectedSystemIdentifier);
    if (stageMode === "signature_resume") {
      assert.ok(signatureResumeInput);
      retainedSignatureScope = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        return assertRetainedRejectedSignatureScope(
          transaction as unknown as RawClient,
          signatureResumeInput
        );
      });
      signatureResumeRequest = {
        ...signatureResumeInput,
        runId: retainedSignatureScope.runId,
      };
    }
    if (stageMode === "post_verified_resume") {
      assert.ok(postVerifiedResumeInput);
      retainedPostVerifiedScope = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        return assertRetainedPostVerifiedSignatureScope(
          transaction as unknown as RawClient,
          postVerifiedResumeInput
        );
      });
    }
    if (stageMode === "post_disclosure_resume") {
      assert.ok(postDisclosureResumeInput);
      retainedPostDisclosureScope = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        return assertRetainedPostDisclosureScope(
          transaction as unknown as RawClient,
          postDisclosureResumeInput
        );
      });
    }
    if (
      stageMode === "m8_version_diagnostic" ||
      stageMode === "post_confirmed_m8_resume" ||
      stageMode === "post_accepted_handoff_resume"
    ) {
      const retainedRequest =
        postAcceptedHandoffResumeInput ?? postM8ResumeInput;
      assert.ok(retainedRequest);
      const retained = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostDisclosureScope(
          scopedTransaction,
          retainedRequest,
          postAcceptedHandoffResumeInput ? "accepted_handoff" : true
        );
        return { audit, scope };
      });
      assert.deepEqual(retained.audit, migrationAudit);
      retainedConfirmedM8Scope = retained.scope;
      retainedPostDisclosureScope = retained.scope;
    }
    // The existing service read adapters use SELECT ... FOR UPDATE for
    // authorization consistency, which PostgreSQL rejects in a read-only
    // transaction. The diagnostic path invokes no business mutation methods and
    // replaces M8 authorization persistence with a hard write-boundary sentinel.
    const run =
      retainedPostDisclosureScope?.runId ??
      retainedPostVerifiedScope?.runId ??
      signatureResumeRequest?.runId ??
      resumeRequest?.runId ??
      randomUUID();
    const externalInstitutionId = `m4t3-inst-${run}`;
    let ownerUserId = "";
    let adminUserId = "";
    let staffUserId = "";
    let projectId = "";
    let schoolId = "";
    let schoolRevision = 0;
    const staff = createProjectStaffAssignmentRepository();
    const catalogResolver: SchoolApplicationCatalogResolver = {
      resolve(input) {
        return Promise.resolve({
          status: "resolved",
          recordClass: "SYNTHETIC",
          institutionId: input.institutionId ?? externalInstitutionId,
          institutionName: "M4 T3 Synthetic Direct School",
          courseId: input.courseId ?? `course-${run}`,
          courseTitle: "Synthetic Diploma for T3 Acceptance",
          deliveryId: input.deliveryId,
          intakeId: input.intakeId,
          intakeLabel: input.intakeId ? "Synthetic intake" : null,
          snapshotToken: `synthetic-catalog-${run}`,
        });
      },
    };
    const createSchoolService = () =>
      createSchoolApplicationService({
        catalogResolver,
        referenceResolver: createPostgresSchoolApplicationReferenceResolver(),
        store: createPostgresSchoolApplicationStore(),
      });
    let school = createSchoolService();
    const engagements = createServiceEngagementRepository({
      exactTargetsEnabled: () => true,
    });
    const projectRevision = async () => {
      const rows =
        await client`select revision from "StudyJourneyProject" where id=${projectId}`;
      assert.equal(rows.length, 1);
      return Number(rows[0]?.revision);
    };

    if (retainedPostDisclosureScope) {
      stage = "retained_post_disclosure_scope_resume_guard";
      ownerUserId = retainedPostDisclosureScope.ownerUserId;
      adminUserId = retainedPostDisclosureScope.adminUserId;
      staffUserId = retainedPostDisclosureScope.staffUserId;
      projectId = retainedPostDisclosureScope.projectId;
      schoolId = retainedPostDisclosureScope.schoolId;
      schoolRevision = retainedPostDisclosureScope.schoolRevision;
    } else if (retainedPostVerifiedScope) {
      stage = "retained_post_verified_scope_resume_guard";
      ownerUserId = retainedPostVerifiedScope.ownerUserId;
      adminUserId = retainedPostVerifiedScope.adminUserId;
      staffUserId = retainedPostVerifiedScope.staffUserId;
      projectId = retainedPostVerifiedScope.projectId;
      schoolId = retainedPostVerifiedScope.schoolId;
      schoolRevision = retainedPostVerifiedScope.schoolRevision;
    } else if (retainedSignatureScope) {
      stage = "retained_rejected_signature_scope_resume_guard";
      ownerUserId = retainedSignatureScope.ownerUserId;
      adminUserId = retainedSignatureScope.adminUserId;
      staffUserId = retainedSignatureScope.staffUserId;
      projectId = retainedSignatureScope.projectId;
      schoolId = retainedSignatureScope.schoolId;
      schoolRevision = retainedSignatureScope.schoolRevision;
    } else if (resumeRequest) {
      stage = "retained_synthetic_scope_resume_guard";
      const retained = await assertRetainedT3Scope(client, resumeRequest);
      ownerUserId = retained.ownerUserId;
      adminUserId = retained.adminUserId;
      staffUserId = retained.staffUserId;
      projectId = retained.projectId;
      schoolId = retained.schoolId;
      schoolRevision = retained.schoolRevision;
    } else {
      stage = "fresh_synthetic_scope_guard";
      const prior =
        await client`select count(*)::int as count from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}`;
      assert.equal(
        prior[0]?.count,
        0,
        "T3 synthetic marker already exists; refusing duplicate fixture creation"
      );

      ownerUserId = randomUUID();
      adminUserId = randomUUID();
      staffUserId = randomUUID();
      stage = "synthetic_identity_prerequisite_seed";
      await client`
        insert into "User" ("id", "email", "role", "emailVerifiedAt") values
        (${ownerUserId}, ${`m4t3-owner-${run}@example.test`}, 'user', now()),
        (${adminUserId}, ${`m4t3-admin-${run}@example.test`}, 'admin', now()),
        (${staffUserId}, ${`m4t3-staff-${run}@example.test`}, 'lawyer', now())
      `;

      stage = "project_and_m4_002_staff_assignment";
      const projectCreated =
        await createProjectFoundationRepository().createProject({
          actorUserId: ownerUserId,
          operationId: operationKey(run, "project"),
          displayName: `${MARKER}${run}`,
        });
      projectId = projectCreated.project.id;
      await staff.propose({
        actorUserId: adminUserId,
        operationId: operationKey(run, "staff-propose"),
        projectId,
        staffUserId,
      });
      const ownerAssignments = await staff.listOwnerAssignments({
        actorUserId: ownerUserId,
        projectId,
      });
      const proposed = ownerAssignments.find(
        (row) => row.staffUserId === staffUserId
      );
      assert.ok(proposed);
      await staff.transition({
        action: "owner_approve",
        actorUserId: ownerUserId,
        assignmentId: proposed.assignmentId,
        expectedProjectRevision: proposed.expectedProjectRevision,
        noticeVersion: proposed.noticeVersion,
        operationId: operationKey(run, "staff-owner-approve"),
        projectId,
        proposalSha256: proposed.proposalSha256,
      });
      const approvedRows = await staff.listOwnerAssignments({
        actorUserId: ownerUserId,
        projectId,
      });
      const approved = approvedRows.find(
        (row) => row.assignmentId === proposed.assignmentId
      );
      assert.ok(approved);
      await staff.transition({
        action: "lawyer_accept",
        actorUserId: staffUserId,
        assignmentId: approved.assignmentId,
        expectedProjectRevision: approved.expectedProjectRevision,
        operationId: operationKey(run, "staff-lawyer-accept"),
        projectId,
      });

      stage = "school_application_and_current_m5_package";
      const createdSchool = await school.create({
        actorUserId: ownerUserId,
        projectId,
        operationId: operationKey(run, "school-create"),
        institutionName: "M4 T3 Synthetic Direct School",
        institutionId: externalInstitutionId,
        courseTitle: "Synthetic Diploma for T3 Acceptance",
        courseId: `course-${run}`,
        intakeLabel: "Synthetic intake",
      });
      schoolId = createdSchool.application.applicationId;
      schoolRevision = createdSchool.application.revision;
      assert.equal(
        createdSchool.application.institution.catalogRecordClass,
        "SYNTHETIC"
      );
      const m5Package = await school.buildPackage({
        actorUserId: ownerUserId,
        projectId,
        applicationId: schoolId,
        expectedRevision: schoolRevision,
        operationId: operationKey(run, "school-package"),
      });
      assert.equal(m5Package.package.usable, true);

      const expectedProjectRevision = await projectRevision();
      const intent = await engagements.setProjectServiceIntent({
        actorUserId: ownerUserId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolId,
        intent: "managed_requested",
        expectedProjectRevision,
        expectedIntentRevision: 0,
        operationId: operationKey(run, "intent"),
        requestHash: hashServiceEngagementOperationRequest({
          action: "intent_set",
          projectId,
          targetId: schoolId,
          targetKind: TARGET_KIND,
          serviceIntent: "managed_requested",
          expectedIntentRevision: 0,
          expectedProjectRevision,
        }),
      });
      assert.equal(intent.intent, "managed_requested");
    }

    stage = "post_m8_readback_school_application";
    const schoolRead = await school.get({
      actorUserId: ownerUserId,
      projectId,
      applicationId: schoolId,
    });
    assert.equal(schoolRead.applicationId, schoolId);
    assert.equal(schoolRead.revision, schoolRevision);
    assert.equal(schoolRead.institution.name, "M4 T3 Synthetic Direct School");
    assert.equal(schoolRead.institution.catalogRecordClass, "SYNTHETIC");
    assert.equal(
      schoolRead.course.title,
      "Synthetic Diploma for T3 Acceptance"
    );
    stage = "post_m8_readback_school_packages";
    const schoolPackageRead = await school.listPackages({
      actorUserId: ownerUserId,
      projectId,
      applicationId: schoolId,
    });
    assert.equal(schoolPackageRead.packages.length, 1);
    assert.equal(schoolPackageRead.currentPackage?.usable, true);
    assert.equal(schoolPackageRead.currentPackage?.version, 1);
    if (retainedPostDisclosureScope) {
      assert.equal(
        schoolPackageRead.currentPackage?.packageId,
        retainedPostDisclosureScope.schoolPackage.packageId
      );
      assert.equal(schoolPackageRead.currentPackage?.integrityVerified, true);
      assert.ok(schoolPackageRead.currentSnapshot);
      assert.deepEqual(schoolPackageRead.snapshotUnavailableReasonCodes, []);
      stage = "post_m8_readback_exact_m5_snapshot";
      const exactM5Snapshot = await school.readPackageSnapshot({
        actorUserId: ownerUserId,
        projectId,
        applicationId: schoolId,
        packageId: retainedPostDisclosureScope.schoolPackage.packageId,
        version: retainedPostDisclosureScope.schoolPackage.version,
        contentSha256: retainedPostDisclosureScope.schoolPackage.contentSha256,
      });
      assert.equal(exactM5Snapshot.reasonCode, "ok");
      assert.ok(exactM5Snapshot.snapshot);
    }
    stage = "post_m8_readback_service_intent";
    const intentRead = await engagements.readProjectServiceIntent({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
    });
    assert.equal(intentRead.state, "recorded");
    assert.equal(intentRead.intent, "managed_requested");
    assert.equal(intentRead.revision, 1);
    const activeStaffRows = (
      await staff.listOwnerAssignments({ actorUserId: ownerUserId, projectId })
    ).filter((row) => row.assignmentStatus === "active");
    assert.equal(activeStaffRows.length, 1);
    const activeStaff = activeStaffRows[0];
    assert.ok(activeStaff);
    assert.equal(activeStaff.staffUserId, staffUserId);
    assert.equal(activeStaff.assignmentRole, "lawyer");

    const target = [
      {
        targetKind: TARGET_KIND,
        targetId: schoolId,
        scopeCode: "school_admissions" as const,
      },
    ];
    const termsValue = {
      schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
      projectId,
      title: "Synthetic T3 direct service agreement",
      serviceMode: "managed",
      scopeCodes: ["school_admissions"],
      targets: target,
      clauses: [
        {
          clauseId: "synthetic-scope",
          heading: "Synthetic target scope",
          body: "Synthetic integration fixture only; not an approved service agreement.",
        },
      ],
    };
    const exactTerms = parseExactTargetAgreementTerms(termsValue);
    assert.ok(exactTerms);
    const retainedServiceScope =
      retainedPostDisclosureScope ??
      retainedPostVerifiedScope ??
      retainedSignatureScope;
    let exactEngagementId = retainedServiceScope?.engagementId ?? "";
    let exactAgreementVersionId =
      retainedServiceScope?.agreementVersionId ?? "";
    const exactTermsHash =
      retainedServiceScope?.termsSha256 ?? exactTerms.termsSha256;
    assert.equal(exactTerms.termsSha256, exactTermsHash);
    let actorUserId = ownerUserId;
    const resource = {
      projectId,
      resourceCategory: "engagement_record",
      resourceId: "pending-engagement-resource",
      ownerUserId,
      version: 1,
      fingerprint: `synthetic-engagement-fingerprint-${run}`,
    };
    const resourceResolver = createSyntheticProjectResourceDisclosureResolver({
      resources: [resource],
    });
    const serviceRepository = createServiceEngagementRepository({
      exactTargetsEnabled: () => true,
      resourceRevalidator: createSyntheticProjectResourceRevalidator({
        resources: [resource],
      }),
    });
    const observedServiceRepository = {
      ...serviceRepository,
      async createEngagement(
        input: Parameters<typeof serviceRepository.createEngagement>[0]
      ) {
        try {
          return await serviceRepository.createEngagement(input);
        } catch (error) {
          repositoryFailureDiagnostic = sanitizedRepositoryFailure(error);
          throw error;
        }
      },
    };
    const operatorGrants = new Set<string>();
    const issuanceAuthority = {
      code: "synthetic_test_m4_t3_contract_authority",
      decide(request: {
        actorUserId: string;
        action: string;
        projectId: string;
        engagementId: string;
        agreementVersionId: string | null;
        termsSha256: string | null;
        targetSet?: readonly {
          targetKind: string;
          targetId: string;
          scopeCode: string;
        }[];
        operatorEligible: boolean;
        operatorAssignmentId: string | null;
        operatorAssignmentStatus: string | null;
      }) {
        const targetMatches =
          request.targetSet?.length === 1 &&
          request.targetSet[0]?.targetId === schoolId &&
          request.targetSet[0]?.targetKind === TARGET_KIND &&
          request.targetSet[0]?.scopeCode === "school_admissions";
        const eligible =
          request.actorUserId === staffUserId &&
          request.projectId === projectId &&
          request.engagementId === exactEngagementId &&
          request.operatorEligible &&
          request.operatorAssignmentId !== null &&
          request.operatorAssignmentStatus === "active";
        const phaseMatches =
          request.action === "author_draft"
            ? targetMatches && request.termsSha256 === exactTermsHash
            : request.agreementVersionId === exactAgreementVersionId &&
              request.termsSha256 === exactTermsHash;
        if (
          eligible &&
          phaseMatches &&
          ["author_draft", "issue", "verify_signature"].includes(request.action)
        ) {
          operatorGrants.add(
            `${request.action}:${request.agreementVersionId ?? "draft"}:${request.termsSha256 ?? ""}`
          );
          return {
            allowed: true as const,
            authorityCode: "synthetic_test_m4_t3_contract_authority",
          };
        }
        return {
          allowed: false as const,
          reasonCode: "issuance_authority_denied" as const,
        };
      },
    };
    let expectedSignatureVerification: ServiceSignatureVerificationInput | null =
      null;
    const signatureVerifier: ServiceSignatureEvidenceVerifier = {
      code: "synthetic_test_m4_t3_signature_verifier",
      verify(input) {
        if (!expectedSignatureVerification) {
          return {
            status: "unavailable",
            reasonCode: "verification_unavailable",
          };
        }
        return createM4T3SyntheticSignatureVerifier(
          expectedSignatureVerification
        ).verify(input);
      },
    };
    const handlers = createServiceEngagementHandlers({
      authenticate: async () => ({
        userId: actorUserId,
        type: "regular" as const,
      }),
      enabled: () => true,
      schemaAvailable: async () => true,
      exactTargetsEnabled: () => true,
      exactTargetsSchemaAvailable: async () => true,
      repository: observedServiceRepository,
      rateLimit: async () => true,
      issuanceAuthority: issuanceAuthority as never,
      signatureVerifier,
      resourceResolver,
    });
    if (!retainedServiceScope) {
      const createdEngagement = await expectResponse<{
        engagement: { engagementId: string };
        projectRevision: number;
      }>(
        await handlers.createEngagement(
          responseRequest({
            serviceMode: "managed",
            scopeCodes: ["school_admissions"],
            targets: target,
            expectedProjectRevision: await projectRevision(),
            operationId: operationKey(run, "engagement-create"),
          }),
          projectId
        ),
        201,
        "engagement_create"
      );
      exactEngagementId = createdEngagement.engagement.engagementId;
      assert.ok(uuid.test(exactEngagementId));
      actorUserId = staffUserId;
      const drafted = await expectResponse<{
        agreementVersion: { agreementVersionId: string; termsSha256: string };
        projectRevision: number;
      }>(
        await handlers.createAgreement(
          responseRequest({
            terms: termsValue,
            expectedProjectRevision: await projectRevision(),
            operationId: operationKey(run, "agreement-draft"),
          }),
          projectId,
          exactEngagementId
        ),
        201,
        "agreement_draft"
      );
      exactAgreementVersionId = drafted.agreementVersion.agreementVersionId;
      assert.equal(
        drafted.agreementVersion.termsSha256,
        exactTerms.termsSha256
      );
      await expectResponse(
        await handlers.issueAgreement(
          responseRequest({
            expectedProjectRevision: await projectRevision(),
            operationId: operationKey(run, "agreement-issue"),
          }),
          projectId,
          exactEngagementId,
          exactAgreementVersionId
        ),
        200,
        "agreement_issue"
      );
      actorUserId = ownerUserId;
      await expectResponse(
        await handlers.acceptAgreement(
          responseRequest({
            accepted: true,
            termsSha256: exactTerms.termsSha256,
            customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
            expectedProjectRevision: await projectRevision(),
            operationId: operationKey(run, "agreement-accept"),
          }),
          projectId,
          exactEngagementId,
          exactAgreementVersionId
        ),
        201,
        "agreement_accept"
      );
    }
    assert.ok(uuid.test(exactEngagementId));
    assert.ok(uuid.test(exactAgreementVersionId));
    let evidenceId =
      retainedPostDisclosureScope?.signatureEvidenceId ??
      retainedPostVerifiedScope?.verifiedRetryEvidence.evidenceId ??
      "";
    if (retainedPostDisclosureScope) {
      assert.equal(
        m4T3ResumeEntryStage("post_disclosure_resume"),
        "m8_package_build"
      );
      assert.equal(
        evidenceId,
        RETAINED_POST_DISCLOSURE_RESUME_SCOPE.retryEvidenceId
      );
    } else if (retainedPostVerifiedScope) {
      assert.equal(
        m4T3ResumeEntryStage("post_verified_resume"),
        "engagement_activate"
      );
      const postVerifiedRequest = postVerifiedResumeInput;
      assert.ok(postVerifiedRequest);
      stage = "post_verified_scope_immediate_recheck_before_activation";
      const immediateRecheck = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        return assertRetainedPostVerifiedSignatureScope(
          transaction as unknown as RawClient,
          postVerifiedRequest
        );
      });
      assert.deepEqual(
        immediateRecheck,
        retainedPostVerifiedScope,
        "m4_t3_post_verified_scope_changed_before_activation"
      );
      assert.equal(
        await projectRevision(),
        retainedPostVerifiedScope.projectRevision,
        "m4_t3_post_verified_project_revision_changed_before_activation"
      );
    } else {
      stage = retainedSignatureScope
        ? "retained_signature_retry_submit"
        : "signature_submit";
      const signatureOperationIds = retainedSignatureScope
        ? (() => {
            assert.ok(signatureResumeRequest);
            return {
              submit: signatureRetryOperationKey(
                run,
                signatureResumeRequest.attemptId,
                "submit"
              ),
              verify: signatureRetryOperationKey(
                run,
                signatureResumeRequest.attemptId,
                "verify"
              ),
            };
          })()
        : {
            submit: operationKey(run, "signature-submit"),
            verify: operationKey(run, "signature-verify"),
          };
      let expectedSubmitProjectRevision: number;
      if (retainedSignatureScope) {
        const resumeRequestForAttempt = signatureResumeRequest;
        assert.ok(resumeRequestForAttempt);
        stage = "retained_signature_scope_immediate_recheck";
        const immediateRecheck = await client.begin(async (transaction) => {
          await transaction`set transaction read only`;
          return assertRetainedRejectedSignatureScope(
            transaction as unknown as RawClient,
            resumeRequestForAttempt
          );
        });
        assert.deepEqual(
          immediateRecheck,
          retainedSignatureScope,
          "m4_t3_signature_resume_scope_changed_before_submit"
        );
        expectedSubmitProjectRevision = retainedSignatureScope.projectRevision;
      } else {
        expectedSubmitProjectRevision = await projectRevision();
      }
      const signatureEvidenceRef = retainedSignatureScope
        ? retainedSignatureScope.retryEvidenceRef
        : `synthetic:m4t3:${run}`;
      const signatureEvidenceSha256 = retainedSignatureScope
        ? retainedSignatureScope.retryEvidenceSha256
        : sha(`synthetic-signature-bytes:${run}`);
      const declaredSignedAt = new Date().toISOString();
      const signaturePayloadSha256 = hashServiceSignaturePayload(
        buildServiceSignaturePayload({
          engagementId: exactEngagementId,
          agreementVersionId: exactAgreementVersionId,
          termsSha256: exactTermsHash,
          signerUserId: ownerUserId,
          evidenceRef: signatureEvidenceRef,
          evidenceSha256: signatureEvidenceSha256,
          signedAt: declaredSignedAt,
        })
      );
      const submitted = await expectResponse<{
        signatureEvidence: {
          evidenceId: string;
          verificationStatus: string;
        };
        projectRevision: number;
      }>(
        await handlers.submitSignature(
          responseRequest({
            agreementVersionId: exactAgreementVersionId,
            termsSha256: exactTermsHash,
            evidenceRef: signatureEvidenceRef,
            evidenceSha256: signatureEvidenceSha256,
            declaredSignedAt,
            expectedProjectRevision: expectedSubmitProjectRevision,
            operationId: signatureOperationIds.submit,
          }),
          projectId,
          exactEngagementId
        ),
        201,
        "signature_submit"
      );
      assert.equal(
        submitted.projectRevision,
        expectedSubmitProjectRevision + 1,
        "m4_t3_signature_submit_project_revision"
      );
      evidenceId = submitted.signatureEvidence.evidenceId;
      assert.equal(submitted.signatureEvidence.verificationStatus, "pending");
      expectedSignatureVerification = {
        evidenceId,
        engagementId: exactEngagementId,
        projectId,
        agreementVersionId: exactAgreementVersionId,
        termsSha256: exactTermsHash,
        signaturePayloadSha256,
        evidenceRef: signatureEvidenceRef,
        evidenceSha256: signatureEvidenceSha256,
        signerUserId: ownerUserId,
        declaredSignedAt,
        requestingActorUserId: staffUserId,
      };
      actorUserId = staffUserId;
      stage = retainedSignatureScope
        ? "retained_signature_retry_verify"
        : "signature_verify";
      const expectedVerifyProjectRevision = retainedSignatureScope
        ? retainedSignatureScope.projectRevision + 1
        : await projectRevision();
      const verification = await expectResponse<{
        signatureEvidence: { verificationStatus: string };
        projectRevision: number;
      }>(
        await handlers.verifySignature(
          responseRequest({
            expectedProjectRevision: expectedVerifyProjectRevision,
            operationId: signatureOperationIds.verify,
          }),
          projectId,
          exactEngagementId,
          evidenceId
        ),
        200,
        "signature_verify"
      );
      assert.equal(
        verification.projectRevision,
        expectedVerifyProjectRevision + 1,
        "m4_t3_signature_verify_project_revision"
      );
      assert.equal(
        verification.signatureEvidence.verificationStatus,
        "verified",
        "m4_t3_signature_verification_must_be_verified_before_activation"
      );
      stage = "verified_signature_persistence_readback";
      const persistedSignatures = await client`
      select id, "engagementId", "projectId", "agreementVersionId", "termsSha256",
             "signerUserId", "signerRole", "evidenceRef", "evidenceSha256",
             "signaturePayloadSha256", "declaredSignedAt", "verificationStatus",
             "verificationMethod", "verificationProviderCode", "verificationProvenance",
             "submittedByUserId", "submittedProjectRevision", "submittedOperationRecordId",
             "verifiedAt", "verificationProjectRevision", "verificationOperationRecordId",
             "rejectionReasonCode"
        from "ServiceSignatureEvidence"
       where "projectId"=${projectId} and "agreementVersionId"=${exactAgreementVersionId}
       order by "submittedProjectRevision", id
    `;
      assert.equal(
        persistedSignatures.length,
        retainedSignatureScope ? 2 : 1,
        "m4_t3_signature_evidence_history_cardinality"
      );
      const verifiedRow = persistedSignatures.find(
        (row) => String(row.id) === evidenceId
      );
      assert.ok(verifiedRow, "m4_t3_verified_signature_row_missing");
      assert.equal(String(verifiedRow.engagementId), exactEngagementId);
      assert.equal(String(verifiedRow.projectId), projectId);
      assert.equal(
        String(verifiedRow.agreementVersionId),
        exactAgreementVersionId
      );
      assert.equal(String(verifiedRow.termsSha256), exactTermsHash);
      assert.equal(String(verifiedRow.signerUserId), ownerUserId);
      assert.equal(String(verifiedRow.signerRole), "customer_owner");
      assert.equal(String(verifiedRow.evidenceRef), signatureEvidenceRef);
      assert.equal(String(verifiedRow.evidenceSha256), signatureEvidenceSha256);
      assert.equal(
        String(verifiedRow.signaturePayloadSha256),
        signaturePayloadSha256
      );
      assert.equal(
        normalizeDatabaseTimestamp(verifiedRow.declaredSignedAt),
        declaredSignedAt
      );
      assert.equal(String(verifiedRow.verificationStatus), "verified");
      assert.equal(
        String(verifiedRow.verificationMethod),
        "manual_evidence_review"
      );
      assert.equal(
        String(verifiedRow.verificationProviderCode),
        "m4_t3_isolated_lab"
      );
      assert.equal(
        String(verifiedRow.verificationProvenance),
        "synthetic_test_only_not_legally_attested"
      );
      assert.equal(String(verifiedRow.submittedByUserId), ownerUserId);
      assert.ok(verifiedRow.submittedOperationRecordId);
      assert.ok(verifiedRow.verificationOperationRecordId);
      assert.ok(verifiedRow.verifiedAt);
      assert.equal(verifiedRow.rejectionReasonCode, null);
      if (retainedSignatureScope) {
        const original = persistedSignatures.find(
          (row) =>
            String(row.id) ===
            retainedSignatureScope.rejectedEvidence.evidenceId
        );
        assert.ok(
          original,
          "m4_t3_original_rejected_signature_missing_after_retry"
        );
        assert.equal(String(original.verificationStatus), "rejected");
        assert.equal(
          String(original.rejectionReasonCode),
          retainedSignatureScope.rejectedEvidence.rejectionReasonCode
        );
        assert.equal(
          String(original.evidenceRef),
          retainedSignatureScope.rejectedEvidence.evidenceRef
        );
        assert.equal(
          String(original.evidenceSha256),
          retainedSignatureScope.rejectedEvidence.evidenceSha256
        );
        assert.equal(
          String(original.signaturePayloadSha256),
          retainedSignatureScope.rejectedEvidence.signaturePayloadSha256
        );
        assert.equal(
          normalizeDatabaseTimestamp(original.declaredSignedAt),
          retainedSignatureScope.rejectedEvidence.declaredSignedAt
        );
        assert.equal(
          String(original.verificationMethod),
          retainedSignatureScope.rejectedEvidence.verificationMethod
        );
        assert.equal(
          String(original.verificationProviderCode),
          retainedSignatureScope.rejectedEvidence.verificationProviderCode
        );
        assert.equal(
          String(original.verificationProvenance),
          retainedSignatureScope.rejectedEvidence.verificationProvenance
        );
        assert.equal(
          normalizeDatabaseTimestamp(original.verifiedAt),
          retainedSignatureScope.rejectedEvidence.verifiedAt
        );
        assert.equal(
          String(original.submittedByUserId),
          retainedSignatureScope.rejectedEvidence.submittedByUserId
        );
        assert.equal(
          Number(original.submittedProjectRevision),
          retainedSignatureScope.rejectedEvidence.submittedProjectRevision
        );
        assert.equal(
          Number(original.verificationProjectRevision),
          retainedSignatureScope.rejectedEvidence.verificationProjectRevision
        );
        assert.equal(
          String(original.submittedOperationRecordId),
          retainedSignatureScope.rejectedEvidence.submittedOperationRecordId
        );
        assert.equal(
          String(original.verificationOperationRecordId),
          retainedSignatureScope.rejectedEvidence.verificationOperationRecordId
        );
        const retainedSubmitOperation = await client`
        select "requestHash" from "ProjectOperation"
         where id=${retainedSignatureScope.rejectedEvidence.submittedOperationRecordId}
      `;
        assert.equal(retainedSubmitOperation.length, 1);
        assert.equal(
          String(retainedSubmitOperation[0]?.requestHash),
          retainedSignatureScope.rejectedEvidence.submittedOperationRequestHash
        );
      }
    }
    const routes = createSchoolCommercialRouteService(
      createPostgresSchoolCommercialRouteStore()
    );
    const targetAssignments = createSchoolCommercialAssignmentService(
      createPostgresSchoolCommercialAssignmentStore()
    );
    let organization: { entityId: string; revision: number };
    let institution: { entityId: string; revision: number };
    let representation: { entityId: string; revision: number };
    let form: { entityId: string; revision: number };
    let acceptedSchoolAssignment: {
      assignment: { assignmentId: string; revision: number; status: string };
    };
    let disclosure: { grant: { grantId: string } };
    if (retainedPostDisclosureScope) {
      assert.ok(retainedPostDisclosureScope);
      organization = {
        entityId: retainedPostDisclosureScope.organizationId,
        revision: 1,
      };
      institution = {
        entityId: retainedPostDisclosureScope.institutionId,
        revision: 1,
      };
      representation = {
        entityId: retainedPostDisclosureScope.representationId,
        revision: 1,
      };
      form = {
        entityId: retainedPostDisclosureScope.formVersionId,
        revision: 1,
      };
      acceptedSchoolAssignment = {
        assignment: {
          assignmentId: retainedPostDisclosureScope.schoolAssignmentId,
          revision: retainedPostDisclosureScope.schoolAssignmentRevision,
          status: "active",
        },
      };
      disclosure = {
        grant: { grantId: retainedPostDisclosureScope.disclosureGrantId },
      };
    } else {
      actorUserId = ownerUserId;
      stage = "engagement_activate";
      const expectedActivationProjectRevision = retainedPostVerifiedScope
        ? retainedPostVerifiedScope.projectRevision
        : retainedSignatureScope
          ? retainedSignatureScope.projectRevision + 2
          : await projectRevision();
      const activated = await expectResponse<{
        engagement: { status: string; revision: number };
        projectRevision: number;
      }>(
        await handlers.lifecycle(
          responseRequest({
            action: "activate",
            expectedProjectRevision: expectedActivationProjectRevision,
            operationId: operationKey(run, "engagement-activate"),
          }),
          projectId,
          exactEngagementId
        ),
        200,
        "engagement_activate"
      );
      assert.equal(activated.engagement.status, "active");

      stage = "authorized_payment_condition";
      const paymentAuthority = createSyntheticServicePaymentContractAuthority({
        grants: [
          {
            actorUserId: staffUserId,
            agreementVersionId: exactAgreementVersionId,
            agreementTermsSha256: exactTerms.termsSha256,
            requirement: "not_required",
          },
        ],
      });
      const payments = createServicePaymentRepository();
      const paymentInput = {
        actorUserId: staffUserId,
        projectId,
        engagementId: exactEngagementId,
        agreementVersionId: exactAgreementVersionId,
        requirement: "not_required" as const,
        amountMinor: null,
        currency: null,
        contractualBasisCode: "explicit_no_advance_fee" as const,
        contractualBasisRef: "synthetic:agreement:no-advance-fee",
      };
      const paymentTarget = await payments.loadContractTarget(paymentInput);
      const paymentDecision = paymentAuthority.decide(
        paymentTarget.authorityRequest
      );
      assert.equal(paymentDecision.allowed, true);
      const conditionRequest = {
        ...paymentInput,
        contractObservationSha256: paymentTarget.contractObservationSha256,
        contractAuthorityCode: paymentDecision.authorityCode,
        contractAuthorityRequestSha256:
          paymentTarget.authorityRequest.requestSha256,
        expectedProjectRevision: await projectRevision(),
        operationId: operationKey(run, "payment-condition"),
        requestHash: hashServicePaymentOperationRequest(
          servicePaymentConditionRequestIdentity({
            agreementTermsSha256:
              paymentTarget.authorityRequest.agreementTermsSha256,
            agreementVersionId: exactAgreementVersionId,
            amountMinor: null,
            contractualBasisCode: "explicit_no_advance_fee",
            contractualBasisRef: paymentInput.contractualBasisRef,
            contractAuthorityCode: paymentDecision.authorityCode,
            contractObservationSha256: paymentTarget.contractObservationSha256,
            currency: null,
            engagementId: exactEngagementId,
            expectedProjectRevision: await projectRevision(),
            projectId,
            requirement: "not_required",
          })
        ),
      };
      const payment = await payments.recordCondition(conditionRequest);
      assert.equal(payment.condition.requirement, "not_required");

      stage = "synthetic_registry_route_and_target_staff_assignment";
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
          decide: ({ actorUserId: actor, action }) =>
            actor === adminUserId
              ? {
                  status: "allowed" as const,
                  authorityCode: `synthetic_test:${action}`,
                  provenance: "synthetic_test" as const,
                }
              : { status: "denied" as const },
        },
        bytes: { resolve: async () => ({ status: "unavailable" as const }) },
      });
      organization = await registry.write(adminUserId, {
        action: "create_partner",
        operationKey: operationKey(run, "registry-org"),
        kind: "own_organization",
        displayName: "Synthetic Internal Direct Agent",
        legalName: "Synthetic Internal Direct Agent",
      });
      institution = await registry.write(adminUserId, {
        action: "record_institution",
        operationKey: operationKey(run, "registry-institution"),
        sourceInstitutionId: externalInstitutionId,
        displayName: "M4 T3 Synthetic Direct School",
        evidenceReference: `synthetic:institution:${run}`,
      });
      const now = new Date();
      const validFrom = new Date(now.getTime() - 60_000).toISOString();
      const validUntil = new Date(
        now.getTime() + 365 * 24 * 60 * 60 * 1000
      ).toISOString();
      representation = await registry.write(adminUserId, {
        action: "record_representation",
        operationKey: operationKey(run, "registry-representation"),
        institutionId: institution.entityId,
        organizationId: organization.entityId,
        channel: "managed_direct",
        evidenceReference: `synthetic:representation:${run}`,
        verification: "authority_verified",
        validFrom,
        validUntil,
      });
      form = await registry.write(adminUserId, {
        action: "record_form",
        operationKey: operationKey(run, "registry-form"),
        representationId: representation.entityId,
        version: 1,
        applicability: "not_required",
        accessClass: "public",
        sourceReference: `synthetic:form-not-required:${run}`,
        validFrom,
        validUntil,
      });
      const routeResult = await routes.set(ownerUserId, {
        projectId,
        schoolApplicationId: schoolId,
        expectedProjectRevision: await projectRevision(),
        expectedTargetRevision: schoolRevision,
        expectedRouteRevision: 0,
        operationKey: operationKey(run, "route"),
        mode: "managed_direct",
        institutionId: institution.entityId,
        representationId: representation.entityId,
        expectedRepresentationRevision: representation.revision,
        domesticIntakeOrganizationId: null,
        formVersionId: form.entityId,
      });
      assert.equal(routeResult.route.sourceValidity, "current");
      assert.equal(routeResult.route.formApplicability, "not_required");
      const proposedSchoolAssignment = await targetAssignments.write(
        ownerUserId,
        {
          action: "propose",
          projectId,
          schoolApplicationId: schoolId,
          expectedProjectRevision: await projectRevision(),
          expectedTargetRevision: schoolRevision,
          operationKey: operationKey(run, "school-staff-propose"),
          workerUserId: staffUserId,
          organizationId: organization.entityId,
          purpose: "school_handoff",
        }
      );
      acceptedSchoolAssignment = await targetAssignments.write(staffUserId, {
        action: "accept",
        projectId,
        schoolApplicationId: schoolId,
        expectedProjectRevision: await projectRevision(),
        operationKey: operationKey(run, "school-staff-accept"),
        assignmentId: proposedSchoolAssignment.assignment.assignmentId,
        expectedAssignmentRevision:
          proposedSchoolAssignment.assignment.revision,
      });
      assert.equal(acceptedSchoolAssignment.assignment.status, "active");

      stage = "service_delivery_disclosure";
      resource.resourceId = exactEngagementId;
      const disclosedSnapshot = await resourceResolver.resolve({
        projectId,
        resourceCategory: "engagement_record",
        resourceId: exactEngagementId,
      });
      assert.equal(disclosedSnapshot.found, true);
      const resourceObservation = hashServiceResourceObservation({
        adapterCode: "synthetic_test_resource_resolver",
        projectId,
        resourceCategory: "engagement_record",
        resourceFingerprint: disclosedSnapshot.found
          ? disclosedSnapshot.fingerprint
          : "",
        resourceId: exactEngagementId,
        resourceOwnerUserId: ownerUserId,
        resourceVersion: 1,
      });
      const disclosureRepo = createServiceEngagementRepository({
        exactTargetsEnabled: () => true,
        resourceRevalidator: createSyntheticProjectResourceRevalidator({
          resources: [resource],
        }),
      });
      disclosure = await disclosureRepo.createDisclosureGrant({
        actorUserId: ownerUserId,
        projectId,
        assignmentId: activeStaff.assignmentId,
        resourceCategory: "engagement_record",
        resourceId: exactEngagementId,
        resourceVersion: 1,
        purposeCode: "service_delivery",
        expiresAt: null,
        resource: disclosedSnapshot,
        observationAdapterCode: "synthetic_test_resource_resolver",
        resourceObservationSha256: resourceObservation,
        expectedProjectRevision: await projectRevision(),
        operationId: operationKey(run, "disclosure"),
        requestHash: sha(`disclosure:${run}`),
      });
    }

    stage = "current_m8_package_and_customer_confirmations";
    const submissionScope = {
      actorUserId: ownerUserId,
      projectId,
      targetId: schoolId,
      targetKind: TARGET_KIND,
    };
    let packageService = createSubmissionPackageService({
      store: createPostgresSubmissionPackageStore(),
      readTarget: createSchoolTargetReader({ school }),
    });
    if (retainedPostDisclosureScope && !retainedConfirmedM8Scope) {
      stage = "post_disclosure_scope_immediate_recheck_before_m8_package_build";
      const postDisclosureRequest = postDisclosureResumeInput;
      assert.ok(postDisclosureRequest);
      const immediateRecheck = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostDisclosureScope(
          scopedTransaction,
          postDisclosureRequest
        );
        return { audit, scope };
      });
      assert.deepEqual(immediateRecheck.audit, migrationAudit);
      assert.deepEqual(
        immediateRecheck.scope,
        retainedPostDisclosureScope,
        "m4_t3_post_disclosure_scope_changed_before_m8_package_build"
      );
      const pinnedSnapshot = await school.readPackageSnapshot({
        actorUserId: ownerUserId,
        projectId,
        applicationId: schoolId,
        packageId: retainedPostDisclosureScope.schoolPackage.packageId,
        version: retainedPostDisclosureScope.schoolPackage.version,
        contentSha256: retainedPostDisclosureScope.schoolPackage.contentSha256,
      });
      assert.equal(pinnedSnapshot.reasonCode, "ok");
      assert.ok(pinnedSnapshot.snapshot);
      const currentM5Packages = await school.listPackages({
        actorUserId: ownerUserId,
        projectId,
        applicationId: schoolId,
      });
      assert.equal(currentM5Packages.packages.length, 1);
      assert.equal(
        currentM5Packages.currentPackage?.packageId,
        retainedPostDisclosureScope.schoolPackage.packageId
      );
      assert.equal(currentM5Packages.currentPackage?.usable, true);
      assert.equal(currentM5Packages.currentPackage?.integrityVerified, true);
      assert.ok(currentM5Packages.currentSnapshot);
      assert.deepEqual(currentM5Packages.snapshotUnavailableReasonCodes, []);
    }
    stage = "m8_package_target_revision_precondition";
    const freshSchoolTarget = await school.get({
      actorUserId: ownerUserId,
      projectId,
      applicationId: schoolId,
    });
    assert.equal(freshSchoolTarget.projectId, projectId);
    assert.equal(freshSchoolTarget.applicationId, schoolId);
    const packageExpectedVersion = m4T3PackageBuildTargetVersion({
      target: {
        projectId: freshSchoolTarget.projectId,
        applicationId: freshSchoolTarget.applicationId,
        revision: freshSchoolTarget.revision,
      },
      expectedProjectId: projectId,
      expectedApplicationId: schoolId,
      expectedRevision: schoolRevision,
    });
    let packageIdentity: {
      packageVersionId: string;
      packageVersion: number;
      manifestSha256: string;
      targetVersion: number;
    };
    if (retainedConfirmedM8Scope) {
      const scopeRequest = postAcceptedHandoffResumeInput ?? postM8ResumeInput;
      assert.ok(scopeRequest);
      stage = postAcceptedHandoffResumeInput
        ? "retained_m8_handoff_scope_immediate_recheck_before_dispatch"
        : "retained_m8_scope_immediate_recheck_before_authorization";
      const immediateRecheck = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostDisclosureScope(
          scopedTransaction,
          scopeRequest,
          postAcceptedHandoffResumeInput ? "accepted_handoff" : true
        );
        return { audit, scope };
      });
      assert.deepEqual(immediateRecheck.audit, migrationAudit);
      assert.deepEqual(
        immediateRecheck.scope,
        retainedConfirmedM8Scope,
        "m4_t3_post_m8_scope_changed_before_authorization"
      );
      const reopened = await packageService.get(submissionScope);
      const current = reopened.currentPackage;
      assert.ok(current, "m4_t3_post_m8_current_package_missing");
      assert.equal(
        current.packageVersionId,
        retainedConfirmedM8Scope.submissionPackage?.packageId
      );
      assert.equal(
        current.version,
        retainedConfirmedM8Scope.submissionPackage?.version
      );
      assert.equal(
        current.targetVersion,
        retainedConfirmedM8Scope.submissionPackage?.targetVersion
      );
      assert.equal(
        current.manifestSha256,
        retainedConfirmedM8Scope.submissionPackage?.manifestSha256
      );
      assert.equal(current.freshness.current, true);
      assert.equal(current.integrityVerified, true);
      assert.deepEqual(
        current.confirmations
          .filter((entry) => entry.current && entry.finalized)
          .map((entry) => entry.confirmationType)
          .sort(),
        [...SUBMISSION_CONFIRMATION_TYPES].sort()
      );
      packageIdentity = {
        packageVersionId: current.packageVersionId,
        packageVersion: current.version,
        manifestSha256: current.manifestSha256,
        targetVersion: current.targetVersion,
      };
    } else {
      let frozen: Awaited<ReturnType<typeof packageService.buildPackage>>;
      try {
        stage = "current_m8_package_and_customer_confirmations";
        frozen = await packageService.buildPackage({
          scope: submissionScope,
          operationId: operationKey(run, "m8-package"),
          expectedVersion: packageExpectedVersion,
        });
      } catch (error) {
        submissionPackageErrorCode = sanitizedSubmissionPackageErrorCode(error);
        throw error;
      }
      assert.equal(frozen.package.freshness.current, true);
      assert.equal(frozen.package.integrityVerified, true);
      packageIdentity = {
        packageVersionId: frozen.package.packageVersionId,
        packageVersion: frozen.package.version,
        manifestSha256: frozen.package.manifestSha256,
        targetVersion: frozen.package.targetVersion,
      };
      for (const confirmationType of SUBMISSION_CONFIRMATION_TYPES) {
        await packageService.confirmPackage({
          scope: submissionScope,
          packageVersionId: packageIdentity.packageVersionId,
          manifestSha256: packageIdentity.manifestSha256,
          targetVersion: packageIdentity.targetVersion,
          confirmationType,
          statementPolicyVersion: SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
          consentGranted: true,
          operationId: operationKey(run, `m8-confirm-${confirmationType}`),
          consentBinding: {
            projectId,
            targetKind: TARGET_KIND,
            targetId: schoolId,
            packageVersionId: packageIdentity.packageVersionId,
            manifestSha256: packageIdentity.manifestSha256,
            statementPolicyVersion: SUBMISSION_PACKAGE_STATEMENT_POLICY_VERSION,
          },
        });
      }
    }
    const confirmedPackage = await packageService.get(submissionScope);
    if (m8DiagnosticMode) {
      const observed = confirmedPackage.currentPackage;
      m8Diagnostic.package_observation = observed
        ? {
            status: "observed",
            packageVersion: observed.version,
            applicationRevision: observed.targetVersion,
            integrityVerified: observed.integrityVerified,
            current: observed.freshness.current,
            currentFinalizedConfirmations: observed.confirmations.filter(
              (entry) => entry.current && entry.finalized
            ).length,
          }
        : { status: "missing_or_unavailable" };
    }
    assert.equal(
      confirmedPackage.currentPackage?.packageVersionId,
      packageIdentity.packageVersionId
    );
    assert.deepEqual(
      confirmedPackage.currentPackage?.confirmations
        .filter((entry) => entry.current && entry.finalized)
        .map((entry) => entry.confirmationType)
        .sort(),
      [...SUBMISSION_CONFIRMATION_TYPES].sort()
    );

    stage = "derive_exact_persisted_school_channel_binding";
    const paymentRows = await client`
      select c.id as condition_id, c."createdProjectRevision" as condition_revision,
             c.requirement, c."contractualBasisCode" as basis_code,
             e.id as evidence_id, e."verificationStatus" as evidence_status, e."verificationProjectRevision" as evidence_revision,
             r.id as resolution_id, r."resolutionKind" as resolution_kind, r."supersedesResolutionId" as supersedes_id
        from "ServicePaymentCondition" c
        left join "ServicePaymentEvidence" e on e."conditionId"=c.id
        left join "ServicePaymentResolution" r on r."conditionId"=c.id
       where c."projectId"=${projectId} and c."engagementId"=${exactEngagementId} and c."supersededAt" is null
    `;
    assert.equal(paymentRows.length, 1);
    const conditionId = String(paymentRows[0]?.condition_id);
    const paymentStateSha = schoolPaymentObservationSha256({
      conditionId,
      conditionRevision: Number(paymentRows[0]?.condition_revision),
      status: "NOT_REQUIRED",
      evidences: paymentRows[0]?.evidence_id
        ? [
            {
              id: String(paymentRows[0].evidence_id),
              status: String(paymentRows[0].evidence_status),
              verificationRevision:
                paymentRows[0].evidence_revision === null
                  ? null
                  : Number(paymentRows[0].evidence_revision),
            },
          ]
        : [],
      resolutions: paymentRows[0]?.resolution_id
        ? [
            {
              id: String(paymentRows[0].resolution_id),
              kind: String(paymentRows[0].resolution_kind),
              supersedesId:
                paymentRows[0].supersedes_id === null
                  ? null
                  : String(paymentRows[0].supersedes_id),
            },
          ]
        : [],
    });
    const engagementView = await engagements.getEngagement({
      actorUserId: ownerUserId,
      projectId,
      engagementId: exactEngagementId,
    });
    const targetRow =
      await client`select id, revision from "ServiceEngagementTarget" where "engagementId"=${exactEngagementId} and "projectId"=${projectId} and status='reserved'`;
    assert.equal(targetRow.length, 1);
    const route = await routes.read(ownerUserId, projectId, schoolId);
    assert.ok(route);
    const registryRows = await client`
      select i.revision as institution_revision, r.revision as representation_revision, f.version as form_version,
             f.applicability as form_applicability, f."contentSha256" as form_sha, p.revision as organization_revision
        from "CommercialInstitutionIdentity" i
        join "CommercialSchoolRepresentation" r on r."institutionId"=i.id
        join "CommercialSchoolFormVersion" f on f."representationId"=r.id
        join "CommercialPartnerOrganization" p on p.id=r."organizationId"
       where i.id=${institution.entityId} and r.id=${representation.entityId} and f.id=${form.entityId} and p.id=${organization.entityId}
    `;
    assert.equal(registryRows.length, 1);
    const binding = schoolChannelBindingSchema.parse({
      schemaVersion: "phase15.school-channel-binding.v2",
      projectId,
      targetId: schoolId,
      targetVersion: packageIdentity.targetVersion,
      targetSha256: packageIdentity.manifestSha256,
      packageVersionId: packageIdentity.packageVersionId,
      packageVersion: packageIdentity.packageVersion,
      manifestSha256: packageIdentity.manifestSha256,
      routeId: route.routeId,
      routeVersionId: route.versionId,
      routeRevision: route.revision,
      routeMode: "managed_direct",
      institutionId: institution.entityId,
      institutionRevision: Number(registryRows[0]?.institution_revision),
      representationId: representation.entityId,
      representationRevision: Number(registryRows[0]?.representation_revision),
      formVersionId: form.entityId,
      formVersion: Number(registryRows[0]?.form_version),
      formApplicability: "not_required",
      formSha256: null,
      engagementId: exactEngagementId,
      engagementRevision: engagementView.engagement.revision,
      engagementStatus: "active",
      targetReservationId: String(targetRow[0]?.id),
      targetReservationRevision: Number(targetRow[0]?.revision),
      targetReservationStatus: "reserved",
      agreementVersionId: exactAgreementVersionId,
      agreementTermsSha256: exactTerms.termsSha256,
      signatureEvidenceId: evidenceId,
      paymentConditionId: conditionId,
      paymentStateSha256: paymentStateSha,
      assignmentId: acceptedSchoolAssignment.assignment.assignmentId,
      assignmentRevision: acceptedSchoolAssignment.assignment.revision,
      senderUserId: staffUserId,
      recipientUserId: staffUserId,
      recipientOrganizationId: organization.entityId,
      recipientOrganizationRevision: Number(
        registryRows[0]?.organization_revision
      ),
      disclosureId: disclosure.grant.grantId,
      disclosureRevision: 1,
      policyVersion: "synthetic-test-m4-t3-school-channel-v1",
      professionalReview: "not_required",
      action: "school_handoff",
    });
    const targetSnapshot = await school.get({
      actorUserId: ownerUserId,
      projectId,
      applicationId: schoolId,
    });
    assert.equal(targetSnapshot.revision, packageIdentity.targetVersion);
    const exactM8View = await packageService.get(submissionScope);
    assert.equal(
      exactM8View.currentPackage?.manifestSha256,
      binding.manifestSha256
    );

    const exactPackageReader: ExactPackageReader = async (input) => {
      if (
        input.targetKind !== TARGET_KIND ||
        input.projectId !== projectId ||
        input.targetId !== schoolId
      ) {
        return null;
      }
      const view = await packageService.get(input);
      return {
        currentPackageVersionId: view.currentPackage?.packageVersionId ?? null,
        packages: view.packages.map((entry) => ({
          confirmations: entry.confirmations.map((confirmation) => ({
            confirmationId: confirmation.confirmationId,
            confirmationType: confirmation.confirmationType,
            current: confirmation.current,
            finalized: confirmation.finalized,
            invalidatedReasonCodes: confirmation.invalidatedReasonCodes,
            manifestSha256: confirmation.manifestSha256,
            packageVersion: confirmation.packageVersion,
            packageVersionId: confirmation.packageVersionId,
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
    const readSchoolBinding = (input: {
      projectId: string;
      targetId: string;
      targetVersion: number;
      packageVersionId: string;
      packageVersion: number;
      manifestSha256: string;
    }) => {
      const matches =
        input.projectId === projectId &&
        input.targetId === schoolId &&
        input.targetVersion === binding.targetVersion &&
        input.packageVersionId === binding.packageVersionId &&
        input.packageVersion === binding.packageVersion &&
        input.manifestSha256 === binding.manifestSha256;
      if (m8DiagnosticMode) {
        m8Diagnostic.school_binding_evaluation = {
          status: matches ? "exact_identity_match" : "identity_mismatch",
          applicationRevision: input.targetVersion,
          packageVersion: input.packageVersion,
        };
      }
      return Promise.resolve(matches ? binding : ("unavailable" as const));
    };
    const readManagedReadiness: ManagedReadinessReader = async (input) => {
      if (
        input.targetKind !== TARGET_KIND ||
        input.projectId !== projectId ||
        input.targetId !== schoolId
      ) {
        return "unavailable";
      }
      try {
        const exact = await exactPackageReader({
          actorUserId: input.actorUserId,
          projectId: input.projectId,
          targetKind: input.targetKind,
          targetId: input.targetId,
        });
        const observedCurrent =
          exact?.packages.find(
            (entry) => entry.packageVersionId === exact.currentPackageVersionId
          ) ?? null;
        if (m8DiagnosticMode) {
          m8Diagnostic.package_observation = exact
            ? {
                status: observedCurrent
                  ? "observed"
                  : "missing_current_package",
                packageVersion: observedCurrent?.version ?? null,
                applicationRevision: observedCurrent?.targetVersion ?? null,
                integrityVerified: observedCurrent?.integrityVerified ?? false,
                current: observedCurrent?.freshness.current ?? false,
                requiredConfirmations:
                  observedCurrent?.confirmations.filter(
                    (entry) => entry.current && entry.finalized
                  ).length ?? 0,
              }
            : { status: "unavailable" };
        }
        if (exact === null) {
          if (m8DiagnosticMode) {
            m8Diagnostic.target_identity_check = { status: "unavailable" };
            m8Diagnostic.readiness_evaluation = { status: "UNKNOWN" };
          }
          return "unavailable";
        }
        const observation = observeM8PackageTarget({
          currentPackageVersionId: exact.currentPackageVersionId,
          packages: exact.packages,
          projectId: input.projectId,
          targetId: input.targetId,
          targetKind: input.targetKind,
        });
        if (m8DiagnosticMode) {
          m8Diagnostic.target_identity_check = {
            status:
              observation.status === "resolved"
                ? observation.identity.targetVersion === input.targetVersion &&
                  observation.identity.targetSha256 === input.targetSha256
                  ? "matched"
                  : "mismatched"
                : observation.status,
            applicationRevision:
              observation.status === "resolved"
                ? observation.identity.targetVersion
                : null,
            packageVersion: observedCurrent?.version ?? null,
            ...(observation.status === "resolved"
              ? {}
              : observation.status === "untrusted"
                ? { reasonCode: observation.reasonCode }
                : {}),
          };
        }
        if (
          observation.status !== "resolved" ||
          observation.identity.targetVersion !== input.targetVersion ||
          observation.identity.targetSha256 !== input.targetSha256
        ) {
          if (m8DiagnosticMode) {
            m8Diagnostic.managed_snapshot = { status: "not_reached" };
            m8Diagnostic.readiness_evaluation = { status: "UNKNOWN" };
            m8DiagnosticError = { category: "target_identity_unavailable" };
          }
          return "unavailable";
        }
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
        if (m8DiagnosticMode) {
          m8Diagnostic.managed_snapshot = { status: "loaded" };
        }
        const ports = managedHandoffPortsFromSnapshot(snapshot, {
          policy: {
            signatureAuthority: "approved",
            paymentValidity: "trusted",
            confirmation: {
              status: "required_and_confirmed",
              policyCode: "synthetic_test_m8_confirmations_v1",
              confirmationRef: binding.packageVersionId,
            },
          },
          targetProvider: createPrefetchedTargetProvider(observation),
          schoolChannel: {
            load: (request) => {
              const matches =
                request.projectId === projectId &&
                request.targetId === schoolId &&
                request.targetVersion === binding.targetVersion &&
                request.targetSha256 === binding.targetSha256 &&
                request.packageVersionId === binding.packageVersionId &&
                request.packageVersion === binding.packageVersion &&
                request.manifestSha256 === binding.manifestSha256;
              if (m8DiagnosticMode) {
                m8Diagnostic.school_binding_evaluation = {
                  status: matches
                    ? "exact_identity_match"
                    : "identity_mismatch",
                  applicationRevision: request.targetVersion,
                  packageVersion: request.packageVersion,
                };
              }
              return matches
                ? {
                    status: "ready" as const,
                    binding,
                    policyCode: binding.policyVersion,
                    professionalReview: "not_required" as const,
                    provenance: "synthetic_test" as const,
                  }
                : { status: "not_ready" as const };
            },
          },
        });
        const readiness = await evaluateManagedHandoffReadiness(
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
          ports
        );
        if (m8DiagnosticMode) {
          m8Diagnostic.readiness_evaluation = {
            status: readiness.status,
            reasonCodes: m8DiagnosticReasons(readiness.reasonCodes),
          };
        }
        return readiness;
      } catch (error) {
        if (m8DiagnosticMode) {
          m8DiagnosticError = safeM8DiagnosticError(error);
          if (
            m8Diagnostic.managed_snapshot &&
            (m8Diagnostic.managed_snapshot as { status?: unknown }).status ===
              "not_run"
          ) {
            m8Diagnostic.managed_snapshot = { status: "unavailable" };
          }
          m8Diagnostic.readiness_evaluation = { status: "UNKNOWN" };
        }
        return "unavailable";
      }
    };
    const handoffAuthority: HandoffAuthorityPort = {
      code: "synthetic_test_m4_t3_handoff_authority",
      decide(request) {
        const permitted =
          request.action === "accept_handoff" ||
          request.action === "record_external_evidence";
        return permitted &&
          request.actorUserId === staffUserId &&
          request.projectId === projectId &&
          request.targetKind === TARGET_KIND &&
          request.targetId === schoolId &&
          request.staffAssignmentId === activeStaff.assignmentId &&
          request.staffAssignmentStatus === "active"
          ? {
              status: "allowed",
              authorityCode: "synthetic_test_m4_t3_handoff_authority",
              policyVersion: "synthetic-test-m4-t3-v1",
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
          input.binding.targetId !== schoolId ||
          input.binding.projectId !== projectId ||
          (input.actorUserId !== ownerUserId &&
            input.actorUserId !== staffUserId) ||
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
        input.targetId !== schoolId ||
        input.actorUserId !== staffUserId ||
        input.authorizationId === ""
      ) {
        return "not_current";
      }
      const assignment = await targetAssignments.read({
        actorUserId: staffUserId,
        projectId,
        schoolApplicationId: schoolId,
        assignmentId: acceptedSchoolAssignment.assignment.assignmentId,
      });
      if (
        assignment.status !== "active" ||
        assignment.sourceValidity !== "current" ||
        assignment.revision !== binding.assignmentRevision
      ) {
        return "not_current";
      }
      return {
        status: "current",
        ...input,
        projectId,
        targetId: schoolId,
        actorUserId: staffUserId,
        assignmentId: assignment.assignmentId,
        assignmentRevision: assignment.revision,
        binding,
      };
    };
    const authorizationStore = createPostgresSubmissionAuthorizationStore({
      schoolChannelAuthority: schoolChannelAuthority as never,
    });
    const serviceStore: SubmissionAuthorizationStore = m8DiagnosticMode
      ? {
          ...authorizationStore,
          insertAuthorization() {
            return Promise.reject(new M8DiagnosticWriteBoundary());
          },
        }
      : authorizationStore;
    const authorization = createSubmissionAuthorizationService({
      store: serviceStore,
      readExactPackage: exactPackageReader,
      readManagedReadiness,
      readSchoolBinding,
      observeSchoolStaff,
      handoffAuthority,
      externalVerifier: {
        code: "unavailable_test_verifier",
        verify: () => ({ status: "unavailable" as const }),
      },
    });

    if (stageMode === "post_accepted_handoff_resume") {
      assert.ok(postAcceptedHandoffResumeInput);
      assert.ok(retainedConfirmedM8Scope);
      assert.equal(
        packageIdentity.packageVersionId,
        RETAINED_CONFIRMED_M8_SCOPE.packageId
      );
      assert.equal(
        packageIdentity.packageVersion,
        RETAINED_CONFIRMED_M8_SCOPE.packageVersion
      );
      assert.equal(
        packageIdentity.targetVersion,
        RETAINED_CONFIRMED_M8_SCOPE.targetVersion
      );
      assert.equal(
        packageIdentity.manifestSha256,
        RETAINED_CONFIRMED_M8_SCOPE.manifestSha256
      );

      stage = "post_accepted_handoff_service_precondition_read";
      const beforeDispatch = await authorization.get({
        actorUserId: ownerUserId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolId,
      });
      const retainedAuthorization = beforeDispatch.authorizations.find(
        (entry) =>
          entry.authorizationId === RETAINED_CONFIRMED_M8_SCOPE.authorizationId
      );
      assert.ok(retainedAuthorization);
      assert.equal(retainedAuthorization.validity.status, "effective");
      const retainedHandoff = beforeDispatch.handoffs.find(
        (entry) => entry.handoffId === RETAINED_CONFIRMED_M8_SCOPE.handoffId
      );
      assert.ok(retainedHandoff);
      assert.equal(retainedHandoff.status, "accepted");
      assert.equal(
        retainedHandoff.authorizationId,
        retainedAuthorization.authorizationId
      );
      assert.equal(
        retainedHandoff.packageVersionId,
        packageIdentity.packageVersionId
      );
      assert.equal(retainedHandoff.recipientUserId, staffUserId);
      assert.equal(beforeDispatch.externalRecords.length, 0);

      stage = "post_accepted_handoff_final_read_only_scope_recheck";
      const immediateRecheck = await client.begin(async (transaction) => {
        await transaction`set transaction read only`;
        const scopedTransaction = transaction as unknown as RawClient;
        const audit = await auditDatabase(
          scopedTransaction,
          expectedSystemIdentifier
        );
        const scope = await assertRetainedPostDisclosureScope(
          scopedTransaction,
          postAcceptedHandoffResumeInput,
          "accepted_handoff"
        );
        return { audit, scope };
      });
      assert.deepEqual(immediateRecheck.audit, migrationAudit);
      assert.deepEqual(
        immediateRecheck.scope,
        retainedConfirmedM8Scope,
        "m4_t3_retained_accepted_handoff_scope_changed_before_external_observations"
      );

      stage = "record_retained_school_dispatch_observation";
      const dispatch = await authorization.recordExternalRecord({
        actorUserId: staffUserId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolId,
        packageVersionId: packageIdentity.packageVersionId,
        handoffId: RETAINED_CONFIRMED_M8_SCOPE.handoffId,
        kind: "external_submission",
        channel: "other",
        provenance: "staff_attested",
        reference: `synthetic:staff-report:school-dispatch:${run}`,
        occurredAt: new Date().toISOString(),
        schoolStage: "school_dispatch",
        operationId: operationKey(run, "m8-school-dispatch"),
      });
      assert.equal(dispatch.record.schoolStage, "school_dispatch");
      assert.equal(dispatch.record.verification, "unverified");
      assert.equal(dispatch.replayed, false);

      stage = "record_retained_school_receipt_observation";
      const receipt = await authorization.recordExternalRecord({
        actorUserId: staffUserId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolId,
        packageVersionId: packageIdentity.packageVersionId,
        handoffId: RETAINED_CONFIRMED_M8_SCOPE.handoffId,
        kind: "external_outcome",
        outcomeCode: "receipt_received",
        provenance: "staff_attested",
        reference: `synthetic:staff-report:school-receipt:${run}`,
        occurredAt: new Date().toISOString(),
        schoolStage: "school_acknowledgement",
        operationId: operationKey(run, "m8-school-receipt"),
      });
      assert.equal(receipt.record.schoolStage, "school_acknowledgement");
      assert.equal(receipt.record.verification, "unverified");
      assert.equal(receipt.replayed, false);

      stage = "post_accepted_handoff_durable_readback";
      const afterDispatch = await authorization.get({
        actorUserId: ownerUserId,
        projectId,
        targetKind: TARGET_KIND,
        targetId: schoolId,
      });
      assert.equal(
        afterDispatch.authorizations.find(
          (entry) =>
            entry.authorizationId ===
            RETAINED_CONFIRMED_M8_SCOPE.authorizationId
        )?.validity.status,
        "effective"
      );
      assert.equal(
        afterDispatch.handoffs.find(
          (entry) => entry.handoffId === RETAINED_CONFIRMED_M8_SCOPE.handoffId
        )?.status,
        "accepted"
      );
      assert.deepEqual(
        afterDispatch.externalRecords
          .map((entry) => [entry.schoolStage, entry.verification])
          .sort((left, right) =>
            String(left[0]).localeCompare(String(right[0]))
          ),
        [
          ["school_acknowledgement", "unverified"],
          ["school_dispatch", "unverified"],
        ]
      );

      process.stdout.write(
        `${JSON.stringify({
          result: "PASS",
          scenario: "PG_M4_T3_RETAINED_ACCEPTED_HANDOFF_EXTERNAL_OBSERVATIONS",
          database: PHASE15_M4_T3_LAB.database,
          role: PHASE15_M4_T3_LAB.runner,
          port: Number(PHASE15_M4_T3_LAB.port),
          systemIdentifier: expectedSystemIdentifier,
          migrationAudit,
          runId: run,
          projectId,
          schoolApplicationId: schoolId,
          packageVersionId: packageIdentity.packageVersionId,
          authorizationId: RETAINED_CONFIRMED_M8_SCOPE.authorizationId,
          handoffId: RETAINED_CONFIRMED_M8_SCOPE.handoffId,
          observations: [
            {
              stage: dispatch.record.schoolStage,
              verification: dispatch.record.verification,
            },
            {
              stage: receipt.record.schoolStage,
              verification: receipt.record.verification,
            },
          ],
          writesPerformed: true,
          externalSubmissionSent: false,
          authorizationOrHandoffRecreated: false,
        })}\n`
      );
      return;
    }

    stage = "effective_m8_managed_authorization";
    const managedDisclosures =
      SUBMISSION_AUTHORIZATION_DISCLOSURES.managed_service_professional_handoff as readonly string[];
    if (m8DiagnosticMode) {
      let prewritePassed = false;
      let prewriteFailure: ReturnType<typeof safeM8DiagnosticError> | null =
        null;
      try {
        await authorization.authorizeManagedService({
          actorUserId: ownerUserId,
          projectId,
          targetKind: TARGET_KIND,
          targetId: schoolId,
          packageVersionId: binding.packageVersionId,
          acknowledgedDisclosures: managedDisclosures,
          operationId: operationKey(run, "m8-version-diagnostic-prewrite"),
        });
      } catch (error) {
        if (error instanceof M8DiagnosticWriteBoundary) {
          prewritePassed = true;
        } else {
          prewriteFailure = safeM8DiagnosticError(error);
        }
      }
      m8Diagnostic.prewrite_validation = prewritePassed
        ? { status: "passed_to_write_boundary" }
        : {
            status: "rejected_before_write_boundary",
            ...(prewriteFailure ? { error: prewriteFailure } : {}),
          };
      const readinessStatus = (
        m8Diagnostic.readiness_evaluation as { status?: unknown }
      ).status;
      const resultStatus =
        readinessStatus === "READY" ||
        readinessStatus === "NOT_READY" ||
        readinessStatus === "UNKNOWN"
          ? readinessStatus
          : prewritePassed
            ? "READY"
            : "UNKNOWN";
      process.stdout.write(
        `${JSON.stringify({
          result: "DIAGNOSED",
          scenario: "M8_VERSION_CONTRACT",
          database: PHASE15_M4_T3_LAB.database,
          role: PHASE15_M4_T3_LAB.runner,
          port: Number(PHASE15_M4_T3_LAB.port),
          systemIdentifier: expectedSystemIdentifier,
          migrationAudit,
          status: resultStatus,
          stages: m8Diagnostic,
          ...(m8DiagnosticError ? { diagnosticError: m8DiagnosticError } : {}),
          ...(prewriteFailure ? { prewriteError: prewriteFailure } : {}),
          transactionalBindingValidation: "NOT_RUN_NO_WRITE",
          writesPerformed: false,
        })}\n`
      );
      return;
    }

    const authorized = await authorization.authorizeManagedService({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      packageVersionId: binding.packageVersionId,
      acknowledgedDisclosures: managedDisclosures,
      operationId: operationKey(run, "m8-authorization"),
    });
    assert.equal(authorized.authorization.validity.status, "effective");
    const exactReadiness = await readManagedReadiness({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      targetVersion: binding.targetVersion,
      targetSha256: binding.targetSha256,
      packageVersionId: binding.packageVersionId,
      packageVersion: binding.packageVersion,
    });
    if (exactReadiness === "unavailable") {
      throw new Error("managed_readiness_unavailable");
    }
    assert.equal(
      exactReadiness.status,
      "READY",
      JSON.stringify(exactReadiness.reasonCodes)
    );

    stage = "accepted_internal_handoff_and_separate_human_observations";
    const requested = await authorization.requestHandoff({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      packageVersionId: binding.packageVersionId,
      recipientUserId: staffUserId,
      operationId: operationKey(run, "m8-handoff-request"),
    });
    assert.equal(requested.handoff.status, "requested");
    const acceptedHandoff = await authorization.transitionHandoff({
      actorUserId: staffUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      handoffId: requested.handoff.handoffId,
      action: "accept",
      expectedRevision: requested.handoff.revision,
      operationId: operationKey(run, "m8-handoff-accept"),
    });
    assert.equal(acceptedHandoff.handoff.status, "accepted");
    const dispatch = await authorization.recordExternalRecord({
      actorUserId: staffUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      packageVersionId: binding.packageVersionId,
      handoffId: acceptedHandoff.handoff.handoffId,
      kind: "external_submission",
      channel: "other",
      provenance: "staff_attested",
      reference: `synthetic:staff-report:school-dispatch:${run}`,
      occurredAt: new Date().toISOString(),
      schoolStage: "school_dispatch",
      operationId: operationKey(run, "m8-school-dispatch"),
    });
    const receipt = await authorization.recordExternalRecord({
      actorUserId: staffUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
      packageVersionId: binding.packageVersionId,
      handoffId: acceptedHandoff.handoff.handoffId,
      kind: "external_outcome",
      outcomeCode: "receipt_received",
      provenance: "staff_attested",
      reference: `synthetic:staff-report:school-receipt:${run}`,
      occurredAt: new Date().toISOString(),
      schoolStage: "school_acknowledgement",
      operationId: operationKey(run, "m8-school-receipt"),
    });
    assert.equal(dispatch.record.schoolStage, "school_dispatch");
    assert.equal(receipt.record.schoolStage, "school_acknowledgement");
    assert.equal(dispatch.record.verification, "unverified");
    assert.equal(receipt.record.verification, "unverified");

    stage = "durable_readback_and_target_isolation";
    const finalAuthorization = await authorization.get({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
    });
    assert.equal(
      finalAuthorization.authorizations.find(
        (entry) =>
          entry.authorizationId === authorized.authorization.authorizationId
      )?.validity.status,
      "effective"
    );
    assert.equal(
      finalAuthorization.handoffs.find(
        (entry) => entry.handoffId === acceptedHandoff.handoff.handoffId
      )?.status,
      "accepted"
    );
    assert.deepEqual(
      finalAuthorization.externalRecords
        .map((entry) => entry.schoolStage)
        .sort(),
      ["school_acknowledgement", "school_dispatch"]
    );

    await closeLazyDatabase();
    client = sqlClientFromRuntime();
    assertM4T3LabClientCoordinates(client, PHASE15_M4_T3_LAB.runner);
    const reopenedMigrationAudit = await auditDatabase(
      client,
      expectedSystemIdentifier
    );
    assert.deepEqual(reopenedMigrationAudit, migrationAudit);

    school = createSchoolService();
    const freshSchool = await school.get({
      actorUserId: ownerUserId,
      projectId,
      applicationId: schoolId,
    });
    assert.equal(freshSchool.applicationId, schoolId);
    assert.equal(freshSchool.revision, packageIdentity.targetVersion);
    packageService = createSubmissionPackageService({
      store: createPostgresSubmissionPackageStore(),
      readTarget: createSchoolTargetReader({ school }),
    });
    const freshPackageView = await packageService.get(submissionScope);
    assert.equal(
      freshPackageView.currentPackage?.packageVersionId,
      binding.packageVersionId
    );
    assert.equal(
      freshPackageView.currentPackage?.manifestSha256,
      binding.manifestSha256
    );
    assert.equal(freshPackageView.currentPackage?.freshness.current, true);
    const freshAuthorization = createSubmissionAuthorizationService({
      store: createPostgresSubmissionAuthorizationStore({
        schoolChannelAuthority: schoolChannelAuthority as never,
      }),
      readExactPackage: exactPackageReader,
      readManagedReadiness,
      readSchoolBinding,
      observeSchoolStaff,
      handoffAuthority,
      externalVerifier: {
        code: "unavailable_test_verifier",
        verify: () => ({ status: "unavailable" as const }),
      },
    });
    const reopenedAuthorization = await freshAuthorization.get({
      actorUserId: ownerUserId,
      projectId,
      targetKind: TARGET_KIND,
      targetId: schoolId,
    });
    assert.equal(
      reopenedAuthorization.authorizations.find(
        (entry) =>
          entry.authorizationId === authorized.authorization.authorizationId
      )?.validity.status,
      "effective"
    );
    assert.equal(
      reopenedAuthorization.handoffs.find(
        (entry) => entry.handoffId === acceptedHandoff.handoff.handoffId
      )?.status,
      "accepted"
    );
    assert.deepEqual(
      reopenedAuthorization.externalRecords
        .map((entry) => entry.schoolStage)
        .sort(),
      ["school_acknowledgement", "school_dispatch"]
    );

    const readback = await client`
      select p."displayName", p.revision as project_revision, a.id as school_id, a.revision as school_revision,
             e.id as engagement_id, e.status as engagement_status, e.revision as engagement_revision,
             av.id as agreement_id, av.status as agreement_status, av."termsSchemaVersion" as terms_schema,
             av."termsSha256" as terms_hash, aa.id as acceptance_id,
             se.id as signature_id, se."verificationStatus" as signature_status,
             pc.id as payment_condition_id, pc.requirement as payment_requirement,
             route.id as route_id, route.revision as route_revision, rep.verification as representation_status,
             form.applicability as form_applicability, sca.id as school_assignment_id, sca.status as school_assignment_status,
             disclosure.id as disclosure_id, authorization.id as authorization_id,
             handoff.id as handoff_id, handoff.status as handoff_status,
             external.school_stage, external.verification, external.provenance
        from "StudyJourneyProject" p
        join "SchoolApplication" a on a."projectId"=p.id and a.id=${schoolId}
        join "ServiceEngagement" e on e."projectId"=p.id and e.id=${exactEngagementId}
        join "ServiceAgreementVersion" av on av.id=${exactAgreementVersionId} and av."projectId"=p.id
        join "ServiceAgreementAcceptance" aa on aa."agreementVersionId"=av.id and aa."projectId"=p.id and aa."termsSha256"=av."termsSha256"
        join "ServiceSignatureEvidence" se on se.id=${evidenceId} and se."projectId"=p.id and se."agreementVersionId"=av.id
        join "ServicePaymentCondition" pc on pc.id=${conditionId} and pc."projectId"=p.id
        join "SchoolCommercialRoute" route on route."projectId"=p.id and route."schoolApplicationId"=a.id
        join "CommercialSchoolRepresentation" rep on rep.id=${representation.entityId}
        join "CommercialSchoolFormVersion" form on form.id=${form.entityId}
        join "SchoolCommercialAssignment" sca on sca.id=${acceptedSchoolAssignment.assignment.assignmentId} and sca."projectId"=p.id
        join "ProjectResourceDisclosureGrant" disclosure on disclosure.id=${disclosure.grant.grantId} and disclosure."projectId"=p.id
        join "SubmissionAuthorization" authorization on authorization.id=${authorized.authorization.authorizationId} and authorization."projectId"=p.id
        join "SubmissionHandoff" handoff on handoff.id=${acceptedHandoff.handoff.handoffId} and handoff."projectId"=p.id
        join "SubmissionExternalRecord" external on external."handoffId"=handoff.id and external."projectId"=p.id
       where p.id=${projectId} and p."displayName"=${`${MARKER}${run}`}
       order by external.school_stage
    `;
    assert.equal(readback.length, 2);
    assert.ok(
      readback.every(
        (row) =>
          row.engagement_status === "active" &&
          row.agreement_status === "issued" &&
          row.signature_status === "verified"
      )
    );
    assert.ok(
      readback.every(
        (row) =>
          row.terms_schema === EXACT_TARGET_TERMS_SCHEMA_VERSION &&
          row.terms_hash === exactTerms.termsSha256
      )
    );
    assert.ok(
      readback.every(
        (row) =>
          row.payment_requirement === "not_required" &&
          row.form_applicability === "not_required"
      )
    );
    assert.ok(
      readback.every(
        (row) =>
          row.representation_status === "authority_verified" &&
          row.school_assignment_status === "active"
      )
    );
    assert.ok(
      readback.every(
        (row) =>
          row.handoff_status === "accepted" &&
          row.verification === "unverified" &&
          row.provenance === "staff_attested"
      )
    );
    assert.deepEqual(readback.map((row) => row.school_stage).sort(), [
      "school_acknowledgement",
      "school_dispatch",
    ]);
    const projectCount =
      await client`select count(*)::int as count from "StudyJourneyProject" where "displayName" like ${`${MARKER}%`}`;
    const schoolCount =
      await client`select count(*)::int as count from "SchoolApplication" where "projectId"=${projectId}`;
    assert.equal(projectCount[0]?.count, 1);
    assert.equal(schoolCount[0]?.count, 1);
    process.stdout.write(
      `${JSON.stringify({
        result: "PASS",
        scenario: "PG-M4-T3",
        fixtureMode: retainedPostVerifiedScope
          ? "guarded_post_verified_resume"
          : retainedSignatureScope
            ? "guarded_signature_retry_resume"
            : resumeRequest
              ? "guarded_retained_resume"
              : "fresh_synthetic",
        database: PHASE15_M4_T3_LAB.database,
        role: PHASE15_M4_T3_LAB.runner,
        port: Number(PHASE15_M4_T3_LAB.port),
        systemIdentifier: expectedSystemIdentifier,
        migrationAudit,
        syntheticProjectId: projectId,
        schoolApplicationId: schoolId,
        engagementId: exactEngagementId,
        agreementVersionId: exactAgreementVersionId,
        packageVersionId: binding.packageVersionId,
        authorizationId: authorized.authorization.authorizationId,
        handoffId: acceptedHandoff.handoff.handoffId,
        externalObservations: [
          dispatch.record.schoolStage,
          receipt.record.schoolStage,
        ],
        provenance: "staff_attested_unverified",
      })}\n`
    );
  } catch (error) {
    const value = error as {
      code?: unknown;
      constraint_name?: unknown;
      constraint?: unknown;
      name?: unknown;
      message?: unknown;
      stack?: unknown;
    };
    const sqlstate =
      typeof value?.code === "string" && /^[0-9A-Z]{5}$/u.test(value.code)
        ? value.code
        : undefined;
    const constraint = [value?.constraint_name, value?.constraint].find(
      (item) => typeof item === "string" && /^[A-Za-z0-9_]{1,63}$/u.test(item)
    );
    const failureCode =
      sanitizedM4T3PackageBuildPreconditionCode(error) ??
      (typeof value?.message === "string"
        ? value.message.match(
            /\b(?:m4_t3_lab|m4_t3_signature_resume|m4_t3_post_verified|m4_t3_package)_[a-z_]{1,72}\b/u
          )?.[0]
        : undefined);
    const submissionAuthorizationErrorCode =
      sanitizedSubmissionAuthorizationErrorCode(error);
    const failureLine =
      typeof value?.stack === "string"
        ? value.stack.match(
            /phase15-m4-t3-lab-postgres-acceptance\.ts:(\d+):\d+/u
          )?.[1]
        : undefined;
    const httpFailure =
      error instanceof SafeHttpStatusFailure
        ? {
            scenario: "PG-M4-T3",
            responseStage: error.responseStage,
            expectedHttpStatus: error.expectedStatus,
            actualHttpStatus: error.actualStatus,
            applicationErrorCode: error.applicationErrorCode,
          }
        : {};
    process.stderr.write(
      `${JSON.stringify({ result: "FAIL", stage, ...httpFailure, ...(repositoryFailureDiagnostic ? { repositoryFailure: repositoryFailureDiagnostic } : {}), ...(submissionPackageErrorCode ? { submissionPackageErrorCode } : {}), ...(submissionAuthorizationErrorCode ? { submissionAuthorizationErrorCode } : {}), ...(failureCode ? { failureCode } : {}), ...(failureLine ? { failureLine: Number(failureLine) } : {}), ...(sqlstate ? { sqlstate } : {}), ...(constraint ? { constraint } : {}), ...(m8DiagnosticMode ? { diagnosticError: safeM8DiagnosticError(error), diagnosticStages: m8Diagnostic } : {}), errorType: error instanceof SafeHttpStatusFailure ? "http_status_mismatch" : submissionPackageErrorCode ? "submission_package_error" : submissionAuthorizationErrorCode ? "submission_authorization_error" : value?.name === "AssertionError" ? "assertion_failed" : "runner_error" })}\n`
    );
    process.exitCode = 1;
  } finally {
    await closeLazyDatabase();
  }
}

main().catch((error: unknown) => {
  const value =
    typeof error === "object" && error !== null
      ? (error as { message?: unknown; name?: unknown; stack?: unknown })
      : null;
  const rawCode = typeof value?.message === "string" ? value.message : "";
  const bootstrapCode =
    /^(?:invalid_|unexpected_|m4_t3_|committed_base_changed)[a-z0-9_]{0,100}$/u.test(
      rawCode
    )
      ? rawCode
      : undefined;
  const bootstrapFailureClass =
    typeof value?.name === "string" &&
    ["AssertionError", "Error", "RangeError", "TypeError"].includes(value.name)
      ? value.name
      : "unknown";
  const failureLine =
    typeof value?.stack === "string"
      ? value.stack.match(
          /phase15-m4-t3-lab-postgres-acceptance\.ts:(\d+):\d+/u
        )?.[1]
      : undefined;
  process.stderr.write(
    `${JSON.stringify({ result: "FAIL", stage: "environment_or_module_setup", ...(bootstrapCode ? { failureCode: bootstrapCode } : {}), bootstrapFailureClass, ...(failureLine ? { failureLine: Number(failureLine) } : {}), errorType: "runner_error" })}\n`
  );
  process.exitCode = 1;
});
