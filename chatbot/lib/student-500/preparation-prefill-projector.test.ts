import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import { projectPreparationPrefill } from "./preparation-prefill-projector";

function candidate(
  key: ReviewedDocumentField["key"],
  value: string,
  versionId: string,
  suggestionStatus: ReviewedDocumentField["suggestionStatus"] = "supported"
): ReviewedDocumentField {
  return {
    key,
    value,
    suggestionStatus,
    corrected: false,
    extracted: true,
    document: {
      assetId: versionId,
      versionId,
      versionNumber: 1,
      runId: versionId,
      displayName: versionId,
      ordinal: 1,
    },
  };
}

test("typed CoE, IELTS, Passport and OSHC claims reach existing editable controls", () => {
  const rows = [
    candidate("passport_name", "Synthetic Applicant", "passport"),
    candidate("passport_country", "Example Country", "passport"),
    candidate("passport_number", "TEST-PASSPORT", "passport"),
    candidate("passport_expiry", "2032-11-08", "passport"),
    candidate("coe_provider", "Example Institute", "coe"),
    candidate("coe_course", "Data Engineering", "coe"),
    candidate("course_start", "2027-07-19", "coe"),
    candidate("course_end", "2029-06-29", "coe"),
    candidate("course_cricos", "TEST-COURSE", "coe"),
    candidate("coe_reference", "TEST-COE", "coe"),
    candidate("tuition_budget", "AUD 68,000", "coe"),
    candidate("tuition_outstanding_aud", "AUD 22,000", "coe"),
    candidate("english_test", "IELTS Academic", "result"),
    candidate("english_date", "2026-09-19", "result"),
    candidate("english_overall", "7.0", "result"),
    candidate("english_speaking", "6.5", "result"),
    candidate("english_listening", "7.5", "result"),
    candidate("english_reading", "7.5", "result"),
    candidate("english_writing", "6.5", "result"),
    candidate("oshc_provider", "Example Cover", "policy"),
    candidate("oshc_policy", "TEST-OSHC", "policy"),
    candidate("oshc_start", "2027-06-28", "policy"),
    candidate("oshc_end", "2029-08-31", "policy"),
  ];
  const output = projectPreparationPrefill(
    "actor",
    { course: "Customer edited" },
    rows,
    null
  );
  assert.equal(output.course, undefined);
  assert.equal(output.provider?.value, "Example Institute");
  assert.equal(output.courseStart?.value, "2027-07-19");
  assert.equal(output.tuitionDueAud?.value, "22000");
  assert.equal(output.studyEvidenceNotes?.value, "CoE reference: TEST-COE");
  assert.equal(output.englishDate?.value, "2026-09-19");
  assert.equal(
    output.englishScore?.value,
    "Overall 7.0 · Listening 7.5 · Reading 7.5 · Writing 6.5 · Speaking 6.5"
  );
  assert.equal(output.passportNumber?.value, "TEST-PASSPORT");
  assert.equal(
    output.healthCover?.value,
    "Insurer Example Cover · Policy TEST-OSHC"
  );
  assert.equal(output.healthCoverStart?.value, "2027-06-28");
  assert.equal(output.fundingContributions, undefined);
});

test("history rows can coexist while conflicting exams and rejected fields stay unfilled", () => {
  const rows = [
    candidate(
      "employment_record",
      "Analyst at Example A, 2018–2020",
      "cv",
      "unavailable"
    ),
    candidate(
      "employment_record",
      "Engineer at Example B, 2020–present",
      "cv",
      "checking"
    ),
    candidate("english_overall", "7.0", "exam-a"),
    candidate("english_writing", "6.5", "exam-b"),
    candidate("course_start", "2027-07-19", "coe", "clarification"),
  ];
  const output = projectPreparationPrefill("actor", {}, rows, null);
  assert.equal(
    output.employmentHistory?.value,
    "Analyst at Example A, 2018–2020\nEngineer at Example B, 2020–present"
  );
  assert.equal(output.englishScore?.value, undefined);
  assert.equal(output.englishScore?.candidates.length, 2);
  assert.equal(output.courseStart?.value, undefined);
});
