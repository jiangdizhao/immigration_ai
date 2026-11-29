import assert from "node:assert/strict";
import { test } from "node:test";
import { SubmissionAuthorizationError } from "../lib/submission-authorization/contracts";
import {
  sanitizedRepositoryFailure,
  sanitizedSubmissionAuthorizationErrorCode,
} from "./phase15-m4-t3-lab-diagnostics";

test("sanitizer retains array operator identity, SQLSTATE, and nested causes", () => {
  const postgresError = Object.assign(
    new Error("operator does not exist: character varying[] = text[]"),
    { code: "42883" }
  );
  const wrapped = Object.assign(new Error("repository operation failed"), {
    cause: postgresError,
  });

  assert.deepEqual(sanitizedRepositoryFailure(wrapped), {
    sqlstate: "42883",
    postgresDiagnostic: "operator does not exist: character varying[] = text[]",
    errorType: "postgres_error",
  });
});

test("sanitizer keeps bounded function signatures and established error fields", () => {
  const postgresError = Object.assign(
    new Error(
      "function phase15_m4_scope_check(character varying[]) does not exist"
    ),
    { code: "42883", constraint_name: "ServiceEngagementTarget_complete" }
  );

  assert.deepEqual(sanitizedRepositoryFailure(postgresError), {
    sqlstate: "42883",
    constraint: "ServiceEngagementTarget_complete",
    postgresDiagnostic:
      "function phase15_m4_scope_check(character varying[]) does not exist",
    errorType: "postgres_error",
  });
});

test("sanitizer does not retain arbitrary SQL, parameters, or customer material", () => {
  const raw =
    "operator does not exist: character varying[] = text[]; SELECT 'private value'";
  const postgresError = Object.assign(new Error(raw), { code: "42883" });

  assert.deepEqual(sanitizedRepositoryFailure(postgresError), {
    sqlstate: "42883",
    errorType: "postgres_error",
  });
});

test("runner diagnostic preserves only allowlisted SubmissionAuthorizationError codes", () => {
  assert.equal(
    sanitizedSubmissionAuthorizationErrorCode(
      new SubmissionAuthorizationError("source_unavailable")
    ),
    "source_unavailable"
  );
  assert.equal(
    sanitizedSubmissionAuthorizationErrorCode(
      Object.assign(new Error("private SQL and customer data"), {
        code: "source_unavailable",
      })
    ),
    undefined
  );
});
