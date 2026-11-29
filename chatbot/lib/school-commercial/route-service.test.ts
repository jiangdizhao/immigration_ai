import assert from "node:assert/strict";
import { test } from "node:test";
import { createCommercialRegistryService } from "@/lib/commercial-registry/service";
import { createPostgresCommercialRegistryStore } from "@/lib/db/commercial-registry-repository";
import { createPostgresSchoolCommercialAssignmentStore } from "@/lib/db/school-commercial-assignment-repository";
import { createPostgresSchoolCommercialRouteStore } from "@/lib/db/school-commercial-route-repository";
import { createSchoolCommercialAssignmentHandler } from "./assignment-http";
import { createSchoolCommercialAssignmentService } from "./assignment-service";
import { createSchoolCommercialRouteHandler } from "./route-http";
import { createSchoolCommercialRouteService } from "./route-service";
import { syntheticDatabase } from "./synthetic-database.test-helper";

const admin = "10000000-0000-4000-8000-000000000001";
const owner = "10000000-0000-4000-8000-000000000002";
const other = "10000000-0000-4000-8000-000000000003";
const projectId = "20000000-0000-4000-8000-000000000001";
const schoolA = "30000000-0000-4000-8000-000000000001";
const schoolB = "30000000-0000-4000-8000-000000000002";
const foreignSchool = "30000000-0000-4000-8000-000000000003";

async function fixture() {
  const db = syntheticDatabase({
    User: [
      { id: admin, role: "admin", email: "admin@example.test" },
      { id: owner, role: "user", email: "owner@example.test" },
      { id: other, role: "user", email: "other@example.test" },
    ],
    StudyJourneyProject: [
      { id: projectId, ownerUserId: owner, revision: 1, status: "active" },
    ],
    SchoolApplication: [
      {
        id: schoolA,
        projectId,
        ownerUserId: owner,
        status: "draft",
        revision: 2,
        institutionId: "synthetic-provider",
      },
      {
        id: schoolB,
        projectId,
        ownerUserId: owner,
        status: "draft",
        revision: 1,
        institutionId: "other-provider",
      },
      {
        id: foreignSchool,
        projectId: "40000000-0000-4000-8000-000000000001",
        ownerUserId: owner,
        status: "draft",
        revision: 1,
        institutionId: "synthetic-provider",
      },
    ],
  });
  const registry = createCommercialRegistryService({
    store: createPostgresCommercialRegistryStore({ database: db as never }),
    authority: {
      decide: () => ({
        status: "allowed",
        authorityCode: "synthetic-only",
        provenance: "synthetic_test",
      }),
    },
    bytes: {
      resolve: async () => ({
        status: "available",
        bytes: new TextEncoder().encode("synthetic"),
      }),
    },
  });
  const create = (value: unknown) => registry.write(admin, value);
  const own = await create({
    action: "create_partner",
    operationKey: "own",
    kind: "own_organization",
    displayName: "Own",
    legalName: null,
  });
  const first = await create({
    action: "create_partner",
    operationKey: "first",
    kind: "australian_first_tier",
    displayName: "First",
    legalName: null,
  });
  const domestic = await create({
    action: "create_partner",
    operationKey: "domestic",
    kind: "domestic_intake",
    displayName: "Domestic",
    legalName: null,
  });
  const expiredOwn = await create({
    action: "create_partner",
    operationKey: "expired-own",
    kind: "own_organization",
    displayName: "Former representative",
    legalName: null,
  });
  const institution = await create({
    action: "record_institution",
    operationKey: "identity",
    sourceInstitutionId: "synthetic-provider",
    displayName: "University",
    evidenceReference: "approved-mapping",
  });
  const representation = (org: string, mode: string, operationKey: string) => ({
    action: "record_representation",
    operationKey,
    organizationId: org,
    institutionId: institution.entityId,
    channel: mode,
    evidenceReference: "synthetic-evidence",
    verification: "authority_verified",
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2030-01-01T00:00:00Z",
  });
  const direct = await create(
    representation(own.entityId, "managed_direct", "direct")
  );
  const firstRep = await create(
    representation(first.entityId, "managed_first_tier", "first-rep")
  );
  const expired = await create({
    ...representation(expiredOwn.entityId, "managed_direct", "expired"),
    validUntil: "2026-02-01T00:00:00Z",
  });
  const form = await create({
    action: "record_form",
    operationKey: "form",
    representationId: direct.entityId,
    version: 1,
    applicability: "required",
    accessClass: "channel_restricted",
    sourceReference: "synthetic-form",
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2030-01-01T00:00:00Z",
  });
  const routes = createSchoolCommercialRouteService(
    createPostgresSchoolCommercialRouteStore({
      database: db as never,
      now: () => new Date("2027-01-01T00:00:00Z"),
    })
  );
  return {
    db,
    registry,
    routes,
    own,
    first,
    domestic,
    institution,
    direct,
    firstRep,
    expired,
    form,
  };
}

test("actual registry and route services select independent exact targets and preserve history", async () => {
  const f = await fixture();
  const base = {
    projectId,
    schoolApplicationId: schoolA,
    expectedProjectRevision: 1,
    expectedTargetRevision: 2,
    expectedRouteRevision: 0,
    operationKey: "diy",
    mode: "diy",
  };
  assert.equal(await f.routes.read(owner, projectId, schoolA), null);
  assert.equal((await f.routes.set(owner, base)).route.mode, "diy");
  assert.equal((await f.routes.set(owner, base)).replayed, true);
  await assert.rejects(
    () => f.routes.set(owner, { ...base, mode: "managed_unselected" }),
    { code: "idempotency_conflict" }
  );
  const direct = {
    projectId,
    schoolApplicationId: schoolA,
    expectedProjectRevision: 2,
    expectedTargetRevision: 2,
    expectedRouteRevision: 1,
    operationKey: "direct",
    mode: "managed_direct",
    institutionId: f.institution.entityId,
    representationId: f.direct.entityId,
    expectedRepresentationRevision: 1,
    domesticIntakeOrganizationId: f.domestic.entityId,
    formVersionId: f.form.entityId,
  };
  const selected = await f.routes.set(owner, direct);
  assert.equal(selected.route.sourceValidity, "current");
  assert.equal(selected.route.recipientOrganizationId, f.own.entityId);
  assert.equal(
    selected.route.domesticIntakeOrganizationId,
    f.domestic.entityId
  );
  assert.notEqual(
    selected.route.recipientOrganizationId,
    selected.route.domesticIntakeOrganizationId
  );
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...direct,
        operationKey: "stale",
        expectedProjectRevision: 3,
        expectedRouteRevision: 1,
      }),
    { code: "revision_conflict" }
  );
  await f.registry.write(admin, {
    action: "record_form",
    operationKey: "replacement-form",
    representationId: f.direct.entityId,
    version: 2,
    applicability: "required",
    accessClass: "channel_restricted",
    sourceReference: "replacement-form",
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2030-01-01T00:00:00Z",
  });
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...direct,
        operationKey: "old-form",
        expectedProjectRevision: 3,
        expectedRouteRevision: 2,
      }),
    { code: "identity_unavailable" }
  );
  assert.equal(
    (await f.routes.read(owner, projectId, schoolA))?.formVersionId,
    f.form.entityId
  );
  assert.equal(
    (await f.routes.read(owner, projectId, schoolA))?.sourceValidity,
    "stale"
  );
  const first = {
    ...direct,
    operationKey: "first",
    mode: "managed_first_tier",
    representationId: f.firstRep.entityId,
    formVersionId: null,
    expectedProjectRevision: 3,
    expectedRouteRevision: 2,
  };
  const selectedFirst = await f.routes.set(owner, first);
  assert.equal(selectedFirst.route.recipientOrganizationId, f.first.entityId);
  assert.equal(selectedFirst.route.formVersionId, null);
  assert.equal(selectedFirst.route.sourceValidity, "unavailable");
  assert.equal(f.db.inspect().SchoolCommercialRouteVersion.length, 3);
  assert.equal(f.db.inspect().ProjectEvent.length, 3);
  assert.equal(await f.routes.read(owner, projectId, schoolB), null);
  await assert.rejects(() => f.routes.read(other, projectId, schoolA), {
    code: "not_found",
  });
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...direct,
        operationKey: "wrong-project",
        schoolApplicationId: foreignSchool,
        expectedProjectRevision: 4,
        expectedRouteRevision: 0,
        expectedTargetRevision: 1,
      }),
    { code: "not_found" }
  );
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...direct,
        operationKey: "wrong-institution",
        schoolApplicationId: schoolB,
        expectedProjectRevision: 4,
        expectedRouteRevision: 0,
        expectedTargetRevision: 1,
      }),
    { code: "identity_unavailable" }
  );
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...direct,
        operationKey: "expired",
        representationId: f.expired.entityId,
        expectedProjectRevision: 4,
        expectedRouteRevision: 3,
      }),
    { code: "identity_unavailable" }
  );
  await assert.rejects(
    () =>
      f.routes.set(owner, {
        ...first,
        operationKey: "wrong-form",
        formVersionId: f.form.entityId,
        expectedProjectRevision: 4,
        expectedRouteRevision: 3,
      }),
    { code: "identity_unavailable" }
  );
});

test("target-scoped domestic preparation assignment requires owner proposal and worker acceptance", async () => {
  const f = await fixture();
  const assignments = createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore({
      database: f.db as never,
      now: () => new Date("2027-01-01T00:00:00Z"),
    })
  );
  const proposal = {
    action: "propose",
    projectId,
    schoolApplicationId: schoolA,
    workerUserId: other,
    organizationId: f.domestic.entityId,
    purpose: "school_preparation",
    expectedProjectRevision: 1,
    expectedTargetRevision: 2,
    operationKey: "proposal",
  };
  await assert.rejects(
    () =>
      assignments.write(owner, {
        ...proposal,
        purpose: "school_handoff",
        operationKey: "domestic-handoff",
      }),
    { code: "identity_unavailable" }
  );
  await assert.rejects(
    () =>
      assignments.write(other, { ...proposal, operationKey: "self-assign" }),
    { code: "not_found" }
  );
  const proposed = await assignments.write(owner, proposal);
  assert.equal(proposed.assignment.status, "pending");
  assert.equal((await assignments.write(owner, proposal)).replayed, true);
  await assert.rejects(
    () => assignments.write(owner, { ...proposal, workerUserId: admin }),
    { code: "idempotency_conflict" }
  );
  const accept = {
    action: "accept",
    projectId,
    schoolApplicationId: schoolA,
    assignmentId: proposed.assignment.assignmentId,
    expectedProjectRevision: 2,
    expectedAssignmentRevision: 1,
    operationKey: "accept",
  };
  await assert.rejects(() => assignments.write(owner, accept), {
    code: "not_found",
  });
  const accepted = await assignments.write(other, accept);
  assert.equal(accepted.assignment.status, "active");
  assert.equal(
    (
      await assignments.read({
        actorUserId: other,
        projectId,
        schoolApplicationId: schoolA,
        assignmentId: accepted.assignment.assignmentId,
      })
    ).purpose,
    "school_preparation"
  );
  await assert.rejects(
    () =>
      assignments.read({
        actorUserId: other,
        projectId,
        schoolApplicationId: schoolB,
        assignmentId: accepted.assignment.assignmentId,
      }),
    { code: "not_found" }
  );
  await assert.rejects(
    () =>
      assignments.read({
        actorUserId: admin,
        projectId,
        schoolApplicationId: schoolA,
        assignmentId: accepted.assignment.assignmentId,
      }),
    { code: "not_found" }
  );
  const revoked = await assignments.write(owner, {
    action: "revoke",
    projectId,
    schoolApplicationId: schoolA,
    assignmentId: accepted.assignment.assignmentId,
    expectedProjectRevision: 3,
    expectedAssignmentRevision: 2,
    operationKey: "revoke",
  });
  assert.equal(revoked.assignment.status, "revoked");
  assert.equal(f.db.inspect().SchoolCommercialAssignmentEvent.length, 3);
  assert.equal(f.db.inspect().ProjectMembership?.length ?? 0, 0);
  assert.equal(
    f.db.inspect().User.find((user) => user.id === other)?.role,
    "user"
  );
  const staleFixture = await fixture();
  const staleAssignments = createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore({
      database: staleFixture.db as never,
    })
  );
  const stale = await staleAssignments.write(owner, {
    ...proposal,
    organizationId: staleFixture.domestic.entityId,
    operationKey: "stale-proposal",
  });
  staleFixture.db.change("SchoolApplication", schoolA, { revision: 3 });
  assert.equal(
    (
      await staleAssignments.read({
        actorUserId: other,
        projectId,
        schoolApplicationId: schoolA,
        assignmentId: stale.assignment.assignmentId,
      })
    ).sourceValidity,
    "stale"
  );
  await assert.rejects(
    () =>
      staleAssignments.write(other, {
        ...accept,
        assignmentId: stale.assignment.assignmentId,
        operationKey: "stale-accept",
      }),
    { code: "revision_conflict" }
  );
});

test("route HTTP binds the URL target and preserves Admissions service-mode ownership", async () => {
  const f = await fixture();
  let actor = owner;
  const handler = createSchoolCommercialRouteHandler({
    authenticate: async () => ({ userId: actor, type: "regular" }),
    enabled: () => true,
    schemaAvailable: async () => true,
    rateLimit: async () => true,
    service: f.routes,
  });
  const payload = {
    mode: "managed_unselected",
    operationKey: "managed",
    expectedProjectRevision: 1,
    expectedTargetRevision: 2,
    expectedRouteRevision: 0,
  };
  const post = (value: unknown) =>
    handler(
      new Request("https://example.test/route", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://example.test",
        },
        body: JSON.stringify(value),
      }),
      projectId,
      schoolA
    );
  assert.equal((await post({ ...payload, projectId: "wrong" })).status, 400);
  f.db.append("SchoolAdmissionCase", {
    projectId,
    applicationId: schoolA,
    serviceMode: "self_service",
  });
  assert.equal((await post(payload)).status, 409);
  assert.equal(
    (await post({ ...payload, mode: "diy", operationKey: "diy" })).status,
    201
  );
  actor = other;
  assert.equal(
    (
      await handler(
        new Request("https://example.test/route"),
        projectId,
        schoolA
      )
    ).status,
    404
  );
});

test("assignment HTTP never accepts a Project or School identity from its body", async () => {
  const f = await fixture();
  let actor = owner;
  const service = createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore({ database: f.db as never })
  );
  const handler = createSchoolCommercialAssignmentHandler({
    authenticate: async () => ({ userId: actor, type: "regular" }),
    enabled: () => true,
    schemaAvailable: async () => true,
    rateLimit: async () => true,
    service,
  });
  const body = {
    action: "propose",
    workerUserId: other,
    organizationId: f.domestic.entityId,
    purpose: "school_preparation",
    expectedProjectRevision: 1,
    expectedTargetRevision: 2,
    operationKey: "http-proposal",
  };
  const post = (value: unknown) =>
    handler(
      new Request("https://example.test/assignments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://example.test",
        },
        body: JSON.stringify(value),
      }),
      projectId,
      schoolA
    );
  assert.equal((await post({ ...body, projectId: "other" })).status, 400);
  const response = await post(body);
  assert.equal(response.status, 201);
  const { assignment } = await response.json();
  actor = other;
  assert.equal(
    (
      await handler(
        new Request(
          `https://example.test/assignments?assignmentId=${assignment.assignmentId}`
        ),
        projectId,
        schoolA
      )
    ).status,
    200
  );
  assert.equal(
    (
      await post({
        action: "accept",
        assignmentId: assignment.assignmentId,
        expectedProjectRevision: 2,
        expectedAssignmentRevision: 1,
        operationKey: "http-accept",
      })
    ).status,
    201
  );
  actor = admin;
  assert.equal(
    (
      await handler(
        new Request(
          `https://example.test/assignments?assignmentId=${assignment.assignmentId}`
        ),
        projectId,
        schoolA
      )
    ).status,
    404
  );
});
