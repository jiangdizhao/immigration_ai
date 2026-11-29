// biome-ignore-all lint/suspicious/noExplicitAny: the transaction double implements Drizzle's fluent query shape.
// biome-ignore-all lint/suspicious/noThenProperty: Drizzle query builders are thenable.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { createServiceEngagementRepository } from "@/lib/db/service-engagement-repository";
import { hashStaffEmail } from "@/lib/project-staff-assignments/policy";
import {
  EXACT_TARGET_TERMS_SCHEMA_VERSION,
  parseExactTargetAgreementTerms,
} from "./exact-target-terms";
import { createServiceEngagementHandlers } from "./http";
import {
  parseServiceAgreementTerms,
  SERVICE_AGREEMENT_TERMS_SCHEMA_VERSION,
  SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
  serviceEngagementImpactSha256,
} from "./policy";

// A deterministic transaction double exercises the actual repository methods.
// It is not PostgreSQL and does not prove SQL constraints, locks or concurrency.
type Row = Record<string, any>;
type Rows = Record<string, Row[]>;
const dialect = new PgDialect();

function matches(context: Record<string, Row>, condition?: SQL): boolean {
  if (!condition) {
    return true;
  }
  const { sql, params } = dialect.sqlToQuery(condition);
  for (const match of sql.matchAll(
    /"([^"]+)"\."([^"]+)"\s*(=|<>|>)\s*\$(\d+)/gu
  )) {
    const [, table, column, op, number] = match;
    if (!table || !column || !number) {
      throw new Error("invalid predicate");
    }
    const left = context[table]?.[column];
    const right = params[Number(number) - 1];
    if (op === "=" && left !== right) {
      return false;
    }
    if (op === "<>" && left === right) {
      return false;
    }
    if (op === ">" && !(Number(left) > Number(right))) {
      return false;
    }
  }
  for (const match of sql.matchAll(
    /"([^"]+)"\."([^"]+)"\s+in\s*\(([^)]+)\)/giu
  )) {
    const [, table, column, slots] = match;
    if (!table || !column || !slots) {
      throw new Error("invalid predicate");
    }
    const values = [...slots.matchAll(/\$(\d+)/gu)].map(
      (slot) => params[Number(slot[1]) - 1]
    );
    if (!values.includes(context[table]?.[column])) {
      return false;
    }
  }
  if (
    sql.includes("to_jsonb") &&
    sql.includes("legacy_project_v1") &&
    (context.ServiceEngagement?.scopeModel ?? "legacy_project_v1") !==
      "legacy_project_v1"
  ) {
    return false;
  }
  return true;
}

function project(
  selection: Record<string, unknown> | undefined,
  row: Row
): Row {
  if (!selection) {
    return structuredClone(row);
  }
  return Object.fromEntries(
    Object.keys(selection).map((key) => [
      key,
      structuredClone(row[key] ?? null),
    ])
  );
}

function syntheticDatabase(initial: Rows) {
  let state = structuredClone(initial);
  const transaction = async <T>(callback: (tx: any) => Promise<T>) => {
    const rows: Rows = structuredClone(state);
    const tx = {
      select(selection?: Record<string, unknown>) {
        let table = "";
        let joined: string | null = null;
        let condition: SQL | undefined;
        let limit = Number.POSITIVE_INFINITY;
        const query: any = {
          from(value: any) {
            table = getTableName(value);
            return query;
          },
          innerJoin(value: any) {
            joined = getTableName(value);
            return query;
          },
          where(value: SQL) {
            condition = value;
            return query;
          },
          orderBy() {
            return query;
          },
          for() {
            return query;
          },
          limit(value: number) {
            limit = value;
            return query;
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            try {
              const joinedTable = joined;
              const contexts = (rows[table] ?? []).flatMap((row) =>
                joinedTable
                  ? (rows[joinedTable] ?? [])
                      .filter(
                        (other) =>
                          other.engagementId === row.id &&
                          other.projectId === row.projectId
                      )
                      .map((other) => ({ [table]: row, [joinedTable]: other }))
                  : [{ [table]: row }]
              );
              const result = contexts
                .filter((context) => matches(context, condition))
                .slice(0, limit)
                .map((context) => project(selection, context[table] ?? {}));
              return Promise.resolve(result).then(resolve, reject);
            } catch (error) {
              return Promise.reject(error).then(resolve, reject);
            }
          },
        };
        return query;
      },
      insert(value: any) {
        const table = getTableName(value);
        let items: Row[] = [];
        let conflict = false;
        const save = () => {
          const inserted: Row[] = [];
          for (const item of items) {
            rows[table] ??= [];
            const current = rows[table];
            if (
              conflict &&
              current.some(
                (row) =>
                  row.actorUserId === item.actorUserId &&
                  row.operationType === item.operationType &&
                  row.operationId === item.operationId
              )
            ) {
              continue;
            }
            const defaults: Row = { id: randomUUID() };
            if (table === "ServiceEngagement") {
              Object.assign(defaults, {
                status: "draft",
                currentAgreementVersionId: null,
                activatedAt: null,
                activatedProjectRevision: null,
                suspendedAt: null,
                terminatedAt: null,
                terminalReasonCode: null,
              });
            }
            if (table === "ServiceEngagementTarget") {
              Object.assign(defaults, {
                status: "reserved",
                revision: 1,
                releasedAt: null,
                releasedOperationRecordId: null,
                releasedProjectRevision: null,
              });
            }
            if (table === "ServiceAgreementVersion") {
              Object.assign(defaults, {
                issuedAt: null,
                supersededAt: null,
                supersedesAgreementVersionId: null,
                supersededByAgreementVersionId: null,
              });
            }
            if (table === "ServiceSignatureEvidence") {
              Object.assign(defaults, {
                verifiedAt: null,
                rejectionReasonCode: null,
              });
            }
            const row = { ...defaults, ...structuredClone(item) };
            current.push(row);
            inserted.push(row);
          }
          return inserted;
        };
        const builder: any = {
          values(input: Row | Row[]) {
            items = Array.isArray(input) ? input : [input];
            return builder;
          },
          onConflictDoNothing() {
            conflict = true;
            return builder;
          },
          returning(selection?: Record<string, unknown>) {
            return Promise.resolve(
              save().map((row) => project(selection, row))
            );
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            return Promise.resolve(save()).then(resolve, reject);
          },
        };
        return builder;
      },
      update(value: any) {
        const table = getTableName(value);
        let changes: Row = {};
        let condition: SQL | undefined;
        const save = () =>
          (rows[table] ?? [])
            .filter((row) => matches({ [table]: row }, condition))
            .map((row) => {
              Object.assign(row, structuredClone(changes));
              return row;
            });
        const builder: any = {
          set(input: Row) {
            changes = input;
            return builder;
          },
          where(input: SQL) {
            condition = input;
            return builder;
          },
          returning(selection?: Record<string, unknown>) {
            return Promise.resolve(
              save().map((row) => project(selection, row))
            );
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            return Promise.resolve(save()).then(resolve, reject);
          },
        };
        return builder;
      },
      execute(statement: SQL) {
        const query = dialect.sqlToQuery(statement);
        if (!query.sql.startsWith('insert into "ServiceEngagement"')) {
          throw new Error("unexpected raw SQL in synthetic transaction");
        }
        const scopeMatch = query.sql.match(/array\[([^\]]+)\]::text\[\]/u);
        if (!scopeMatch?.[1]) {
          throw new Error("missing scope values");
        }
        const scopes = [...scopeMatch[1].matchAll(/\$(\d+)/gu)].map(
          (slot) => query.params[Number(slot[1]) - 1]
        );
        const values = query.params;
        const index = 4 + scopes.length;
        const row = {
          id: values[0],
          projectId: values[1],
          customerOwnerUserId: values[2],
          serviceMode: values[3],
          scopeCodes: scopes,
          scopeModel: "legacy_project_v1",
          initialTargets: null,
          status: "draft",
          currentAgreementVersionId: null,
          revision: 1,
          createdProjectRevision: values[index],
          lastProjectRevision: values[index + 1],
          createdOperationRecordId: values[index + 2],
          lastOperationRecordId: values[index + 3],
          createdAt: values[index + 4],
          updatedAt: values[index + 5],
          activatedAt: null,
          activatedProjectRevision: null,
          suspendedAt: null,
          terminatedAt: null,
          terminalReasonCode: null,
        };
        rows.ServiceEngagement ??= [];
        rows.ServiceEngagement.push(row);
        return Promise.resolve([]);
      },
    };
    const result = await callback(tx);
    state = rows;
    return result;
  };
  return {
    transaction,
    inspect: () => structuredClone(state),
    append(table: string, row: Row) {
      state[table] ??= [];
      state[table].push(structuredClone(row));
    },
  };
}

const projectId = "10000000-0000-4000-8000-000000000001";
const owner = "10000000-0000-4000-8000-000000000002";
const lawyer = "10000000-0000-4000-8000-000000000003";
const schoolA = "20000000-0000-4000-8000-000000000001";
const schoolB = "20000000-0000-4000-8000-000000000002";
const foreignSchool = "20000000-0000-4000-8000-000000000003";
const visa = "30000000-0000-4000-8000-000000000001";
const school = (targetId: string) => ({
  targetId,
  targetKind: "managed_school_application" as const,
  scopeCode: "school_admissions" as const,
});
const student = {
  targetId: visa,
  targetKind: "student_500_visa_application" as const,
  scopeCode: "student_500_visa" as const,
};

function fixture() {
  const initial: Rows = {
    StudyJourneyProject: [
      { id: projectId, ownerUserId: owner, status: "active", revision: 1 },
    ],
    User: [
      {
        id: owner,
        email: "owner@example.test",
        role: "user",
        emailVerifiedAt: null,
      },
      {
        id: lawyer,
        email: "lawyer@example.test",
        role: "lawyer",
        emailVerifiedAt: new Date(),
      },
    ],
    ProjectStaffAssignment: [
      {
        id: randomUUID(),
        projectId,
        staffUserId: lawyer,
        staffEmailSha256: hashStaffEmail("lawyer@example.test"),
        status: "active",
        purpose: "project_staff_collaboration",
      },
    ],
    SchoolApplication: [
      { id: schoolA, projectId, ownerUserId: owner, status: "draft" },
      { id: schoolB, projectId, ownerUserId: owner, status: "draft" },
      {
        id: foreignSchool,
        projectId: "40000000-0000-4000-8000-000000000001",
        ownerUserId: owner,
        status: "draft",
      },
    ],
    Student500Application: [
      { id: visa, projectId, ownerUserId: owner, status: "draft" },
    ],
  };
  const database = syntheticDatabase(initial);
  const repo = createServiceEngagementRepository({
    database: database as never,
    exactTargetsEnabled: () => true,
  });
  return { database, repo };
}

test("separate target intent is owner-scoped, revisioned and does not create an engagement", async () => {
  const { database, repo } = fixture();
  const schoolInput = {
    actorUserId: owner,
    projectId,
    targetKind: "managed_school_application" as const,
    targetId: schoolA,
  };
  const visaInput = {
    actorUserId: owner,
    projectId,
    targetKind: "student_500_visa_application" as const,
    targetId: visa,
  };
  assert.equal(
    (await repo.readProjectServiceIntent(schoolInput)).state,
    "unknown"
  );
  assert.equal(
    (await repo.readProjectServiceIntent(visaInput)).state,
    "unknown"
  );
  await assert.rejects(
    () =>
      repo.readProjectServiceIntent({ ...schoolInput, actorUserId: lawyer }),
    { code: "not_found" }
  );
  await assert.rejects(
    () =>
      repo.readProjectServiceIntent({
        ...schoolInput,
        targetId: foreignSchool,
      }),
    { code: "not_found" }
  );
  const first = {
    ...schoolInput,
    intent: "managed_requested" as const,
    expectedProjectRevision: 1,
    expectedIntentRevision: 0,
    operationId: "school-intent",
    requestHash: "a".repeat(64),
  };
  assert.deepEqual(await repo.setProjectServiceIntent(first), {
    replayed: false,
    projectRevision: 2,
    revision: 1,
    intent: "managed_requested",
  });
  assert.equal((await repo.setProjectServiceIntent(first)).replayed, true);
  await assert.rejects(
    () =>
      repo.setProjectServiceIntent({ ...first, requestHash: "b".repeat(64) }),
    { code: "idempotency_conflict" }
  );
  await assert.rejects(
    () =>
      repo.setProjectServiceIntent({
        ...first,
        operationId: "stale",
        expectedProjectRevision: 2,
        expectedIntentRevision: 0,
      }),
    { code: "revision_conflict" }
  );
  await repo.setProjectServiceIntent({
    ...visaInput,
    intent: "self_service",
    expectedProjectRevision: 2,
    expectedIntentRevision: 0,
    operationId: "visa-intent",
    requestHash: "c".repeat(64),
  });
  await repo.setProjectServiceIntent({
    ...first,
    intent: "self_service",
    expectedProjectRevision: 3,
    expectedIntentRevision: 1,
    operationId: "school-change",
    requestHash: "d".repeat(64),
  });
  assert.equal(
    (await repo.readProjectServiceIntent(schoolInput)).intent,
    "self_service"
  );
  assert.equal(
    (await repo.readProjectServiceIntent(visaInput)).intent,
    "self_service"
  );
  assert.equal(
    (await repo.readProjectServiceIntent({ ...schoolInput, targetId: schoolB }))
      .state,
    "unknown"
  );
  const rows = database.inspect();
  assert.equal(rows.ServiceEngagement?.length ?? 0, 0);
  assert.deepEqual(
    rows.ProjectServiceIntentEvent.map((event) => [
      event.intent,
      event.revision,
    ]),
    [
      ["managed_requested", 1],
      ["self_service", 1],
      ["self_service", 2],
    ]
  );
});

test("a linked Admissions case becomes the sole readable and editable service-mode owner", async () => {
  const { database, repo } = fixture();
  const input = {
    actorUserId: owner,
    projectId,
    targetKind: "managed_school_application" as const,
    targetId: schoolA,
  };
  await repo.setProjectServiceIntent({
    ...input,
    intent: "managed_requested",
    expectedProjectRevision: 1,
    expectedIntentRevision: 0,
    operationId: "intent",
    requestHash: "a".repeat(64),
  });
  database.append("SchoolAdmissionCase", {
    id: randomUUID(),
    projectId,
    applicationId: schoolA,
    serviceMode: "self_service",
    revision: 3,
  });
  const observed = await repo.readProjectServiceIntent(input);
  assert.equal(observed.source, "admission_case");
  assert.equal(observed.intent, "self_service");
  assert.equal(observed.revision, 3);
  await assert.rejects(
    () =>
      repo.setProjectServiceIntent({
        ...input,
        intent: "self_service",
        expectedProjectRevision: 2,
        expectedIntentRevision: 1,
        operationId: "duplicate-mode",
        requestHash: "b".repeat(64),
      }),
    { code: "state_conflict" }
  );
  assert.equal(database.inspect().ProjectServiceIntentEvent.length, 1);
});

test("v2 repository reserves independent targets, binds terms, and releases one target", async () => {
  const { database, repo } = fixture();
  const create = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolB), school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "schools",
    requestHash: "1".repeat(64),
  });
  const engagementId = create.engagement.engagementId;
  const independent = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["student_500_visa"],
    targets: [student],
    expectedProjectRevision: 2,
    operationId: "visa",
    requestHash: "2".repeat(64),
  });
  assert.notEqual(independent.engagement.engagementId, engagementId);
  const replay = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolB), school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "schools",
    requestHash: "1".repeat(64),
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.engagement.engagementId, engagementId);
  await assert.rejects(
    () =>
      repo.getEngagementForTarget({
        actorUserId: lawyer,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolA,
      }),
    { code: "not_found" }
  );
  await assert.rejects(
    () =>
      repo.createEngagement({
        actorUserId: owner,
        projectId,
        serviceMode: "managed",
        scopeCodes: ["school_admissions"],
        targets: [school(schoolA)],
        expectedProjectRevision: 3,
        operationId: "duplicate",
        requestHash: "3".repeat(64),
      }),
    { code: "state_conflict" }
  );
  await assert.rejects(
    () =>
      repo.createEngagement({
        actorUserId: owner,
        projectId,
        serviceMode: "managed",
        scopeCodes: ["school_admissions"],
        targets: [school(foreignSchool)],
        expectedProjectRevision: 3,
        operationId: "foreign",
        requestHash: "4".repeat(64),
      }),
    { code: "not_found" }
  );
  const terms = parseExactTargetAgreementTerms({
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId,
    title: "Synthetic",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA), school(schoolB)],
    clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic terms" }],
  });
  assert.ok(terms);
  const agreementVersionId = randomUUID();
  const draft = {
    agreementVersionId,
    scopeCodes: terms.scopeCodes,
    serviceMode: terms.serviceMode,
    termsSha256: terms.termsSha256,
    termsSchemaVersion: terms.schemaVersion,
  };
  const context = await repo.loadServiceOperatorContext({
    actorUserId: lawyer,
    projectId,
    engagementId,
    action: "author_draft",
    draft,
  });
  assert.deepEqual(context.operatorAuthority.targetSet, terms.targets);
  const legacyTerms = parseServiceAgreementTerms({
    schemaVersion: SERVICE_AGREEMENT_TERMS_SCHEMA_VERSION,
    title: "Legacy",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    clauses: [{ clauseId: "scope", heading: "Scope", body: "Legacy" }],
  });
  assert.ok(legacyTerms);
  const legacyContext = await repo.loadServiceOperatorContext({
    actorUserId: lawyer,
    projectId,
    engagementId,
    action: "author_draft",
    draft: {
      agreementVersionId,
      scopeCodes: legacyTerms.scopeCodes,
      serviceMode: legacyTerms.serviceMode,
      termsSha256: legacyTerms.termsSha256,
      termsSchemaVersion: legacyTerms.schemaVersion,
    },
  });
  await assert.rejects(
    () =>
      repo.createAgreementVersion({
        actorUserId: lawyer,
        projectId,
        engagementId,
        agreementVersionId,
        authorityCode: "synthetic",
        authorityRequestSha256: legacyContext.operatorAuthority.requestSha256,
        termsPayload: legacyTerms.payload,
        termsSha256: legacyTerms.termsSha256,
        scopeCodes: legacyTerms.scopeCodes,
        serviceMode: legacyTerms.serviceMode,
        expectedProjectRevision: 3,
        operationId: "legacy-for-v2",
        requestHash: "d".repeat(64),
      }),
    { code: "invalid_request" }
  );
  const narrowed = parseExactTargetAgreementTerms({
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId,
    title: "Synthetic",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic terms" }],
  });
  assert.ok(narrowed);
  const narrowDraft = {
    agreementVersionId,
    scopeCodes: narrowed.scopeCodes,
    serviceMode: narrowed.serviceMode,
    termsSha256: narrowed.termsSha256,
    termsSchemaVersion: narrowed.schemaVersion,
  };
  const narrowContext = await repo.loadServiceOperatorContext({
    actorUserId: lawyer,
    projectId,
    engagementId,
    action: "author_draft",
    draft: narrowDraft,
  });
  await assert.rejects(
    () =>
      repo.createAgreementVersion({
        actorUserId: lawyer,
        projectId,
        engagementId,
        agreementVersionId,
        authorityCode: "synthetic_test",
        authorityRequestSha256: narrowContext.operatorAuthority.requestSha256,
        termsPayload: narrowed.payload,
        termsSha256: narrowed.termsSha256,
        scopeCodes: narrowed.scopeCodes,
        serviceMode: narrowed.serviceMode,
        expectedProjectRevision: 3,
        operationId: "narrow",
        requestHash: "0".repeat(64),
      }),
    { code: "integrity_conflict" }
  );
  await assert.rejects(
    () =>
      repo.createAgreementVersion({
        actorUserId: lawyer,
        projectId,
        engagementId,
        agreementVersionId,
        authorityCode: "synthetic_test",
        authorityRequestSha256: "0".repeat(64),
        termsPayload: terms.payload,
        termsSha256: terms.termsSha256,
        scopeCodes: terms.scopeCodes,
        serviceMode: terms.serviceMode,
        expectedProjectRevision: 3,
        operationId: "bad-authority",
        requestHash: "f".repeat(64),
      }),
    { code: "integrity_conflict" }
  );
  await repo.createAgreementVersion({
    actorUserId: lawyer,
    projectId,
    engagementId,
    agreementVersionId,
    authorityCode: "synthetic_test",
    authorityRequestSha256: context.operatorAuthority.requestSha256,
    termsPayload: terms.payload,
    termsSha256: terms.termsSha256,
    scopeCodes: terms.scopeCodes,
    serviceMode: terms.serviceMode,
    expectedProjectRevision: 3,
    operationId: "draft",
    requestHash: "5".repeat(64),
  });
  const issue = await repo.loadServiceOperatorContext({
    actorUserId: lawyer,
    projectId,
    engagementId,
    action: "issue",
    agreementVersionId,
  });
  await repo.issueAgreementVersion({
    actorUserId: lawyer,
    projectId,
    engagementId,
    agreementVersionId,
    authorityCode: "synthetic_test",
    authorityRequestSha256: issue.operatorAuthority.requestSha256,
    expectedProjectRevision: 4,
    operationId: "issue",
    requestHash: "6".repeat(64),
  });
  await assert.rejects(
    () =>
      repo.acceptAgreementVersion({
        actorUserId: owner,
        projectId,
        engagementId,
        agreementVersionId,
        termsSha256: "0".repeat(64),
        customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
        expectedProjectRevision: 5,
        operationId: "bad-accept",
        requestHash: "e".repeat(64),
      }),
    { code: "state_conflict" }
  );
  await repo.acceptAgreementVersion({
    actorUserId: owner,
    projectId,
    engagementId,
    agreementVersionId,
    termsSha256: terms.termsSha256,
    customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
    expectedProjectRevision: 5,
    operationId: "accept",
    requestHash: "7".repeat(64),
  });
  await assert.rejects(
    () =>
      repo.transitionEngagement({
        actorUserId: owner,
        projectId,
        engagementId,
        action: "activate",
        expectedProjectRevision: 6,
        operationId: "unsigned-activate",
        requestHash: "a".repeat(64),
      }),
    { code: "authority_denied" }
  );
  const submitted = await repo.submitSignatureEvidence({
    actorUserId: owner,
    projectId,
    engagementId,
    agreementVersionId,
    termsSha256: terms.termsSha256,
    evidenceRef: "synthetic-envelope",
    evidenceSha256: "d".repeat(64),
    declaredSignedAt: new Date("2026-01-01T00:00:00Z"),
    expectedProjectRevision: 6,
    operationId: "signature",
    requestHash: "b".repeat(64),
  });
  const verification = await repo.loadSignatureVerificationTarget({
    actorUserId: lawyer,
    projectId,
    engagementId,
    evidenceId: submitted.signatureEvidence.evidenceId,
  });
  await repo.recordSignatureVerification({
    actorUserId: lawyer,
    projectId,
    engagementId,
    evidenceId: verification.evidenceId,
    authorityRequestSha256: verification.operatorAuthority.requestSha256,
    outcome: {
      status: "verified",
      evidenceId: verification.evidenceId,
      agreementVersionId,
      signaturePayloadSha256: verification.signaturePayloadSha256,
      method: "manual_evidence_review",
      providerCode: "synthetic",
      provenance: "synthetic_test_only",
      verifiedAt: "2026-01-01T00:00:00Z",
    },
    expectedProjectRevision: 7,
    operationId: "verify",
    requestHash: "c".repeat(64),
  });
  await repo.transitionEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
    action: "activate",
    expectedProjectRevision: 8,
    operationId: "activate",
    requestHash: "d".repeat(64),
  });
  const beforeSuspend = await repo.getEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
  });
  assert.ok(beforeSuspend.engagement.targets);
  const suspendImpact = serviceEngagementImpactSha256({
    projectId,
    engagementId,
    engagementRevision: beforeSuspend.engagement.revision,
    action: "suspend",
    targets: beforeSuspend.engagement.targets,
  });
  await repo.transitionEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
    action: "suspend",
    expectedEngagementRevision: beforeSuspend.engagement.revision,
    affectedTargetsSha256: suspendImpact,
    expectedProjectRevision: 9,
    operationId: "suspend",
    requestHash: "e".repeat(64),
  });
  await repo.transitionEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
    action: "resume",
    expectedProjectRevision: 10,
    operationId: "resume",
    requestHash: "f".repeat(64),
  });
  const before = database
    .inspect()
    .ServiceEngagement?.find((row) => row.id === engagementId);
  assert.ok(before);
  const releaseInput = {
    actorUserId: owner,
    projectId,
    engagementId,
    targetKind: "managed_school_application" as const,
    targetId: schoolA,
    expectedProjectRevision: 11,
    expectedEngagementRevision: before.revision,
    operationId: "release-a",
    requestHash: "8".repeat(64),
  };
  await assert.rejects(
    () =>
      repo.releaseEngagementTarget({
        ...releaseInput,
        expectedEngagementRevision: releaseInput.expectedEngagementRevision + 1,
        operationId: "stale-release",
      }),
    { code: "revision_conflict" }
  );
  const release = await repo.releaseEngagementTarget(releaseInput);
  assert.equal(
    (await repo.releaseEngagementTarget(releaseInput)).replayed,
    true
  );
  await assert.rejects(
    () =>
      repo.releaseEngagementTarget({
        ...releaseInput,
        targetId: schoolB,
        requestHash: "9".repeat(64),
      }),
    { code: "idempotency_conflict" }
  );
  assert.equal(
    release.engagement.targets?.find((target) => target.targetId === schoolA)
      ?.status,
    "released"
  );
  assert.equal(
    release.engagement.targets?.find((target) => target.targetId === schoolB)
      ?.status,
    "reserved"
  );
  assert.equal(
    database
      .inspect()
      .ServiceEngagementTarget.find(
        (row) => row.schoolApplicationId === schoolA
      )?.releaseKind,
    "individual"
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: student.targetKind,
        targetId: visa,
      })
    ).engagement?.engagementId,
    independent.engagement.engagementId
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolA,
      })
    ).engagement,
    null
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolB,
      })
    ).engagement?.engagementId,
    engagementId
  );
  const beforeTerminate = await repo.getEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
  });
  assert.ok(beforeTerminate.engagement.targets);
  const terminateImpact = serviceEngagementImpactSha256({
    projectId,
    engagementId,
    engagementRevision: beforeTerminate.engagement.revision,
    action: "terminate",
    targets: beforeTerminate.engagement.targets,
  });
  await repo.transitionEngagement({
    actorUserId: owner,
    projectId,
    engagementId,
    action: "terminate",
    expectedEngagementRevision: beforeTerminate.engagement.revision,
    affectedTargetsSha256: terminateImpact,
    expectedProjectRevision: 12,
    operationId: "terminate",
    requestHash: "a".repeat(64),
  });
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolB,
      })
    ).engagement,
    null
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: student.targetKind,
        targetId: visa,
      })
    ).engagement?.engagementId,
    independent.engagement.engagementId
  );
});

test("contract termination releases all remaining targets with the termination operation", async () => {
  const { database, repo } = fixture();
  const created = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA), school(schoolB)],
    expectedProjectRevision: 1,
    operationId: "terminate-create",
    requestHash: "a".repeat(64),
  });
  const engagement = created.engagement;
  assert.ok(engagement.targets);
  await repo.transitionEngagement({
    actorUserId: owner,
    projectId,
    engagementId: engagement.engagementId,
    action: "terminate",
    expectedEngagementRevision: engagement.revision,
    affectedTargetsSha256: serviceEngagementImpactSha256({
      projectId,
      engagementId: engagement.engagementId,
      engagementRevision: engagement.revision,
      action: "terminate",
      targets: engagement.targets,
    }),
    expectedProjectRevision: 2,
    operationId: "terminate-all",
    requestHash: "b".repeat(64),
  });
  const targets = database.inspect().ServiceEngagementTarget;
  assert.equal(targets.length, 2);
  assert.ok(
    targets.every(
      (row) => row.status === "released" && row.releaseKind === "termination"
    )
  );
  assert.equal(
    targets[0]?.releasedOperationRecordId,
    targets[1]?.releasedOperationRecordId
  );
});

test("v2 preparation flag and owner checks fail closed", async () => {
  const { database, repo } = fixture();
  const disabled = createServiceEngagementRepository({
    database: database as never,
    exactTargetsEnabled: () => false,
  });
  const input = {
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "disabled",
    requestHash: "1".repeat(64),
  };
  assert.throws(() => disabled.createEngagement(input), {
    code: "invalid_request",
  });
  await assert.rejects(
    () =>
      repo.createEngagement({
        ...input,
        actorUserId: lawyer,
        operationId: "not-owner",
      }),
    { code: "not_found" }
  );
  assert.equal(database.inspect().ServiceEngagement?.length ?? 0, 0);
});

test("one v2 engagement can reserve school and visa targets together", async () => {
  const { repo } = fixture();
  const result = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["student_500_visa", "school_admissions"],
    targets: [student, school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "mixed",
    requestHash: "1".repeat(64),
  });
  assert.equal(result.engagement.targets?.length, 2);
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "student_500_visa_application",
        targetId: visa,
      })
    ).engagement?.engagementId,
    result.engagement.engagementId
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolA,
      })
    ).engagement?.engagementId,
    result.engagement.engagementId
  );
});

test("legacy engagement history can coexist without supplying v2 target authority", async () => {
  const { database, repo } = fixture();
  const exact = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "v2",
    requestHash: "1".repeat(64),
  });
  const legacyRepo = createServiceEngagementRepository({
    database: database as never,
    exactTargetsEnabled: () => false,
  });
  const legacy = await legacyRepo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "self_service",
    scopeCodes: ["student_500_visa"],
    expectedProjectRevision: 2,
    operationId: "legacy",
    requestHash: "2".repeat(64),
  });
  assert.equal(legacy.engagement.scopeModel, "legacy_project_v1");
  assert.equal(legacy.engagement.targets, null);
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "student_500_visa_application",
        targetId: visa,
      })
    ).engagement,
    null
  );
  assert.equal(
    (
      await repo.getEngagementForTarget({
        actorUserId: owner,
        projectId,
        targetKind: "managed_school_application",
        targetId: schoolA,
      })
    ).engagement?.engagementId,
    exact.engagement.engagementId
  );
});

test("superseded v2 agreement cannot be accepted", async () => {
  const { repo } = fixture();
  const created = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "create",
    requestHash: "1".repeat(64),
  });
  const engagementId = created.engagement.engagementId;
  const versions: Array<{ id: string; termsSha256: string }> = [];
  for (let index = 0; index < 2; index += 1) {
    const parsed = parseExactTargetAgreementTerms({
      schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
      projectId,
      title: `Synthetic ${index}`,
      serviceMode: "managed",
      scopeCodes: ["school_admissions"],
      targets: [school(schoolA)],
      clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic" }],
    });
    assert.ok(parsed);
    const id = randomUUID();
    const draft = {
      agreementVersionId: id,
      scopeCodes: parsed.scopeCodes,
      serviceMode: parsed.serviceMode,
      termsSha256: parsed.termsSha256,
      termsSchemaVersion: parsed.schemaVersion,
    };
    const draftContext = await repo.loadServiceOperatorContext({
      actorUserId: lawyer,
      projectId,
      engagementId,
      action: "author_draft",
      draft,
    });
    await repo.createAgreementVersion({
      actorUserId: lawyer,
      projectId,
      engagementId,
      agreementVersionId: id,
      authorityCode: "synthetic",
      authorityRequestSha256: draftContext.operatorAuthority.requestSha256,
      termsPayload: parsed.payload,
      termsSha256: parsed.termsSha256,
      scopeCodes: parsed.scopeCodes,
      serviceMode: parsed.serviceMode,
      expectedProjectRevision: 2 + 2 * index,
      operationId: `draft-${index}`,
      requestHash: String(index + 2).repeat(64),
    });
    const issueContext = await repo.loadServiceOperatorContext({
      actorUserId: lawyer,
      projectId,
      engagementId,
      action: "issue",
      agreementVersionId: id,
    });
    await repo.issueAgreementVersion({
      actorUserId: lawyer,
      projectId,
      engagementId,
      agreementVersionId: id,
      authorityCode: "synthetic",
      authorityRequestSha256: issueContext.operatorAuthority.requestSha256,
      expectedProjectRevision: 3 + 2 * index,
      operationId: `issue-${index}`,
      requestHash: String(index + 4).repeat(64),
    });
    versions.push({ id, termsSha256: parsed.termsSha256 });
  }
  const old = versions[0];
  const current = versions[1];
  assert.ok(old && current);
  await assert.rejects(
    () =>
      repo.acceptAgreementVersion({
        actorUserId: owner,
        projectId,
        engagementId,
        agreementVersionId: old.id,
        termsSha256: old.termsSha256,
        customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
        expectedProjectRevision: 6,
        operationId: "old-accept",
        requestHash: "7".repeat(64),
      }),
    { code: "state_conflict" }
  );
  const accepted = await repo.acceptAgreementVersion({
    actorUserId: owner,
    projectId,
    engagementId,
    agreementVersionId: current.id,
    termsSha256: current.termsSha256,
    customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
    expectedProjectRevision: 6,
    operationId: "current-accept",
    requestHash: "8".repeat(64),
  });
  assert.equal(accepted.acceptance.agreementVersionId, current.id);
});

test("intent HTTP endpoints require capability and preserve unknown versus recorded", async () => {
  const { repo } = fixture();
  let actor = owner;
  let enabled = true;
  const handlers = createServiceEngagementHandlers({
    authenticate: async () => ({ userId: actor, type: "regular" }),
    enabled: () => true,
    exactTargetsEnabled: () => enabled,
    exactTargetsSchemaAvailable: async () => true,
    schemaAvailable: async () => true,
    repository: repo,
    rateLimit: async () => true,
  } as unknown as Parameters<typeof createServiceEngagementHandlers>[0]);
  const url = `https://example.test/?targetKind=student_500_visa_application&targetId=${visa}`;
  const get = () => handlers.readIntent(new Request(url), projectId);
  assert.equal((await (await get()).json()).state, "unknown");
  const body = {
    targetKind: "student_500_visa_application",
    targetId: visa,
    intent: "managed_requested",
    expectedProjectRevision: 1,
    expectedIntentRevision: 0,
    operationId: "visa-intent",
  };
  const post = () =>
    handlers.setIntent(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      projectId
    );
  enabled = false;
  assert.equal((await post()).status, 503);
  enabled = true;
  assert.equal((await post()).status, 201);
  assert.equal((await post()).status, 200);
  assert.equal((await (await get()).json()).intent, "managed_requested");
  actor = lawyer;
  assert.equal((await get()).status, 404);
});

test("synthetic HTTP, repository and injected authority compose the v2 lifecycle", async () => {
  const { repo } = fixture();
  let actor = owner;
  const deps = {
    authenticate: async () => ({ userId: actor, type: "regular" as const }),
    enabled: () => true,
    exactTargetsEnabled: () => true,
    exactTargetsSchemaAvailable: async () => true,
    schemaAvailable: async () => true,
    repository: repo,
    rateLimit: async () => true,
    issuanceAuthority: {
      code: "synthetic",
      decide: () => ({ allowed: true, authorityCode: "synthetic" }),
    },
    signatureVerifier: {
      code: "synthetic",
      verify: (input: {
        evidenceId: string;
        agreementVersionId: string;
        signaturePayloadSha256: string;
      }) => ({
        status: "verified",
        evidenceId: input.evidenceId,
        agreementVersionId: input.agreementVersionId,
        signaturePayloadSha256: input.signaturePayloadSha256,
        method: "manual_evidence_review",
        providerCode: "synthetic",
        provenance: "synthetic_only",
        verifiedAt: "2026-01-01T00:00:00Z",
      }),
    },
    resourceResolver: {
      code: "unavailable",
      resolve: async () => ({ found: false }),
    },
  } as unknown as Parameters<typeof createServiceEngagementHandlers>[0];
  const handlers = createServiceEngagementHandlers(deps);
  const post = (body: unknown) =>
    new Request("https://example.test/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const created = await handlers.createEngagement(
    post({
      serviceMode: "managed",
      scopeCodes: ["school_admissions"],
      targets: [school(schoolA)],
      expectedProjectRevision: 1,
      operationId: "http-create",
    }),
    projectId
  );
  assert.equal(created.status, 201);
  const createdBody = (await created.json()) as {
    engagement: { engagementId: string };
  };
  const engagementId = createdBody.engagement.engagementId;
  const terms = {
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId,
    title: "Synthetic",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic" }],
  };
  actor = lawyer;
  const drafted = await handlers.createAgreement(
    post({ terms, expectedProjectRevision: 2, operationId: "http-draft" }),
    projectId,
    engagementId
  );
  assert.equal(drafted.status, 201);
  const draftBody = (await drafted.json()) as {
    agreementVersion: { agreementVersionId: string; termsSha256: string };
  };
  const { agreementVersionId, termsSha256 } = draftBody.agreementVersion;
  assert.equal(
    (
      await handlers.issueAgreement(
        post({ expectedProjectRevision: 3, operationId: "http-issue" }),
        projectId,
        engagementId,
        agreementVersionId
      )
    ).status,
    200
  );
  actor = owner;
  assert.equal(
    (
      await handlers.acceptAgreement(
        post({
          accepted: true,
          termsSha256,
          customerNoticeVersion: SERVICE_ENGAGEMENT_AGREEMENT_NOTICE_VERSION,
          expectedProjectRevision: 4,
          operationId: "http-accept",
        }),
        projectId,
        engagementId,
        agreementVersionId
      )
    ).status,
    201
  );
  const signature = await handlers.submitSignature(
    post({
      agreementVersionId,
      termsSha256,
      evidenceRef: "synthetic-envelope",
      evidenceSha256: "e".repeat(64),
      declaredSignedAt: "2026-01-01T00:00:00.000Z",
      expectedProjectRevision: 5,
      operationId: "http-signature",
    }),
    projectId,
    engagementId
  );
  assert.equal(signature.status, 201);
  const signatureBody = (await signature.json()) as {
    signatureEvidence: { evidenceId: string };
  };
  actor = lawyer;
  assert.equal(
    (
      await handlers.verifySignature(
        post({ expectedProjectRevision: 6, operationId: "http-verify" }),
        projectId,
        engagementId,
        signatureBody.signatureEvidence.evidenceId
      )
    ).status,
    200
  );
  actor = owner;
  assert.equal(
    (
      await handlers.lifecycle(
        post({
          action: "activate",
          expectedProjectRevision: 7,
          operationId: "http-activate",
        }),
        projectId,
        engagementId
      )
    ).status,
    200
  );
  const preview = await handlers.previewLifecycle(
    new Request("https://example.test/?action=terminate"),
    projectId,
    engagementId
  );
  assert.equal(preview.status, 200);
  const impact = (await preview.json()) as {
    affectedTargets: Array<{ targetId: string }>;
    engagementRevision: number;
    affectedTargetsSha256: string;
  };
  assert.deepEqual(
    impact.affectedTargets.map((target) => target.targetId),
    [schoolA]
  );
  assert.equal(
    (
      await handlers.releaseTarget(
        post({
          targetKind: "managed_school_application",
          targetId: schoolA,
          expectedProjectRevision: 8,
          expectedEngagementRevision: 7,
          operationId: "http-release",
        }),
        projectId,
        engagementId
      )
    ).status,
    200
  );
  assert.equal(
    (
      await handlers.lifecycle(
        post({
          action: "terminate",
          expectedProjectRevision: 9,
          expectedEngagementRevision: impact.engagementRevision,
          affectedTargetsSha256: impact.affectedTargetsSha256,
          operationId: "stale-preview",
        }),
        projectId,
        engagementId
      )
    ).status,
    409
  );
});

test("school handoff fails closed when the exact-target schema is unavailable", async () => {
  const { loadManagedHandoffSnapshot } = await import(
    "@/lib/db/managed-handoff-snapshot-repository"
  );
  await assert.rejects(
    () =>
      loadManagedHandoffSnapshot(
        {
          actorUserId: owner,
          projectId,
          targetId: schoolA,
          targetKind: "managed_school_application",
          credential: "unavailable",
          resolvedTarget: null,
        },
        { schemaAvailable: async () => false }
      ),
    { message: "exact_target_schema_unavailable" }
  );
});

test("readiness selector resolves only the exact reserved target, never the latest legacy engagement", async () => {
  const { database, repo } = fixture();
  const { loadExactTargetEngagement, loadManagedHandoffSnapshot } =
    await import("@/lib/db/managed-handoff-snapshot-repository");
  const schoolEngagement = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [school(schoolA)],
    expectedProjectRevision: 1,
    operationId: "selector-school",
    requestHash: "a".repeat(64),
  });
  const visaEngagement = await repo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["student_500_visa"],
    targets: [student],
    expectedProjectRevision: 2,
    operationId: "selector-visa",
    requestHash: "b".repeat(64),
  });
  const legacyRepo = createServiceEngagementRepository({
    database: database as never,
    exactTargetsEnabled: () => false,
  });
  await legacyRepo.createEngagement({
    actorUserId: owner,
    projectId,
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    expectedProjectRevision: 3,
    operationId: "selector-legacy",
    requestHash: "c".repeat(64),
  });
  const resolve = (
    targetKind: typeof student.targetKind | "managed_school_application",
    targetId: string
  ) =>
    database.transaction((tx) =>
      loadExactTargetEngagement(tx, { projectId, targetKind, targetId })
    );
  assert.equal(
    (await resolve(student.targetKind, visa))?.id,
    visaEngagement.engagement.engagementId
  );
  assert.equal(
    (await resolve("managed_school_application", schoolA))?.id,
    schoolEngagement.engagement.engagementId
  );
  assert.equal(await resolve("managed_school_application", schoolB), null);
  const schoolSnapshot = await loadManagedHandoffSnapshot(
    {
      actorUserId: owner,
      projectId,
      targetId: schoolA,
      targetKind: "managed_school_application",
      credential: "unavailable",
      resolvedTarget: null,
    },
    { database: database as never, schemaAvailable: async () => true }
  );
  assert.notEqual(schoolSnapshot.engagement.status, "missing");
  if (schoolSnapshot.engagement.status === "missing") {
    throw new Error("synthetic school engagement was not found");
  }
  assert.equal(
    schoolSnapshot.engagement.engagementId,
    schoolEngagement.engagement.engagementId
  );
  await assert.rejects(() =>
    loadManagedHandoffSnapshot(
      {
        actorUserId: lawyer,
        projectId,
        targetId: schoolA,
        targetKind: "managed_school_application",
        credential: "unavailable",
        resolvedTarget: null,
      },
      { database: database as never, schemaAvailable: async () => true }
    )
  );
  const snapshot = await loadManagedHandoffSnapshot(
    {
      actorUserId: owner,
      projectId,
      targetId: visa,
      targetKind: student.targetKind,
      credential: "unavailable",
      resolvedTarget: null,
    },
    { database: database as never, schemaAvailable: async () => true }
  );
  assert.equal(snapshot.engagement.status, "awaiting_customer_action");
  assert.equal(
    snapshot.engagement.engagementId,
    visaEngagement.engagement.engagementId
  );
  assert.notEqual(snapshot.review.validity.status, "valid");
  await assert.rejects(
    () =>
      loadManagedHandoffSnapshot(
        {
          actorUserId: lawyer,
          projectId,
          targetId: visa,
          targetKind: student.targetKind,
          credential: "unavailable",
          resolvedTarget: null,
        },
        { database: database as never, schemaAvailable: async () => true }
      ),
    { message: "managed_handoff_project_actor_unavailable" }
  );
  await repo.releaseEngagementTarget({
    actorUserId: owner,
    projectId,
    engagementId: visaEngagement.engagement.engagementId,
    targetKind: student.targetKind,
    targetId: visa,
    expectedProjectRevision: 4,
    expectedEngagementRevision: visaEngagement.engagement.revision,
    operationId: "selector-release",
    requestHash: "d".repeat(64),
  });
  assert.equal(await resolve(student.targetKind, visa), null);
  assert.equal(
    (await resolve("managed_school_application", schoolA))?.id,
    schoolEngagement.engagement.engagementId
  );
  await assert.rejects(
    () =>
      loadManagedHandoffSnapshot(
        {
          actorUserId: owner,
          projectId,
          targetId: visa,
          targetKind: student.targetKind,
          credential: "unavailable",
          resolvedTarget: null,
        },
        { database: database as never, schemaAvailable: async () => false }
      ),
    { message: "exact_target_schema_unavailable" }
  );
});

test("Student 500 readiness requires eligible ownership of the exact live target", async () => {
  const { database } = fixture();
  const { loadManagedHandoffSnapshot } = await import(
    "@/lib/db/managed-handoff-snapshot-repository"
  );
  const activeMember = "10000000-0000-4000-8000-000000000004";
  const revokedMember = "10000000-0000-4000-8000-000000000005";
  const memberVisa = "30000000-0000-4000-8000-000000000002";
  const foreignVisa = "30000000-0000-4000-8000-000000000003";
  const archivedVisa = "30000000-0000-4000-8000-000000000004";
  database.append("User", {
    id: activeMember,
    email: "active-member@example.test",
    role: "user",
    emailVerifiedAt: null,
  });
  database.append("User", {
    id: revokedMember,
    email: "revoked-member@example.test",
    role: "user",
    emailVerifiedAt: null,
  });
  database.append("ProjectMembership", {
    id: randomUUID(),
    projectId,
    userId: activeMember,
    status: "active",
  });
  database.append("ProjectMembership", {
    id: randomUUID(),
    projectId,
    userId: revokedMember,
    status: "revoked",
  });
  database.append("Student500Application", {
    id: memberVisa,
    projectId,
    ownerUserId: activeMember,
    status: "draft",
  });
  database.append("Student500Application", {
    id: foreignVisa,
    projectId: "40000000-0000-4000-8000-000000000001",
    ownerUserId: owner,
    status: "draft",
  });
  database.append("Student500Application", {
    id: archivedVisa,
    projectId,
    ownerUserId: owner,
    status: "archived",
  });
  const read = (actorUserId: string, targetId: string) =>
    loadManagedHandoffSnapshot(
      {
        actorUserId,
        projectId,
        targetId,
        targetKind: "student_500_visa_application",
        credential: "unavailable",
        resolvedTarget: null,
      },
      { database: database as never, schemaAvailable: async () => true }
    );

  const ownerRead = await read(owner, visa);
  assert.equal(ownerRead.targetId, visa);
  const memberRead = await read(activeMember, memberVisa);
  assert.equal(memberRead.targetId, memberVisa);
  await assert.rejects(() => read(activeMember, visa), {
    message: "managed_handoff_target_unavailable",
  });
  await assert.rejects(() => read(revokedMember, visa), {
    message: "managed_handoff_project_actor_unavailable",
  });
  await assert.rejects(() => read(owner, foreignVisa), {
    message: "managed_handoff_target_unavailable",
  });
  await assert.rejects(() => read(owner, archivedVisa), {
    message: "managed_handoff_target_unavailable",
  });
});
