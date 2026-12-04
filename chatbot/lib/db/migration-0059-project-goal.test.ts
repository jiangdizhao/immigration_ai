import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PROJECT_GOALS } from "../projects/project-goal";

const tag = "0059_phase15_project_goal";
const folder = new URL("./migrations/", import.meta.url);
const read = (path: string) => readFile(new URL(path, folder), "utf8");

test("0059 adds a nullable Project Goal and preserves the effective audit allowlists", async () => {
  const [migration, currentChecks] = await Promise.all([
    read(`${tag}.sql`),
    read("0055_phase15_m4_exact_engagement.sql"),
  ]);
  assert.match(migration, /ADD COLUMN "goal" varchar\(24\);/u);
  assert.ok(
    migration.includes(PROJECT_GOALS.map((goal) => `'${goal}'`).join(", "))
  );
  for (const [constraint, anchor, added] of [
    ["ProjectOperation_type_check", "project_rename", "project_goal_set"],
    ["ProjectOperation_actor_type_check", "project_rename", "project_goal_set"],
    ["ProjectEvent_type_check", "project_renamed", "project_goal_changed"],
  ]) {
    const matches = (line: string) =>
      line.includes(`ADD CONSTRAINT "${constraint}"`);
    const prior = currentChecks.split("\n").find(matches);
    assert.ok(prior, constraint);
    const next = migration.split("\n").find(matches);
    assert.equal(next, prior.replace(`'${anchor}'`, `'${anchor}','${added}'`));
  }
  assert.match(migration, /"subjectId" IS NOT DISTINCT FROM "projectId"/u);
  assert.doesNotMatch(
    migration,
    /\b(DROP TABLE|DROP COLUMN|DROP TRIGGER|UPDATE "|DELETE FROM|TRUNCATE)\b/u
  );
});

test("0059 metadata adds only the goal column to the preceding snapshot", async () => {
  const [previous, next, journal] = await Promise.all([
    read("meta/0058_snapshot.json").then(JSON.parse),
    read("meta/0059_snapshot.json").then(JSON.parse),
    read("meta/_journal.json").then(JSON.parse),
  ]);
  const { id, prevId, ...nextSchema } = next;
  const { id: previousId, prevId: _prevId, ...prevSchema } = previous;
  assert.notEqual(id, previousId);
  assert.equal(prevId, previousId);
  const { goal, ...previousColumns } =
    nextSchema.tables["public.StudyJourneyProject"].columns;
  assert.deepEqual(goal, {
    name: "goal",
    type: "varchar(24)",
    primaryKey: false,
    notNull: false,
  });
  nextSchema.tables["public.StudyJourneyProject"].columns = previousColumns;
  assert.deepEqual(nextSchema, prevSchema);
  assert.equal(journal.entries.at(-1).idx, 59);
  assert.equal(journal.entries.at(-1).tag, tag);
  assert.ok(journal.entries.at(-1).when > journal.entries.at(-2).when);
});
