import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertM4T3LabClientCoordinates,
  assertM4T3LabEnvironment,
  assertM4T3LabPostAcceptedHandoffResumeRequest,
  assertM4T3LabPostDisclosureResumeRequest,
  assertM4T3LabPostM8Request,
  assertM4T3LabPostVerifiedResumeRequest,
  assertM4T3LabResumeRequest,
  assertM4T3LabSignatureResumeRequest,
  m4T3ResumeEntryStage,
  PHASE15_M4_T3_LAB,
} from "./phase15-m4-t3-lab-guard";

const systemIdentifier = "7713053283141533707";

function env(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "test",
    POSTGRES_URL: `postgres:///${PHASE15_M4_T3_LAB.database}`,
    PGHOST: PHASE15_M4_T3_LAB.socket,
    PGPORT: PHASE15_M4_T3_LAB.port,
    PGUSER: PHASE15_M4_T3_LAB.runner,
    PHASE15_M4_T3_LAB_SCOPE: PHASE15_M4_T3_LAB.expectedScope,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: PHASE15_M4_T3_LAB.writeAuthorization,
    PHASE15_M4_T3_LAB_EXPECTED_SYSTEM_IDENTIFIER: systemIdentifier,
    ...overrides,
  };
}

test("T3 acceptance guard pins exact isolated database and synthetic scope", () => {
  assert.deepEqual(assertM4T3LabEnvironment(env(), "acceptance"), {
    expectedSystemIdentifier: systemIdentifier,
    role: PHASE15_M4_T3_LAB.runner,
  });
  for (const override of [
    { POSTGRES_URL: "postgres:///immigration_legal" },
    { PGHOST: "/var/run/postgresql" },
    { PGPORT: "5432" },
    { PGUSER: "rico_local" },
    { DATABASE_URL: "postgres:///chatbot" },
    { PGPASSWORD: "forbidden" },
    { PHASE15_M4_T3_LAB_SCOPE: "" },
    { PHASE15_M4_T3_LAB_EXPECTED_SYSTEM_IDENTIFIER: "" },
    { PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: "" },
  ]) {
    assert.throws(() => assertM4T3LabEnvironment(env(override), "acceptance"));
  }
});

test("migration stages require the dedicated migrator and migration approval", () => {
  const baseline = env({
    PGUSER: PHASE15_M4_T3_LAB.migrator,
    PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION:
      PHASE15_M4_T3_LAB.migrationAuthorization,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(assertM4T3LabEnvironment(baseline, "baseline"), {
    expectedSystemIdentifier: systemIdentifier,
    role: PHASE15_M4_T3_LAB.migrator,
  });
  assert.throws(() =>
    assertM4T3LabEnvironment(
      { ...baseline, PGUSER: PHASE15_M4_T3_LAB.runner },
      "migration_0055"
    )
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(
      { ...baseline, PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION: "" },
      "migration_0055"
    )
  );
  assert.deepEqual(
    assertM4T3LabEnvironment(
      { ...baseline, PGPORT: PHASE15_M4_T3_LAB.port },
      "migration_0056"
    ),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.migrator,
    }
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(
      { ...baseline, PGUSER: PHASE15_M4_T3_LAB.runner },
      "migration_0056"
    )
  );
});

test("shared runtime client must identify the expected database and Unix socket", () => {
  assert.doesNotThrow(() =>
    assertM4T3LabClientCoordinates(
      {
        options: {
          database: PHASE15_M4_T3_LAB.database,
          path: `${PHASE15_M4_T3_LAB.socket}/.s.PGSQL.${PHASE15_M4_T3_LAB.port}`,
          port: [Number(PHASE15_M4_T3_LAB.port)],
          user: PHASE15_M4_T3_LAB.runner,
        },
      },
      PHASE15_M4_T3_LAB.runner
    )
  );
  assert.throws(() =>
    assertM4T3LabClientCoordinates(
      {
        options: {
          database: "immigration_legal",
          path: `${PHASE15_M4_T3_LAB.socket}/.s.PGSQL.${PHASE15_M4_T3_LAB.port}`,
          port: Number(PHASE15_M4_T3_LAB.port),
          user: PHASE15_M4_T3_LAB.runner,
        },
      },
      PHASE15_M4_T3_LAB.runner
    )
  );
});

test("retained-fixture resume requires an explicit token and exact UUID scope", () => {
  const request = {
    PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.resumeAuthorization,
    PHASE15_M4_T3_LAB_RESUME_RUN: "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_RESUME_PROJECT_ID: "166944b4-b030-498c-b4ab-f02562501910",
  };
  assert.equal(assertM4T3LabResumeRequest({}), null);
  assert.deepEqual(assertM4T3LabResumeRequest(request), {
    runId: request.PHASE15_M4_T3_LAB_RESUME_RUN,
    projectId: request.PHASE15_M4_T3_LAB_RESUME_PROJECT_ID,
  });
  for (const invalid of [
    { ...request, PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION: "" },
    { ...request, PHASE15_M4_T3_LAB_RESUME_RUN: undefined },
    { ...request, PHASE15_M4_T3_LAB_RESUME_PROJECT_ID: "not-a-uuid" },
    { PHASE15_M4_T3_LAB_RESUME_RUN: request.PHASE15_M4_T3_LAB_RESUME_RUN },
  ]) {
    assert.throws(() => assertM4T3LabResumeRequest(invalid));
  }
});

test("signature-state inspection is read-only and signature retry has separate exact authorization", () => {
  const scope = {
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN:
      "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID:
      "166944b4-b030-498c-b4ab-f02562501910",
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID:
      "8dd842f7-4f10-4c3b-9910-c531872b21a0",
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID:
      "4a7f8ed2-1d7a-4e76-96cf-37472db99ce1",
  };
  const inspectionEnv = env({
    ...scope,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(assertM4T3LabEnvironment(inspectionEnv, "inspection"), {
    expectedSystemIdentifier: systemIdentifier,
    role: PHASE15_M4_T3_LAB.runner,
  });
  assert.deepEqual(
    assertM4T3LabSignatureResumeRequest(inspectionEnv, "inspection"),
    {
      runId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN,
      projectId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID,
      engagementId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID,
      attemptId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID,
    }
  );
  const derivedRunScope = {
    ...scope,
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_RUN: undefined,
  };
  assert.deepEqual(
    assertM4T3LabSignatureResumeRequest(
      env({
        ...derivedRunScope,
        PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
      }),
      "inspection"
    ),
    {
      projectId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_PROJECT_ID,
      engagementId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ENGAGEMENT_ID,
      attemptId: scope.PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID,
      runId: undefined,
    }
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(
      {
        ...inspectionEnv,
        PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION:
          PHASE15_M4_T3_LAB.writeAuthorization,
      },
      "inspection"
    )
  );

  const writeEnv = {
    ...inspectionEnv,
    PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.signatureResumeAuthorization,
  };
  assert.deepEqual(assertM4T3LabEnvironment(writeEnv, "signature_resume"), {
    expectedSystemIdentifier: systemIdentifier,
    role: PHASE15_M4_T3_LAB.runner,
  });
  assert.deepEqual(
    assertM4T3LabSignatureResumeRequest(writeEnv, "signature_resume"),
    assertM4T3LabSignatureResumeRequest(inspectionEnv, "inspection")
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(inspectionEnv, "signature_resume")
  );
  assert.throws(() =>
    assertM4T3LabSignatureResumeRequest(
      {
        ...writeEnv,
        PHASE15_M4_T3_LAB_RESUME_AUTHORIZATION:
          PHASE15_M4_T3_LAB.resumeAuthorization,
      },
      "signature_resume"
    )
  );
  assert.throws(() =>
    assertM4T3LabSignatureResumeRequest(
      {
        ...writeEnv,
        PHASE15_M4_T3_LAB_MIGRATION_AUTHORIZATION:
          PHASE15_M4_T3_LAB.migrationAuthorization,
      },
      "signature_resume"
    )
  );
  assert.throws(() =>
    assertM4T3LabSignatureResumeRequest(
      {
        ...inspectionEnv,
        PHASE15_M4_T3_LAB_SIGNATURE_RESUME_ATTEMPT_ID: "bad",
      },
      "inspection"
    )
  );
});

test("post-verified inspection is read-only and continuation has distinct exact authorization", () => {
  const scope = {
    PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_RUN:
      "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_PROJECT_ID:
      "166944b4-b030-498c-b4ab-f02562501910",
    PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ENGAGEMENT_ID:
      "8dd842f7-4f10-4c3b-9910-c531872b21a0",
    PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID:
      "c58646ff-7d71-454d-a031-6ae407736738",
  };
  const inspectionEnv = env({
    ...scope,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(
    assertM4T3LabEnvironment(inspectionEnv, "post_verified_inspection"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostVerifiedResumeRequest(
      inspectionEnv,
      "post_verified_inspection"
    ),
    {
      runId: scope.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_RUN,
      projectId: scope.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_PROJECT_ID,
      engagementId: scope.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ENGAGEMENT_ID,
      attemptId: scope.PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID,
    }
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(
      {
        ...inspectionEnv,
        PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION:
          PHASE15_M4_T3_LAB.postVerifiedResumeAuthorization,
      },
      "post_verified_inspection"
    )
  );

  const resumeEnv = {
    ...inspectionEnv,
    PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.postVerifiedResumeAuthorization,
  };
  assert.deepEqual(
    assertM4T3LabEnvironment(resumeEnv, "post_verified_resume"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostVerifiedResumeRequest(resumeEnv, "post_verified_resume"),
    assertM4T3LabPostVerifiedResumeRequest(
      inspectionEnv,
      "post_verified_inspection"
    )
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(inspectionEnv, "post_verified_resume")
  );
  assert.equal(m4T3ResumeEntryStage("signature_resume"), "signature_submit");
  assert.equal(
    m4T3ResumeEntryStage("post_verified_resume"),
    "engagement_activate"
  );
  for (const invalid of [
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_SIGNATURE_RESUME_AUTHORIZATION:
        PHASE15_M4_T3_LAB.signatureResumeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION:
        PHASE15_M4_T3_LAB.writeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_ATTEMPT_ID: "bad",
    },
  ]) {
    assert.throws(() =>
      assertM4T3LabPostVerifiedResumeRequest(invalid, "post_verified_resume")
    );
  }
});

test("post-disclosure inspection is read-only and continuation rejects prior authorizations", () => {
  const scope = {
    PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_RUN:
      "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_PROJECT_ID:
      "166944b4-b030-498c-b4ab-f02562501910",
    PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_ENGAGEMENT_ID:
      "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  };
  const inspectionEnv = env({
    ...scope,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(
    assertM4T3LabEnvironment(inspectionEnv, "post_disclosure_inspection"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostDisclosureResumeRequest(
      inspectionEnv,
      "post_disclosure_inspection"
    ),
    {
      runId: scope.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_RUN,
      projectId: scope.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_PROJECT_ID,
      engagementId:
        scope.PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_ENGAGEMENT_ID,
    }
  );
  assert.throws(() =>
    assertM4T3LabEnvironment(
      {
        ...inspectionEnv,
        PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION:
          PHASE15_M4_T3_LAB.postDisclosureResumeAuthorization,
      },
      "post_disclosure_inspection"
    )
  );
  const resumeEnv = {
    ...inspectionEnv,
    PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.postDisclosureResumeAuthorization,
  };
  assert.deepEqual(
    assertM4T3LabPostDisclosureResumeRequest(
      resumeEnv,
      "post_disclosure_resume"
    ),
    assertM4T3LabPostDisclosureResumeRequest(
      inspectionEnv,
      "post_disclosure_inspection"
    )
  );
  assert.equal(
    m4T3ResumeEntryStage("post_disclosure_resume"),
    "m8_package_build"
  );
  for (const invalid of [
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION:
        PHASE15_M4_T3_LAB.writeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_POST_VERIFIED_RESUME_AUTHORIZATION:
        PHASE15_M4_T3_LAB.postVerifiedResumeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_PROJECT_ID: "bad",
    },
  ]) {
    assert.throws(() =>
      assertM4T3LabPostDisclosureResumeRequest(
        invalid,
        "post_disclosure_resume"
      )
    );
  }
});

test("M8 diagnostic is read-only and resumed M8 requires its own exact authorization", () => {
  const request = {
    PHASE15_M4_T3_LAB_POST_M8_RESUME_RUN:
      "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_POST_M8_RESUME_PROJECT_ID:
      "166944b4-b030-498c-b4ab-f02562501910",
    PHASE15_M4_T3_LAB_POST_M8_RESUME_ENGAGEMENT_ID:
      "8dd842f7-4f10-4c3b-9910-c531872b21a0",
  };
  const inspectionEnv = env({
    ...request,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(
    assertM4T3LabEnvironment(inspectionEnv, "m8_version_diagnostic"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostM8Request(inspectionEnv, "m8_version_diagnostic"),
    {
      runId: request.PHASE15_M4_T3_LAB_POST_M8_RESUME_RUN,
      projectId: request.PHASE15_M4_T3_LAB_POST_M8_RESUME_PROJECT_ID,
      engagementId: request.PHASE15_M4_T3_LAB_POST_M8_RESUME_ENGAGEMENT_ID,
    }
  );
  assert.throws(() =>
    assertM4T3LabPostM8Request(
      {
        ...inspectionEnv,
        PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION:
          PHASE15_M4_T3_LAB.postM8ResumeAuthorization,
      },
      "m8_version_diagnostic"
    )
  );

  const resumeEnv = {
    ...inspectionEnv,
    PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.postM8ResumeAuthorization,
  };
  assert.deepEqual(
    assertM4T3LabEnvironment(resumeEnv, "post_confirmed_m8_resume"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostM8Request(resumeEnv, "post_confirmed_m8_resume"),
    assertM4T3LabPostM8Request(inspectionEnv, "m8_version_diagnostic")
  );
  assert.equal(
    m4T3ResumeEntryStage("post_confirmed_m8_resume"),
    "m8_authorization"
  );
  for (const invalid of [
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION:
        PHASE15_M4_T3_LAB.writeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION:
        PHASE15_M4_T3_LAB.postDisclosureResumeAuthorization,
    },
    {
      ...resumeEnv,
      PHASE15_M4_T3_LAB_POST_M8_RESUME_PROJECT_ID: "bad",
    },
  ]) {
    assert.throws(() =>
      assertM4T3LabPostM8Request(invalid, "post_confirmed_m8_resume")
    );
  }
});

test("accepted-handoff continuation requires a dedicated authorization and all retained M8 identities", () => {
  const request = {
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION:
      PHASE15_M4_T3_LAB.postAcceptedHandoffResumeAuthorization,
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_RUN:
      "873b1c9c-f325-4e25-a0a9-40e1c3179d73",
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PROJECT_ID:
      "166944b4-b030-498c-b4ab-f02562501910",
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_ENGAGEMENT_ID:
      "8dd842f7-4f10-4c3b-9910-c531872b21a0",
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PACKAGE_ID:
      "62c46b7f-0f37-4b8b-970c-2e71e42c8cbe",
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION_ID:
      "e6fccb6c-7faa-49d3-8e44-c947d2c4962a",
    PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_HANDOFF_ID:
      "96fd37bc-0cab-4064-bd52-7c1eefa3ab1d",
  };
  const continuationEnv = env({
    ...request,
    PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION: undefined,
  });
  assert.deepEqual(
    assertM4T3LabEnvironment(continuationEnv, "post_accepted_handoff_resume"),
    {
      expectedSystemIdentifier: systemIdentifier,
      role: PHASE15_M4_T3_LAB.runner,
    }
  );
  assert.deepEqual(
    assertM4T3LabPostAcceptedHandoffResumeRequest(continuationEnv),
    {
      runId: request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_RUN,
      projectId:
        request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PROJECT_ID,
      engagementId:
        request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_ENGAGEMENT_ID,
      packageId:
        request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PACKAGE_ID,
      authorizationId:
        request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION_ID,
      handoffId:
        request.PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_HANDOFF_ID,
    }
  );

  for (const invalid of [
    {
      ...continuationEnv,
      PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_PACKAGE_ID: "bad",
    },
    {
      ...continuationEnv,
      PHASE15_M4_T3_LAB_WRITE_AUTHORIZATION:
        PHASE15_M4_T3_LAB.writeAuthorization,
    },
    {
      ...continuationEnv,
      PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION:
        PHASE15_M4_T3_LAB.postM8ResumeAuthorization,
    },
    {
      ...continuationEnv,
      PHASE15_M4_T3_LAB_POST_DISCLOSURE_RESUME_AUTHORIZATION:
        PHASE15_M4_T3_LAB.postDisclosureResumeAuthorization,
    },
    {
      ...continuationEnv,
      PHASE15_M4_T3_LAB_POST_ACCEPTED_HANDOFF_RESUME_AUTHORIZATION: "",
    },
  ]) {
    assert.throws(() => assertM4T3LabPostAcceptedHandoffResumeRequest(invalid));
  }
  assert.throws(() =>
    assertM4T3LabEnvironment(
      {
        ...continuationEnv,
        PHASE15_M4_T3_LAB_POST_M8_RESUME_AUTHORIZATION:
          PHASE15_M4_T3_LAB.postM8ResumeAuthorization,
      },
      "post_accepted_handoff_resume"
    )
  );
});
