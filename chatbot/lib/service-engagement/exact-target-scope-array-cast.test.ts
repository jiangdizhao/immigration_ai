import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migrationsDirectory = new URL("../db/migrations/", import.meta.url);
const migration0055 = readFileSync(
  new URL("0055_phase15_m4_exact_engagement.sql", migrationsDirectory),
  "utf8"
);
const migration0056 = readFileSync(
  new URL(
    "0056_phase15_m4_engagement_scope_array_cast.sql",
    migrationsDirectory
  ),
  "utf8"
);

function targetCompletenessBody(source: string) {
  const match = source.match(
    /CREATE(?: OR REPLACE)? FUNCTION "phase15_m4_engagement_target_complete"\(\)[\s\S]*?AS \$fn\$([\s\S]*?)\$fn\$/u
  );
  // biome-ignore lint/suspicious/noMisplacedAssertion: this helper is used only inside test cases.
  assert.ok(match?.[1], "target completeness function exists");
  return match[1];
}

function modeledScopeCodes(codes: readonly string[]) {
  return [...new Set(codes)].sort();
}

test("0056 only casts the aggregate scope type and preserves every other completeness predicate", () => {
  const original = targetCompletenessBody(migration0055);
  const corrected = targetCompletenessBody(migration0056);
  const uncast = 'array_agg(DISTINCT "scopeCode" ORDER BY "scopeCode")';
  const cast =
    'array_agg(DISTINCT "scopeCode"::text ORDER BY "scopeCode"::text)';

  assert.equal(original.split(uncast).length - 1, 1);
  assert.equal(corrected, original.replace(uncast, cast));
  assert.match(corrected, /IS DISTINCT FROM NEW\."scopeCodes"/u);
  assert.match(corrected, /jsonb_array_length\(actual_targets\)/u);
  assert.match(corrected, /actual_targets @> NEW\."initialTargets"/u);
  assert.match(corrected, /NEW\."initialTargets" @> actual_targets/u);
  assert.match(corrected, /'managed_school_application'\) > 12/u);
  assert.match(corrected, /'student_500_visa_application'\) > 1/u);
  assert.doesNotMatch(
    migration0056,
    /CREATE (?:CONSTRAINT )?TRIGGER|ALTER TABLE|DROP /iu
  );
});

test("source-level single, multiple, duplicate, and incorrect scope-set cases are explicit", () => {
  const scopeSetMatches = (
    codes: readonly string[],
    expected: readonly string[]
  ) =>
    JSON.stringify(modeledScopeCodes(codes)) ===
    JSON.stringify(modeledScopeCodes(expected));

  assert.equal(
    scopeSetMatches(["school_admissions"], ["school_admissions"]),
    true
  );
  assert.equal(
    scopeSetMatches(
      ["school_admissions", "student_500_visa"],
      ["school_admissions", "student_500_visa"]
    ),
    true
  );
  assert.equal(
    scopeSetMatches(
      ["school_admissions", "school_admissions"],
      ["school_admissions"]
    ),
    true
  );
  assert.equal(
    scopeSetMatches(["school_admissions"], ["student_500_visa"]),
    false
  );
  assert.match(
    targetCompletenessBody(migration0056),
    /array_agg\(DISTINCT "scopeCode"::text ORDER BY "scopeCode"::text\)[\s\S]*?IS DISTINCT FROM NEW\."scopeCodes"/u
  );
});
