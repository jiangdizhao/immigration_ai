import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LOCAL_DOCUMENT_DATABASE,
  LOCAL_DOCUMENT_SOCKET,
  localProjectDocumentConfig,
} from "./local-runtime";

test("local document configuration fails closed for production, remote or mismatched databases", () => {
  const local = {
    NODE_ENV: "development",
    PHASE15_PROJECT_DOCUMENTS_LOCAL: "synthetic",
    PHASE13_PROJECT_DOCUMENTS_ENABLED: "true",
    PHASE15_PROJECT_DOCUMENTS_LOCAL_DATABASE: LOCAL_DOCUMENT_DATABASE,
    PHASE15_PROJECT_DOCUMENTS_LOCAL_ROOT: "/tmp/private-document-store",
    PHASE15_PROJECT_DOCUMENTS_LOCAL_SCANNER: "/usr/bin/clamscan",
    PHASE15_PROJECT_DOCUMENTS_LOCAL_DEFINITIONS: "/var/lib/clamav",
    PHASE15_PROJECT_DOCUMENTS_LOCAL_PROOF_KEY: "76".repeat(32),
    POSTGRES_URL: `postgresql:///${LOCAL_DOCUMENT_DATABASE}`,
    PGHOST: LOCAL_DOCUMENT_SOCKET,
    PGPORT: "55432",
    PGUSER: "phase15_m1_runner",
  } as const;
  assert.ok(localProjectDocumentConfig(local));
  for (const overridden of [
    { NODE_ENV: "production" as const },
    { PHASE15_PROJECT_DOCUMENTS_LOCAL: undefined },
    { PHASE13_PROJECT_DOCUMENTS_ENABLED: "false" },
    { AWS_EXECUTION_ENV: "AWS_ECS_FARGATE" },
    { PGHOST: "localhost" },
    { PGPORT: "5432" },
    { PGUSERNAME: "another_role" },
    { POSTGRES_URL: `postgresql://remote/${LOCAL_DOCUMENT_DATABASE}` },
    { POSTGRES_URL: "postgresql:///other_database" },
    { PHASE15_PROJECT_DOCUMENTS_LOCAL_DEFINITIONS: undefined },
    { PHASE15_PROJECT_DOCUMENTS_LOCAL_PROOF_KEY: "short" },
  ]) {
    assert.equal(localProjectDocumentConfig({ ...local, ...overridden }), null);
  }
});
