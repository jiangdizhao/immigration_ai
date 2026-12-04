import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareTaskSuggestion, taskQuestions } from "./project-task-chat-copy";

test("suggestions are bilingual and specific to the current task", () => {
  assert.match(
    taskQuestions("en", "school_application", "school_discovery")[0],
    /courses/u
  );
  assert.match(
    taskQuestions("zh-CN", "student_500", "genuine_student_preparation")[0],
    /签证/u
  );
  assert.match(
    taskQuestions("en", "school_admissions", "offer_coe_evidence")[1],
    /CoE/u
  );
});

test("a suggestion prepares a draft and never overwrites an existing draft", () => {
  assert.equal(
    prepareTaskSuggestion("", "Explain the next step"),
    "Explain the next step"
  );
  assert.equal(
    prepareTaskSuggestion("My own question", "Explain the next step"),
    "My own question"
  );
});
