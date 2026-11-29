import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const schema = readFileSync(resolve(root, "lib/db/schema.ts"), "utf8");
const migration = readFileSync(
  resolve(root, "lib/db/migrations/0057_phase15_m5_commercial_preparation.sql"),
  "utf8"
);
const correctionMigration = readFileSync(
  resolve(
    root,
    "lib/db/migrations/0058_phase15_m5_preparation_trigger_alias.sql"
  ),
  "utf8"
);
const journal = JSON.parse(
  readFileSync(resolve(root, "lib/db/migrations/meta/_journal.json"), "utf8")
) as {
  entries: Array<{ idx: number; tag: string; when: number }>;
};
const snapshot = JSON.parse(
  readFileSync(
    resolve(root, "lib/db/migrations/meta/0057_snapshot.json"),
    "utf8"
  )
) as {
  id: string;
  tables: Record<
    string,
    { indexes: Record<string, unknown>; foreignKeys: Record<string, unknown> }
  >;
};
const correctionSnapshot = JSON.parse(
  readFileSync(
    resolve(root, "lib/db/migrations/meta/0058_snapshot.json"),
    "utf8"
  )
) as { id: string; prevId: string; tables: typeof snapshot.tables };

test("M5 preparation schema is additive and follows migration 0056", () => {
  assert.equal(journal.entries.length, 59);
  assert.deepEqual(journal.entries.at(-1), {
    idx: 58,
    version: "7",
    when: journal.entries.at(-1)?.when,
    tag: "0058_phase15_m5_preparation_trigger_alias",
    breakpoints: true,
  });
  const latest = journal.entries.at(-1);
  const previous = journal.entries.at(-2);
  assert.ok(latest && previous && latest.when > previous.when);
  assert.equal(previous?.tag, "0057_phase15_m5_commercial_preparation");
  for (const table of [
    "SchoolCommercialPreparationConsent",
    "SchoolCommercialPreparationConsentEvent",
    "SchoolCommercialPreparationRequest",
  ]) {
    assert.ok(schema.includes(`"${table}"`), `typed schema missing ${table}`);
    assert.ok(snapshot.tables[`public.${table}`], `snapshot missing ${table}`);
    assert.match(
      migration,
      new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`, "u")
    );
  }
  assert.ok(
    snapshot.tables["public.SchoolCommercialPreparationRequest"]?.indexes
      .SCPRequest_operation_unique
  );
  assert.ok(
    snapshot.tables["public.SchoolCommercialPreparationRequest"]?.foreignKeys
      .SCPRequest_consent_fk
  );
});

test("migration binds exact assignment, owner, target, consent and immutable history", () => {
  for (const required of [
    "SCPConsent_assignment_fk",
    "SCPConsent_school_fk",
    "SCPConsent_active_assignment_unique",
    "SCPConsent_shape_check",
    "SCPConsentEvent_shape_check",
    "SCPRequest_consent_fk",
    "SCPRequest_assignment_fk",
    "SCPRequest_school_fk",
    "SCPRequest_shape_check",
    "phase15_m5_preparation_consent_guard",
    "phase15_m5_preparation_consent_event_guard",
    "phase15_m5_preparation_consent_operation_complete",
    "phase15_m5_preparation_request_guard",
    "SCPConsent_operation_complete",
    "SCPRequest_authority_guard",
    "respondedByUserId",
  ]) {
    assert.ok(migration.includes(required), `migration omits ${required}`);
  }
  assert.match(migration, /char_length\("requestText"\) BETWEEN 1 AND 1600/u);
  assert.match(migration, /char_length\("responseText"\) BETWEEN 1 AND 2000/u);
  assert.match(schema, /'business_owner_review'/u);
  assert.doesNotMatch(schema, /'other_administrative_information'/u);
  assert.match(migration, /'business_owner_review'/u);
  const notice = readFileSync(
    resolve(root, "lib/school-commercial/preparation/service.ts"),
    "utf8"
  ).match(/"(I authorize the specifically named worker[^"]+)"/u)?.[1];
  assert.ok(notice, "versioned consent notice is present");
  const noticeHash = createHash("sha256").update(notice, "utf8").digest("hex");
  assert.ok(
    migration.includes(noticeHash),
    "database guard binds the exact versioned consent notice"
  );
  assert.match(migration, /s\."revision"\s*<>\s*NEW\."targetRevision"/u);
  assert.match(
    migration,
    /NEW\."workerUserId"\s+IS DISTINCT FROM\s+a\."workerUserId"/u
  );
  assert.doesNotMatch(migration, /ALTER TABLE "ProjectOperation"/u);
  assert.doesNotMatch(migration, /\b(DROP|TRUNCATE)\b/iu);
});

test("the composite consent key exists before both referencing foreign keys", () => {
  const supportingIndex = migration.indexOf(
    'CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsent_id_project_school_unique"'
  );
  const eventForeignKey = migration.indexOf(
    'ADD CONSTRAINT "SCPConsentEvent_consent_fk"'
  );
  const requestForeignKey = migration.indexOf(
    'ADD CONSTRAINT "SCPRequest_consent_fk"'
  );

  assert.notEqual(supportingIndex, -1, "composite consent index is present");
  assert.notEqual(eventForeignKey, -1, "event consent foreign key is present");
  assert.notEqual(
    requestForeignKey,
    -1,
    "request consent foreign key is present"
  );
  assert.ok(supportingIndex < eventForeignKey);
  assert.ok(supportingIndex < requestForeignKey);
});

test("0058 removes the trigger OLD alias collision without changing tables", () => {
  assert.match(
    correctionMigration,
    /CREATE OR REPLACE FUNCTION "phase15_m5_preparation_request_guard"/u
  );
  assert.match(
    correctionMigration,
    /FROM "SchoolCommercialPreparationRequest" prior_request WHERE prior_request\."assignmentId"/u
  );
  assert.doesNotMatch(
    correctionMigration,
    /SchoolCommercialPreparationRequest" old WHERE old\./u
  );
  assert.equal(correctionSnapshot.prevId, snapshot.id);
  assert.notEqual(correctionSnapshot.id, snapshot.id);
  assert.deepEqual(correctionSnapshot.tables, snapshot.tables);
});
