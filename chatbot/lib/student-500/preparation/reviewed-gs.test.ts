import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import {
  reviewedGsSourceId,
  selectReviewedGsSources,
  validateReviewedGsOutput,
} from "./reviewed-gs";

const field: ReviewedDocumentField = {
  key: "qualification",
  value: "Bachelor of Computer Science",
  corrected: false,
  document: {
    assetId: "8d779050-2c45-45c4-b2bb-7cc025499782",
    versionId: "dc26a4a6-b18c-45f1-a08c-86bfe2811d64",
    runId: "95824fb8-df5b-4110-9b5a-19a1a9d9f00f",
    versionNumber: 1,
    displayName: "Fictional course record",
    ordinal: 1,
  },
};

test("GS selection fails closed after withdrawal or correction and cannot include identity or finances", () => {
  const id = reviewedGsSourceId(field);
  assert.deepEqual(selectReviewedGsSources([field], [id]), [field]);
  assert.equal(selectReviewedGsSources([], [id]), null);
  assert.equal(
    selectReviewedGsSources([{ ...field, value: "New value" }], [id]),
    null
  );
  const sensitive: ReviewedDocumentField = {
    ...field,
    key: "birth_date",
    value: "15 June 2002",
  };
  assert.equal(
    selectReviewedGsSources([sensitive], [reviewedGsSourceId(sensitive)]),
    null
  );
});

import { gsQuestions } from "./gs-questions";
const answer = gsQuestions
  .flatMap((q) => [...q.sections])
  .map((sectionKey) => ({
    sectionKey,
    text: "I studied computer science.",
    translation: "我学过计算机科学。",
    sources: [1],
    question: null,
  }));
const options = { wordLimit: 150, extra: true };
test("generation covers all applicable groups with a translation and grounded source", () => {
  const validate = (sections: unknown[]) =>
    validateReviewedGsOutput({ sections }, 1, options);
  assert.ok(validate(answer));
  const main = answer.slice(0, -1);
  assert.ok(
    validateReviewedGsOutput({ sections: main }, 1, {
      ...options,
      extra: false,
    })
  );
  assert.equal(validate(main), null);
  for (const patch of [
    { sources: [2] },
    { sources: [] },
    { text: "" },
    { translation: "" },
    { sectionKey: answer[1].sectionKey },
  ])
    assert.equal(
      validate([{ ...answer[0], ...patch }, ...answer.slice(1)]),
      null
    );
});
test("word limits apply across the grouped official answer", () => {
  assert.equal(
    validateReviewedGsOutput({ sections: answer }, 1, {
      extra: true,
      wordLimit: 7,
    }),
    null
  );
  assert.ok(
    validateReviewedGsOutput({ sections: answer }, 1, {
      extra: true,
      wordLimit: 8,
    })
  );
});

import { generationMessage, gsGenerationSchema } from "./reviewed-gs";
test("wire contract has disjoint outcomes and exact groups", () => {
  const sections = Object.fromEntries(
    answer.map(({ sectionKey, ...section }) => [sectionKey, section])
  );
  const full = { result: { status: "complete", sections } };
  assert.ok(gsGenerationSchema(true, 1).safeParse(full).success);
  assert.ok(!gsGenerationSchema(false, 1).safeParse(full).success);
  const { additional_student_visa_history, ...six } = sections;
  const main = { result: { status: "complete", sections: six } };
  assert.ok(gsGenerationSchema(false, 1).safeParse(main).success);
  assert.ok(!gsGenerationSchema(true, 1).safeParse(main).success);
  const insufficient = {
    status: "insufficient",
    section: "future_plans",
    action: "请说明毕业计划",
  };
  assert.ok(
    gsGenerationSchema(false, 1).safeParse({ result: insufficient }).success
  );
  for (const result of [
    { ...insufficient, sections: six },
    { ...insufficient, section: "additional_student_visa_history" },
    { ...insufficient, action: "" },
    {
      status: "complete",
      sections: { ...six, future_plans: { ...six.future_plans, sources: [2] } },
    },
  ]) {
    assert.ok(!gsGenerationSchema(false, 1).safeParse({ result }).success);
  }
  assert.match(
    generationMessage(
      "information_required",
      true,
      "future_plans",
      "请说明毕业计划"
    ),
    /第 3 题.*请说明毕业计划/
  );
  assert.match(generationMessage("sources_changed", false), /Refresh/);
  assert.match(generationMessage("invalid_generation", true), /不受影响/);
  assert.doesNotMatch(
    generationMessage("incomplete_generation", false),
    /missing|limit/i
  );
});
