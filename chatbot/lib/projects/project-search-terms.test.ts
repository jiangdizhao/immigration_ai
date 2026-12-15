import assert from "node:assert/strict";
import test from "node:test";
import {
  projectSearchTerms,
  scopedDocumentVersions,
} from "./project-search-terms";

test("multilingual document terms generalize across applicant materials", () => {
  for (const [question, english] of [
    [
      "结合上传的简历，我的工作项目与课程有什么关系？",
      ["curriculum vitae", "employment", "project", "course"],
    ],
    ["此前的资金和存款证明还需要什么？", ["funding", "savings", "bank"]],
    ["我的保险保单信息是什么？", ["insurance", "policy", "oshc"]],
    ["我的学历和成绩单说明了什么？", ["education", "degree", "transcript"]],
  ] as const) {
    const terms = projectSearchTerms(question);
    assert.ok(terms.length <= 18);
    for (const word of english)
      assert.ok(terms.includes(word), `${question}: ${word}`);
  }
});

test("automatic document associations require a single application", () => {
  const base = {
    boundVersions: ["explicit"],
    associatedVersions: ["automatic"],
  };
  assert.deepEqual(scopedDocumentVersions({ ...base, applicationCount: 1 }), [
    "explicit",
    "automatic",
  ]);
  assert.deepEqual(scopedDocumentVersions({ ...base, applicationCount: 2 }), [
    "explicit",
  ]);
  assert.deepEqual(scopedDocumentVersions({ ...base, applicationCount: 0 }), [
    "explicit",
  ]);
});
