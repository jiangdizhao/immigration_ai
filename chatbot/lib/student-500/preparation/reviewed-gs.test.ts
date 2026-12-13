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

test("GS related questions can stand alone but proposed wording requires a supplied source", () => {
  const section = {
    sectionKey: "applicant_background",
    text: "I studied computer science.",
    sources: [1],
    question: null,
  };
  assert.ok(validateReviewedGsOutput({ sections: [section] }, 1));
  assert.equal(
    validateReviewedGsOutput({ sections: [{ ...section, sources: [2] }] }, 1),
    null
  );
  assert.equal(
    validateReviewedGsOutput({ sections: [{ ...section, sources: [] }] }, 1),
    null
  );
  assert.ok(
    validateReviewedGsOutput(
      {
        sections: [
          {
            ...section,
            text: "",
            sources: [],
            question: "Where did you study?",
          },
        ],
      },
      1
    )
  );
});

test("GS partial wording retains a separate clarification and can leave career wording empty", () => {
  const output = {
    sections: [
      {
        sectionKey: "course_and_reasons",
        text: "I intend to start in February.",
        sources: [1],
        question: "Why did you choose this course?",
      },
      {
        sectionKey: "future_plans",
        text: "",
        sources: [],
        question: "What do you plan to do after completing the course?",
      },
    ],
  };
  assert.deepEqual(validateReviewedGsOutput(output, 1), output);
});
