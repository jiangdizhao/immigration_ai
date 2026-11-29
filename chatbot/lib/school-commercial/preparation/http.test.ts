import assert from "node:assert/strict";
import { test } from "node:test";
import { createCommercialPreparationHandler } from "./http";
import type { createCommercialPreparationService } from "./service";

const projectId = "10000000-0000-4000-8000-000000000001";
const schoolApplicationId = "20000000-0000-4000-8000-000000000002";

function setup(
  overrides: {
    session?: {
      userId: string;
      type: "guest" | "regular";
      role: string;
    } | null;
    enabled?: boolean;
    schemaAvailable?: boolean;
  } = {}
) {
  let calls = 0;
  const service = {
    readForCustomer(actor: string, project: string, school: string) {
      calls += 1;
      return Promise.resolve({ actor, project, school });
    },
  } as unknown as ReturnType<typeof createCommercialPreparationService>;
  const handler = createCommercialPreparationHandler({
    authenticate() {
      return Promise.resolve(
        overrides.session === undefined
          ? {
              userId: "30000000-0000-4000-8000-000000000003",
              type: "regular",
              role: "user",
            }
          : overrides.session
      );
    },
    enabled: () => overrides.enabled ?? true,
    schemaAvailable: () => Promise.resolve(overrides.schemaAvailable ?? true),
    rateLimit: () => Promise.resolve(true),
    service,
  });
  return { handler, calls: () => calls };
}

test("customer read is bound to the exact route Project and School target", async () => {
  const { handler, calls } = setup();
  const response = await handler.customerGet(
    new Request("https://app.example.test/api/preparation"),
    projectId,
    schoolApplicationId
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), {
    preparation: {
      actor: "30000000-0000-4000-8000-000000000003",
      project: projectId,
      school: schoolApplicationId,
    },
  });
  assert.equal(calls(), 1);
});

test("unauthenticated, non-customer, disabled and schema-unavailable requests fail closed", async () => {
  const anonymous = setup({ session: null });
  assert.equal(
    (
      await anonymous.handler.customerGet(
        new Request("https://app.example.test"),
        projectId,
        schoolApplicationId
      )
    ).status,
    401
  );
  assert.equal(anonymous.calls(), 0);

  const nonCustomer = setup({
    session: {
      userId: "40000000-0000-4000-8000-000000000004",
      type: "regular",
      role: "lawyer",
    },
  });
  assert.equal(
    (
      await nonCustomer.handler.customerGet(
        new Request("https://app.example.test"),
        projectId,
        schoolApplicationId
      )
    ).status,
    404
  );
  assert.equal(nonCustomer.calls(), 0);

  const disabled = setup({ enabled: false });
  assert.equal(
    (
      await disabled.handler.customerGet(
        new Request("https://app.example.test"),
        projectId,
        schoolApplicationId
      )
    ).status,
    404
  );
  assert.equal(disabled.calls(), 0);

  const missingSchema = setup({ schemaAvailable: false });
  assert.equal(
    (
      await missingSchema.handler.customerGet(
        new Request("https://app.example.test"),
        projectId,
        schoolApplicationId
      )
    ).status,
    503
  );
  assert.equal(missingSchema.calls(), 0);
});

test("cross-origin customer mutation is rejected before service execution", async () => {
  const { handler, calls } = setup();
  const response = await handler.customerPost(
    new Request("https://app.example.test/api/preparation", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "content-type": "application/json",
      },
      body: "{}",
    }),
    projectId,
    schoolApplicationId
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_denied" });
  assert.equal(calls(), 0);
});
