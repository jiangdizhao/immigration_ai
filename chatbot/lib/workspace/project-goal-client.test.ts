import assert from "node:assert/strict";
import { test } from "node:test";
import { saveProjectGoal } from "./project-goal-client";

test("save submits the selected goal with CAS and accepts only exact authoritative readback", async () => {
  const request = {
    projectId: "pj-a",
    expectedRevision: 7,
    operationId: "save-goal",
    goal: "school_and_student_500",
  } as const;
  const stored = { id: request.projectId, goal: request.goal, revision: 8 };
  const result = await saveProjectGoal(request, (url, init) => {
    assert.equal(url, "/api/projects/pj-a/goal");
    assert.equal(init?.method, "PATCH");
    assert.equal(
      init?.body,
      JSON.stringify({
        expectedRevision: 7,
        operationId: "save-goal",
        goal: "school_and_student_500",
      })
    );
    return Promise.resolve(Response.json({ project: stored, replayed: false }));
  });
  assert.deepEqual(result, { kind: "saved", project: stored });
  for (const project of [
    { ...stored, id: "pj-b" },
    { ...stored, revision: 7 },
    { ...stored, goal: "school" },
  ]) {
    assert.deepEqual(
      await saveProjectGoal(request, async () =>
        Response.json({ project, replayed: false })
      ),
      { kind: "unavailable" }
    );
  }
  const newer = { ...stored, revision: 9, goal: "undecided" };
  assert.deepEqual(
    await saveProjectGoal(request, async () =>
      Response.json({ project: newer, replayed: true })
    ),
    { kind: "saved", project: newer }
  );
  assert.deepEqual(
    await saveProjectGoal(
      request,
      async () => new Response(null, { status: 409 })
    ),
    { kind: "conflict" }
  );
});
