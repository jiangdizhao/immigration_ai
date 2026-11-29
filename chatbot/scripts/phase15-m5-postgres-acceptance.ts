import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";
import { closeLazyDatabase } from "../lib/db/runtime-client";
import { createPostgresSchoolCommercialAssignmentStore } from "../lib/db/school-commercial-assignment-repository";
import { createPostgresCommercialPreparationStore } from "../lib/db/school-commercial-preparation-repository";
import { createSchoolCommercialAssignmentService } from "../lib/school-commercial/assignment-service";
import {
  CommercialPreparationError,
  createCommercialPreparationService,
} from "../lib/school-commercial/preparation/service";
import { SchoolCommercialRouteError } from "../lib/school-commercial/route-service";

const DATABASE = "immigration_ai_phase15_m5_acceptance_lab";
const MIGRATOR = "phase15_m5_migrator";
const ROLE = "phase15_m5_runner";
const HOST = "127.0.0.1";
const PORT = 55_461;
const AUTHORIZATION = `run-once:${DATABASE}:${HOST}:${PORT}:${ROLE}`;
const RESUME_AUTHORIZATION = `resume-after-initial-consent:${DATABASE}:${HOST}:${PORT}:${ROLE}`;
const REQUEST_RESUME_AUTHORIZATION = `resume-after-current-requests:${DATABASE}:${HOST}:${PORT}:${ROLE}`;
const RESPONSE_TEXT =
  "The intake timing is not recorded yet; I will check with the business owner.";
let stage = "preflight";

type Journal = { entries: Array<{ tag: string; when: number }> };
type AcceptanceIds = {
  ownerId: string;
  otherOwnerId: string;
  workerId: string;
  unassignedWorkerId: string;
  projectId: string;
  otherProjectId: string;
  schoolId: string;
  otherSchoolId: string;
  organizationId: string;
  assignmentId: string;
  firstRequestId: string;
  currentRequestId: string;
};

class AcceptanceError extends Error {
  readonly code: string;
  readonly diagnostic?: {
    field: string;
    expected: string | number | boolean;
    actual: string | number | boolean | null;
  };

  constructor(
    code: string,
    diagnostic?: {
      field: string;
      expected: string | number | boolean;
      actual: string | number | boolean | null;
    }
  ) {
    super(code);
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

function requireCondition(condition: unknown, code: string): asserts condition {
  if (!condition) {
    throw new AcceptanceError(code);
  }
}

function requireDefined<T>(value: T | undefined | null, code: string): T {
  requireCondition(value !== undefined && value !== null, code);
  return value;
}

function assertIdentityValue(
  field: string,
  actual: string | number | boolean | undefined,
  expected: string | number | boolean,
  code: string
) {
  if (actual !== expected) {
    throw new AcceptanceError(code, {
      field,
      expected,
      actual: actual ?? null,
    });
  }
}

function configuredConnection() {
  if (
    ![
      AUTHORIZATION,
      RESUME_AUTHORIZATION,
      REQUEST_RESUME_AUTHORIZATION,
    ].includes(process.env.PHASE15_M5_ACCEPTANCE_AUTHORIZATION ?? "")
  ) {
    throw new AcceptanceError("exact_target_authorization_missing");
  }
  const value = process.env.POSTGRES_URL;
  if (!value) {
    throw new AcceptanceError("connection_not_configured");
  }
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.replace(/^\//u, ""));
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== HOST ||
    Number(url.port) !== PORT ||
    decodeURIComponent(url.username) !== ROLE ||
    url.password !== "" ||
    database !== DATABASE
  ) {
    throw new AcceptanceError("configured_target_mismatch");
  }
  return value;
}

function configuredMigrationConnection() {
  const value = process.env.PHASE15_M5_MIGRATOR_URL;
  if (!value) {
    throw new AcceptanceError("migration_connection_not_configured");
  }
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.replace(/^\//u, ""));
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== HOST ||
    Number(url.port) !== PORT ||
    decodeURIComponent(url.username) !== MIGRATOR ||
    url.password !== "" ||
    database !== DATABASE
  ) {
    throw new AcceptanceError("migration_target_mismatch");
  }
  return value;
}

function journal(): Journal {
  return JSON.parse(
    readFileSync(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
  ) as Journal;
}

async function verifyIdentity(sql: ReturnType<typeof postgres>) {
  const [identity] = await sql<
    {
      database: string;
      role: string;
      address: string;
      port: number;
      configuredPort: number;
      version: number;
    }[]
  >`
    select current_database() as database,
      current_user as role,
      host(inet_server_addr()) as address,
      inet_server_port() as port,
      current_setting('port')::int as "configuredPort",
      current_setting('server_version_num')::int as version
  `;
  assertIdentityValue(
    "database",
    identity?.database,
    DATABASE,
    "database_identity_mismatch"
  );
  assertIdentityValue(
    "role",
    identity?.role,
    ROLE,
    "database_identity_mismatch"
  );
  assertIdentityValue(
    "address",
    identity?.address,
    HOST,
    "database_identity_mismatch"
  );
  assertIdentityValue(
    "port",
    identity?.port,
    PORT,
    "database_identity_mismatch"
  );
  assertIdentityValue(
    "configuredPort",
    identity?.configuredPort,
    PORT,
    "database_identity_mismatch"
  );
  assertIdentityValue(
    "version",
    identity?.version,
    170_012,
    "database_identity_mismatch"
  );

  const [permissions] = await sql<
    {
      canLogin: boolean;
      superuser: boolean;
      createDb: boolean;
      createRole: boolean;
      replication: boolean;
      bypassRls: boolean;
      databaseCreate: boolean;
      schemaCreate: boolean;
      userTruncate: boolean;
    }[]
  >`
    select r.rolcanlogin as "canLogin",
      r.rolsuper as "superuser",
      r.rolcreatedb as "createDb",
      r.rolcreaterole as "createRole",
      r.rolreplication as "replication",
      r.rolbypassrls as "bypassRls",
      has_database_privilege(current_user, current_database(), 'CREATE') as "databaseCreate",
      has_schema_privilege(current_user, 'public', 'CREATE') as "schemaCreate",
      has_table_privilege(current_user, 'public."User"', 'TRUNCATE') as "userTruncate"
    from pg_roles r where r.rolname = current_user
  `;
  requireCondition(
    permissions?.canLogin === true &&
      permissions.superuser === false &&
      permissions.createDb === false &&
      permissions.createRole === false &&
      permissions.replication === false &&
      permissions.bypassRls === false &&
      permissions.databaseCreate === false &&
      permissions.schemaCreate === false &&
      permissions.userTruncate === false,
    "runner_privilege_mismatch"
  );

  const [otherSessions] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()
  `;
  requireCondition(otherSessions?.count === 0, "unexpected_database_session");
}

async function verifyMigrationLedger() {
  const sql = postgres(configuredMigrationConnection(), {
    max: 1,
    connect_timeout: 5,
  });
  try {
    const [identity] = await sql<
      {
        database: string;
        role: string;
        address: string;
        port: number;
        configuredPort: number;
        version: number;
        superuser: boolean;
      }[]
    >`
      select current_database() as database,
        current_user as role,
        host(inet_server_addr()) as address,
        inet_server_port() as port,
        current_setting('port')::int as "configuredPort",
        current_setting('server_version_num')::int as version,
        r.rolsuper as "superuser"
      from pg_roles r where r.rolname = current_user
    `;
    assertIdentityValue(
      "database",
      identity?.database,
      DATABASE,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "role",
      identity?.role,
      MIGRATOR,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "address",
      identity?.address,
      HOST,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "port",
      identity?.port,
      PORT,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "configuredPort",
      identity?.configuredPort,
      PORT,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "version",
      identity?.version,
      170_012,
      "migration_identity_mismatch"
    );
    assertIdentityValue(
      "superuser",
      identity?.superuser,
      false,
      "migration_identity_mismatch"
    );
    const [otherSessions] = await sql<{ count: number }[]>`
      select count(*)::int as count
      from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid()
    `;
    requireCondition(otherSessions?.count === 0, "unexpected_database_session");

    const migrations = journal();
    requireCondition(
      migrations.entries.length === 59 &&
        migrations.entries.at(-1)?.tag ===
          "0058_phase15_m5_preparation_trigger_alias",
      "repository_migration_head_mismatch"
    );
    const rows = await sql<{ hash: string; createdAt: string }[]>`
    select hash, created_at::text as "createdAt"
    from drizzle.__drizzle_migrations
    order by created_at
  `;
    requireCondition(
      rows.length === migrations.entries.length,
      "migration_count_mismatch"
    );
    for (const [index, entry] of migrations.entries.entries()) {
      const source = readFileSync(
        resolve(`lib/db/migrations/${entry.tag}.sql`)
      );
      const expectedHash = createHash("sha256").update(source).digest("hex");
      const row = rows[index];
      requireCondition(
        row?.hash === expectedHash &&
          BigInt(row.createdAt) === BigInt(entry.when),
        "migration_ledger_mismatch"
      );
    }
  } finally {
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }
}

async function assertBusinessTablesEmpty(sql: ReturnType<typeof postgres>) {
  const [counts] = await sql<
    {
      users: number;
      projects: number;
      schools: number;
      organizations: number;
      assignments: number;
      consents: number;
      events: number;
      requests: number;
    }[]
  >`
    select
      (select count(*)::int from "User") as users,
      (select count(*)::int from "StudyJourneyProject") as projects,
      (select count(*)::int from "SchoolApplication") as schools,
      (select count(*)::int from "CommercialPartnerOrganization") as organizations,
      (select count(*)::int from "SchoolCommercialAssignment") as assignments,
      (select count(*)::int from "SchoolCommercialPreparationConsent") as consents,
      (select count(*)::int from "SchoolCommercialPreparationConsentEvent") as events,
      (select count(*)::int from "SchoolCommercialPreparationRequest") as requests
  `;
  requireCondition(
    counts && Object.values(counts).every((count) => count === 0),
    "synthetic_scope_not_empty"
  );
}

async function loadRetainedInitialConsentCheckpoint(
  sql: ReturnType<typeof postgres>
): Promise<{
  ids: AcceptanceIds;
  firstConsent: {
    action: "grant_consent";
    consentId: string;
    revision: number;
  };
}> {
  const [counts] = await sql<
    {
      users: number;
      projects: number;
      schools: number;
      organizations: number;
      registryOperations: number;
      assignments: number;
      consents: number;
      events: number;
      requests: number;
      packages: number;
    }[]
  >`
    select
      (select count(*)::int from "User") as users,
      (select count(*)::int from "StudyJourneyProject") as projects,
      (select count(*)::int from "SchoolApplication") as schools,
      (select count(*)::int from "CommercialPartnerOrganization") as organizations,
      (select count(*)::int from "CommercialRegistryOperation") as "registryOperations",
      (select count(*)::int from "SchoolCommercialAssignment") as assignments,
      (select count(*)::int from "SchoolCommercialPreparationConsent") as consents,
      (select count(*)::int from "SchoolCommercialPreparationConsentEvent") as events,
      (select count(*)::int from "SchoolCommercialPreparationRequest") as requests,
      (select count(*)::int from "SchoolApplicationPackage") as packages
  `;
  requireCondition(
    counts?.users === 5 &&
      counts.projects === 2 &&
      counts.schools === 2 &&
      counts.organizations === 1 &&
      counts.registryOperations === 1 &&
      counts.assignments === 1 &&
      counts.consents === 1 &&
      counts.events === 1 &&
      counts.requests === 0 &&
      counts.packages === 0,
    "retained_checkpoint_counts_mismatch"
  );

  const users = await sql<{ id: string; email: string; role: string }[]>`
    select id, email, role from "User" where email like 'm5-%@example.test'
  `;
  const userFor = (prefix: string, role: string) => {
    const matches = users.filter(
      (user) => user.email.startsWith(prefix) && user.role === role
    );
    requireCondition(matches.length === 1, "retained_checkpoint_user_mismatch");
    return requireDefined(matches[0], "retained_checkpoint_user_mismatch").id;
  };
  const ownerId = userFor("m5-owner-", "user");
  const otherOwnerId = userFor("m5-other-owner-", "user");
  const workerId = userFor("m5-worker-", "user");
  const unassignedWorkerId = userFor("m5-unassigned-", "user");
  const adminId = userFor("m5-admin-", "admin");

  const projects = await sql<
    { id: string; ownerUserId: string; displayName: string; status: string }[]
  >`
    select id, "ownerUserId", "displayName", status
    from "StudyJourneyProject" where "displayName" like 'Synthetic M5 Project %'
  `;
  const projectA = projects.find(
    (project) => project.displayName === "Synthetic M5 Project A"
  );
  const projectB = projects.find(
    (project) => project.displayName === "Synthetic M5 Project B"
  );
  requireCondition(
    projects.length === 2 &&
      projectA?.ownerUserId === ownerId &&
      projectA.status === "active" &&
      projectB?.ownerUserId === otherOwnerId &&
      projectB.status === "active",
    "retained_checkpoint_project_mismatch"
  );
  const retainedProjectA = requireDefined(
    projectA,
    "retained_checkpoint_project_mismatch"
  );
  const retainedProjectB = requireDefined(
    projectB,
    "retained_checkpoint_project_mismatch"
  );

  const schools = await sql<
    {
      id: string;
      projectId: string;
      ownerUserId: string;
      institutionName: string;
      courseTitle: string;
      status: string;
      sourceStatus: string;
      revision: number;
    }[]
  >`
    select id, "projectId", "ownerUserId", "institutionName", "courseTitle",
      status, "sourceStatus", revision
    from "SchoolApplication" where "institutionName" like 'Synthetic Institution %'
  `;
  const schoolA = schools.find(
    (school) => school.institutionName === "Synthetic Institution A"
  );
  const schoolB = schools.find(
    (school) => school.institutionName === "Synthetic Institution B"
  );
  requireCondition(
    schools.length === 2 &&
      schoolA?.projectId === projectA?.id &&
      schoolA.ownerUserId === ownerId &&
      schoolA.courseTitle === "Synthetic Course A" &&
      schoolA.status === "draft" &&
      schoolA.sourceStatus === "unverified_customer_declared" &&
      schoolA.revision === 1 &&
      schoolB?.projectId === projectB?.id &&
      schoolB.ownerUserId === otherOwnerId &&
      schoolB.courseTitle === "Synthetic Course B" &&
      schoolB.status === "draft" &&
      schoolB.sourceStatus === "unverified_customer_declared" &&
      schoolB.revision === 1,
    "retained_checkpoint_school_mismatch"
  );
  const retainedSchoolA = requireDefined(
    schoolA,
    "retained_checkpoint_school_mismatch"
  );
  const retainedSchoolB = requireDefined(
    schoolB,
    "retained_checkpoint_school_mismatch"
  );

  const organizations = await sql<
    { id: string; kind: string; status: string; displayName: string }[]
  >`
    select id, kind, status, "displayName" from "CommercialPartnerOrganization"
    where "displayName" = 'Synthetic Intake Organization'
  `;
  const organization = organizations[0];
  requireCondition(
    organizations.length === 1 &&
      organization?.kind === "domestic_intake" &&
      organization.status === "active",
    "retained_checkpoint_organization_mismatch"
  );
  const retainedOrganization = requireDefined(
    organization,
    "retained_checkpoint_organization_mismatch"
  );
  const [registryOperations] = await sql<{ count: number }[]>`
    select count(*)::int as count from "CommercialRegistryOperation"
    where "actorUserId" = ${adminId} and "entityKind" = 'partner'
      and "entityId" = ${retainedOrganization.id} and "authorityCode" = 'synthetic_test_fixture'
  `;
  requireCondition(
    registryOperations?.count === 1,
    "retained_checkpoint_registry_mismatch"
  );

  const assignments = await sql<
    {
      id: string;
      projectId: string;
      schoolApplicationId: string;
      workerUserId: string;
      organizationId: string;
      purpose: string;
      status: string;
      targetRevision: number;
      revision: number;
    }[]
  >`
    select id, "projectId", "schoolApplicationId", "workerUserId",
      "organizationId", purpose, status, "targetRevision", revision
    from "SchoolCommercialAssignment"
  `;
  const assignment = assignments[0];
  requireCondition(
    assignments.length === 1 &&
      assignment?.projectId === projectA?.id &&
      assignment.schoolApplicationId === schoolA?.id &&
      assignment.workerUserId === workerId &&
      assignment.organizationId === retainedOrganization.id &&
      assignment.purpose === "school_preparation" &&
      assignment.status === "active" &&
      assignment.targetRevision === 1 &&
      assignment.revision === 2,
    "retained_checkpoint_assignment_mismatch"
  );
  const retainedAssignment = requireDefined(
    assignment,
    "retained_checkpoint_assignment_mismatch"
  );

  const consents = await sql<
    {
      id: string;
      projectId: string;
      schoolApplicationId: string;
      assignmentId: string;
      ownerUserId: string;
      workerUserId: string;
      targetRevision: number;
      assignmentRevision: number;
      aiContextAllowed: boolean;
      status: string;
      revision: number;
      lastActorUserId: string;
    }[]
  >`
    select id, "projectId", "schoolApplicationId", "assignmentId", "ownerUserId",
      "workerUserId", "targetRevision", "assignmentRevision", "aiContextAllowed",
      status, revision, "lastActorUserId"
    from "SchoolCommercialPreparationConsent"
  `;
  const consent = consents[0];
  requireCondition(
    consents.length === 1 &&
      consent?.projectId === projectA?.id &&
      consent.schoolApplicationId === schoolA?.id &&
      consent.assignmentId === retainedAssignment.id &&
      consent.ownerUserId === ownerId &&
      consent.workerUserId === workerId &&
      consent.targetRevision === 1 &&
      consent.assignmentRevision === 2 &&
      consent.aiContextAllowed === true &&
      consent.status === "active" &&
      consent.revision === 1 &&
      consent.lastActorUserId === ownerId,
    "retained_checkpoint_consent_mismatch"
  );
  const retainedConsent = requireDefined(
    consent,
    "retained_checkpoint_consent_mismatch"
  );
  const [consentEvents] = await sql<{ count: number }[]>`
    select count(*)::int as count from "SchoolCommercialPreparationConsentEvent"
    where "consentId" = ${retainedConsent.id} and "projectId" = ${retainedProjectA.id}
      and "schoolApplicationId" = ${retainedSchoolA.id} and "revision" = 1
      and "eventType" = 'granted' and "actorUserId" = ${ownerId}
  `;
  requireCondition(
    consentEvents?.count === 1,
    "retained_checkpoint_consent_event_mismatch"
  );

  return {
    ids: {
      ownerId,
      otherOwnerId,
      workerId,
      unassignedWorkerId,
      projectId: retainedProjectA.id,
      otherProjectId: retainedProjectB.id,
      schoolId: retainedSchoolA.id,
      otherSchoolId: retainedSchoolB.id,
      organizationId: retainedOrganization.id,
      assignmentId: retainedAssignment.id,
      firstRequestId: "",
      currentRequestId: "",
    },
    firstConsent: {
      action: "grant_consent",
      consentId: retainedConsent.id,
      revision: retainedConsent.revision,
    },
  };
}

async function loadRetainedCurrentRequestsCheckpoint(
  sql: ReturnType<typeof postgres>
): Promise<AcceptanceIds> {
  const [counts] = await sql<
    {
      users: number;
      projects: number;
      schools: number;
      packages: number;
      organizations: number;
      registryOperations: number;
      assignments: number;
      consents: number;
      events: number;
      requests: number;
    }[]
  >`
    select
      (select count(*)::int from "User") as users,
      (select count(*)::int from "StudyJourneyProject") as projects,
      (select count(*)::int from "SchoolApplication") as schools,
      (select count(*)::int from "SchoolApplicationPackage") as packages,
      (select count(*)::int from "CommercialPartnerOrganization") as organizations,
      (select count(*)::int from "CommercialRegistryOperation") as "registryOperations",
      (select count(*)::int from "SchoolCommercialAssignment") as assignments,
      (select count(*)::int from "SchoolCommercialPreparationConsent") as consents,
      (select count(*)::int from "SchoolCommercialPreparationConsentEvent") as events,
      (select count(*)::int from "SchoolCommercialPreparationRequest") as requests
  `;
  requireCondition(
    counts?.users === 5 &&
      counts.projects === 2 &&
      counts.schools === 2 &&
      counts.packages === 0 &&
      counts.organizations === 1 &&
      counts.registryOperations === 1 &&
      counts.assignments === 1 &&
      counts.consents === 2 &&
      counts.events === 3 &&
      counts.requests === 2,
    "retained_request_checkpoint_counts_mismatch"
  );

  const users = await sql<{ id: string; email: string; role: string }[]>`
    select id, email, role from "User" where email like 'm5-%@example.test'
  `;
  const userFor = (prefix: string, role: string) => {
    const matches = users.filter(
      (user) => user.email.startsWith(prefix) && user.role === role
    );
    requireCondition(
      matches.length === 1,
      "retained_request_checkpoint_user_mismatch"
    );
    return requireDefined(
      matches[0],
      "retained_request_checkpoint_user_mismatch"
    ).id;
  };
  const ownerId = userFor("m5-owner-", "user");
  const otherOwnerId = userFor("m5-other-owner-", "user");
  const workerId = userFor("m5-worker-", "user");
  const unassignedWorkerId = userFor("m5-unassigned-", "user");
  const adminId = userFor("m5-admin-", "admin");

  const projects = await sql<
    { id: string; ownerUserId: string; displayName: string; status: string }[]
  >`
    select id, "ownerUserId", "displayName", status
    from "StudyJourneyProject" where "displayName" like 'Synthetic M5 Project %'
  `;
  const projectA = projects.find(
    (project) => project.displayName === "Synthetic M5 Project A"
  );
  const projectB = projects.find(
    (project) => project.displayName === "Synthetic M5 Project B"
  );
  requireCondition(
    projects.length === 2 &&
      projectA?.ownerUserId === ownerId &&
      projectA.status === "active" &&
      projectB?.ownerUserId === otherOwnerId &&
      projectB.status === "active",
    "retained_request_checkpoint_project_mismatch"
  );
  const retainedProjectA = requireDefined(
    projectA,
    "retained_request_checkpoint_project_mismatch"
  );
  const retainedProjectB = requireDefined(
    projectB,
    "retained_request_checkpoint_project_mismatch"
  );

  const schools = await sql<
    {
      id: string;
      projectId: string;
      ownerUserId: string;
      institutionName: string;
      courseTitle: string;
      status: string;
      sourceStatus: string;
      revision: number;
    }[]
  >`
    select id, "projectId", "ownerUserId", "institutionName", "courseTitle",
      status, "sourceStatus", revision
    from "SchoolApplication" where "institutionName" like 'Synthetic Institution %'
  `;
  const schoolA = schools.find(
    (school) => school.institutionName === "Synthetic Institution A"
  );
  const schoolB = schools.find(
    (school) => school.institutionName === "Synthetic Institution B"
  );
  requireCondition(
    schools.length === 2 &&
      schoolA?.projectId === retainedProjectA.id &&
      schoolA.ownerUserId === ownerId &&
      schoolA.courseTitle === "Synthetic Course A" &&
      schoolA.status === "draft" &&
      schoolA.sourceStatus === "unverified_customer_declared" &&
      schoolA.revision === 1 &&
      schoolB?.projectId === retainedProjectB.id &&
      schoolB.ownerUserId === otherOwnerId &&
      schoolB.courseTitle === "Synthetic Course B" &&
      schoolB.status === "draft" &&
      schoolB.sourceStatus === "unverified_customer_declared" &&
      schoolB.revision === 1,
    "retained_request_checkpoint_school_mismatch"
  );
  const retainedSchoolA = requireDefined(
    schoolA,
    "retained_request_checkpoint_school_mismatch"
  );
  const retainedSchoolB = requireDefined(
    schoolB,
    "retained_request_checkpoint_school_mismatch"
  );

  const organizations = await sql<
    { id: string; kind: string; status: string; displayName: string }[]
  >`
    select id, kind, status, "displayName" from "CommercialPartnerOrganization"
    where "displayName" = 'Synthetic Intake Organization'
  `;
  const organization = requireDefined(
    organizations[0],
    "retained_request_checkpoint_organization_mismatch"
  );
  requireCondition(
    organizations.length === 1 &&
      organization.kind === "domestic_intake" &&
      organization.status === "active",
    "retained_request_checkpoint_organization_mismatch"
  );
  const [registryOperations] = await sql<{ count: number }[]>`
    select count(*)::int as count from "CommercialRegistryOperation"
    where "actorUserId" = ${adminId} and "entityKind" = 'partner'
      and "entityId" = ${organization.id} and "authorityCode" = 'synthetic_test_fixture'
  `;
  requireCondition(
    registryOperations?.count === 1,
    "retained_request_checkpoint_registry_mismatch"
  );

  const assignments = await sql<
    {
      id: string;
      projectId: string;
      schoolApplicationId: string;
      workerUserId: string;
      organizationId: string;
      purpose: string;
      status: string;
      targetRevision: number;
      revision: number;
    }[]
  >`
    select id, "projectId", "schoolApplicationId", "workerUserId",
      "organizationId", purpose, status, "targetRevision", revision
    from "SchoolCommercialAssignment"
  `;
  const assignment = requireDefined(
    assignments[0],
    "retained_request_checkpoint_assignment_mismatch"
  );
  requireCondition(
    assignments.length === 1 &&
      assignment.projectId === retainedProjectA.id &&
      assignment.schoolApplicationId === retainedSchoolA.id &&
      assignment.workerUserId === workerId &&
      assignment.organizationId === organization.id &&
      assignment.purpose === "school_preparation" &&
      assignment.status === "active" &&
      assignment.targetRevision === 1 &&
      assignment.revision === 2,
    "retained_request_checkpoint_assignment_mismatch"
  );

  const consents = await sql<
    {
      id: string;
      assignmentId: string;
      projectId: string;
      schoolApplicationId: string;
      ownerUserId: string;
      workerUserId: string;
      targetRevision: number;
      assignmentRevision: number;
      aiContextAllowed: boolean;
      status: string;
      revision: number;
      lastActorUserId: string;
    }[]
  >`
    select id, "assignmentId", "projectId", "schoolApplicationId", "ownerUserId",
      "workerUserId", "targetRevision", "assignmentRevision", "aiContextAllowed",
      status, revision, "lastActorUserId"
    from "SchoolCommercialPreparationConsent"
    where "assignmentId" = ${assignment.id}
  `;
  const withdrawnConsent = consents.find(
    (consent) => consent.status === "withdrawn"
  );
  const activeConsent = consents.find((consent) => consent.status === "active");
  requireCondition(
    consents.length === 2 &&
      withdrawnConsent?.projectId === retainedProjectA.id &&
      withdrawnConsent.schoolApplicationId === retainedSchoolA.id &&
      withdrawnConsent.ownerUserId === ownerId &&
      withdrawnConsent.workerUserId === workerId &&
      withdrawnConsent.targetRevision === 1 &&
      withdrawnConsent.assignmentRevision === 2 &&
      withdrawnConsent.aiContextAllowed === true &&
      withdrawnConsent.revision === 2 &&
      withdrawnConsent.lastActorUserId === ownerId &&
      activeConsent?.projectId === retainedProjectA.id &&
      activeConsent.schoolApplicationId === retainedSchoolA.id &&
      activeConsent.ownerUserId === ownerId &&
      activeConsent.workerUserId === workerId &&
      activeConsent.targetRevision === 1 &&
      activeConsent.assignmentRevision === 2 &&
      activeConsent.aiContextAllowed === false &&
      activeConsent.revision === 1 &&
      activeConsent.lastActorUserId === ownerId,
    "retained_request_checkpoint_consent_mismatch"
  );
  const retainedWithdrawnConsent = requireDefined(
    withdrawnConsent,
    "retained_request_checkpoint_consent_mismatch"
  );
  const retainedActiveConsent = requireDefined(
    activeConsent,
    "retained_request_checkpoint_consent_mismatch"
  );

  const [eventCounts] = await sql<
    { grants: number; withdrawals: number; linkedEvents: number }[]
  >`
    select
      count(*) filter (where "eventType" = 'granted')::int as grants,
      count(*) filter (where "eventType" = 'withdrawn')::int as withdrawals,
      count(*) filter (
        where "consentId" in (
          select "id" from "SchoolCommercialPreparationConsent"
          where "assignmentId" = ${assignment.id}
        )
      )::int as "linkedEvents"
    from "SchoolCommercialPreparationConsentEvent"
  `;
  requireCondition(
    eventCounts?.grants === 2 &&
      eventCounts.withdrawals === 1 &&
      eventCounts.linkedEvents === 3,
    "retained_request_checkpoint_event_mismatch"
  );

  const requests = await sql<
    {
      id: string;
      consentId: string;
      assignmentId: string;
      projectId: string;
      schoolApplicationId: string;
      targetRevision: number;
      requesterUserId: string;
      category: string;
      requestText: string;
      status: string;
      responseText: string | null;
    }[]
  >`
    select id, "consentId", "assignmentId", "projectId", "schoolApplicationId",
      "targetRevision", "requesterUserId", category, "requestText", status,
      "responseText"
    from "SchoolCommercialPreparationRequest"
    where "assignmentId" = ${assignment.id}
  `;
  const firstRequest = requests.find(
    (request) =>
      request.requestText ===
      "Please share any intake timing information you want the assigned staff member to review."
  );
  const currentRequest = requests.find(
    (request) =>
      request.requestText ===
      "Please confirm the intake timing under the current consent."
  );
  const retainedFirstRequest = requireDefined(
    firstRequest,
    "retained_request_checkpoint_request_mismatch"
  );
  const retainedCurrentRequest = requireDefined(
    currentRequest,
    "retained_request_checkpoint_request_mismatch"
  );
  requireCondition(
    requests.length === 2 &&
      firstRequest?.consentId === retainedWithdrawnConsent.id &&
      firstRequest.status === "open" &&
      firstRequest.responseText === null &&
      firstRequest.projectId === retainedProjectA.id &&
      firstRequest.schoolApplicationId === retainedSchoolA.id &&
      firstRequest.targetRevision === 1 &&
      firstRequest.requesterUserId === workerId &&
      currentRequest?.consentId === retainedActiveConsent.id &&
      currentRequest.status === "open" &&
      currentRequest.responseText === null &&
      currentRequest.projectId === retainedProjectA.id &&
      currentRequest.schoolApplicationId === retainedSchoolA.id &&
      currentRequest.targetRevision === 1 &&
      currentRequest.requesterUserId === workerId &&
      retainedFirstRequest.id !== retainedCurrentRequest.id,
    "retained_request_checkpoint_request_mismatch"
  );

  return {
    ownerId,
    otherOwnerId,
    workerId,
    unassignedWorkerId,
    projectId: retainedProjectA.id,
    otherProjectId: retainedProjectB.id,
    schoolId: retainedSchoolA.id,
    otherSchoolId: retainedSchoolB.id,
    organizationId: organization.id,
    assignmentId: assignment.id,
    firstRequestId: retainedFirstRequest.id,
    currentRequestId: retainedCurrentRequest.id,
  };
}

async function seedFixtures(
  sql: ReturnType<typeof postgres>
): Promise<AcceptanceIds> {
  const ids: AcceptanceIds = {
    ownerId: randomUUID(),
    otherOwnerId: randomUUID(),
    workerId: randomUUID(),
    unassignedWorkerId: randomUUID(),
    projectId: randomUUID(),
    otherProjectId: randomUUID(),
    schoolId: randomUUID(),
    otherSchoolId: randomUUID(),
    organizationId: randomUUID(),
    assignmentId: "",
    firstRequestId: "",
    currentRequestId: "",
  };
  const adminId = randomUUID();
  const organizationId = ids.organizationId;
  const registryOperationId = randomUUID();
  const stamp = new Date();
  const users = [
    [ids.ownerId, `m5-owner-${randomUUID()}@example.test`, "user"],
    [ids.otherOwnerId, `m5-other-owner-${randomUUID()}@example.test`, "user"],
    [ids.workerId, `m5-worker-${randomUUID()}@example.test`, "user"],
    [
      ids.unassignedWorkerId,
      `m5-unassigned-${randomUUID()}@example.test`,
      "user",
    ],
    [adminId, `m5-admin-${randomUUID()}@example.test`, "admin"],
  ] as const;

  await sql.begin(async (tx) => {
    for (const [id, email, role] of users) {
      await tx`
        insert into "User" ("id", "email", "password", "emailVerifiedAt", "role")
        values (${id}, ${email}, ${"x".repeat(64)}, ${stamp}, ${role})
      `;
    }
    await tx`
      insert into "StudyJourneyProject" ("id", "ownerUserId", "displayName")
      values
        (${ids.projectId}, ${ids.ownerId}, 'Synthetic M5 Project A'),
        (${ids.otherProjectId}, ${ids.otherOwnerId}, 'Synthetic M5 Project B')
    `;
    await tx`
      insert into "SchoolApplication" (
        "id", "projectId", "ownerUserId", "institutionName", "courseTitle"
      ) values
        (${ids.schoolId}, ${ids.projectId}, ${ids.ownerId}, 'Synthetic Institution A', 'Synthetic Course A'),
        (${ids.otherSchoolId}, ${ids.otherProjectId}, ${ids.otherOwnerId}, 'Synthetic Institution B', 'Synthetic Course B')
    `;
    const registryHash = createHash("sha256")
      .update("phase15-m5-synthetic-domestic-intake", "utf8")
      .digest("hex");
    await tx`
      insert into "CommercialRegistryOperation" (
        "id", "actorUserId", "operationKey", "requestSha256", "entityKind",
        "entityId", "entityRevision", "authorityCode", "snapshot", "createdAt"
      ) values (
        ${registryOperationId}, ${adminId}, ${`m5-${randomUUID()}`}, ${registryHash},
        'partner', ${organizationId}, 1, 'synthetic_test_fixture',
        ${JSON.stringify({ synthetic: true, kind: "domestic_intake" })}::jsonb,
        ${stamp}
      )
    `;
    await tx`
      insert into "CommercialPartnerOrganization" (
        "id", "kind", "displayName", "status", "revision", "createdByUserId",
        "lastOperationId", "createdAt", "updatedAt"
      ) values (
        ${organizationId}, 'domestic_intake', 'Synthetic Intake Organization',
        'active', 1, ${adminId}, ${registryOperationId}, ${stamp}, ${stamp}
      )
    `;
  });
  return ids;
}

async function expectPreparationError(
  operation: Promise<unknown>,
  code: CommercialPreparationError["code"]
) {
  try {
    await operation;
  } catch (error) {
    if (error instanceof CommercialPreparationError && error.code === code) {
      return;
    }
    throw new AcceptanceError("unexpected_preparation_rejection");
  }
  throw new AcceptanceError("expected_preparation_rejection_missing");
}

async function expectAssignmentError(
  operation: Promise<unknown>,
  code: SchoolCommercialRouteError["code"]
) {
  try {
    await operation;
  } catch (error) {
    if (error instanceof SchoolCommercialRouteError && error.code === code) {
      return;
    }
    throw new AcceptanceError("unexpected_assignment_rejection");
  }
  throw new AcceptanceError("expected_assignment_rejection_missing");
}

function requireId(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new AcceptanceError("readback_identity_missing");
  }
  return value;
}

function readBackInNewProcess(ids: AcceptanceIds) {
  const scriptPath = process.argv[1];
  requireCondition(scriptPath, "acceptance_script_path_missing");
  const child = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      resolve(scriptPath),
      "--readback",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 20_000,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        PHASE15_M5_OWNER_ID: ids.ownerId,
        PHASE15_M5_WORKER_ID: ids.workerId,
        PHASE15_M5_PROJECT_ID: ids.projectId,
        PHASE15_M5_SCHOOL_ID: ids.schoolId,
        PHASE15_M5_ASSIGNMENT_ID: ids.assignmentId,
        PHASE15_M5_OLD_REQUEST_ID: ids.firstRequestId,
        PHASE15_M5_CURRENT_REQUEST_ID: ids.currentRequestId,
      },
    }
  );
  requireCondition(
    !child.error && child.status === 0,
    "fresh_process_readback_failed"
  );
}

async function verifyReadback() {
  await verifyMigrationLedger();
  const sql = postgres(configuredConnection(), { max: 1, connect_timeout: 5 });
  try {
    await verifyIdentity(sql);
    const ownerId = requireId("PHASE15_M5_OWNER_ID");
    const workerId = requireId("PHASE15_M5_WORKER_ID");
    const projectId = requireId("PHASE15_M5_PROJECT_ID");
    const schoolId = requireId("PHASE15_M5_SCHOOL_ID");
    const assignmentId = requireId("PHASE15_M5_ASSIGNMENT_ID");
    const oldRequestId = requireId("PHASE15_M5_OLD_REQUEST_ID");
    const currentRequestId = requireId("PHASE15_M5_CURRENT_REQUEST_ID");
    const service = createCommercialPreparationService(
      createPostgresCommercialPreparationStore()
    );
    const customer = await service.readForCustomer(
      ownerId,
      projectId,
      schoolId
    );
    const worker = await service.workerRead(workerId, { assignmentId });
    const oldRequest = customer.requests.find(
      (item) => item.requestId === oldRequestId
    );
    const currentRequest = customer.requests.find(
      (item) => item.requestId === currentRequestId
    );
    requireCondition(
      customer.consent === "active" &&
        customer.requests.length === 2 &&
        oldRequest?.status === "open" &&
        oldRequest.canRespond === false &&
        currentRequest?.status === "response_received" &&
        currentRequest.responseProvenance === "customer_submitted_unverified" &&
        currentRequest.responseText === RESPONSE_TEXT &&
        worker.requests.length === 1 &&
        worker.requests[0]?.requestId === currentRequestId &&
        worker.requests[0]?.responseProvenance ===
          "customer_submitted_unverified" &&
        worker.requests[0]?.responseText === RESPONSE_TEXT,
      "fresh_process_business_readback_mismatch"
    );
    console.log("M5 fresh-process PostgreSQL readback PASS");
  } finally {
    await closeLazyDatabase();
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }
}

async function resumeAfterCurrentRequests() {
  stage = "runner_identity_and_migration_ledger";
  await verifyMigrationLedger();
  const sql = postgres(configuredConnection(), { max: 1, connect_timeout: 5 });
  let sqlEnded = false;
  try {
    await verifyIdentity(sql);
    stage = "retained_current_requests_checkpoint";
    const ids = await loadRetainedCurrentRequestsCheckpoint(sql);
    const preparation = createCommercialPreparationService(
      createPostgresCommercialPreparationStore()
    );

    stage = "withdrawn_generation_reply_denial";
    await expectPreparationError(
      preparation.customerAction(ids.ownerId, ids.projectId, ids.schoolId, {
        action: "respond",
        requestId: ids.firstRequestId,
        responseText: "This withdrawn request must remain unanswered.",
        operationKey: randomUUID(),
      }),
      "consent_required"
    );
    const customerView = await preparation.readForCustomer(
      ids.ownerId,
      ids.projectId,
      ids.schoolId
    );
    const oldRequest = customerView.requests.find(
      (request) => request.requestId === ids.firstRequestId
    );
    const currentRequest = customerView.requests.find(
      (request) => request.requestId === ids.currentRequestId
    );
    requireCondition(
      customerView.consent === "active" &&
        customerView.requests.length === 2 &&
        oldRequest?.status === "open" &&
        oldRequest.canRespond === false &&
        currentRequest?.status === "open" &&
        currentRequest.canRespond === true,
      "retained_customer_history_mismatch"
    );

    stage = "current_request_customer_response";
    await preparation.customerAction(ids.ownerId, ids.projectId, ids.schoolId, {
      action: "respond",
      requestId: ids.currentRequestId,
      responseText: RESPONSE_TEXT,
      operationKey: randomUUID(),
    });
    const workerReadback = await preparation.workerRead(ids.workerId, {
      assignmentId: ids.assignmentId,
    });
    requireCondition(
      workerReadback.requests.length === 1 &&
        workerReadback.requests[0]?.requestId === ids.currentRequestId &&
        workerReadback.requests[0]?.status === "response_received" &&
        workerReadback.requests[0]?.responseText === RESPONSE_TEXT &&
        workerReadback.requests[0]?.responseProvenance ===
          "customer_submitted_unverified",
      "worker_reply_readback_mismatch"
    );

    stage = "business_state_readback";
    const schools = await sql<
      {
        id: string;
        projectId: string;
        institutionName: string;
        courseTitle: string;
        status: string;
        sourceStatus: string;
        revision: number;
      }[]
    >`
      select id, "projectId", "institutionName", "courseTitle", status,
        "sourceStatus", revision
      from "SchoolApplication"
      where id = ${ids.schoolId} or id = ${ids.otherSchoolId}
    `;
    const schoolA = schools.find((school) => school.id === ids.schoolId);
    const schoolB = schools.find((school) => school.id === ids.otherSchoolId);
    const [truth] = await sql<
      {
        packageCount: number;
        requestCount: number;
        consentEventCount: number;
      }[]
    >`
      select
        (select count(*)::int from "SchoolApplicationPackage") as "packageCount",
        (select count(*)::int from "SchoolCommercialPreparationRequest") as "requestCount",
        (select count(*)::int from "SchoolCommercialPreparationConsentEvent") as "consentEventCount"
    `;
    requireCondition(
      schoolA?.projectId === ids.projectId &&
        schoolA.institutionName === "Synthetic Institution A" &&
        schoolA.courseTitle === "Synthetic Course A" &&
        schoolA.status === "draft" &&
        schoolA.sourceStatus === "unverified_customer_declared" &&
        schoolA.revision === 1 &&
        schoolB?.projectId === ids.otherProjectId &&
        schoolB.institutionName === "Synthetic Institution B" &&
        schoolB.courseTitle === "Synthetic Course B" &&
        schoolB.status === "draft" &&
        schoolB.sourceStatus === "unverified_customer_declared" &&
        schoolB.revision === 1 &&
        truth?.packageCount === 0 &&
        truth.requestCount === 2 &&
        truth.consentEventCount === 3,
      "business_state_or_school_isolation_mismatch"
    );

    await closeLazyDatabase();
    await sql.end({ timeout: 2 });
    sqlEnded = true;
    stage = "fresh_process_readback";
    readBackInNewProcess(ids);
    console.log(
      JSON.stringify({
        status: "PASS",
        scenario:
          "M5 synthetic PostgreSQL staff/customer preparation lifecycle",
        resumedFrom: "two-open-request-post-reconsent-checkpoint",
        assignment: "active_exact_target",
        consentGenerations: 2,
        requests: 2,
        customerReply: "persisted_unverified",
        applicationChanged: false,
        packageCreated: false,
        schoolBUnchanged: true,
        freshProcessReadback: "PASS",
      })
    );
  } finally {
    await closeLazyDatabase();
    if (!sqlEnded) {
      await sql.end({ timeout: 2 }).catch(() => undefined);
    }
  }
}

async function runAcceptance(resumeAfterInitialConsent: boolean) {
  // Check the migration ledger before opening the Runner connection. The
  // Migrator's competing-session guard must see only its own backend; opening
  // the Runner pool first would make this process look like an outsider.
  stage = "runner_identity_and_migration_ledger";
  await verifyMigrationLedger();
  const sql = postgres(configuredConnection(), { max: 1, connect_timeout: 5 });
  let sqlEnded = false;
  try {
    await verifyIdentity(sql);
    let ids: AcceptanceIds;
    let retainedCheckpoint:
      | Awaited<ReturnType<typeof loadRetainedInitialConsentCheckpoint>>
      | undefined;
    if (resumeAfterInitialConsent) {
      stage = "retained_initial_consent_checkpoint";
      retainedCheckpoint = await loadRetainedInitialConsentCheckpoint(sql);
      ids = retainedCheckpoint.ids;
    } else {
      stage = "empty_synthetic_database_guard";
      await assertBusinessTablesEmpty(sql);
      stage = "synthetic_fixture_creation";
      ids = await seedFixtures(sql);
    }

    const assignmentService = createSchoolCommercialAssignmentService(
      createPostgresSchoolCommercialAssignmentStore()
    );
    if (!retainedCheckpoint) {
      stage = "m4_exact_assignment_creation";
      const proposal = await assignmentService.write(ids.ownerId, {
        action: "propose",
        projectId: ids.projectId,
        schoolApplicationId: ids.schoolId,
        expectedProjectRevision: 1,
        operationKey: `m5-propose-${randomUUID()}`,
        workerUserId: ids.workerId,
        organizationId: ids.organizationId,
        purpose: "school_preparation",
        expectedTargetRevision: 1,
      });
      requireCondition(
        proposal.assignment.status === "pending",
        "assignment_not_pending"
      );
      ids.assignmentId = proposal.assignment.assignmentId;
      const accepted = await assignmentService.write(ids.workerId, {
        action: "accept",
        projectId: ids.projectId,
        schoolApplicationId: ids.schoolId,
        expectedProjectRevision: 2,
        operationKey: `m5-accept-${randomUUID()}`,
        assignmentId: ids.assignmentId,
        expectedAssignmentRevision: 1,
      });
      requireCondition(
        accepted.assignment.status === "active" &&
          accepted.assignment.sourceValidity === "current" &&
          accepted.assignment.targetRevision === 1,
        "assignment_not_current"
      );
    }

    let generatedContext: unknown;
    const preparation = createCommercialPreparationService(
      createPostgresCommercialPreparationStore(),
      {
        contextualProviderEnabled: () => true,
        generateSuggestion(input) {
          generatedContext = input.context;
          return Promise.resolve(
            "Please share any intake timing information you want the assigned staff member to review."
          );
        },
      }
    );
    if (!retainedCheckpoint) {
      stage = "m5_authorization_negative_checks";
      await expectPreparationError(
        preparation.workerAction(ids.workerId, {
          assignmentId: ids.assignmentId,
          expectedTargetRevision: 1,
          category: "intake_clarification",
          requestText: "Please confirm the intake timing.",
          operationKey: randomUUID(),
        }),
        "consent_required"
      );
      await expectPreparationError(
        preparation.readForCustomer(
          ids.otherOwnerId,
          ids.projectId,
          ids.schoolId
        ),
        "not_found"
      );
      await expectPreparationError(
        preparation.readForCustomer(
          ids.ownerId,
          ids.otherProjectId,
          ids.otherSchoolId
        ),
        "not_found"
      );
      await expectPreparationError(
        preparation.readForCustomer(
          ids.ownerId,
          ids.projectId,
          ids.otherSchoolId
        ),
        "not_found"
      );
      await expectPreparationError(
        preparation.workerRead(ids.unassignedWorkerId, {
          assignmentId: ids.assignmentId,
        }),
        "not_found"
      );
      await expectAssignmentError(
        assignmentService.read({
          actorUserId: ids.otherOwnerId,
          projectId: ids.projectId,
          schoolApplicationId: ids.schoolId,
          assignmentId: ids.assignmentId,
        }),
        "not_found"
      );
    }

    stage = "first_consent_and_contextual_suggestion";
    const firstConsent =
      retainedCheckpoint?.firstConsent ??
      (await preparation.customerAction(
        ids.ownerId,
        ids.projectId,
        ids.schoolId,
        {
          action: "grant_consent",
          assignmentId: ids.assignmentId,
          expectedTargetRevision: 1,
          aiContextAllowed: true,
          operationKey: randomUUID(),
        }
      ));
    requireCondition(
      firstConsent.action === "grant_consent",
      "consent_grant_failed"
    );
    const suggestion = await preparation.suggestRequest(ids.workerId, {
      assignmentId: ids.assignmentId,
      language: "en",
    });
    requireCondition(
      suggestion.source === "ai" &&
        generatedContext !== undefined &&
        !JSON.stringify(generatedContext).includes(ids.ownerId) &&
        !JSON.stringify(generatedContext).includes(ids.projectId),
      "bounded_suggestion_context_mismatch"
    );
    const firstRequest = await preparation.workerAction(ids.workerId, {
      assignmentId: ids.assignmentId,
      expectedTargetRevision: 1,
      category: suggestion.category,
      requestText: suggestion.requestText,
      operationKey: randomUUID(),
    });
    ids.firstRequestId = firstRequest.requestId;
    await expectPreparationError(
      preparation.workerAction(ids.workerId, {
        assignmentId: ids.assignmentId,
        expectedTargetRevision: 1,
        category: suggestion.category,
        requestText: "Duplicate outstanding synthetic request.",
        operationKey: randomUUID(),
      }),
      "duplicate_outstanding_request"
    );

    const firstCustomerView = await preparation.readForCustomer(
      ids.ownerId,
      ids.projectId,
      ids.schoolId
    );
    const firstCustomerRequest = firstCustomerView.requests.find(
      (request) => request.requestId === ids.firstRequestId
    );
    requireCondition(
      firstCustomerRequest?.canRespond === true,
      "customer_request_unavailable"
    );
    stage = "withdrawal_and_reconsent";
    await preparation.customerAction(ids.ownerId, ids.projectId, ids.schoolId, {
      action: "withdraw_consent",
      consentId: firstConsent.consentId,
      expectedConsentRevision: firstConsent.revision,
      operationKey: randomUUID(),
    });
    const withdrawnWorker = await preparation.workerRead(ids.workerId, {
      assignmentId: ids.assignmentId,
    });
    requireCondition(
      withdrawnWorker.consent === "withdrawn" &&
        withdrawnWorker.requests.length === 0,
      "withdrawn_consent_retained_worker_access"
    );

    const secondConsent = await preparation.customerAction(
      ids.ownerId,
      ids.projectId,
      ids.schoolId,
      {
        action: "grant_consent",
        assignmentId: ids.assignmentId,
        expectedTargetRevision: 1,
        aiContextAllowed: false,
        operationKey: randomUUID(),
      }
    );
    requireCondition(
      secondConsent.action === "grant_consent" &&
        secondConsent.consentId !== firstConsent.consentId,
      "new_consent_not_created"
    );
    stage = "new_consent_request_and_customer_reply";
    const currentRequest = await preparation.workerAction(ids.workerId, {
      assignmentId: ids.assignmentId,
      expectedTargetRevision: 1,
      category: suggestion.category,
      requestText:
        "Please confirm the intake timing under the current consent.",
      operationKey: randomUUID(),
    });
    ids.currentRequestId = currentRequest.requestId;
    requireCondition(
      currentRequest.requestId !== ids.firstRequestId,
      "new_request_replayed_old_record"
    );
    await expectPreparationError(
      preparation.customerAction(ids.ownerId, ids.projectId, ids.schoolId, {
        action: "respond",
        requestId: ids.firstRequestId,
        responseText: "This withdrawn request must remain unanswered.",
        operationKey: randomUUID(),
      }),
      "consent_required"
    );
    const secondCustomerView = await preparation.readForCustomer(
      ids.ownerId,
      ids.projectId,
      ids.schoolId
    );
    const oldRequest = secondCustomerView.requests.find(
      (request) => request.requestId === ids.firstRequestId
    );
    const currentCustomerRequest = secondCustomerView.requests.find(
      (request) => request.requestId === ids.currentRequestId
    );
    requireCondition(
      oldRequest?.status === "open" &&
        oldRequest.canRespond === false &&
        currentCustomerRequest?.canRespond === true,
      "consent_generation_history_mismatch"
    );
    await preparation.customerAction(ids.ownerId, ids.projectId, ids.schoolId, {
      action: "respond",
      requestId: ids.currentRequestId,
      responseText: RESPONSE_TEXT,
      operationKey: randomUUID(),
    });
    const workerReadback = await preparation.workerRead(ids.workerId, {
      assignmentId: ids.assignmentId,
    });
    requireCondition(
      workerReadback.requests.length === 1 &&
        workerReadback.requests[0]?.requestId === ids.currentRequestId &&
        workerReadback.requests[0]?.responseText === RESPONSE_TEXT &&
        workerReadback.requests[0]?.responseProvenance ===
          "customer_submitted_unverified",
      "worker_reply_readback_mismatch"
    );

    stage = "business_state_readback";
    const [truth] = await sql<
      {
        applicationStatus: string;
        sourceStatus: string;
        packageCount: number;
        requestCount: number;
        consentEventCount: number;
      }[]
    >`
      select s.status as "applicationStatus", s."sourceStatus" as "sourceStatus",
        (select count(*)::int from "SchoolApplicationPackage" p where p."projectId" = ${ids.projectId} and p."schoolApplicationId" = ${ids.schoolId}) as "packageCount",
        (select count(*)::int from "SchoolCommercialPreparationRequest" r where r."projectId" = ${ids.projectId} and r."schoolApplicationId" = ${ids.schoolId}) as "requestCount",
        (select count(*)::int from "SchoolCommercialPreparationConsentEvent" e where e."projectId" = ${ids.projectId} and e."schoolApplicationId" = ${ids.schoolId}) as "consentEventCount"
      from "SchoolApplication" s where s."id" = ${ids.schoolId} and s."projectId" = ${ids.projectId}
    `;
    requireCondition(
      truth?.applicationStatus === "draft" &&
        truth.sourceStatus === "unverified_customer_declared" &&
        truth.packageCount === 0 &&
        truth.requestCount === 2 &&
        truth.consentEventCount === 3,
      "false_business_state_or_durable_state_mismatch"
    );

    await closeLazyDatabase();
    await sql.end({ timeout: 2 });
    sqlEnded = true;
    stage = "fresh_process_readback";
    readBackInNewProcess(ids);
    console.log(
      JSON.stringify({
        status: "PASS",
        scenario:
          "M5 synthetic PostgreSQL staff/customer preparation lifecycle",
        assignment: "active_exact_target",
        consentGenerations: 2,
        requests: 2,
        customerReply: "persisted_unverified",
        applicationChanged: false,
        packageCreated: false,
        freshProcessReadback: "PASS",
      })
    );
  } finally {
    await closeLazyDatabase();
    if (!sqlEnded) {
      await sql.end({ timeout: 2 }).catch(() => undefined);
    }
  }
}

async function main() {
  try {
    if (process.argv.includes("--readback")) {
      stage = "fresh_process_readback";
      await verifyReadback();
      return;
    }
    if (process.argv.includes("--resume-after-current-requests")) {
      await resumeAfterCurrentRequests();
      return;
    }
    stage = "synthetic_postgres_acceptance";
    await runAcceptance(
      process.argv.includes("--resume-after-initial-consent")
    );
  } catch (error) {
    const candidate = error as {
      code?: unknown;
      name?: unknown;
      diagnostic?: AcceptanceError["diagnostic"];
    };
    const code =
      typeof candidate.code === "string" &&
      /^[a-z0-9_]{1,64}$|^[0-9A-Z]{5}$/u.test(candidate.code)
        ? candidate.code
        : candidate.name === "AssertionError"
          ? "assertion_failed"
          : "unexpected_error";
    console.error(
      JSON.stringify({
        status: "FAIL",
        stage,
        code,
        ...(candidate.diagnostic ? { diagnostic: candidate.diagnostic } : {}),
      })
    );
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error(
    JSON.stringify({ status: "FAIL", stage, code: "acceptance_entry_failed" })
  );
  process.exitCode = 1;
});
