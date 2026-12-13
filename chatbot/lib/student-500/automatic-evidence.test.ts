import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineEvidence,
  distinctOriginals,
  evidenceCategories,
} from "./automatic-evidence";

test("source interpretation suggests multiple relevant steps and respects explicit exclusions", () => {
  const proposal = {
    documentType: "resume" as const,
    subject: "applicant" as const,
    truncated: false,
    uncertainFields: [],
    fields: [
      {
        key: "intended_course" as const,
        value: "Program",
        sources: [{ ordinal: 1, quote: "Program" }],
      },
      {
        key: "english_planned_exam" as const,
        value: "Test",
        sources: [{ ordinal: 1, quote: "Test" }],
      },
      {
        key: "funding_intentions" as const,
        value: "Savings",
        sources: [{ ordinal: 1, quote: "Savings" }],
      },
    ],
  };
  assert.deepEqual(evidenceCategories(proposal), [
    "background",
    "study",
    "english",
    "finance",
  ]);
  assert.deepEqual(
    evidenceCategories({ ...proposal, subject: "other_or_unclear" }),
    []
  );
  assert.deepEqual(
    evidenceCategories({ ...proposal, documentType: "other", fields: [] }),
    []
  );
  const a = { assetId: "a", versionId: "v", category: "background" as const };
  const b = { ...a, category: "study" as const };
  assert.deepEqual(combineEvidence({ evidenceExclusions: [a] }, [a, b, b]), [
    b,
  ]);
  assert.deepEqual(
    combineEvidence({ evidence: [a], evidenceExclusions: [b] }, [a, b]),
    [a]
  );
});

test("GS and review keep an exact original once across relevant categories", () => {
  const study = {
    assetId: "course-asset",
    versionId: "course-version",
    category: "study" as const,
  };
  const other = {
    assetId: "other-asset",
    versionId: "other-version",
    category: "other" as const,
  };
  const finance = { ...study, category: "finance" as const };
  const old = { ...study, versionId: "previous-course-version" };
  assert.deepEqual(
    distinctOriginals([study, other, finance, old]).map(
      ({ versionId }) => versionId
    ),
    ["course-version", "other-version", "previous-course-version"]
  );
});
