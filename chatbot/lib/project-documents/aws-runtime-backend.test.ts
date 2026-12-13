import assert from "node:assert/strict";
import { test } from "node:test";
import { createAwsDocumentBackend } from "./aws-runtime-backend";

const valid: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  AUTH_URL: "https://example.test",
  ECS_CONTAINER_METADATA_URI_V4: "http://169.254.170.2/v4/task",
  AWS_CONTAINER_CREDENTIALS_RELATIVE_URI:
    "/v2/credentials/00000000-0000-0000-0000-000000000001",
  PHASE15_PROJECT_DOCUMENTS_AWS_ENABLED: "true",
  PHASE13_PROJECT_DOCUMENTS_ENABLED: "true",
  PHASE13_PROJECT_DOCUMENT_AWS_ADAPTERS_ENABLED: "true",
  PHASE15_PROJECT_DOCUMENTS_AWS_PROOF_KEY: "ab".repeat(32),
  PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_VERSION: "test-notice-v1",
  PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_EN: "Test notice",
  PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_ZH: "测试通知",
  PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS:
    "11111111-1111-1111-1111-111111111111",
  PHASE15_PROJECT_DOCUMENTS_AWS_ACCOUNT_ID: "123456789012",
  PHASE15_PROJECT_DOCUMENTS_AWS_REGION: "ap-southeast-2",
  PHASE15_PROJECT_DOCUMENTS_AWS_BUCKET: "example-private-documents",
};

test("AWS document backend rejects incomplete configuration and synthetic notice", () => {
  for (const change of [
    { NODE_ENV: "development" },
    { ECS_CONTAINER_METADATA_URI_V4: undefined },
    { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: undefined },
    { AWS_ACCESS_KEY_ID: "invalid-static-key" },
    { AUTH_URL: "http://example.test" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_ENABLED: undefined },
    { PHASE13_PROJECT_DOCUMENTS_ENABLED: undefined },
    { PHASE13_PROJECT_DOCUMENT_AWS_ADAPTERS_ENABLED: undefined },
    { PHASE15_PROJECT_DOCUMENTS_AWS_PROOF_KEY: "bad" },
    {
      PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_VERSION: "local-synthetic-files-v1",
    },
    { PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_EN: "" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_ZH: "" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS: "" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS: "not-a-user" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_ACCOUNT_ID: "bad" },
    { PHASE15_PROJECT_DOCUMENTS_AWS_BUCKET: "bad..bucket" },
  ] satisfies Partial<NodeJS.ProcessEnv>[]) {
    assert.equal(createAwsDocumentBackend({ ...valid, ...change }), null);
  }
  const backend = createAwsDocumentBackend(valid);
  assert.ok(backend);
  assert.equal(backend.allowUser("11111111-1111-1111-1111-111111111111"), true);
  assert.equal(
    backend.allowUser("22222222-2222-2222-2222-222222222222"),
    false
  );
});

test("open customer testing removes only the AWS document user allowlist", () => {
  const env = {
    ...valid,
    CUSTOMER_OPEN_TEST_ACCESS: "true",
    PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS: "",
  };
  const backend = createAwsDocumentBackend(env);
  assert.ok(backend);
  assert.equal(backend.allowUser("22222222-2222-2222-2222-222222222222"), true);
  assert.ok(
    createAwsDocumentBackend({
      ...env,
      PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS: "not-a-user",
    })
  );
  assert.equal(
    createAwsDocumentBackend({ ...env, CUSTOMER_OPEN_TEST_ACCESS: "TRUE" }),
    null
  );
  assert.equal(
    createAwsDocumentBackend({
      ...env,
      PHASE13_PROJECT_DOCUMENTS_ENABLED: "false",
    }),
    null
  );
  assert.equal(
    createAwsDocumentBackend({
      ...env,
      PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_EN: "",
    }),
    null
  );
  assert.equal(
    createAwsDocumentBackend({ ...env, AUTH_URL: "http://example.test" }),
    null
  );
});
