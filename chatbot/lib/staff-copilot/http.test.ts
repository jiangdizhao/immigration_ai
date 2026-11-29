import assert from "node:assert/strict";
import { test } from "node:test";
import { createStaffCopilotHandler } from "./http";
import { createStaffCopilotService } from "./service";

const actorId = "10000000-0000-4000-8000-000000000001";
const assignmentId = "20000000-0000-4000-8000-000000000002";
type TestSession = {
  userId: string;
  type: "guest" | "regular";
  role: string;
} | null;
type HandlerDeps = Parameters<typeof createStaffCopilotHandler>[0];

function setup(overrides: Partial<HandlerDeps> = {}) {
  const counters = { reads: 0, drafts: 0, rateLimit: 0, schema: 0 };
  const service = createStaffCopilotService(
    {
      listForWorker() {
        counters.reads += 1;
        return Promise.resolve([]);
      },
      readForWorker() {
        counters.reads += 1;
        return Promise.resolve(null);
      },
    },
    () => {
      counters.drafts += 1;
      return Promise.resolve("draft");
    }
  );
  const dependencies: HandlerDeps = {
    authenticate: () =>
      Promise.resolve({ userId: actorId, type: "regular", role: "user" }),
    enabled: () => true,
    schemaAvailable: () => {
      counters.schema += 1;
      return Promise.resolve(true);
    },
    rateLimit: () => {
      counters.rateLimit += 1;
      return Promise.resolve(true);
    },
    service,
    ...overrides,
  };
  const handler = createStaffCopilotHandler(dependencies);
  return { counters, handler };
}

test("queue endpoint is authenticated, private no-store and only lists assigned work", async () => {
  const { counters, handler } = setup();
  const response = await handler.getQueue(
    new Request("https://example.test/api/staff/copilot")
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await response.json()).queue.items, []);
  assert.equal(counters.reads, 1);
});

test("guest, lawyer and disabled feature are rejected before database reads", async () => {
  for (const session of [
    { userId: actorId, type: "guest" as const, role: "user" },
    { userId: actorId, type: "regular" as const, role: "lawyer" },
    null,
  ] satisfies TestSession[]) {
    const { counters, handler } = setup({
      authenticate: () => Promise.resolve(session),
    });
    const response = await handler.getQueue(
      new Request("https://example.test/api/staff/copilot")
    );
    assert.equal(response.status, session ? 404 : 401);
    assert.equal(counters.schema, 0);
    assert.equal(counters.reads, 0);
  }

  const { counters, handler } = setup({ enabled: () => false });
  const response = await handler.getQueue(
    new Request("https://example.test/api/staff/copilot")
  );
  assert.equal(response.status, 404);
  assert.equal(counters.reads, 0);
});

test("draft route rejects cross-origin and malformed input before provider use", async () => {
  const { counters, handler } = setup();
  const crossOrigin = await handler.postDraft(
    new Request("https://example.test/api/staff/copilot/draft", {
      method: "POST",
      headers: {
        origin: "https://attacker.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({ assignmentId, kind: "student_follow_up" }),
    })
  );
  assert.equal(crossOrigin.status, 403);
  assert.equal(counters.reads, 0);
  assert.equal(counters.drafts, 0);

  const invalid = await handler.postDraft(
    new Request("https://example.test/api/staff/copilot/draft", {
      method: "POST",
      headers: {
        origin: "https://example.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        assignmentId,
        kind: "student_follow_up",
        customerMessage: "private content must not be accepted",
      }),
    })
  );
  assert.equal(invalid.status, 400);
  assert.equal(counters.drafts, 0);
});

test("schema outage and rate limiting fail closed", async () => {
  const schemaSetup = setup({
    schemaAvailable: () => Promise.resolve(false),
  });
  const schemaResponse = await schemaSetup.handler.getQueue(
    new Request("https://example.test/api/staff/copilot")
  );
  assert.equal(schemaResponse.status, 503);
  assert.equal(schemaSetup.counters.reads, 0);

  const limitSetup = setup({
    rateLimit: () => Promise.resolve(false),
  });
  const limitResponse = await limitSetup.handler.getQueue(
    new Request("https://example.test/api/staff/copilot")
  );
  assert.equal(limitResponse.status, 429);
  assert.equal(limitSetup.counters.schema, 0);
  assert.equal(limitSetup.counters.reads, 0);
});
