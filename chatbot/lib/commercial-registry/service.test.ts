// biome-ignore-all lint/suspicious/useAwait: asynchronous test doubles deliberately return promises without I/O.
// biome-ignore-all lint/suspicious/noExplicitAny: the test double models Drizzle's fluent transaction API.
// biome-ignore-all lint/suspicious/noThenProperty: Drizzle queries are thenable.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createPostgresCommercialRegistryStore } from "@/lib/db/commercial-registry-repository";
import { syntheticDatabase } from "@/lib/school-commercial/synthetic-database.test-helper";
import { createCommercialRegistryHandler } from "./http";
import {
  createCommercialRegistryService,
  unavailableCommercialFormBytes,
  unavailableCommercialRegistryAuthority,
} from "./service";

const admin = "10000000-0000-4000-8000-000000000001";
const ordinary = "10000000-0000-4000-8000-000000000002";
function database() {
  return syntheticDatabase({
    User: [
      { id: admin, role: "admin" },
      { id: ordinary, role: "user" },
    ],
  });
}
function fixture() {
  const db = database();
  let allow = true;
  const service = createCommercialRegistryService({
    store: createPostgresCommercialRegistryStore({ database: db as never }),
    authority: {
      capabilities: (actorUserId) => {
        const status =
          allow && actorUserId === admin ? "available" : "unavailable";
        return {
          list: status,
          create_partner: status,
          record_institution: status,
          verify_institution: status,
          record_representation: status,
          verify_representation: status,
          record_form: status,
          approve_form_not_required: status,
          deactivate: status,
        };
      },
      decide: ({ actorUserId }) =>
        allow && actorUserId === admin
          ? {
              status: "allowed",
              authorityCode: "synthetic-test-only",
              provenance: "synthetic_test",
            }
          : { status: "unavailable" },
    },
    bytes: {
      resolve: async () => ({
        status: "available",
        bytes: new TextEncoder().encode("synthetic form"),
      }),
    },
  });
  return {
    db,
    service,
    revoke: () => {
      allow = false;
    },
  };
}

test("registry service and PostgreSQL adapter exercise exact institution, partner and form metadata", async () => {
  const { db, service } = fixture();
  const write = (request: unknown) => service.write(admin, request);
  const partner = await write({
    action: "create_partner",
    operationKey: "own",
    kind: "own_organization",
    displayName: "Own",
    legalName: null,
  });
  const first = await write({
    action: "create_partner",
    operationKey: "first",
    kind: "australian_first_tier",
    displayName: "First tier",
    legalName: null,
  });
  const domestic = await write({
    action: "create_partner",
    operationKey: "domestic",
    kind: "domestic_intake",
    displayName: "Intake",
    legalName: null,
  });
  const institution = await write({
    action: "record_institution",
    operationKey: "identity",
    sourceInstitutionId: "synthetic-provider-1",
    displayName: "Synthetic university",
    evidenceReference: "synthetic-proof",
  });
  const representation = (
    organizationId: string,
    channel: string,
    operationKey: string
  ) => ({
    action: "record_representation",
    operationKey,
    institutionId: institution.entityId,
    organizationId,
    channel,
    evidenceReference: "synthetic-representation",
    verification: "authority_verified",
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2030-01-01T00:00:00Z",
  });
  const direct = await write(
    representation(partner.entityId, "managed_direct", "direct")
  );
  const firstRep = await write(
    representation(first.entityId, "managed_first_tier", "first-representation")
  );
  await assert.rejects(
    () =>
      write(
        representation(
          domestic.entityId,
          "managed_first_tier",
          "domestic-representation"
        )
      ),
    { code: "state_conflict" }
  );
  const form = {
    action: "record_form",
    operationKey: "form",
    representationId: direct.entityId,
    version: 1,
    applicability: "required",
    accessClass: "channel_restricted",
    sourceReference: "synthetic-form",
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2030-01-01T00:00:00Z",
  };
  assert.equal((await write(form)).replayed, false);
  assert.equal((await write(form)).replayed, true);
  await assert.rejects(() => write({ ...form, version: 2 }), {
    code: "idempotency_conflict",
  });
  const notRequired = await write({
    ...form,
    operationKey: "no-form",
    representationId: firstRep.entityId,
    applicability: "not_required",
  });
  const stored = db.inspect().CommercialSchoolFormVersion;
  assert.equal(stored.length, 2);
  assert.match(stored[0]?.contentSha256, /^[a-f0-9]{64}$/u);
  assert.equal(stored[0]?.byteLength, 14);
  assert.equal(
    stored.find((row) => row.id === notRequired.entityId)?.authorityCode,
    "synthetic-test-only"
  );
  await assert.rejects(
    () =>
      write({
        action: "deactivate",
        operationKey: "stale",
        entityKind: "representation",
        entityId: direct.entityId,
        expectedRevision: 2,
      }),
    { code: "revision_conflict" }
  );
  await write({
    action: "deactivate",
    operationKey: "revoke",
    entityKind: "representation",
    entityId: direct.entityId,
    expectedRevision: 1,
  });
  assert.equal(
    db
      .inspect()
      .CommercialSchoolRepresentation.find((row) => row.id === direct.entityId)
      ?.status,
    "revoked"
  );
  assert.ok(db.inspect().CommercialRegistryOperation.length >= 8);
  assert.equal((await service.list(admin, "representation")).length, 2);
});

test("synthetic admin UI request contract reaches the service and reads durable metadata back", async () => {
  const { service } = fixture();
  const handler = createCommercialRegistryHandler({
    authenticate: async () => ({ userId: admin, type: "regular" }),
    enabled: () => true,
    schemaAvailable: async () => true,
    rateLimit: async () => true,
    service,
  });
  const response = await handler(
    new Request("https://example.test/api/internal/commercial-registry", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://example.test",
      },
      body: JSON.stringify({
        action: "create_partner",
        operationKey: "ui-synthetic-partner-create",
        kind: "australian_first_tier",
        displayName: "Synthetic UI partner",
        legalName: null,
      }),
    })
  );
  assert.equal(response.status, 201);
  const saved = (await response.json()) as {
    entityId: string;
    revision: number;
  };
  assert.equal(saved.revision, 1);
  const readback = await handler(
    new Request(
      "https://example.test/api/internal/commercial-registry?kind=partner"
    )
  );
  assert.equal(readback.status, 200);
  const body = (await readback.json()) as {
    items: { id: string; displayName: string }[];
  };
  assert.deepEqual(body.items, [
    {
      id: saved.entityId,
      kind: "australian_first_tier",
      displayName: "Synthetic UI partner",
      status: "active",
      revision: 1,
    },
  ]);
});

test("registry transport and normal authorities fail closed", async () => {
  const { service, revoke } = fixture();
  const denied = createCommercialRegistryService({
    store: {
      assertAdmin: async () => undefined,
      write: async () => {
        throw new Error("unexpected write");
      },
      list: async () => [],
    },
    authority: unavailableCommercialRegistryAuthority,
    bytes: unavailableCommercialFormBytes,
  });
  const body = {
    action: "create_partner",
    operationKey: "no",
    kind: "own_organization",
    displayName: "No",
    legalName: null,
  };
  const unavailableCapabilities = await denied.capabilities(admin);
  assert.equal(unavailableCapabilities.list, "unavailable");
  assert.equal(unavailableCapabilities.create_partner, "unavailable");
  await assert.rejects(() => denied.write(admin, body), {
    code: "authority_unavailable",
  });
  const handler = createCommercialRegistryHandler({
    authenticate: async () => ({ userId: admin, type: "regular" }),
    enabled: () => true,
    schemaAvailable: async () => true,
    rateLimit: async () => true,
    service,
  });
  const capabilityResponse = await handler(
    new Request("https://example.test/internal?capabilities=1")
  );
  assert.equal(capabilityResponse.status, 200);
  const capabilityBody = (await capabilityResponse.json()) as {
    capabilities: { create_partner: string };
  };
  assert.equal(capabilityBody.capabilities.create_partner, "available");
  const post = (value: unknown) =>
    handler(
      new Request("https://example.test/internal", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://example.test",
        },
        body: JSON.stringify(value),
      })
    );
  assert.equal((await post({ ...body, extra: "not allowed" })).status, 400);
  assert.equal((await post(body)).status, 201);
  assert.equal(
    (await handler(new Request("https://example.test/internal?kind=partner")))
      .status,
    200
  );
  assert.equal(
    (
      await handler(
        new Request("https://example.test/internal", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://other.test",
          },
          body: JSON.stringify(body),
        })
      )
    ).status,
    403
  );
  revoke();
  assert.equal(
    (await post({ ...body, operationKey: randomUUID() })).status,
    503
  );
  const nonAdmin = fixture();
  await assert.rejects(() => nonAdmin.service.capabilities(ordinary), {
    code: "authority_denied",
  });
  await assert.rejects(() => nonAdmin.service.write(ordinary, body), {
    code: "authority_unavailable",
  });
  const unprivilegedDb = database();
  const spoofed = createCommercialRegistryService({
    store: createPostgresCommercialRegistryStore({
      database: unprivilegedDb as never,
    }),
    authority: {
      decide: () => ({
        status: "allowed",
        authorityCode: "synthetic-only",
        provenance: "synthetic_test",
      }),
    },
    bytes: unavailableCommercialFormBytes,
  });
  await assert.rejects(() => spoofed.write(ordinary, body), {
    code: "authority_denied",
  });
});
