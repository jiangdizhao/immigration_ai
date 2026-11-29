export const PHASE15_M4_T3_LAB = {
  database: "immigration_ai_phase15_m4_lab",
  port: "55457",
  socket: "/tmp/phase15-m4-lab-socket",
  migrator: "phase15_m4_lab_migrator",
  runner: "phase15_m4_lab_runner",
  expectedScope: "phase15-m4-t3-isolated-synthetic-only",
  migrationAuthorization: "phase15-m4-lab-migration-authorized",
  writeAuthorization: "phase15-m4-t3-synthetic-write-authorized",
  resumeAuthorization: "phase15-m4-t3-retained-synthetic-resume-authorized",
  signatureResumeAuthorization:
    "phase15-m4-t3-signature-retry-resume-authorized",
  postVerifiedResumeAuthorization:
    "phase15-m4-t3-post-verified-resume-authorized",
  postDisclosureResumeAuthorization:
    "phase15-m4-t3-post-disclosure-resume-authorized",
  postM8ResumeAuthorization:
    "phase15-m4-t3-post-m8-confirmations-resume-authorized",
  postAcceptedHandoffResumeAuthorization:
    "phase15-m4-t3-post-accepted-handoff-resume-authorized",
} as const;

export type M4T3LabEnvironment = Record<string, string | undefined>;
export type M4T3LabStage =
  | "baseline"
  | "migration_0055"
  | "migration_0056"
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

export type M4T3RetainedResumeRequest = {
  readonly runId: string;
  readonly projectId: string;
};

export type M4T3SignatureResumeRequest = {
  /** Derived from and checked against the retained Project marker when omitted. */
  readonly runId?: string;
  readonly projectId: string;
  readonly engagementId: string;
  readonly attemptId: string;
};

export type M4T3PostVerifiedResumeRequest = {
  readonly runId: string;
  readonly projectId: string;
  readonly engagementId: string;
  readonly attemptId: string;
};

export type M4T3PostDisclosureResumeRequest = {
  readonly runId: string;
  readonly projectId: string;
  readonly engagementId: string;
};

export type M4T3PostM8Request = {
  readonly runId: string;
  readonly projectId: string;
  readonly engagementId: string;
};

export type M4T3PostAcceptedHandoffResumeRequest = M4T3PostM8Request & {
  readonly packageId: string;
  readonly authorizationId: string;
  readonly handoffId: string;
};

export type M4T3ResumeEntryStage =
  | "signature_submit"
  | "engagement_activate"
  | "m8_package_build"
  | "m8_authorization";

export function m4T3ResumeEntryStage(
  stage:
    | "signature_resume"
    | "post_verified_resume"
    | "post_disclosure_resume"
    | "post_confirmed_m8_resume"
): M4T3ResumeEntryStage {
  if (stage === "post_disclosure_resume") {
    return "m8_package_build";
  }
  if (stage === "post_confirmed_m8_resume") {
    return "m8_authorization";
  }
  return stage === "post_verified_resume"
    ? "engagement_activate"
    : "signature_submit";
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function fail(code: string): never {
  throw new Error(code);
}

export function assertM4T3LabEnvironment(
  env: M4T3LabEnvironment,
  stage: M4T3LabStage
): { expectedSystemIdentifier: string; role: string } {
  const migrationStage =
    stage === "baseline" ||
    stage === "migration_0055" ||
    stage === "migration_0056";
  const role = migrationStage
    ? PHASE15_M4_T3_LAB.migrator
    : PHASE15_M4_T3_LAB.runner;
  if (
    env.NODE_ENV !== "test" ||
    env.POSTGRES_URL !== `postgres:///${PHASE15_M4_T3_LAB.database}` ||
    env.PGHOST !== PHASE15_M4_T3_LAB.socket ||
    env.PGPORT !== PHASE15_M4_T3_LAB.port ||
    env.PGUSER !== role ||
    env.DATABASE_URL !== undefined ||
    env.PGPASSWORD !== undefined ||
    env.PGSERVICE !== undefined ||
    env.PGSERVICEFILE !== undefined ||
    env.PHASE15_M4_T3_LAB_SCOPE !== PHASE15_M4_T3_LAB.expectedScope
  ) {
    fail("invalid_m4_t3_lab_coordinates");
  }

  const allowedPgKeys = new Set(["PGHOST", "PGPORT", "PGUSER"]);
  if (
    Object.keys(env).some(
      (key) => key.startsWith("PG") && !allowedPgKeys.has(key)
    )
  ) {
    fail("unexpected_postgres_environment");
  }

  if (
    migrationStage &&
    env.PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.migrationAuthorization
  ) {
    fail("m4_t3_lab_migration_authorization_required");
  }
  if (
    stage === "acceptance" &&
    env.PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.writeAuthorization
  ) {
    fail("m4_t3_lab_synthetic_write_authorization_required");
  }
  if (
    stage === "signature_resume" &&
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.signatureResumeAuthorization
  ) {
    fail("m4_t3_lab_signature_resume_authorization_required");
  }
  if (
    (stage === "inspection" ||
      stage === "post_verified_inspection" ||
      stage === "post_disclosure_inspection" ||
      stage === "m8_version_diagnostic") &&
    (env.PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION !== undefined ||
      env.PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION !== undefined ||
      env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !== undefined ||
      env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION !== undefined ||
      env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION !==
        undefined ||
      env.PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION !== undefined)
  ) {
    fail("m4_t3_lab_read_only_inspection_rejects_write_authorization");
  }
  if (
    stage === "post_verified_resume" &&
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postVerifiedResumeAuthorization
  ) {
    fail("m4_t3_lab_post_verified_resume_authorization_required");
  }
  if (
    stage === "post_confirmed_m8_resume" &&
    env.PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postM8ResumeAuthorization
  ) {
    fail("m4_t3_lab_post_m8_resume_authorization_required");
  }
  if (
    stage === "post_accepted_handoff_resume" &&
    env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postAcceptedHandoffResumeAuthorization
  ) {
    fail("m4_t3_lab_post_accepted_handoff_resume_authorization_required");
  }
  if (
    stage !== "post_confirmed_m8_resume" &&
    env.PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_lab_unexpected_post_m8_resume_authorization");
  }
  if (
    stage !== "post_accepted_handoff_resume" &&
    env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION !==
      undefined
  ) {
    fail("m4_t3_lab_unexpected_post_accepted_handoff_resume_authorization");
  }

  const expectedSystemIdentifier =
    env.PHASE15_M4_T3_LAB_EXPECTED_SYSTEM_IDENTIFIER ?? "";
  if (!/^\d{10,20}$/u.test(expectedSystemIdentifier)) {
    fail("m4_t3_lab_system_identifier_required");
  }
  return { expectedSystemIdentifier, role };
}

export function assertM4T3LabClientCoordinates(
  client: {
    options: {
      database?: string;
      path?: string;
      port?: number | readonly number[];
      user?: string;
    };
  },
  role: string
) {
  const expectedPort = Number(PHASE15_M4_T3_LAB.port);
  const portMatches = Array.isArray(client.options.port)
    ? client.options.port.length === 1 &&
      client.options.port[0] === expectedPort
    : client.options.port === expectedPort;
  if (
    client.options.database !== PHASE15_M4_T3_LAB.database ||
    client.options.path !==
      `${PHASE15_M4_T3_LAB.socket}/.s.PGSQL.${PHASE15_M4_T3_LAB.port}` ||
    !portMatches ||
    client.options.user !== role
  ) {
    fail("m4_t3_lab_client_target_mismatch");
  }
}

/**
 * An append-only fixture can only be continued with an explicit, exact-scope
 * authorization. Fresh acceptance runs leave all resume variables absent.
 */
export function assertM4T3LabResumeRequest(
  env: M4T3LabEnvironment
): M4T3RetainedResumeRequest | null {
  const authorization = env.PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION;
  const runId = env.PHASE15_M4_T3_LAB_RESUME_RUN;
  const projectId = env.PHASE15_M4_T3_LAB_RESUME_PROJECT_ID;
  if (
    authorization === undefined &&
    runId === undefined &&
    projectId === undefined
  ) {
    return null;
  }
  if (
    authorization !== PHASE15_M4_T3_LAB.resumeAuthorization ||
    typeof runId !== "string" ||
    !UUID.test(runId) ||
    typeof projectId !== "string" ||
    !UUID.test(projectId)
  ) {
    fail("invalid_m4_t3_lab_resume_request");
  }
  return { runId, projectId };
}

export function assertM4T3LabSignatureResumeRequest(
  env: M4T3LabEnvironment,
  stage: "inspection" | "signature_resume"
): M4T3SignatureResumeRequest {
  if (
    env.PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_RUN !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_PROJECT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_signature_resume_rejects_legacy_resume_authorization");
  }
  const runId = env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN;
  const projectId = env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID;
  const engagementId = env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID;
  const attemptId = env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID;
  if (
    typeof projectId !== "string" ||
    !UUID.test(projectId) ||
    typeof engagementId !== "string" ||
    !UUID.test(engagementId) ||
    typeof attemptId !== "string" ||
    !UUID.test(attemptId)
  ) {
    fail("invalid_m4_t3_signature_resume_scope");
  }
  if (runId !== undefined && !UUID.test(runId)) {
    fail("invalid_m4_t3_signature_resume_scope");
  }
  if (
    stage === "signature_resume" &&
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.signatureResumeAuthorization
  ) {
    fail("m4_t3_lab_signature_resume_authorization_required");
  }
  if (
    (stage === "inspection" &&
      env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !== undefined) ||
    env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_lab_read_only_inspection_rejects_write_authorization");
  }
  return { runId, projectId, engagementId, attemptId };
}

export function assertM4T3LabPostDisclosureResumeRequest(
  env: M4T3LabEnvironment,
  stage: "post_disclosure_inspection" | "post_disclosure_resume"
): M4T3PostDisclosureResumeRequest {
  if (
    env.PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_RUN !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_PROJECT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_RUN !== undefined ||
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_PROJECT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ENGAGEMENT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID !== undefined
  ) {
    fail("m4_t3_post_disclosure_resume_rejects_other_authorization");
  }
  const runId = env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_RUN;
  const projectId = env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_PROJECT_ID;
  const engagementId =
    env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_ENGAGEMENT_ID;
  if (
    typeof runId !== "string" ||
    !UUID.test(runId) ||
    typeof projectId !== "string" ||
    !UUID.test(projectId) ||
    typeof engagementId !== "string" ||
    !UUID.test(engagementId)
  ) {
    fail("invalid_m4_t3_post_disclosure_resume_scope");
  }
  if (
    stage === "post_disclosure_resume" &&
    env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postDisclosureResumeAuthorization
  ) {
    fail("m4_t3_lab_post_disclosure_resume_authorization_required");
  }
  if (
    stage === "post_disclosure_inspection" &&
    env.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_lab_read_only_inspection_rejects_write_authorization");
  }
  return { runId, projectId, engagementId };
}

/** Exact scope for read-only M8 diagnosis or an explicitly authorized continuation. */
export function assertM4T3LabPostM8Request(
  env: M4T3LabEnvironment,
  stage: "m8_version_diagnostic" | "post_confirmed_m8_resume"
): M4T3PostM8Request {
  const forbidden = [
    "PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_RESUME_RUN",
    "PHASE15_M4_T3_LAB_RESUME_PROJECT_ID",
    "PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_RUN",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_PROJECT_ID",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ENGAGEMENT_ID",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID",
    "PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_RUN",
    "PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_PROJECT_ID",
    "PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_ENGAGEMENT_ID",
  ];
  if (
    forbidden.some((key) => env[key] !== undefined) ||
    (stage === "m8_version_diagnostic" &&
      env.PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION !== undefined) ||
    (stage === "post_confirmed_m8_resume" &&
      env.PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION !==
        PHASE15_M4_T3_LAB.postM8ResumeAuthorization)
  ) {
    fail(
      stage === "m8_version_diagnostic"
        ? "m4_t3_m8_diagnostic_rejects_write_authorization"
        : "m4_t3_post_m8_resume_rejects_other_authorization"
    );
  }
  const runId = env.PHASE15_M4_T3_LAB_POST_M8_RESUME_RUN;
  const projectId = env.PHASE15_M4_T3_LAB_POST_M8_RESUME_PROJECT_ID;
  const engagementId = env.PHASE15_M4_T3_LAB_POST_M8_RESUME_ENGAGEMENT_ID;
  if (
    typeof runId !== "string" ||
    !UUID.test(runId) ||
    typeof projectId !== "string" ||
    !UUID.test(projectId) ||
    typeof engagementId !== "string" ||
    !UUID.test(engagementId)
  ) {
    fail("invalid_m4_t3_post_m8_resume_scope");
  }
  return { runId, projectId, engagementId };
}

/** Exact scope for recording observations after the retained accepted handoff. */
export function assertM4T3LabPostAcceptedHandoffResumeRequest(
  env: M4T3LabEnvironment
): M4T3PostAcceptedHandoffResumeRequest {
  const forbidden = [
    "PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_RESUME_RUN",
    "PHASE15_M4_T3_LAB_RESUME_PROJECT_ID",
    "PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION",
    "PHASE15_M4_T3_LAB_POST_HANDOFF_RESUME_AUTHORIZATION",
  ];
  if (
    forbidden.some((key) => env[key] !== undefined) ||
    env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postAcceptedHandoffResumeAuthorization
  ) {
    fail("m4_t3_post_accepted_handoff_resume_rejects_other_authorization");
  }
  const request = {
    runId: env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_RUN,
    projectId: env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PROJECT_ID,
    engagementId:
      env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_ENGAGEMENT_ID,
    packageId: env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PACKAGE_ID,
    authorizationId:
      env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION_ID,
    handoffId: env.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_HANDOFF_ID,
  };
  if (
    Object.values(request).some(
      (value) => typeof value !== "string" || !UUID.test(value)
    )
  ) {
    fail("invalid_m4_t3_post_accepted_handoff_resume_scope");
  }
  return request as M4T3PostAcceptedHandoffResumeRequest;
}

export function assertM4T3LabPostVerifiedResumeRequest(
  env: M4T3LabEnvironment,
  stage: "post_verified_inspection" | "post_verified_resume"
): M4T3PostVerifiedResumeRequest {
  if (
    env.PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_RUN !== undefined ||
    env.PHASE15_M4_T3_LAB_RESUME_PROJECT_ID !== undefined ||
    env.PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION !== undefined ||
    env.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_post_verified_resume_rejects_other_authorization");
  }
  const runId = env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_RUN;
  const projectId = env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_PROJECT_ID;
  const engagementId = env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ENGAGEMENT_ID;
  const attemptId = env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID;
  if (
    typeof runId !== "string" ||
    !UUID.test(runId) ||
    typeof projectId !== "string" ||
    !UUID.test(projectId) ||
    typeof engagementId !== "string" ||
    !UUID.test(engagementId) ||
    typeof attemptId !== "string" ||
    !UUID.test(attemptId)
  ) {
    fail("invalid_m4_t3_post_verified_resume_scope");
  }
  if (
    stage === "post_verified_resume" &&
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION !==
      PHASE15_M4_T3_LAB.postVerifiedResumeAuthorization
  ) {
    fail("m4_t3_lab_post_verified_resume_authorization_required");
  }
  if (
    stage === "post_verified_inspection" &&
    env.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION !== undefined
  ) {
    fail("m4_t3_lab_read_only_inspection_rejects_write_authorization");
  }
  return { runId, projectId, engagementId, attemptId };
}
