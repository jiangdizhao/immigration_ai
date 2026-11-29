import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(
  new URL(
    "../db/migrations/0055_phase15_m4_exact_engagement.sql",
    import.meta.url
  ),
  "utf8"
);
const migration0056 = readFileSync(
  new URL(
    "../db/migrations/0056_phase15_m4_engagement_scope_array_cast.sql",
    import.meta.url
  ),
  "utf8"
);
const journal = JSON.parse(
  readFileSync(
    new URL("../db/migrations/meta/_journal.json", import.meta.url),
    "utf8"
  )
) as { entries: Array<{ idx: number; tag: string; when: number }> };
const schema = readFileSync(
  new URL("../db/schema.ts", import.meta.url),
  "utf8"
);
const snapshot = readFileSync(
  new URL("../db/migrations/meta/0055_snapshot.json", import.meta.url),
  "utf8"
);
const snapshot0056 = JSON.parse(
  readFileSync(
    new URL("../db/migrations/meta/0056_snapshot.json", import.meta.url),
    "utf8"
  )
) as Record<string, unknown> & { id: string; prevId: string };
const snapshot0055 = JSON.parse(snapshot) as Record<string, unknown> & {
  id: string;
  prevId: string;
};

function snapshotSchema(value: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== "id" && key !== "prevId")
  );
}

const migration0055Sha256 =
  "aa01eb369ebff837905168fc2d8942cd941b90081497e206cbb7d49e26938184";

test("forward migration contains scoped reservations and retains prior service actor branches", () => {
  assert.equal(
    journal.entries.at(-3)?.tag,
    "0054_phase14_project_display_name"
  );
  assert.equal(journal.entries.at(-2)?.tag, "0055_phase15_m4_exact_engagement");
  assert.equal(
    journal.entries.at(-1)?.tag,
    "0056_phase15_m4_engagement_scope_array_cast"
  );
  assert.equal(journal.entries.at(-2)?.idx, 55);
  assert.equal(journal.entries.at(-1)?.idx, 56);
  assert.equal(journal.entries.at(-1)?.when, 1_795_844_372_545);
  for (const required of [
    "ServiceEngagementTarget_school_fk",
    "ServiceEngagementTarget_student_fk",
    "ServiceEngagementTarget_engagement_fk",
    "ServiceEngagementTarget_school_live_unique",
    "ServiceEngagementTarget_student_live_unique",
    "ServiceEngagement_scope_immutable",
    "ServiceEngagementTarget_guard",
    "ServiceEngagementTarget_complete",
    "ServiceEngagementTarget_release_complete",
    "ServiceEngagementTarget_termination_complete",
    "ServiceAgreementVersion_exact_scope_guard",
    "ProjectServiceIntent_project_owner_fk",
    "ProjectServiceIntent_school_fk",
    "ProjectServiceIntent_student_fk",
    "ProjectServiceIntent_guard",
    "ProjectServiceIntent_operation_complete",
    "ProjectServiceIntentEvent_intent_project_fk",
    "ProjectServiceIntentEvent_guard",
    "SchoolAdmissionCase_intent_reconcile",
    "project_document_storage_worker",
    "project_document_scan_worker",
  ]) {
    assert.ok(migration.includes(required), required);
  }
  assert.match(migration, /"scopeModel" = 'legacy_project_v1'/u);
  assert.match(
    migration,
    /encode\(sha256\(convert_to\(NEW\."termsPayload", 'UTF8'\)\), 'hex'\)/u
  );
  assert.match(
    migration,
    /terms->'targets' IS DISTINCT FROM e\."initialTargets"/u
  );
  assert.match(
    migration,
    /"projectId","schoolApplicationId"\) REFERENCES "public"\."SchoolApplication"\("projectId","id"\)/u
  );
  assert.match(
    migration,
    /"projectId","student500ApplicationId"\) REFERENCES "public"\."Student500Application"\("projectId","id"\)/u
  );
  assert.ok(
    migration.indexOf(
      'CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntent_id_project_unique"'
    ) <
      migration.indexOf(
        'ADD CONSTRAINT "ProjectServiceIntentEvent_intent_project_fk"'
      )
  );
  assert.match(migration, /Service intent events are append-only/u);
  assert.doesNotMatch(migration, /\b(?:DROP TABLE|TRUNCATE)\b/iu);
});

test("0055 remains immutable and 0056 is an explicit in-place function correction", () => {
  assert.equal(
    createHash("sha256").update(migration).digest("hex"),
    migration0055Sha256
  );
  assert.equal(journal.entries.at(-1)?.idx, 56);
  assert.equal(snapshot0056.prevId, snapshot0055.id);
  assert.notEqual(snapshot0056.id, snapshot0055.id);
  assert.deepEqual(snapshotSchema(snapshot0056), snapshotSchema(snapshot0055));
  assert.match(
    migration0056,
    /CREATE OR REPLACE FUNCTION "phase15_m4_engagement_target_complete"\(\)/u
  );
  assert.match(
    migration0056,
    /array_agg\(DISTINCT "scopeCode"::text ORDER BY "scopeCode"::text\)[\s\S]*?IS DISTINCT FROM NEW\."scopeCodes"/u
  );
  assert.doesNotMatch(migration0056, /CREATE (?:CONSTRAINT )?TRIGGER|DROP /iu);
});

test("individual release operations cannot be reused while termination remains multi-target", () => {
  assert.match(
    migration,
    /CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_individual_release_unique"[\s\S]*?WHERE "releaseKind" = 'individual'/u
  );
  assert.match(
    migration,
    /NEW\."releaseKind" IS DISTINCT FROM \(CASE op\."operationType" WHEN 'service_engagement_target_release' THEN 'individual' ELSE 'termination' END\)/u
  );
  assert.match(
    migration,
    /CREATE CONSTRAINT TRIGGER "ServiceEngagementTarget_release_row_complete" AFTER UPDATE ON "ServiceEngagementTarget" DEFERRABLE INITIALLY DEFERRED/u
  );
  assert.match(
    migration,
    /NEW\."releaseKind" = 'individual'[\s\S]*?count\(\*\) FROM "ServiceEngagementTarget" WHERE "releasedOperationRecordId" = op\."id"\) <> 1/u
  );
  assert.match(
    migration,
    /NEW\."releaseKind" = 'termination'[\s\S]*?op\."operationType" <> 'service_engagement_terminate'/u
  );
  assert.match(
    migration,
    /"projectRevision" = NEW\."releasedProjectRevision"[\s\S]*?"actorUserId" = op\."actorUserId"/u
  );
});

test("0055 requires a non-null exact route-event subject and bounded identifiers", () => {
  assert.match(
    migration,
    /"eventType" <> 'school_commercial_route_changed' OR \("subjectKind" IS NOT NULL AND "subjectKind" = 'school_commercial_route'\)/u
  );
  assert.ok(
    schema.includes(
      `sql\`\${table.eventType} <> 'school_commercial_route_changed' or (\${table.subjectKind} is not null and \${table.subjectKind} = 'school_commercial_route')\``
    )
  );
  assert.match(
    migration,
    /"eventType" <> 'school_commercial_assignment_changed' OR \("subjectKind" IS NOT NULL AND "subjectKind" = 'school_commercial_assignment'\)/u
  );
  assert.doesNotMatch(
    migration,
    /"subjectKind" = 'school_commercial_route','school_commercial_assignment'/u
  );
  const names = [...migration.matchAll(/ADD CONSTRAINT "([^"]+)"/gu)].map(
    (match) => match[1] ?? ""
  );
  assert.equal(names.length > 0, true);
  assert.deepEqual(
    names.filter((name) => name.length > 63),
    [],
    "PostgreSQL identifiers must not be truncated or collide"
  );
  for (const name of [
    "SET_created_op_fk",
    "SET_last_op_fk",
    "SET_event_op_fk",
    "SGT_created_op_fk",
    "SGT_released_op_fk",
    "CSR_inst_fk",
    "CSR_org_fk",
    "CSF_inst_fk",
    "CSF_rep_fk",
    "SCR_last_op_fk",
    "SCRV_inst_fk",
    "SCRV_rep_fk",
    "SCRV_domestic_fk",
    "SCRV_form_fk",
    "SCRV_recipient_fk",
    "SCRV_operation_fk",
    "SCA_org_fk",
    "SCA_last_op_fk",
    "SCAE_operation_fk",
  ]) {
    assert.ok(migration.includes(`"${name}"`), name);
    assert.ok(schema.includes(`name: "${name}"`), name);
    assert.ok(snapshot.includes(`"${name}"`), name);
  }
});
