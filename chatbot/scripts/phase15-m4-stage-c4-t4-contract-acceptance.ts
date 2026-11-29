/**
 * Stage C4 / T4 contract-to-payment synthetic PostgreSQL acceptance.
 * This intentionally covers only engagement / agreement / synthetic signature /
 * activation / no-fee payment condition. First-tier route, handoff, receipts,
 * T7 and T2/T6 remain NOT RUN.
 *
 * Owner host only; modes: inspect (read-only), execute (ONE attempt), verify
 * (read-only independent process). Never retry execute after any attempted run.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, open, readFile, rename, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import postgres from "postgres";
import { createServiceEngagementRepository } from "@/lib/db/service-engagement-repository";
import { createServicePaymentRepository } from "@/lib/db/service-payment-repository";
import { closeLazyDatabase } from "@/lib/db/runtime-client";
import {
  EXACT_TARGET_TERMS_SCHEMA_VERSION,
  parseExactTargetAgreementTerms,
} from "@/lib/service-engagement/exact-target-terms";
import { createServiceEngagementHandlers } from "@/lib/service-engagement/http";
import {
  buildServiceSignaturePayload,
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

const ROOT = "/home/rico/immigration_ai";
const LAB = `${ROOT}/.local-acceptance/phase15-m4/acceptance-lab`;
const DB = "immigration_ai_phase15_m4_acceptance_lab";
const SID = "7713271070106139274";
const PORT = 55458;
const SOCKET = "/tmp/phase15-m4-acceptance-socket";
const RUNNER = "phase15_m4_acceptance_runner";
const BASE = "ad92bbe0456b070c8533371b9d0cd9ceb1c6fd60";
const BRANCH = "phase15-guided-project-workflows";
const SOURCE_SHA = "24b993752376eb2751bcfd8e1b404e6bf26341ab277fb541f7839a27a7b597cd";
const PLAN_SHA = "f198bb72c98ac83fe85d896e7d66b55d06bee412ccce8f924b0ba0c65c13f540";
const RUN_ID = "04e96556-84fe-4582-80a0-18ee24522dde";
const PROJECT_ID = "7f24fa9b-2375-4740-a061-b081ab32eabf";
const SCHOOL_ID = "9146bd80-a129-4d93-bdf1-8e4caf4acd28";
const STATE_FILE = `${LAB}/STAGE_C4_T4_CONTRACT_STATE.json`;
const ATTEMPT_FILE = `${LAB}/STAGE_C4_T4_CONTRACT_ATTEMPT.json`;
const APPROVAL = `approve-stage-c4-t4-synthetic-contract-once:${DB}:${SID}:${RUN_ID}`;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const operationId = (action: string) => `m4c4-${RUN_ID}-${action}`;
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

type Db = ReturnType<typeof postgres>;
type C3State = {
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
type C4State = {
  record: "STAGE_C4_T4_CONTRACT";
  status: "attempt_started" | "stopped_preserve_existing_writes" | "contract_complete";
  stage: string;
  runId: string;
  database: string;
  systemIdentifier: string;
  projectId: string;
  schoolId: string;
  engagementId: string | null;
  agreementId: string | null;
  agreementTermsSha256: string | null;
  signatureId: string | null;
  projectRevision: number | null;
};
function fail(reason: string): never { throw new Error(reason); }
function git(args: string[]) {
  return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", timeout: 8000 }).trim();
}
async function privateFile(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid?.()) {
    fail("private_evidence_mode_or_owner_mismatch");
  }
  return readFile(path, "utf8");
}
async function privateJson(path: string): Promise<Record<string, unknown>> {
  const raw = JSON.parse(await privateFile(path));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("private_evidence_not_json_object");
  return raw;
}
function parsePgpass(line: string) {
  const cells: string[] = [];
  let value = "";
  let escaped = false;
  for (const char of line) {
    if (escaped) { value += char; escaped = false; }
    else if (char === "\\") escaped = true;
    else if (char === ":") { cells.push(value); value = ""; }
    else value += char;
  }
  cells.push(value);
  return cells.length === 5 && !escaped ? cells : null;
}
async function runnerPassword() {
  const lines = (await privateFile(`${LAB}/acceptance.pgpass`))
    .split(/\r?\n/u).map(parsePgpass).filter((x): x is string[] => x !== null);
  const matches = lines.filter((fields) => fields[0] === SOCKET && fields[1] === String(PORT) && fields[2] === DB && fields[3] === RUNNER);
  if (matches.length !== 1 || !matches[0]?.[4]) fail("exact_runner_pgpass_entry_missing");
  return matches[0][4];
}
async function sourceGuard() {
  if (userInfo().username !== "rico" || process.getuid?.() === 0 || resolve(process.cwd()) !== `${ROOT}/chatbot` || process.env.NODE_ENV !== "test") {
    fail("owner_host_only");
  }
  if (git(["branch", "--show-current"]) !== BRANCH || git(["rev-parse", "HEAD"]) !== BASE) fail("git_identity_mismatch");
  for (const key of ["POSTGRES_URL", "DATABASE_URL", "PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGUSERNAME", "PGPASSWORD", "PGPASSFILE", "PGSERVICE", "PGSERVICEFILE"]) {
    if (process.env[key] !== undefined) fail("unexpected_db_environment");
  }
  const b3 = await privateJson(`${LAB}/STAGE_B3_VERIFICATION.json`);
  const c2 = await privateJson(`${LAB}/STAGE_C2_GRANT_PASS.json`);
  const c3 = await privateJson(`${LAB}/STAGE_C3_T4_FIXTURE_STATE.json`) as unknown as C3State;
  const rowlock = await privateJson(`${LAB}/STAGE_C3_USER_ROWLOCK_GRANT.json`);
  if (b3.result !== "MIGRATION_VERIFICATION_PASS" ||
      (b3.identity as Record<string, unknown>)?.database !== DB ||
      String((b3.identity as Record<string, unknown>)?.systemIdentifier) !== SID ||
      (b3.source as Record<string, unknown>)?.sourcesSha256 !== SOURCE_SHA ||
      (b3.schemaCounts as Record<string, unknown>)?.ledgerRows !== 57) fail("b3_evidence_mismatch");
  if (c2.result !== "STAGE_C2_SCOPED_GRANTS_COMMITTED" || c2.planSha256 !== PLAN_SHA || c2.database !== DB) fail("c2_evidence_mismatch");
  if (rowlock.record !== "STAGE_C3_USER_ROWLOCK_GRANT" || rowlock.status !== "grant_committed" || rowlock.column !== "User.authVersion" || rowlock.runId !== RUN_ID) fail("rowlock_evidence_mismatch");
  if (c3.record !== "STAGE_C3_T4_FIXTURE" || c3.status !== "seed_complete" ||
      c3.runId !== RUN_ID || c3.projectId !== PROJECT_ID || c3.schoolId !== SCHOOL_ID ||
      c3.database !== DB || c3.systemIdentifier !== SID || !uuidRe.test(c3.ownerId) ||
      !uuidRe.test(c3.adminId) || !uuidRe.test(c3.staffId) || !uuidRe.test(c3.packageId)) fail("c3_checkpoint_mismatch");
  const control = execFileSync("/usr/lib/postgresql/17/bin/pg_controldata", ["-D", `${LAB}/pgdata`], { encoding: "utf8", timeout: 8000 });
  if (!control.includes(`Database system identifier:           ${SID}`)) fail("on_disk_system_identifier_mismatch");
  return c3;
}
function bootstrapDb() { return postgres({ host: SOCKET, port: PORT, database: DB, username: "rico", password: "", max: 1, prepare: false, connect_timeout: 5 }); }
function runnerDb(password: string) { return postgres({ host: SOCKET, port: PORT, database: DB, username: RUNNER, password, max: 1, prepare: false, connect_timeout: 5 }); }
async function liveGuard(bootstrap: Db, runner: Db, cp: C3State, initial: boolean) {
  const [identity] = await bootstrap`select current_database() as db, current_user as role, system_identifier::text as "systemId", current_setting('port') as port, current_setting('unix_socket_directories') as socket, current_setting('listen_addresses') as tcp, inet_server_addr() as addr from pg_control_system()`;
  if (identity?.db !== DB || identity?.role !== "rico" || identity?.systemId !== SID || identity?.port !== String(PORT) || identity?.socket !== SOCKET || identity?.tcp !== "" || identity?.addr !== null) fail("live_cluster_identity_mismatch");
  const [runnerIdentity] = await runner`select current_user as role, current_database() as db, current_setting('port') as port, inet_server_addr() as addr`;
  if (runnerIdentity?.role !== RUNNER || runnerIdentity?.db !== DB || runnerIdentity?.port !== String(PORT) || runnerIdentity?.addr !== null) fail("runner_identity_mismatch");
  const [acl] = await runner`select has_schema_privilege(current_user,'public','USAGE') as usage, has_schema_privilege(current_user,'public','CREATE') as create, has_table_privilege(current_user,'public."User"','DELETE') as userDelete, has_column_privilege(current_user,'public."User"','authVersion','UPDATE') as lockColumn, has_table_privilege(current_user,'public."Chat"','SELECT') as chatSelect`;
  // SQL aliases are quoted where mixed-case output is read via JavaScript.
  if (acl?.usage !== true || acl?.create !== false || acl?.userdelete !== false || acl?.lockcolumn !== true || acl?.chatselect !== false) fail("runner_acl_mismatch");
  const [ledger] = await bootstrap`select count(*)::int as count from drizzle.__drizzle_migrations`;
  if (ledger?.count !== 57) fail("ledger_count_drift");
  const [project] = await runner`select id, "ownerUserId", "displayName", status, revision from "StudyJourneyProject" where id=${PROJECT_ID}`;
  const [school] = await runner`select id, "projectId", "ownerUserId", status, revision from "SchoolApplication" where id=${SCHOOL_ID}`;
  const [packageRow] = await runner`select id, status, version from "SchoolApplicationPackage" where id=${cp.packageId}`;
  const [staff] = await runner`select count(*)::int as count from "ProjectStaffAssignment" where "projectId"=${PROJECT_ID} and "staffUserId"=${cp.staffId} and status='active'`;
  const [intent] = await runner`select count(*)::int as count from "ProjectServiceIntent" where "projectId"=${PROJECT_ID} and "schoolApplicationId"=${SCHOOL_ID} and intent='managed_requested'`;
  if (project?.ownerUserId !== cp.ownerId || project?.displayName !== `P15 M4 C3 Synthetic T4 ${RUN_ID}` || project?.status !== "active" ||
      school?.projectId !== PROJECT_ID || school?.ownerUserId !== cp.ownerId || school?.status !== "package_prepared" || school?.revision !== 2 ||
      packageRow?.status !== "current" || packageRow?.version !== 1 || staff?.count !== 1 || intent?.count !== 1) fail("c3_business_fixture_drift");
  if (initial && project?.revision !== 5) fail("project_revision_not_c4_baseline");
  const [counts] = await runner`select
    (select count(*)::int from "ServiceEngagement") as engagements,
    (select count(*)::int from "ServiceAgreementVersion") as agreements,
    (select count(*)::int from "ServiceSignatureEvidence") as signatures,
    (select count(*)::int from "ServicePaymentCondition") as payments,
    (select count(*)::int from "CommercialPartnerOrganization") as partners,
    (select count(*)::int from "SchoolCommercialRoute") as routes,
    (select count(*)::int from "SubmissionPackage") as packages,
    (select count(*)::int from "SubmissionAuthorization") as authorizations,
    (select count(*)::int from "SubmissionHandoff") as handoffs,
    (select count(*)::int from "SubmissionExternalRecord") as externalRecords`;
  if (initial && Object.values(counts ?? {}).some(value => value !== 0)) fail("commercial_baseline_not_empty");
  return { projectRevision: Number(project?.revision), counts };
}
async function saveState(state: C4State, exclusive = false) {
  if (exclusive) {
    const file = await open(STATE_FILE, "wx", 0o600);
    try { await file.writeFile(`${JSON.stringify(state, null, 2)}\n`); await file.sync(); } finally { await file.close(); }
    return;
  }
  const temporary = `${STATE_FILE}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  await rename(temporary, STATE_FILE);
}
async function stage(state: C4State, name: string) { state.stage = name; await saveState(state); }
function termsForProject() {
  const target = [{ targetKind: "managed_school_application", targetId: SCHOOL_ID, scopeCode: "school_admissions" as const }];
  const terms = {
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId: PROJECT_ID,
    title: "Synthetic C4 exact-target managed service agreement",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: target,
    clauses: [{ clauseId: "synthetic-scope", heading: "Synthetic test scope", body: "Isolated PostgreSQL acceptance only; never a real legal contract." }],
  };
  const parsed = parseExactTargetAgreementTerms(terms);
  if (!parsed) fail("invalid_exact_target_terms");
  return { target, terms, parsed };
}
function httpRequest(value: unknown) { return new Request("http://phase15-m4-c4.synthetic.invalid/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) }); }
async function expectHttp<T>(response: Response, expected: number, where: string): Promise<T> {
  if (response.status !== expected) {
    let reason = "unknown_domain_status";
    try {
      const data = (await response.clone().json()) as Record<string, unknown>;
      const c = [data.code, data.errorCode, data.error].find(v => typeof v === "string" && /^[a-z][a-z0-9_]{0,63}$/u.test(v));
      if (typeof c === "string") reason = c;
    } catch { /* no raw error bodies */ }
    fail(`http_${where}_${response.status}_${reason}`);
  }
  return await response.json() as T;
}
async function execute(runner: Db, cp: C3State, state: C4State) {
  const { target, terms, parsed } = termsForProject();
  const resource = { projectId: PROJECT_ID, resourceCategory: "engagement_record", resourceId: "pending-engagement-resource", ownerUserId: cp.ownerId, version: 1, fingerprint: `m4c4-synthetic-fingerprint-${RUN_ID}` };
  const disclosureResolver = createSyntheticProjectResourceDisclosureResolver({ resources: [resource] });
  const repository = createServiceEngagementRepository({
    exactTargetsEnabled: () => true,
    resourceRevalidator: createSyntheticProjectResourceRevalidator({ resources: [resource] }),
  });
  let actorId = cp.ownerId;
  let engagementId = "";
  let agreementId = "";
  const termsSha = parsed.termsSha256;
  let expectedSignature: ServiceSignatureVerificationInput | null = null;
  const verifier: ServiceSignatureEvidenceVerifier = {
    code: "synthetic_test_m4_c4_signature_verifier",
    verify(input) {
      const exact = expectedSignature &&
        input.evidenceId === expectedSignature.evidenceId &&
        input.engagementId === expectedSignature.engagementId &&
        input.projectId === expectedSignature.projectId &&
        input.agreementVersionId === expectedSignature.agreementVersionId &&
        input.termsSha256 === expectedSignature.termsSha256 &&
        input.signaturePayloadSha256 === expectedSignature.signaturePayloadSha256 &&
        input.evidenceRef === expectedSignature.evidenceRef &&
        input.evidenceSha256 === expectedSignature.evidenceSha256 &&
        input.signerUserId === expectedSignature.signerUserId &&
        input.declaredSignedAt === expectedSignature.declaredSignedAt &&
        input.requestingActorUserId === expectedSignature.requestingActorUserId;
      if (!exact) return { status: "unavailable" as const, reasonCode: "verification_unavailable" as const };
      return { status: "verified" as const, evidenceId: input.evidenceId, agreementVersionId: input.agreementVersionId, signaturePayloadSha256: input.signaturePayloadSha256,
        method: "manual_evidence_review" as const, providerCode: "m4_c4_isolated_lab", provenance: "synthetic_test_only_not_legally_attested", verifiedAt: new Date().toISOString() };
    },
  };
  const authority = {
    code: "synthetic_test_m4_c4_contract_authority",
    decide(request: { actorUserId: string; action: string; projectId: string; engagementId: string; agreementVersionId: string | null; termsSha256: string | null; targetSet?: readonly {targetId:string;targetKind:string;scopeCode:string}[]; operatorEligible: boolean; operatorAssignmentId: string | null; operatorAssignmentStatus: string | null; }) {
      const targetMatches = request.targetSet?.length === 1 && request.targetSet[0]?.targetId === SCHOOL_ID && request.targetSet[0]?.targetKind === "managed_school_application" && request.targetSet[0]?.scopeCode === "school_admissions";
      const actorMatches = request.actorUserId === cp.staffId && request.projectId === PROJECT_ID && request.engagementId === engagementId && request.operatorEligible && request.operatorAssignmentId !== null && request.operatorAssignmentStatus === "active";
      const phaseMatches = request.action === "author_draft"
        ? targetMatches && request.termsSha256 === termsSha
        : request.agreementVersionId === agreementId && request.termsSha256 === termsSha;
      return actorMatches && phaseMatches && ["author_draft", "issue", "verify_signature"].includes(request.action)
        ? { allowed: true as const, authorityCode: "synthetic_test_m4_c4_contract_authority" }
        : { allowed: false as const, reasonCode: "issuance_authority_denied" as const };
    },
  };
  const handlers = createServiceEngagementHandlers({
    authenticate: async () => ({ userId: actorId, type: "regular" as const }),
    enabled: () => true,
    schemaAvailable: async () => true,
    exactTargetsEnabled: () => true,
    exactTargetsSchemaAvailable: async () => true,
    repository,
    rateLimit: async () => true,
    issuanceAuthority: authority as never,
    signatureVerifier: verifier,
    resourceResolver: disclosureResolver,
  });
  async function revision() {
    const [p] = await runner`select revision from "StudyJourneyProject" where id=${PROJECT_ID}`;
    if (!p || !Number.isSafeInteger(Number(p.revision))) fail("project_revision_unavailable");
    return Number(p.revision);
  }
  await stage(state, "create_engagement_call_started");
  const created = await expectHttp<{ engagement: {engagementId:string}; projectRevision:number }>(
    await handlers.createEngagement(httpRequest({ serviceMode:"managed", scopeCodes:["school_admissions"], targets:target,
      expectedProjectRevision:await revision(), operationId:operationId("engagement-create") }), PROJECT_ID), 201, "engagement_create");
  engagementId = created.engagement.engagementId;
  if (!uuidRe.test(engagementId)) fail("engagement_id_invalid");
  state.engagementId = engagementId;
  await stage(state, "engagement_committed");

  actorId = cp.staffId;
  await stage(state, "agreement_draft_call_started");
  const draft = await expectHttp<{ agreementVersion: {agreementVersionId:string; termsSha256:string} }>(
    await handlers.createAgreement(httpRequest({ terms, expectedProjectRevision:await revision(),
      operationId:operationId("agreement-draft") }), PROJECT_ID, engagementId), 201, "agreement_draft");
  agreementId = draft.agreementVersion.agreementVersionId;
  if (!uuidRe.test(agreementId) || draft.agreementVersion.termsSha256 !== termsSha) fail("agreement_identity_mismatch");
  state.agreementId = agreementId;
  state.agreementTermsSha256 = termsSha;
  await stage(state, "agreement_draft_committed");

  await stage(state, "agreement_issue_call_started");
  await expectHttp(await handlers.issueAgreement(httpRequest({expectedProjectRevision:await revision(),
    operationId:operationId("agreement-issue")}), PROJECT_ID, engagementId, agreementId), 200, "agreement_issue");
  await stage(state, "agreement_issued");

  actorId = cp.ownerId;
  await stage(state, "agreement_accept_call_started");
  await expectHttp(await handlers.acceptAgreement(httpRequest({accepted:true, termsSha256:termsSha,
    customerNoticeVersion:SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
    expectedProjectRevision:await revision(), operationId:operationId("agreement-accept")}),
    PROJECT_ID, engagementId, agreementId), 201, "agreement_accept");
  await stage(state, "agreement_accepted");

  const signedAt = new Date().toISOString();
  const signatureRef = `synthetic:m4c4:${RUN_ID}`;
  const evidenceSha = sha256(`synthetic-c4-signature-bytes:${RUN_ID}`);
  const payloadSha = hashServiceSignaturePayload(buildServiceSignaturePayload({
    engagementId, agreementVersionId:agreementId, termsSha256:termsSha,
    signerUserId:cp.ownerId, evidenceRef:signatureRef, evidenceSha256:evidenceSha, signedAt,
  }));
  await stage(state, "signature_submit_call_started");
  const submitted = await expectHttp<{signatureEvidence:{evidenceId:string;verificationStatus:string}}>(
    await handlers.submitSignature(httpRequest({agreementVersionId:agreementId, termsSha256:termsSha,
      evidenceRef:signatureRef, evidenceSha256:evidenceSha, declaredSignedAt:signedAt,
      expectedProjectRevision:await revision(), operationId:operationId("signature-submit")}),
    PROJECT_ID, engagementId), 201, "signature_submit");
  if (submitted.signatureEvidence.verificationStatus !== "pending") fail("signature_should_be_pending");
  state.signatureId = submitted.signatureEvidence.evidenceId;
  await stage(state, "signature_submitted");

  expectedSignature = { evidenceId:submitted.signatureEvidence.evidenceId, projectId:PROJECT_ID,
    engagementId, agreementVersionId:agreementId, termsSha256:termsSha,
    signaturePayloadSha256:payloadSha, evidenceRef:signatureRef, evidenceSha256:evidenceSha,
    signerUserId:cp.ownerId, declaredSignedAt:signedAt, requestingActorUserId:cp.staffId };
  actorId = cp.staffId;
  await stage(state, "signature_verify_call_started");
  const verified = await expectHttp<{signatureEvidence:{verificationStatus:string}}>(
    await handlers.verifySignature(httpRequest({expectedProjectRevision:await revision(),
      operationId:operationId("signature-verify")}), PROJECT_ID, engagementId, submitted.signatureEvidence.evidenceId),
    200, "signature_verify");
  if (verified.signatureEvidence.verificationStatus !== "verified") fail("signature_not_verified");
  await stage(state, "signature_verified");

  actorId = cp.ownerId;
  await stage(state, "engagement_activate_call_started");
  const activation = await expectHttp<{engagement:{status:string}}>(
    await handlers.lifecycle(httpRequest({ action:"activate", expectedProjectRevision:await revision(),
      operationId:operationId("engagement-activate")}), PROJECT_ID, engagementId), 200, "engagement_activate");
  if (activation.engagement.status !== "active") fail("engagement_activation_not_active");
  await stage(state, "engagement_activated");

  const paymentRepo = createServicePaymentRepository();
  const paymentAuthority = createSyntheticServicePaymentContractAuthority({ grants: [{actorUserId:cp.staffId,
    agreementVersionId:agreementId, agreementTermsSha256:termsSha, requirement:"not_required"}] });
  const paymentInput = { actorUserId:cp.staffId, projectId:PROJECT_ID, engagementId,
    agreementVersionId:agreementId, requirement:"not_required" as const, amountMinor:null, currency:null,
    contractualBasisCode:"explicit_no_advance_fee" as const, contractualBasisRef:"synthetic:agreement:no-advance-fee" };
  await stage(state, "payment_authority_read_started");
  const paymentTarget = await paymentRepo.loadContractTarget(paymentInput);
  const paymentDecision = paymentAuthority.decide(paymentTarget.authorityRequest);
  if (!paymentDecision.allowed) fail("synthetic_payment_authority_denied");
  const expectedRevision = await revision();
  const paymentIdentity = servicePaymentConditionRequestIdentity({
    agreementTermsSha256: paymentTarget.authorityRequest.agreementTermsSha256,
    agreementVersionId:agreementId, amountMinor:null,
    contractualBasisCode:"explicit_no_advance_fee", contractualBasisRef:paymentInput.contractualBasisRef,
    contractAuthorityCode:paymentDecision.authorityCode,
    contractObservationSha256:paymentTarget.contractObservationSha256,
    currency:null, engagementId, expectedProjectRevision:expectedRevision,
    projectId:PROJECT_ID, requirement:"not_required",
  });
  await stage(state, "payment_condition_call_started");
  const payment = await paymentRepo.recordCondition({
    ...paymentInput, contractObservationSha256:paymentTarget.contractObservationSha256,
    contractAuthorityCode:paymentDecision.authorityCode,
    contractAuthorityRequestSha256:paymentTarget.authorityRequest.requestSha256,
    expectedProjectRevision:expectedRevision, operationId:operationId("payment-condition"),
    requestHash:hashServicePaymentOperationRequest(paymentIdentity),
  });
  if (payment.condition.requirement !== "not_required") fail("payment_condition_mismatch");
  state.projectRevision = await revision();
  state.status = "contract_complete";
  await stage(state, "contract_complete");
}
async function verifyReadback(runner: Db, cp: C3State, state: C4State) {
  if (state.status !== "contract_complete" || !state.engagementId || !state.agreementId || !state.agreementTermsSha256 || !state.signatureId) fail("c4_contract_not_complete");
  if (state.runId !== RUN_ID || state.projectId !== PROJECT_ID || state.schoolId !== SCHOOL_ID || state.database !== DB || state.systemIdentifier !== SID) fail("c4_state_identity_mismatch");
  const [project] = await runner`select "ownerUserId", revision, status from "StudyJourneyProject" where id=${PROJECT_ID}`;
  const [eng] = await runner`select id, "projectId", status, "scopeModel", "serviceMode", "currentAgreementVersionId", "activatedAt" from "ServiceEngagement" where id=${state.engagementId}`;
  const [term] = await runner`select id, status, "termsSha256", "projectId" from "ServiceAgreementVersion" where id=${state.agreementId}`;
  const [accept] = await runner`select count(*)::int as count from "ServiceAgreementAcceptance" where "projectId"=${PROJECT_ID} and "agreementVersionId"=${state.agreementId}`;
  const [signature] = await runner`select "verificationStatus", "verificationProvenance", "agreementVersionId", "signerUserId" from "ServiceSignatureEvidence" where id=${state.signatureId}`;
  const [payment] = await runner`select count(*)::int as count from "ServicePaymentCondition" where "projectId"=${PROJECT_ID} and "engagementId"=${state.engagementId} and "requirement"='not_required'`;
  const [reservations] = await runner`select count(*)::int as count from "ServiceEngagementTarget" where "engagementId"=${state.engagementId} and "schoolApplicationId"=${SCHOOL_ID}`;
  const [ops] = await runner`select count(*)::int as count from "ProjectOperation" where "operationId" like ${`m4c4-${RUN_ID}-%`}`;
  if (project?.ownerUserId !== cp.ownerId || project?.status !== "active" || Number(project?.revision) !== state.projectRevision ||
      eng?.projectId !== PROJECT_ID || eng?.status !== "active" || eng?.scopeModel !== "exact_targets_v2" || eng?.serviceMode !== "managed" || eng?.currentAgreementVersionId !== state.agreementId || !eng?.activatedAt ||
      term?.projectId !== PROJECT_ID || term?.termsSha256 !== state.agreementTermsSha256 ||
      accept?.count !== 1 || signature?.verificationStatus !== "verified" || signature?.verificationProvenance !== "synthetic_test_only_not_legally_attested" || signature?.agreementVersionId !== state.agreementId || signature?.signerUserId !== cp.ownerId ||
      payment?.count !== 1 || reservations?.count !== 1 || ops?.count !== 8) fail("c4_contract_readback_mismatch");
  return {projectRevision:Number(project.revision), engagementId:state.engagementId, agreementId:state.agreementId, signatureEvidenceId:state.signatureId, status:String(eng.status), payments:Number(payment.count), operationCount:Number(ops.count)};
}
async function main() {
  const [mode, approval] = process.argv.slice(2);
  if (!["inspect", "execute", "verify"].includes(mode ?? "") || (mode === "execute" ? approval !== `--approval=${APPROVAL}` : approval !== undefined)) fail("usage_invalid_or_approval_missing");
  const cp = await sourceGuard();
  const password = await runnerPassword();
  const bootstrap = bootstrapDb();
  const runner = runnerDb(password);
  try {
    await bootstrap`set statement_timeout = '30s'`;
    await runner`set statement_timeout = '30s'`;
    await runner`set lock_timeout = '4s'`;
    if (mode !== "execute") {
      await runner`set default_transaction_read_only = on`;
      await bootstrap`set default_transaction_read_only = on`;
    }
    const baseline = await liveGuard(bootstrap, runner, cp, mode !== "verify");
    if (mode === "inspect") {
      try { await lstat(ATTEMPT_FILE); fail("prior_c4_attempt_exists"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      try { await lstat(STATE_FILE); fail("prior_c4_state_exists"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      console.log(JSON.stringify({result:"STAGE_C4_T4_CONTRACT_PREFLIGHT_PASS",database:DB,systemIdentifier:SID,runId:RUN_ID,projectRevision:baseline.projectRevision,commercialCounts:baseline.counts,writesPerformed:false}));
      return;
    }
    if (mode === "execute") {
      try { await lstat(ATTEMPT_FILE); fail("prior_c4_attempt_exists"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      try { await lstat(STATE_FILE); fail("prior_c4_state_exists"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      const state: C4State = {record:"STAGE_C4_T4_CONTRACT",status:"attempt_started",stage:"before_any_write",runId:RUN_ID,database:DB,systemIdentifier:SID,projectId:PROJECT_ID,schoolId:SCHOOL_ID,engagementId:null,agreementId:null,agreementTermsSha256:null,signatureId:null,projectRevision:null};
      const file = await open(ATTEMPT_FILE, "wx", 0o600);
      try { await file.writeFile(`${JSON.stringify({record:"STAGE_C4_T4_CONTRACT_ATTEMPT",result:"started",database:DB,systemIdentifier:SID,runId:RUN_ID})}\n`); await file.sync(); } finally { await file.close(); }
      await saveState(state, true);
      process.env.POSTGRES_URL = `postgres:///${DB}`;
      process.env.PGHOST = SOCKET;
      process.env.PGPORT = String(PORT);
      process.env.PGUSER = RUNNER;
      process.env.PGPASSWORD = password;
      process.env.PGOPTIONS = "-c statement_timeout=30000 -c lock_timeout=4000";
      try {
        await execute(runner, cp, state);
        const readback = await verifyReadback(runner, cp, state);
        console.log(JSON.stringify({result:"STAGE_C4_T4_CONTRACT_COMMITTED",runId:RUN_ID,...readback,writesPerformed:true,externalSubmissionSent:false}));
      } catch (error) {
        state.status = "stopped_preserve_existing_writes";
        await saveState(state);
        const code = (error as {code?:string}).code;
        console.error(JSON.stringify({result:"STAGE_C4_T4_CONTRACT_STOP_NO_RETRY",stage:state.stage,code: typeof code === "string" ? code.slice(0,70) : "service_or_assertion_error"}));
        process.exitCode = 1;
      }
      return;
    }
    const state = await privateJson(STATE_FILE) as unknown as C4State;
    const readback = await verifyReadback(runner, cp, state);
    console.log(JSON.stringify({result:"STAGE_C4_T4_CONTRACT_INDEPENDENT_READBACK_PASS",runId:RUN_ID,...readback,writesPerformed:false}));
  } finally {
    await runner.end({ timeout: 2 });
    await bootstrap.end({ timeout: 2 });
    await closeLazyDatabase();
    for (const name of ["POSTGRES_URL", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGOPTIONS"]) delete process.env[name];
  }
}
main().catch((error: unknown) => {
  const code = (error as {code?:unknown})?.code;
  console.error(JSON.stringify({result:"STAGE_C4_STOP",code: typeof code === "string" && /^[0-9A-Za-z_]{1,30}$/u.test(code) ? code : "preflight_or_connection_error"}));
  process.exitCode = 1;
});
