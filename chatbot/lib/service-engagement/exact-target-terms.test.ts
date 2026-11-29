import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXACT_TARGET_TERMS_SCHEMA_VERSION,
  exactTargetTermsMatchPersistedSet,
  parseExactTargetAgreementTerms,
} from "./exact-target-terms";
import {
  exactTargetEngagementEnabled,
  parseServiceAgreementTerms,
} from "./policy";

const projectId = "10000000-0000-4000-8000-000000000001";
const schoolA = "aaaaaaaa-0000-4000-8000-000000000001";
const schoolB = "bbbbbbbb-0000-4000-8000-000000000002";
const visa = "cccccccc-0000-4000-8000-000000000003";
const school = (targetId: string) => ({
  targetKind: "managed_school_application",
  targetId,
  scopeCode: "school_admissions",
});
const student = (targetId: string) => ({
  targetKind: "student_500_visa_application",
  targetId,
  scopeCode: "student_500_visa",
});
const terms = {
  schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
  projectId,
  title: "Synthetic terms",
  serviceMode: "managed",
  scopeCodes: ["student_500_visa", "school_admissions"],
  clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic only" }],
  targets: [student(visa), school(schoolB), school(schoolA)],
};

test("v2 terms bind a canonical, project-specific target set", () => {
  const first = parseExactTargetAgreementTerms(terms);
  const reordered = parseExactTargetAgreementTerms({
    ...terms,
    targets: [school(schoolA.toUpperCase()), student(visa), school(schoolB)],
    scopeCodes: ["school_admissions", "student_500_visa"],
  });
  assert.ok(first);
  assert.deepEqual(first, reordered);
  assert.deepEqual(
    first.targets.map((item) => item.targetId),
    [schoolA, schoolB, visa]
  );
  assert.notEqual(
    first.termsSha256,
    parseExactTargetAgreementTerms({
      ...terms,
      targets: [school(schoolA), student(visa)],
    })?.termsSha256
  );
  assert.notEqual(
    first.termsSha256,
    parseExactTargetAgreementTerms({
      ...terms,
      projectId: "20000000-0000-4000-8000-000000000002",
    })?.termsSha256
  );
  // The legacy write path must not accept v2 before transaction binding exists.
  assert.equal(parseServiceAgreementTerms(terms), null);
});

test("v2 terms reject duplicate, foreign-shaped and mismatched scopes", () => {
  assert.equal(parseExactTargetAgreementTerms({ ...terms, targets: [] }), null);
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      targets: [school(schoolA), school(schoolA.toUpperCase())],
    }),
    null
  );
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      targets: [{ ...school(schoolA), scopeCode: "student_500_visa" }],
    }),
    null
  );
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      scopeCodes: ["school_admissions"],
    }),
    null
  );
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      targets: [school("free-text")],
    }),
    null
  );
  assert.equal(parseExactTargetAgreementTerms({ ...terms, extra: true }), null);
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      targets: [{ ...school(schoolA), label: "extra" }],
    }),
    null
  );
});

test("v2 terms bound a signed set to 12 schools and one visa target", () => {
  const schools = Array.from({ length: 13 }, (_, index) =>
    school(`aaaaaaaa-0000-4000-8000-${String(index + 1).padStart(12, "0")}`)
  );
  assert.ok(
    parseExactTargetAgreementTerms({
      ...terms,
      scopeCodes: ["school_admissions"],
      targets: schools.slice(0, 12),
    })
  );
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      scopeCodes: ["school_admissions"],
      targets: schools,
    }),
    null
  );
  assert.equal(
    parseExactTargetAgreementTerms({
      ...terms,
      scopeCodes: ["student_500_visa"],
      targets: [student(visa), student("dddddddd-0000-4000-8000-000000000004")],
    }),
    null
  );
});

test("canonical signed bytes match the entire persisted set only", () => {
  const parsed = parseExactTargetAgreementTerms(terms);
  assert.ok(parsed);
  const check = {
    persistedTargets: parsed.targets,
    projectId,
    scopeCodes: parsed.scopeCodes,
    serviceMode: parsed.serviceMode,
    termsPayload: parsed.payload,
    termsSha256: parsed.termsSha256,
  };
  assert.equal(exactTargetTermsMatchPersistedSet(check), true);
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      persistedTargets: check.persistedTargets.slice(1),
    }),
    false
  );
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      persistedTargets: [
        ...check.persistedTargets,
        {
          scopeCode: "school_admissions",
          targetId: schoolA,
          targetKind: "managed_school_application",
        },
      ],
    }),
    false
  );
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      termsSha256: "0".repeat(64),
    }),
    false
  );
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      termsPayload: ` ${check.termsPayload}`,
    }),
    false
  );
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      projectId: "20000000-0000-4000-8000-000000000002",
    }),
    false
  );
  assert.equal(
    exactTargetTermsMatchPersistedSet({
      ...check,
      serviceMode: "self_service",
    }),
    false
  );
});

test("repository refuses v2 terms before a transaction when the capability is disabled", async () => {
  const { createServiceEngagementRepository } = await import(
    "@/lib/db/service-engagement-repository"
  );
  const parsed = parseExactTargetAgreementTerms(terms);
  assert.ok(parsed);
  const database = new Proxy(
    {},
    {
      get() {
        throw new Error("database must not be accessed");
      },
    }
  ) as NonNullable<
    Parameters<typeof createServiceEngagementRepository>[0]
  >["database"];
  const repository = createServiceEngagementRepository({ database });
  assert.throws(
    () =>
      repository.createAgreementVersion({
        actorUserId: schoolA,
        agreementVersionId: schoolB,
        authorityCode: "synthetic",
        authorityRequestSha256: "a".repeat(64),
        engagementId: visa,
        expectedProjectRevision: 1,
        operationId: "synthetic-v2",
        projectId,
        requestHash: "b".repeat(64),
        scopeCodes: parsed.scopeCodes,
        serviceMode: parsed.serviceMode,
        termsPayload: parsed.payload,
        termsSha256: parsed.termsSha256,
      }),
    { code: "invalid_request" }
  );
});

test("v2 preparation flag defaults off and cannot enable a hosted environment", () => {
  assert.equal(exactTargetEngagementEnabled({ NODE_ENV: "test" }), false);
  assert.equal(
    exactTargetEngagementEnabled({
      NODE_ENV: "test",
      PHASE15_M4_COMMERCIAL_PREPARATION_ENABLED: "true",
    }),
    true
  );
  assert.equal(
    exactTargetEngagementEnabled({
      NODE_ENV: "production",
      PHASE15_M4_COMMERCIAL_PREPARATION_ENABLED: "true",
    }),
    false
  );
  assert.equal(
    exactTargetEngagementEnabled({
      NODE_ENV: "test",
      AWS_EXECUTION_ENV: "ecs",
      PHASE15_M4_COMMERCIAL_PREPARATION_ENABLED: "true",
    }),
    false
  );
});
