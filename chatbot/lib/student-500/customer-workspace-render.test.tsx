import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StepCheckResult } from "@/components/student-500-check-result";
import { STUDENT_500_WORKSPACE_STEPS } from "@/lib/projects/stage-keys";
import { EMPTY_STUDENT_500_CONTEXT } from "./contracts";
import { buildPreparationCheck } from "./preparation-check";
import { baselineParameters } from "./requirement-parameters";
const c = buildPreparationCheck(
  {
    applicationRevision: 1,
    detailsRevision: 0,
    context: EMPTY_STUDENT_500_CONTEXT,
    details: {},
    evidence: [],
    rules: {
      version: "synthetic",
      state: "candidate_needs_review",
      wordLimit: 150,
      checkedThrough: "2026-12-14",
      topics: {},
      parameters: baselineParameters,
    },
    gsVersion: null,
    gsReviewed: false,
  },
  "2026-12-15T00:00:00Z"
);
test("all ten steps render requirement and check sections in both languages without raw states", () => {
  for (const step of STUDENT_500_WORKSPACE_STEPS)
    for (const zh of [false, true]) {
      const markup = ["requirements", "summary"]
        .map((mode) =>
          renderToStaticMarkup(
            React.createElement(StepCheckResult, {
              check: c,
              failed: false,
              step,
              zh,
              mode: mode as "requirements" | "summary",
            })
          )
        )
        .join("");
      assert.match(markup, /student500-requirements-list/);
      assert.match(markup, /student500-check-summary/);
      assert.doesNotMatch(
        markup,
        />\s*(?:applicable|not_applicable|unknown|candidate_needs_review|not_checked|missing|review|issue)\s*</
      );
      assert.doesNotMatch(markup, /candidate_needs_review/);
    }
});
test("reviewed requirements remain visible when the live check is unavailable", () => {
  const html = renderToStaticMarkup(
    React.createElement(StepCheckResult, {
      check: null,
      failed: true,
      step: "student500_english",
      zh: true,
      mode: "requirements",
    })
  );
  assert.match(html, /需要提供什么/);
  assert.match(html, /尚需确认是否适用/);
  assert.match(html, /英语考试成绩单/);
});

test("document values are compact, scoped to the matching version, and keep conflicts visible", () => {
  const check = {
    ...c,
    evidence: [
      {
        assetId: "asset",
        versionId: "v1",
        category: "english",
        authorization: "available:ready:grant",
        requirementIds: ["test"],
        displayName: "ielts.pdf",
      },
    ],
    positiveChecks: [
      {
        id: "overall",
        step: "student500_english",
        requirementId: "test",
        kind: "supported_field",
        field: "english_overall",
        value: "7.0",
        versionId: "v1",
      },
      {
        id: "listening",
        step: "student500_english",
        requirementId: "test",
        kind: "supported_field",
        field: "english_listening",
        value: "7.5",
        versionId: "v1",
      },
      {
        id: "other",
        step: "student500_english",
        requirementId: "test",
        kind: "supported_field",
        field: "english_reading",
        value: "9.0",
        versionId: "other",
      },
    ],
    findings: [
      {
        id: "conflict",
        step: "student500_english",
        classification: "issue",
        fields: ["englishScore"],
        basis: "Score differs",
        action: "Correct it",
      },
    ],
  } as unknown as typeof c;
  for (const zh of [false, true]) {
    const html = renderToStaticMarkup(
      React.createElement(StepCheckResult, {
        check,
        failed: false,
        step: "student500_english",
        zh,
        mode: "requirements",
      })
    );
    assert.match(html, /ielts\.pdf/);
    assert.match(html, /7\.0/);
    assert.match(html, /7\.5/);
    assert.doesNotMatch(html, /9\.0/);
    assert.match(html, zh ? /资料不一致/ : /Information differs/);
    assert.doesNotMatch(html, /Source-supported/);
    assert.doesNotMatch(html, /File linked; confirm relevance/);
    assert.equal((html.match(/ielts\.pdf/g) ?? []).length, 1);
  }
});

test("the application asks for an event before showing a decision-letter upload", () => {
  const html = renderToStaticMarkup(
    React.createElement(StepCheckResult, {
      check: c,
      failed: false,
      step: "student500_planning",
      zh: false,
      mode: "requirements",
    })
  );
  assert.match(html, /previous visa events/);
  assert.doesNotMatch(html, /Upload or link file/);
});

import { GsInformation } from "@/components/student-500-preparation-section";
test("GS assessment shows specific hard and optional gaps in both languages", () => {
  for (const zh of [true, false]) {
    const html = renderToStaticMarkup(
      React.createElement(GsInformation, { assessment: c.gsReadiness, zh })
    );
    assert.match(html, zh ? /毕业后的个人计划/ : /Your plans after studying/);
    assert.match(html, zh ? /可选补充/ : /Optional/);
    assert.doesNotMatch(html, /Ready to draft|已可生成草稿/);
  }
});
