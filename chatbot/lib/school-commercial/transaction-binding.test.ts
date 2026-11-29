// biome-ignore-all lint/suspicious/useAwait: asynchronous test doubles deliberately return promises without I/O.
// biome-ignore-all lint/suspicious/noMisplacedAssertion: fixture assertions establish synthetic input validity.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { canonicalJson } from "@/lib/managed-target/policy";
import {
  EXACT_TARGET_TERMS_SCHEMA_VERSION,
  parseExactTargetAgreementTerms,
} from "@/lib/service-engagement/exact-target-terms";
import { authorizationBindingSha256 } from "@/lib/submission-authorization/policy";
import { createPostgresSubmissionAuthorizationStore } from "@/lib/submission-authorization/postgres-repository";
import { createSubmissionAuthorizationService } from "@/lib/submission-authorization/service";
import {
  type SchoolChannelBinding,
  schoolChannelAuthorizationDigest,
  schoolChannelBindingDigest,
} from "./binding";
import { syntheticSchoolBinding } from "./synthetic-binding.test-helper";
import { syntheticDatabase } from "./synthetic-database.test-helper";
import {
  assertSchoolChannelBindingCurrent,
  schoolPaymentObservationSha256,
} from "./transaction-binding";

const id = (suffix: number) =>
  `90000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
const projectId = id(20),
  schoolId = id(21),
  packageId = id(22),
  owner = id(23);
const now = new Date("2027-01-01T00:00:00Z"),
  from = new Date("2026-01-01T00:00:00Z"),
  until = new Date("2030-01-01T00:00:00Z");
const dialect = new PgDialect();
function fixture(
  mode: "managed_direct" | "managed_first_tier",
  executeExtra?: (
    statement: SQL,
    binding: SchoolChannelBinding
  ) => Promise<unknown>,
  options: { multiTarget?: boolean } = {}
) {
  const binding = {
    ...syntheticSchoolBinding(
      {
        projectId,
        targetId: schoolId,
        targetVersion: 2,
        targetSha256: "a".repeat(64),
        packageVersionId: packageId,
        packageVersion: 1,
        manifestSha256: "a".repeat(64),
      },
      { routeMode: mode }
    ),
    paymentStateSha256: schoolPaymentObservationSha256({
      conditionId: id(13),
      conditionRevision: 4,
      status: "NOT_REQUIRED",
      evidences: [],
      resolutions: [],
    }),
  };
  const terms = parseExactTargetAgreementTerms({
    schemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
    projectId,
    title: "Synthetic",
    serviceMode: "managed",
    scopeCodes: ["school_admissions"],
    targets: [
      {
        targetKind: "managed_school_application",
        targetId: schoolId,
        scopeCode: "school_admissions",
      },
      ...(options.multiTarget
        ? [
            {
              targetKind: "managed_school_application" as const,
              targetId: id(24),
              scopeCode: "school_admissions",
            },
          ]
        : []),
    ],
    clauses: [{ clauseId: "scope", heading: "Scope", body: "Synthetic only" }],
  });
  assert.ok(terms);
  binding.agreementTermsSha256 = terms.termsSha256;
  let packageValid = true;
  let grantValid = true;
  const db = syntheticDatabase(
    {
      SchoolApplication: [
        {
          id: schoolId,
          projectId,
          status: "draft",
          revision: 2,
          institutionId: "synthetic-provider",
        },
      ],
      SchoolCommercialRoute: [
        {
          id: binding.routeId,
          projectId,
          schoolApplicationId: schoolId,
          revision: 1,
          currentVersionId: binding.routeVersionId,
        },
      ],
      SchoolCommercialRouteVersion: [
        {
          id: binding.routeVersionId,
          routeId: binding.routeId,
          projectId,
          schoolApplicationId: schoolId,
          version: 1,
          targetRevision: 2,
          mode,
          institutionId: binding.institutionId,
          representationId: binding.representationId,
          representationRevision: 1,
          formVersionId: binding.formVersionId,
          recipientOrganizationId: binding.recipientOrganizationId,
          domesticIntakeOrganizationId: null,
        },
      ],
      CommercialInstitutionIdentity: [
        {
          id: binding.institutionId,
          status: "active",
          revision: 1,
          sourceInstitutionId: "synthetic-provider",
        },
      ],
      CommercialSchoolRepresentation: [
        {
          id: binding.representationId,
          status: "active",
          revision: 1,
          verification: "authority_verified",
          authorityCode: "synthetic",
          institutionId: binding.institutionId,
          organizationId: binding.recipientOrganizationId,
          channel: mode,
          validFrom: from,
          validUntil: until,
        },
      ],
      CommercialPartnerOrganization: [
        {
          id: binding.recipientOrganizationId,
          status: "active",
          revision: 1,
          kind:
            mode === "managed_direct"
              ? "own_organization"
              : "australian_first_tier",
        },
      ],
      CommercialSchoolFormVersion: [
        {
          id: binding.formVersionId,
          institutionId: binding.institutionId,
          representationId: binding.representationId,
          channel: mode,
          version: 1,
          applicability: "required",
          availability: "available",
          contentSha256: binding.formSha256,
          byteLength: 9,
          validFrom: from,
          validUntil: until,
        },
      ],
      SchoolCommercialAssignment: [
        {
          id: binding.assignmentId,
          projectId,
          schoolApplicationId: schoolId,
          targetRevision: 2,
          status: "active",
          revision: 1,
          purpose: "school_handoff",
          workerUserId: binding.recipientUserId,
          organizationId: binding.recipientOrganizationId,
        },
      ],
      ProjectServiceIntent: [
        {
          projectId,
          schoolApplicationId: schoolId,
          intent: "managed_requested",
        },
      ],
      ServiceEngagement: [
        {
          id: binding.engagementId,
          projectId,
          status: "active",
          revision: 1,
          scopeModel: "exact_targets_v2",
          serviceMode: "managed",
          scopeCodes: ["school_admissions"],
          initialTargets: terms.targets,
          currentAgreementVersionId: binding.agreementVersionId,
        },
      ],
      ServiceEngagementTarget: [
        {
          id: binding.targetReservationId,
          engagementId: binding.engagementId,
          projectId,
          targetKind: "managed_school_application",
          schoolApplicationId: schoolId,
          student500ApplicationId: null,
          scopeCode: "school_admissions",
          revision: 1,
          status: "reserved",
        },
        ...(options.multiTarget
          ? [
              {
                id: id(30),
                engagementId: binding.engagementId,
                projectId,
                targetKind: "managed_school_application",
                schoolApplicationId: id(24),
                student500ApplicationId: null,
                scopeCode: "school_admissions",
                revision: 1,
                status: "reserved",
              },
            ]
          : []),
      ],
      ServiceAgreementVersion: [
        {
          id: binding.agreementVersionId,
          projectId,
          engagementId: binding.engagementId,
          status: "issued",
          termsSchemaVersion: EXACT_TARGET_TERMS_SCHEMA_VERSION,
          termsPayload: terms.payload,
          termsSha256: terms.termsSha256,
        },
      ],
      ServiceAgreementAcceptance: [
        {
          id: id(31),
          projectId,
          agreementVersionId: binding.agreementVersionId,
          termsSha256: terms.termsSha256,
        },
      ],
      ServiceSignatureEvidence: [
        {
          id: binding.signatureEvidenceId,
          projectId,
          agreementVersionId: binding.agreementVersionId,
          termsSha256: terms.termsSha256,
          verificationStatus: "verified",
        },
      ],
      ServicePaymentCondition: [
        {
          id: binding.paymentConditionId,
          projectId,
          engagementId: binding.engagementId,
          agreementVersionId: binding.agreementVersionId,
          agreementTermsSha256: terms.termsSha256,
          amountMinor: null,
          currency: null,
          requirement: "not_required",
          contractualBasisCode: "explicit_no_advance_fee",
          createdProjectRevision: 4,
          supersededAt: null,
        },
      ],
    },
    {
      execute: async (statement) => {
        const query = dialect.sqlToQuery(statement).sql;
        if (query.includes("select now()")) {
          return [{ now }];
        }
        if (
          query.includes('from "SubmissionPackageConfirmation"') &&
          query.includes("for update")
        ) {
          return [{ id: id(40) }, { id: id(41) }];
        }
        if (query.includes('from "SubmissionPackage"')) {
          return [{ count: packageValid ? 1 : 0 }];
        }
        if (executeExtra) {
          return executeExtra(statement, binding);
        }
        throw new Error("unexpected synthetic query");
      },
    }
  );
  const authority = { revalidate: async () => grantValid };
  const check = () =>
    db.transaction((tx) =>
      assertSchoolChannelBindingCurrent({
        tx,
        rawBinding: binding,
        actorUserId: owner,
        action: "authorize",
        authority,
      })
    );
  return {
    db,
    binding,
    check,
    invalidatePackage: () => {
      packageValid = false;
    },
    revokeGrant: () => {
      grantValid = false;
    },
  };
}

test("exact transaction validator accepts synthetic direct and first-tier bindings", async () => {
  for (const mode of ["managed_direct", "managed_first_tier"] as const) {
    const f = fixture(mode);
    assert.equal((await f.check()).routeMode, mode);
  }
});

test("transaction validator fails closed after route, form, engagement, assignment, package or grant changes", async () => {
  const cases: Array<(f: ReturnType<typeof fixture>) => void> = [
    (f) =>
      f.db.change("SchoolCommercialRoute", f.binding.routeId, { revision: 2 }),
    (f) =>
      f.db.change(
        "CommercialSchoolRepresentation",
        f.binding.representationId,
        { status: "revoked" }
      ),
    (f) =>
      f.db.change("CommercialSchoolFormVersion", f.binding.formVersionId, {
        validUntil: new Date("2026-02-01T00:00:00Z"),
      }),
    (f) =>
      f.db.change("SchoolCommercialAssignment", f.binding.assignmentId, {
        status: "revoked",
      }),
    (f) =>
      f.db.change("ServiceEngagementTarget", f.binding.targetReservationId, {
        status: "released",
        revision: 2,
      }),
    (f) =>
      f.db.change("ServiceEngagement", f.binding.engagementId, {
        status: "suspended",
        revision: 2,
      }),
    (f) =>
      f.db.change("ServiceEngagement", f.binding.engagementId, {
        currentAgreementVersionId: id(99),
        revision: 2,
      }),
    (f) =>
      f.db.change("ServicePaymentCondition", f.binding.paymentConditionId, {
        requirement: "unknown",
      }),
    (f) => f.invalidatePackage(),
    (f) => f.revokeGrant(),
  ];
  for (const mutate of cases) {
    const f = fixture("managed_direct");
    mutate(f);
    await assert.rejects(() => f.check(), { code: "source_unavailable" });
  }
});

test("releasing School A preserves School B's exact authorization under the same agreement", async () => {
  const f = fixture("managed_direct", undefined, { multiTarget: true });
  assert.equal((await f.check()).targetId, schoolId);
  f.db.change("ServiceEngagementTarget", id(30), {
    status: "released",
    revision: 2,
  });
  f.db.change("ServiceEngagement", f.binding.engagementId, { revision: 2 });
  assert.equal((await f.check()).targetId, schoolId);
});

test("M8 service-to-PostgreSQL repository flow persists the complete school binding digest", async () => {
  for (const mode of ["managed_direct", "managed_first_tier"] as const) {
    const authorizationId = id(51),
      handoffId = id(52),
      recordId = id(53);
    let writes = 0;
    let corruptServiceDigest = false;
    const f = fixture(mode, async (statement, binding) => {
      const query = dialect.sqlToQuery(statement);
      if (query.sql.includes('from "StudyJourneyProject" p')) {
        return [
          {
            ownerUserId: owner,
            status: "active",
            role: "lawyer",
            email: "worker@example.test",
            assignmentId: binding.assignmentId,
            assignmentStatus: "active",
          },
        ];
      }
      if (query.sql.includes('from "SchoolCommercialAssignment" a')) {
        return [{ id: binding.assignmentId }];
      }
      if (query.sql.includes('from "SubmissionExternalRecord"')) {
        return [];
      }
      if (query.sql.includes('from "SubmissionHandoff"')) {
        return [
          {
            id: handoffId,
            projectId,
            targetKind: "managed_school_application",
            targetId: schoolId,
            packageVersionId: packageId,
            packageVersion: 1,
            manifestSha256: binding.manifestSha256,
            authorizationId,
            status: "accepted",
            revision: 2,
            requestedByUserId: owner,
            recipientUserId: binding.recipientUserId,
            operationId: "synthetic-handoff",
            requestSha256: "c".repeat(64),
            createdAt: now,
            updatedAt: now,
          },
        ];
      }
      if (query.sql.includes('from "SubmissionAuthorization"')) {
        return [
          {
            id: authorizationId,
            projectId,
            targetKind: "managed_school_application",
            targetId: schoolId,
            packageVersionId: packageId,
            packageVersion: 1,
            targetVersion: 2,
            manifestSha256: binding.manifestSha256,
            authorizationType: "managed_service_professional_handoff",
            disclosurePolicyVersion: "synthetic",
            actorUserId: owner,
            bindingSha256: authorizationBindingSha256({
              actorUserId: owner,
              authorizationType: "managed_service_professional_handoff",
              disclosurePolicyVersion: "synthetic",
              manifestSha256: binding.manifestSha256,
              packageVersion: 1,
              packageVersionId: packageId,
              projectId,
              targetId: schoolId,
              targetKind: "managed_school_application",
              targetVersion: 2,
              schoolChannelBinding: `${binding.policyVersion}:${schoolChannelAuthorizationDigest(binding)}`,
            }),
          },
        ];
      }
      if (query.sql.includes('insert into "SubmissionExternalRecord"')) {
        writes += 1;
        assert.ok(query.params.includes(binding.institutionId));
        assert.ok(query.params.includes(schoolChannelBindingDigest(binding)));
        const dispatch = query.params.includes("school_dispatch");
        const schoolStage = dispatch
          ? "school_dispatch"
          : "school_acknowledgement";
        return [
          {
            id: recordId,
            projectId,
            targetKind: "managed_school_application",
            targetId: schoolId,
            handoffId,
            packageVersionId: packageId,
            kind: dispatch ? "external_submission" : "external_outcome",
            channel: dispatch ? "school_portal" : null,
            outcomeCode: dispatch ? null : "receipt_received",
            reference: null,
            provenance: "staff_attested",
            verification: "unverified",
            verifierCode: null,
            occurredAt: now.toISOString(),
            reportedByUserId: binding.recipientUserId,
            operationId: "synthetic-receipt",
            requestSha256: "b".repeat(64),
            createdAt: now,
            schoolStage,
            schoolRecipientKind: "institution",
            schoolRecipientId: binding.institutionId,
            schoolBindingSha256: schoolChannelBindingDigest(binding),
            schoolOutcomeId: null,
          },
        ];
      }
      throw new Error("unexpected synthetic M8 query");
    });
    const binding = f.binding;
    f.db.append("SchoolSubmissionAuthorizationBinding", {
      authorizationId,
      projectId,
      schoolApplicationId: schoolId,
      packageVersionId: packageId,
      manifestSha256: binding.manifestSha256,
      bindingPayload: canonicalJson(binding),
      bindingSha256: schoolChannelBindingDigest(binding),
    });
    const store = createPostgresSubmissionAuthorizationStore({
      database: f.db as never,
      schoolChannelAuthority: { revalidate: async () => true },
    });
    const serviceStore = {
      ...store,
      insertExternalRecord(
        input: Parameters<typeof store.insertExternalRecord>[0]
      ) {
        return store.insertExternalRecord({
          ...input,
          values: {
            ...input.values,
            ...(corruptServiceDigest
              ? {
                  schoolBindingSha256:
                    schoolChannelAuthorizationDigest(binding),
                }
              : {}),
          },
        });
      },
    };
    const service = createSubmissionAuthorizationService({
      store: serviceStore,
      readExactPackage: async () => null,
      readManagedReadiness: async () => "unavailable",
      handoffAuthority: {
        code: "synthetic-transaction-binding-test",
        decide: () => ({
          status: "allowed",
          authorityCode: "synthetic-test",
          policyVersion: "synthetic-test-v1",
          provenance: "synthetic_test",
        }),
      },
      externalVerifier: {
        code: "unavailable-test-verifier",
        verify: () => ({ status: "unavailable" }),
      },
      observeSchoolStaff: async (input) => ({
        status: "current",
        projectId: input.projectId,
        targetId: input.targetId,
        handoffId: input.handoffId,
        authorizationId: input.authorizationId,
        packageVersionId: input.packageVersionId,
        manifestSha256: input.manifestSha256,
        actorUserId: input.actorUserId,
        assignmentId: binding.assignmentId,
        assignmentRevision: binding.assignmentRevision,
        binding,
      }),
      now: () => now,
    });
    const recordInput = {
      actorUserId: binding.recipientUserId,
      projectId,
      targetKind: "managed_school_application" as const,
      targetId: schoolId,
      packageVersionId: packageId,
      handoffId,
      kind: "external_submission" as const,
      channel: "school_portal" as const,
      provenance: "staff_attested" as const,
      reference: "synthetic:school-dispatch",
      occurredAt: now.toISOString(),
      schoolStage: "school_dispatch" as const,
      operationId: "synthetic-service-school-dispatch",
    };
    const recorded = await service.recordExternalRecord(recordInput);
    assert.equal(recorded.record.schoolStage, "school_dispatch");
    assert.equal(recorded.record.schoolRecipientId, binding.institutionId);
    assert.notEqual(
      schoolChannelBindingDigest(binding),
      schoolChannelAuthorizationDigest(binding),
      "the full stored-binding and effective-authorization hashes stay distinct"
    );
    assert.equal(writes, 1);

    corruptServiceDigest = true;
    await assert.rejects(
      () =>
        service.recordExternalRecord({
          ...recordInput,
          operationId: "synthetic-service-auth-digest-only",
        }),
      { code: "source_unavailable" },
      "an authorization-only digest cannot pass the persisted full-binding comparison"
    );
    corruptServiceDigest = false;

    await assert.rejects(
      () =>
        service.recordExternalRecord({
          ...recordInput,
          actorUserId: id(54),
          operationId: "synthetic-service-wrong-recipient",
        }),
      { code: "handoff_not_current" }
    );
    await assert.rejects(
      () =>
        service.recordExternalRecord({
          ...recordInput,
          packageVersionId: id(55),
          operationId: "synthetic-service-wrong-package",
        }),
      { code: "handoff_not_current" }
    );

    f.db.change("SchoolCommercialRoute", binding.routeId, { revision: 2 });
    await assert.rejects(
      () =>
        service.recordExternalRecord({
          ...recordInput,
          operationId: "synthetic-service-stale-route",
        }),
      {
        code: "source_unavailable",
      }
    );
    f.db.change("SchoolCommercialRoute", binding.routeId, { revision: 1 });
    f.db.change("SchoolCommercialAssignment", binding.assignmentId, {
      status: "revoked",
    });
    await assert.rejects(
      () =>
        service.recordExternalRecord({
          ...recordInput,
          operationId: "synthetic-service-stale-assignment",
        }),
      {
        code: "source_unavailable",
      }
    );
    assert.equal(
      writes,
      1,
      "digest mismatch and stale target authorities cannot reach the insert"
    );
  }
});
