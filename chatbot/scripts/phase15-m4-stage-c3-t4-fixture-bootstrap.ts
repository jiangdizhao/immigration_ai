/**
 * Phase 15 M4 / Stage C3 / T4 synthetic prerequisite fixture.
 * Owner-host only. Use with node --conditions=react-server --import tsx.
 * Modes: inspect (read-only), seed (ONE explicit write attempt), verify (read-only).
 * This is NOT full T4 acceptance. Never retry seed; retain partial state.
 * No real external transport, production authority, payment or provider event.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import postgres from "postgres";
import { createProjectFoundationRepository } from "@/lib/db/project-foundation";
import { createProjectStaffAssignmentRepository } from "@/lib/db/project-staff-assignment-repository";
import { closeLazyDatabase } from "@/lib/db/runtime-client";
import { createServiceEngagementRepository } from "@/lib/db/service-engagement-repository";
import { createPostgresSchoolApplicationReferenceResolver, createPostgresSchoolApplicationStore } from "@/lib/school-applications/postgres-repository";
import { createSchoolApplicationService } from "@/lib/school-applications/service";
import { hashServiceEngagementOperationRequest } from "@/lib/service-engagement/policy";

const ROOT = "/home/rico/immigration_ai";
const LAB = `${ROOT}/.local-acceptance/phase15-m4/acceptance-lab`;
const DB = "immigration_ai_phase15_m4_acceptance_lab";
const SID = "7713271070106139274";
const SOCKET = "/tmp/phase15-m4-acceptance-socket";
const PORT = 55458;
const RUNNER = "phase15_m4_acceptance_runner";
const BASE = "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60";
const BRANCH = "phase15-guided-project-workflows";
const PLAN_SHA = "f198bb72c98ac83fe85d896e7d66b55d06bee412ccce8f924b0ba0c65c13f540";
const SOURCE_SHA = "24b993752376eb2751bcfd8e1b404e6bf26341ab277fb541f7839a27a7b597cd";
const CHECKPOINT = `${LAB}/STAGE_C3_T4_FIXTURE_STATE.json`;
const RESUME_MARKER = `${LAB}/STAGE_C3_T4_RESUME_ATTEMPT.json`;
const APPROVAL = `approve-stage-c3-t4-synthetic-fixture:${DB}:${SID}`;
const RESUME_APPROVAL = `approve-stage-c3-t4-checkpoint-resume:${DB}:${SID}`;
const MARKER = "P15 M4 C3 Synthetic T4 ";
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

type Db = ReturnType<typeof postgres>;
type Checkpoint = {
  record: "STAGE_C3_T4_FIXTURE";
  status: string;
  runId: string;
  ownerId: string;
  adminId: string;
  staffId: string;
  projectId: string | null;
  schoolId: string | null;
  schoolRevision: number | null;
  packageId: string | null;
  stage: string;
  database: string;
  systemIdentifier: string;
};
const op = (run: string, action: string) => `m4c3-${run}-${action}`;
const mail = (role: string, run: string) => `m4c3-${role}-${run}@example.test`;
function stop(code: string): never { throw new Error(code); }
function git(args: string[]) { return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", timeout: 8000 }).trim(); }
function requireExactFile(stat: Awaited<ReturnType<typeof lstat>>, name: string) {
  if (!stat.isFile() || stat.isSymbolicLink() || (Number(stat.mode) & 0o777) !== 0o600 || stat.uid !== process.getuid?.()) {
    stop(`private_file_invalid_${name}`);
  }
}
async function privateJson(name: string): Promise<Record<string, unknown>> {
  const path = `${LAB}/${name}`;
  requireExactFile(await lstat(path), name);
  const data = JSON.parse(await readFile(path, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) stop(`invalid_evidence_${name}`);
  return data;
}
function splitPgpass(line: string): string[] | null {
  const result: string[] = []; let field = ""; let escaped = false;
  for (const c of line) {
    if (escaped) { field += c; escaped = false; }
    else if (c === "\\") escaped = true;
    else if (c === ":") { result.push(field); field = ""; }
    else field += c;
  }
  result.push(field);
  return result.length === 5 ? result : null;
}
async function runnerPassword() {
  const file = `${LAB}/acceptance.pgpass`;
  requireExactFile(await lstat(file), "acceptance.pgpass");
  const lines = (await readFile(file, "utf8")).split(/\r?\n/u).map(splitPgpass).filter((x): x is string[] => x !== null);
  const entries = lines.filter(x => x[0] === SOCKET && x[1] === String(PORT) && x[2] === DB && x[3] === RUNNER);
  if (entries.length !== 1 || !entries[0]?.[4]) stop("exact_runner_credential_required");
  return entries[0][4];
}
async function checkSources() {
  if (userInfo().username !== "rico" || process.getuid?.() === 0 || resolve(process.cwd()) !== `${ROOT}/chatbot`) stop("wrong_host_user_or_directory");
  if (process.env.NODE_ENV !== "test") stop("NODE_ENV_test_required_before_module_import");
  if (git(["branch", "--show-current"]) !== BRANCH || git(["rev-parse", "HEAD"]) !== BASE) stop("git_branch_or_commit_mismatch");
  for (const key of ["POSTGRES_URL", "DATABASE_URL", "PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGUSERNAME", "PGPASSWORD", "PGPASSFILE", "PGSERVICE", "PGSERVICEFILE"]) {
    if (process.env[key] !== undefined) stop("unexpected_database_environment");
  }
  const b3 = await privateJson("STAGE_B3_VERIFICATION.json");
  if (b3.result !== "MIGRATION_VERIFICATION_PASS" || (b3.identity as Record<string, unknown> | undefined)?.database !== DB ||
      String((b3.identity as Record<string, unknown> | undefined)?.systemIdentifier) !== SID ||
      (b3.schemaCounts as Record<string, unknown> | undefined)?.ledgerRows !== 57 ||
      (b3.source as Record<string, unknown> | undefined)?.sourcesSha256 !== SOURCE_SHA) stop("b3_frozen_evidence_mismatch");
  const c2 = await privateJson("STAGE_C2_GRANT_PASS.json");
  if (c2.result !== "STAGE_C2_SCOPED_GRANTS_COMMITTED" || c2.database !== DB ||
      c2.systemIdentifier !== SID || c2.planSha256 !== PLAN_SHA || c2.businessFixturesWritten !== false) stop("c2_grants_evidence_mismatch");
  const controldata = execFileSync("/usr/lib/postgresql/17/bin/pg_controldata", ["-D", `${LAB}/pgdata`], {encoding:"utf8", timeout:8000});
  if (!controldata.includes(`Database system identifier:           ${SID}`)) stop("on_disk_system_id_mismatch");
}
function connectBootstrap(): Db {
  return postgres({ host: SOCKET, port: PORT, database: DB, username: "rico", password: "", max: 1, prepare: false, connect_timeout: 5, connection: { application_name: "phase15_m4_c3_t4_bootstrap_guard" }});
}
function connectRunner(password: string): Db {
  return postgres({ host: SOCKET, port: PORT, database: DB, username: RUNNER, password, max: 1, prepare: false, connect_timeout: 5, connection: { application_name: "phase15_m4_c3_t4_fixture" }});
}
async function checkLive(bootstrap: Db, runner: Db, expectEmpty: boolean) {
  const [identity] = await bootstrap`select current_database() as database, current_user as role, system_identifier::text as "systemId", current_setting('port') as port, current_setting('unix_socket_directories') as socket, current_setting('listen_addresses') as tcp, inet_server_addr() as address from pg_control_system()`;
  if (identity?.database !== DB || identity?.role !== "rico" || identity?.systemId !== SID || identity?.port !== String(PORT) || identity?.socket !== SOCKET || identity?.tcp !== "" || identity?.address !== null) stop("live_bootstrap_identity_mismatch");
  const [runnerState] = await runner`select current_user as role, current_database() as database, current_setting('port') as port, inet_server_addr() as address`;
  if (runnerState?.role !== RUNNER || runnerState?.database !== DB || runnerState?.port !== String(PORT) || runnerState?.address !== null) stop("live_runner_identity_mismatch");
  const [permissions] = await runner`select has_schema_privilege(current_user, 'public', 'USAGE') as usage, has_schema_privilege(current_user, 'public', 'CREATE') as create, has_table_privilege(current_user, 'public."User"', 'INSERT') as user_insert, has_table_privilege(current_user, 'public."StudyJourneyProject"', 'INSERT') as project_insert, has_table_privilege(current_user, 'public."SchoolApplication"', 'INSERT') as school_insert, has_table_privilege(current_user, 'public."Chat"', 'SELECT') as chat_select, has_table_privilege(current_user, 'public."User"', 'DELETE') as user_delete`;
  if (permissions?.usage !== true || permissions?.create !== false || permissions?.user_insert !== true || permissions?.project_insert !== true || permissions?.school_insert !== true || permissions?.chat_select !== false || permissions?.user_delete !== false) stop("stage_c2_runner_grants_mismatch");
  const [ledger] = await bootstrap`select count(*)::int as count from drizzle.__drizzle_migrations`;
  if (ledger?.count !== 57) stop("migration_ledger_count_drift");
  const [fixtureCounts] = await runner`select (select count(*)::int from "User") as users, (select count(*)::int from "StudyJourneyProject") as projects, (select count(*)::int from "SchoolApplication") as schools, (select count(*)::int from "ServiceEngagement") as engagements, (select count(*)::int from "SubmissionPackage") as packages`;
  if (expectEmpty && [fixtureCounts?.users, fixtureCounts?.projects, fixtureCounts?.schools, fixtureCounts?.engagements, fixtureCounts?.packages].some(x => x !== 0)) stop("expected_empty_synthetic_scope_drift");
  return fixtureCounts;
}
async function writeCheckpoint(value: Checkpoint, exclusive = false) {
  if (exclusive) {
    const handle = await open(CHECKPOINT, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(value, null, 2) + "\n"); await handle.sync(); } finally { await handle.close(); }
    return;
  }
  const temp = `${CHECKPOINT}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", {mode: 0o600, flag: "wx"});
  await rename(temp, CHECKPOINT);
}
async function readCheckpoint(): Promise<Checkpoint> {
  requireExactFile(await lstat(CHECKPOINT), "STAGE_C3_T4_FIXTURE_STATE.json");
  const x = JSON.parse(await readFile(CHECKPOINT, "utf8")) as Checkpoint;
  if (x.record !== "STAGE_C3_T4_FIXTURE" || x.database !== DB || x.systemIdentifier !== SID || !uuidRe.test(x.runId) || !uuidRe.test(x.ownerId)) stop("checkpoint_identity_mismatch");
  return x;
}
async function verifyFixture(runner: Db, checkpoint: Checkpoint) {
  if (checkpoint.status !== "seed_complete" || !checkpoint.projectId || !checkpoint.schoolId || !checkpoint.packageId) stop("fixture_not_complete_do_not_retry");
  const [users] = await runner`select count(*)::int as count from "User" where id in (${checkpoint.ownerId}, ${checkpoint.adminId}, ${checkpoint.staffId})`;
  const [project] = await runner`select id, "ownerUserId", "displayName", status, revision from "StudyJourneyProject" where id=${checkpoint.projectId}`;
  const [school] = await runner`select id, "projectId", "ownerUserId", status, revision, "institutionId", "catalogRecordClass" from "SchoolApplication" where id=${checkpoint.schoolId}`;
  const [pkg] = await runner`select id, version, status, "applicationId" from "SchoolApplicationPackage" where id=${checkpoint.packageId}`;
  const [staff] = await runner`select count(*)::int as count from "ProjectStaffAssignment" where "projectId"=${checkpoint.projectId} and "staffUserId"=${checkpoint.staffId} and status='active'`;
  const [intent] = await runner`select count(*)::int as count from "ProjectServiceIntent" where "projectId"=${checkpoint.projectId} and "schoolApplicationId"=${checkpoint.schoolId} and intent='managed_requested'`;
  const [projectOps] = await runner`select count(*)::int as count from "ProjectOperation" where "operationId" like ${`m4c3-${checkpoint.runId}-%`}`;
  const [schoolOps] = await runner`select count(*)::int as count from "SchoolApplicationOperation" where "operationId" like ${`m4c3-${checkpoint.runId}-%`}`;
  const [intentEvent] = await runner`select count(*)::int as count from "ProjectServiceIntentEvent" where "projectId"=${checkpoint.projectId}`;
  if (users?.count !== 3 || project?.ownerUserId !== checkpoint.ownerId || project?.displayName !== `${MARKER}${checkpoint.runId}` || project?.status !== "active" ||
      school?.projectId !== checkpoint.projectId || school?.ownerUserId !== checkpoint.ownerId || school?.status !== "package_prepared" || school?.institutionId !== `m4c3-inst-${checkpoint.runId}` || school?.catalogRecordClass !== "SYNTHETIC" ||
      pkg?.status !== "current" || pkg?.applicationId !== checkpoint.schoolId || staff?.count !== 1 || intent?.count !== 1 || projectOps?.count !== 5 || schoolOps?.count !== 2 || intentEvent?.count !== 1) stop("fixture_readback_mismatch");
  return { projectRevision: Number(project?.revision), schoolRevision: Number(school?.revision), packageVersion: Number(pkg?.version) };
}
async function seed(runner: Db, password: string, checkpoint: Checkpoint) {
  const runId = checkpoint.runId;
  // Prerequisite identities are synthetic. The business transitions below go through real services.
  checkpoint.stage = "synthetic_user_insert_started"; await writeCheckpoint(checkpoint);
  await runner.begin(async tx => {
    await tx`insert into "User" ("id", "email", "role", "emailVerifiedAt") values
      (${checkpoint.ownerId}, ${mail("owner", runId)}, 'user', now()),
      (${checkpoint.adminId}, ${mail("admin", runId)}, 'admin', now()),
      (${checkpoint.staffId}, ${mail("staff", runId)}, 'lawyer', now())`;
  });
  checkpoint.stage = "users_committed"; await writeCheckpoint(checkpoint);
  await continueAfterUsers(runner, password, checkpoint);
}

/** Continue strictly after the already committed synthetic User insert. */
async function continueAfterUsers(runner: Db, password: string, checkpoint: Checkpoint) {
  const runId = checkpoint.runId;
  // Service repositories use the same exact Runner credentials; no new authority.
  process.env.POSTGRES_URL = `postgres:///${DB}`;
  process.env.PGHOST = SOCKET;
  process.env.PGPORT = String(PORT);
  process.env.PGUSER = RUNNER;
  process.env.PGPASSWORD = password;
  process.env.PGOPTIONS = "-c statement_timeout=30000 -c lock_timeout=4000";
  checkpoint.stage = "project_service_called"; await writeCheckpoint(checkpoint);
  const projectCreated = await createProjectFoundationRepository().createProject({ actorUserId: checkpoint.ownerId, operationId: op(runId, "project"), displayName: `${MARKER}${runId}` });
  checkpoint.projectId = projectCreated.project.id;
  checkpoint.stage = "project_service_committed"; await writeCheckpoint(checkpoint);
  const staffService = createProjectStaffAssignmentRepository();
  checkpoint.stage = "staff_assignment_started"; await writeCheckpoint(checkpoint);
  await staffService.propose({ actorUserId: checkpoint.adminId, operationId: op(runId, "staff-propose"), projectId: checkpoint.projectId, staffUserId: checkpoint.staffId });
  const proposed = (await staffService.listOwnerAssignments({ actorUserId: checkpoint.ownerId, projectId: checkpoint.projectId })).find(x => x.staffUserId === checkpoint.staffId);
  assert.ok(proposed, "synthetic_staff_proposal_missing");
  await staffService.transition({ action: "owner_approve", actorUserId: checkpoint.ownerId, assignmentId: proposed.assignmentId, expectedProjectRevision: proposed.expectedProjectRevision, noticeVersion: proposed.noticeVersion, operationId: op(runId, "staff-owner-approve"), projectId: checkpoint.projectId, proposalSha256: proposed.proposalSha256 });
  const approved = (await staffService.listOwnerAssignments({ actorUserId: checkpoint.ownerId, projectId: checkpoint.projectId })).find(x => x.assignmentId === proposed.assignmentId);
  assert.ok(approved, "synthetic_staff_approval_missing");
  await staffService.transition({ action: "lawyer_accept", actorUserId: checkpoint.staffId, assignmentId: approved.assignmentId, expectedProjectRevision: approved.expectedProjectRevision, operationId: op(runId, "staff-lawyer-accept"), projectId: checkpoint.projectId });
  checkpoint.stage = "staff_assignment_committed"; await writeCheckpoint(checkpoint);
  const school = createSchoolApplicationService({
    catalogResolver: { resolve(input) { return Promise.resolve({ status: "resolved" as const, recordClass: "SYNTHETIC" as const,
      institutionId: input.institutionId ?? `m4c3-inst-${runId}`, institutionName: "M4 C3 Synthetic School",
      courseId: input.courseId ?? `course-${runId}`, courseTitle: "Synthetic T4 Course",
      deliveryId: input.deliveryId, intakeId: input.intakeId, intakeLabel: input.intakeId ? "Synthetic intake" : null,
      snapshotToken: `synthetic-catalog-${runId}` }); } },
    referenceResolver: createPostgresSchoolApplicationReferenceResolver(), store: createPostgresSchoolApplicationStore(),
  });
  checkpoint.stage = "school_creation_started"; await writeCheckpoint(checkpoint);
  const created = await school.create({ actorUserId: checkpoint.ownerId, projectId: checkpoint.projectId, operationId: op(runId, "school-create"), institutionName: "M4 C3 Synthetic School", institutionId: `m4c3-inst-${runId}`, courseTitle: "Synthetic T4 Course", courseId: `course-${runId}`, intakeLabel: "Synthetic intake" });
  checkpoint.schoolId = created.application.applicationId;
  checkpoint.schoolRevision = created.application.revision;
  checkpoint.stage = "school_created"; await writeCheckpoint(checkpoint);
  const packageBuilt = await school.buildPackage({ actorUserId: checkpoint.ownerId, projectId: checkpoint.projectId, applicationId: checkpoint.schoolId, expectedRevision: checkpoint.schoolRevision, operationId: op(runId, "school-package") });
  assert.equal(packageBuilt.package.usable, true, "synthetic_m5_package_not_usable");
  checkpoint.packageId = packageBuilt.package.packageId;
  checkpoint.stage = "m5_package_committed"; await writeCheckpoint(checkpoint);
  const engagements = createServiceEngagementRepository({ exactTargetsEnabled: () => true });
  const [currentProject] = await runner`select revision from "StudyJourneyProject" where id=${checkpoint.projectId}`;
  assert.ok(currentProject, "synthetic_project_missing");
  checkpoint.stage = "intent_started"; await writeCheckpoint(checkpoint);
  const intent = await engagements.setProjectServiceIntent({
    actorUserId: checkpoint.ownerId, projectId: checkpoint.projectId,
    targetKind: "managed_school_application", targetId: checkpoint.schoolId, intent: "managed_requested",
    expectedProjectRevision: Number(currentProject.revision), expectedIntentRevision: 0,
    operationId: op(runId, "intent"),
    requestHash: hashServiceEngagementOperationRequest({ action: "intent_set", projectId: checkpoint.projectId, targetId: checkpoint.schoolId,
      targetKind: "managed_school_application", serviceIntent: "managed_requested", expectedIntentRevision: 0, expectedProjectRevision: Number(currentProject.revision) }),
  });
  assert.equal(intent.intent, "managed_requested");
  checkpoint.stage = "intent_committed"; checkpoint.status = "seed_complete"; await writeCheckpoint(checkpoint);
  // Do not automatically proceed to commercial contracts, payments or external events.
}
/** Read-only guard for an exact, previously stopped C3 attempt. */
async function requireExactResumeBoundary(runner: Db): Promise<Checkpoint> {
  const cp = await readCheckpoint();
  if (cp.status !== "stopped_preserve_existing_writes" || cp.stage !== "project_service_called" ||
      cp.projectId !== null || cp.schoolId !== null || cp.schoolRevision !== null || cp.packageId !== null ||
      !uuidRe.test(cp.adminId) || !uuidRe.test(cp.staffId) ||
      new Set([cp.ownerId, cp.adminId, cp.staffId]).size !== 3) {
    stop("checkpoint_not_at_exact_project_resume_boundary");
  }
  const marker = await privateJson("STAGE_C3_USER_ROWLOCK_GRANT.json");
  if (marker.record !== "STAGE_C3_USER_ROWLOCK_GRANT" || marker.status !== "grant_committed" ||
      marker.database !== DB || marker.systemIdentifier !== SID || marker.runId !== cp.runId ||
      marker.column !== "User.authVersion") stop("c3_rowlock_recovery_evidence_missing");
  const [rows] = await runner`select
      (select count(*)::int from "User") as users,
      (select count(*)::int from "StudyJourneyProject") as projects,
      (select count(*)::int from "ProjectOperation") as operations,
      (select count(*)::int from "ProjectEvent") as events,
      (select count(*)::int from "ProjectStaffAssignment") as staff,
      (select count(*)::int from "SchoolApplication") as schools,
      (select count(*)::int from "SchoolApplicationOperation") as "schoolOps",
      (select count(*)::int from "ProjectServiceIntent") as intents,
      (select count(*)::int from "ServiceEngagement") as engagements`;
  if (rows?.users !== 3 || [rows?.projects, rows?.operations, rows?.events, rows?.staff,
      rows?.schools, rows?.schoolOps, rows?.intents, rows?.engagements].some(x => x !== 0)) {
    stop("existing_fixture_rows_not_at_exact_resume_boundary");
  }
  const [users] = await runner`select count(*)::int as count from "User" where
      (id=${cp.ownerId} and email=${mail("owner", cp.runId)} and role='user') or
      (id=${cp.adminId} and email=${mail("admin", cp.runId)} and role='admin') or
      (id=${cp.staffId} and email=${mail("staff", cp.runId)} and role='lawyer')`;
  if (users?.count !== 3) stop("checkpoint_synthetic_actor_mismatch");
  const [grants] = await runner`select
      has_any_column_privilege(current_user,'public."User"','UPDATE') as "updateAny",
      has_column_privilege(current_user,'public."User"','authVersion','UPDATE') as "lockColumn",
      has_column_privilege(current_user,'public."User"','role','UPDATE') as "roleColumn",
      has_column_privilege(current_user,'public."User"','password','UPDATE') as "passwordColumn"`;
  if (grants?.updateAny !== true || grants?.lockColumn !== true ||
      grants?.roleColumn !== false || grants?.passwordColumn !== false) stop("rowlock_column_grant_not_exact");
  try { await lstat(RESUME_MARKER); stop("prior_c3_resume_attempt_exists"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  return cp;
}

let readonlyDiagnosticPhase = "entry";
async function main() {
  readonlyDiagnosticPhase = "argument_validation";
  const [mode, approval] = process.argv.slice(2);
  if (!["inspect", "seed", "verify", "resume-inspect", "resume"].includes(mode ?? "") ||
      (!["seed", "resume"].includes(mode ?? "") && approval !== undefined)) stop("usage_inspect_seed_verify_resume");
  if (mode === "seed" && approval !== `--approval=${APPROVAL}`) stop("explicit_exact_stage_c3_approval_required");
  if (mode === "resume" && approval !== `--approval=${RESUME_APPROVAL}`) stop("explicit_exact_stage_c3_resume_approval_required");
  readonlyDiagnosticPhase = "source_and_manifest_guard";
  await checkSources();
  readonlyDiagnosticPhase = "runner_credential_guard";
  const password = await runnerPassword();
  const bootstrap = connectBootstrap();
  const runner = connectRunner(password);
  try {
    readonlyDiagnosticPhase = "database_session_setup";
    await bootstrap`set statement_timeout = '30s'`;
    await runner`set statement_timeout = '30s'`;
    await runner`set lock_timeout = '4s'`;
    if (mode !== "seed" && mode !== "resume") {
      await runner`set default_transaction_read_only = on`;
      await bootstrap`set default_transaction_read_only = on`;
    }
    if (mode === "inspect") {
      const counts = await checkLive(bootstrap, runner, true);
      try { await lstat(CHECKPOINT); stop("prior_c3_attempt_exists_do_not_seed"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      console.log(JSON.stringify({result:"STAGE_C3_T4_FIXTURE_PREFLIGHT_PASS", database:DB, systemIdentifier:SID, counts, writesPerformed:false}));
      return;
    }
    if (mode === "resume-inspect" || mode === "resume") {
      readonlyDiagnosticPhase = "live_cluster_and_acl_guard";
      await checkLive(bootstrap, runner, false);
      readonlyDiagnosticPhase = "checkpoint_and_resume_boundary_guard";
      const checkpoint = await requireExactResumeBoundary(runner);
      if (mode === "resume-inspect") {
        console.log(JSON.stringify({result:"STAGE_C3_T4_RESUME_PREFLIGHT_PASS",database:DB,systemIdentifier:SID,
          runId:checkpoint.runId,existingSyntheticUsers:3,projects:0,writesPerformed:false}));
        return;
      }
      const marker = await open(RESUME_MARKER, "wx", 0o600);
      try {
        await marker.writeFile(JSON.stringify({record:"STAGE_C3_T4_RESUME_ATTEMPT",status:"attempt_started",
          runId:checkpoint.runId,database:DB,systemIdentifier:SID}) + "\n");
        await marker.sync();
      } finally { await marker.close(); }
      checkpoint.status = "resume_attempt_started";
      await writeCheckpoint(checkpoint);
      try {
        await continueAfterUsers(runner, password, checkpoint);
        const summary = await verifyFixture(runner, checkpoint);
        console.log(JSON.stringify({result:"STAGE_C3_T4_FIXTURE_RESUME_COMMITTED",runId:checkpoint.runId,
          projectId:checkpoint.projectId,schoolId:checkpoint.schoolId,...summary,writesPerformed:true,externalSubmissionSent:false}));
      } catch (error) {
        checkpoint.status = "stopped_preserve_existing_writes";
        await writeCheckpoint(checkpoint);
        console.error(JSON.stringify({result:"STAGE_C3_RESUME_STOP_NO_RETRY",stage:checkpoint.stage,
          code:((error as {code?:string}).code ?? "service_or_assertion_error").slice(0,80)}));
        process.exitCode = 1;
      }
      return;
    }
    if (mode === "seed") {
      await checkLive(bootstrap, runner, true);
      const checkpoint: Checkpoint = {record:"STAGE_C3_T4_FIXTURE", status:"attempt_recorded", stage:"before_any_write", database:DB, systemIdentifier:SID,
        runId:randomUUID(), ownerId:randomUUID(), adminId:randomUUID(), staffId:randomUUID(), projectId:null, schoolId:null, schoolRevision:null, packageId:null};
      await writeCheckpoint(checkpoint, true);
      try {
        await seed(runner, password, checkpoint);
        const summary = await verifyFixture(runner, checkpoint);
        console.log(JSON.stringify({result:"STAGE_C3_T4_FIXTURE_SEED_COMMITTED",runId:checkpoint.runId, projectId:checkpoint.projectId,schoolId:checkpoint.schoolId, ...summary, writesPerformed:true, externalSubmissionSent:false}));
      } catch (error) {
        checkpoint.status = "stopped_preserve_existing_writes";
        await writeCheckpoint(checkpoint);
        console.error(JSON.stringify({result:"STAGE_C3_STOP_NO_RETRY",stage:checkpoint.stage,code:((error as {code?:string}).code ?? "service_or_assertion_error").slice(0,80)}));
        process.exitCode = 1;
      }
      return;
    }
    if (mode === "verify") {
      await checkLive(bootstrap, runner, false);
      const checkpoint = await readCheckpoint();
      const summary = await verifyFixture(runner, checkpoint);
      console.log(JSON.stringify({result:"STAGE_C3_T4_FIXTURE_INDEPENDENT_READBACK_PASS",runId:checkpoint.runId, projectId:checkpoint.projectId, schoolId:checkpoint.schoolId, ...summary, writesPerformed:false}));
    }
  } finally {
    await runner.end({timeout:2});
    await bootstrap.end({timeout:2});
    await closeLazyDatabase();
    delete process.env.PGPASSWORD;
    delete process.env.PGOPTIONS;
  }
}
/** Only static internal guard reasons may be disclosed; never print SQL, credentials or raw errors. */
const safeResumeGuardReasons = new Set([
  "wrong_host_user_or_directory", "NODE_ENV_test_required_before_module_import",
  "git_branch_or_commit_mismatch", "unexpected_database_environment",
  "b3_frozen_evidence_mismatch", "c2_grants_evidence_mismatch",
  "on_disk_system_id_mismatch", "exact_runner_credential_required",
  "live_bootstrap_identity_mismatch", "live_runner_identity_mismatch",
  "stage_c2_runner_grants_mismatch", "migration_ledger_count_drift",
  "checkpoint_identity_mismatch", "checkpoint_not_at_exact_project_resume_boundary",
  "c3_rowlock_recovery_evidence_missing", "existing_fixture_rows_not_at_exact_resume_boundary",
  "checkpoint_synthetic_actor_mismatch", "rowlock_column_grant_not_exact",
  "prior_c3_resume_attempt_exists",
]);
main().catch(error => {
  const rawReason = error instanceof Error ? error.message : "";
  const reason = safeResumeGuardReasons.has(rawReason) ? rawReason : null;
  const code = typeof error?.code === "string" && /^[A-Z0-9]{4,6}$/u.test(error.code)
    ? error.code : rawReason.startsWith("private_") ? "private_file_invalid" : "preflight_or_connection_error";
  console.error(JSON.stringify({
    result: "STAGE_C3_STOP", phase: readonlyDiagnosticPhase, code,
    ...(reason === null ? {} : { reason }),
  }));
  process.exitCode = 1;
});
