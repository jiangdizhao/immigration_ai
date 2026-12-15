import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_STUDENT_500_CONTEXT } from "./contracts";
import { navigationCheck } from "./navigation-status";
import { buildPreparationCheck, requirementBundle } from "./preparation-check";
import { baselineParameters } from "./requirement-parameters";
import { parseIeltsOverall } from "./workspace-requirements";

const assetId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const document = {
  assetId,
  versionId,
  versionNumber: 1,
  runId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  displayName: "synthetic-ielts.pdf",
  ordinal: 1,
};
const field = (
  key: "english_test" | "english_date" | "english_overall",
  value: string
) => ({
  key,
  value,
  document,
  corrected: false,
  suggestionStatus: "supported" as const,
});
const fields = [
  field("english_test", "IELTS Academic"),
  field("english_date", "2026-01-15"),
  field("english_overall", "7.0"),
];
const evidence = [
  {
    assetId,
    versionId,
    category: "english",
    authorization: "available:ready:synthetic-grant",
    requirementIds: ["test"],
    displayName: "synthetic-ielts.pdf",
  },
];
const base: Parameters<typeof buildPreparationCheck>[0] = {
  applicationRevision: 3,
  detailsRevision: 4,
  context: { ...EMPTY_STUDENT_500_CONTEXT, asOfDate: "2026-12-01" },
  details: {
    englishTest: "IELTS Academic",
    englishDate: "2026-01-15",
    englishScore:
      "Overall 7.0 · Listening 7.5 · Reading 7.5 · Writing 6.5 · Speaking 6.5",
  },
  evidence,
  documentFields: fields,
  documentCatalogAvailable: true,
  rules: {
    version: "synthetic-reviewed",
    state: "checked",
    wordLimit: 150,
    checkedThrough: "2026-12-14",
    topics: Object.fromEntries(
      Object.keys(requirementBundle.sources).map((k) => [k, "checked"])
    ),
    parameters: {
      ...baselineParameters,
      englishCheckedThrough: "2026-12-14",
      fundsCheckedThrough: "2026-12-14",
    },
  },
  gsVersion: null,
  gsReviewed: false,
};
const run = (overrides: Partial<typeof base> = {}) =>
  buildPreparationCheck({ ...base, ...overrides }, "2026-12-14T00:00:00Z");
test("component-format IELTS parser accepts only an unambiguous overall score", () => {
  assert.equal(parseIeltsOverall(base.details.englishScore), 7);
  assert.equal(parseIeltsOverall("Reading 8.0 · Overall 7.0 · Writing 6.5"), 7);
  assert.equal(parseIeltsOverall("Reading 8.0 · Writing 6.5"), null);
  assert.equal(parseIeltsOverall("Overall 7.0 · Overall 8.0"), null);
});
test("unknown pathway preserves supported document results and requests confirmation", () => {
  const c = run();
  assert.ok(
    c.positiveChecks.some(
      (p) => p.requirementId === "test" && p.kind === "evidence_provided"
    )
  );
  assert.ok(
    c.positiveChecks.some(
      (p) => p.field === "english_overall" && p.value === "7.0"
    )
  );
  assert.ok(
    c.positiveChecks.some(
      (p) => p.field === "englishScore" && p.kind === "consistent_field"
    )
  );
  assert.ok(c.findings.some((f) => f.id === "english_pathway"));
  assert.equal(base.details.englishRoute, undefined);
  assert.notEqual(navigationCheck(c).student500_english.status, "complete");
});
test("confirmed test and current rules can complete the real English check", () => {
  const c = run({ details: { ...base.details, englishRoute: "test" } });
  assert.ok(c.positiveChecks.some((p) => p.id === "ielts_standard_reference"));
  assert.ok(!c.findings.some((f) => f.step === "student500_english"));
  assert.equal(navigationCheck(c).student500_english.status, "complete");
});
test("stale official rule and revoked AI access never complete", () => {
  const stale = run({
    details: { ...base.details, englishRoute: "test" },
    rules: { ...base.rules, topics: { ...base.rules.topics, S11: "stale" } },
  });
  assert.ok(stale.findings.some((f) => f.id === "english_rule_pending"));
  assert.ok(
    stale.positiveChecks.some(
      (p) => p.kind === "consistent_field" && p.requirementId === "test"
    )
  );
  assert.notEqual(navigationCheck(stale).student500_english.status, "complete");
  const revoked = run({
    details: { ...base.details, englishRoute: "test" },
    evidence: [
      { ...evidence[0], authorization: "available:ready:no-ai-grant" },
    ],
  });
  assert.ok(
    !revoked.positiveChecks.some(
      (p) =>
        p.requirementId === "test" &&
        ["evidence_provided", "supported_field", "consistent_field"].includes(
          p.kind
        )
    )
  );
  assert.notEqual(
    navigationCheck(revoked).student500_english.status,
    "complete"
  );
});
test("a conflicting supported score is corrected without mutating the document", () => {
  const bad = run({
    details: {
      ...base.details,
      englishRoute: "test",
      englishScore: "Overall 8.0 · Reading 8.0",
    },
  });
  assert.ok(
    bad.findings.some((f) => f.id.startsWith("document_conflict_englishScore"))
  );
  assert.equal(navigationCheck(bad).student500_english.status, "correction");
  const good = run({ details: { ...base.details, englishRoute: "test" } });
  assert.ok(
    !good.findings.some((f) =>
      f.id.startsWith("document_conflict_englishScore")
    )
  );
  assert.equal(fields[2].value, "7.0");
});
test("an unrelated saved identity does not mark English started", () => {
  const c = run({
    details: { passportNumber: "SYNTHETIC" },
    evidence: [],
    documentFields: [],
  });
  assert.ok(c.startedSteps.includes("student500_identity"));
  assert.ok(!c.startedSteps.includes("student500_english"));
});
test("partial matches from different reports do not complete one document check", () => {
  const otherVersion = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const splitFields = fields.map((f, index) =>
    index === 2
      ? { ...f, document: { ...f.document, versionId: otherVersion } }
      : f
  );
  const splitEvidence = [
    ...evidence,
    { ...evidence[0], versionId: otherVersion },
  ];
  const result = run({
    details: { ...base.details, englishRoute: "test" },
    evidence: splitEvidence,
    documentFields: splitFields,
  });
  assert.ok(
    result.findings.some(
      (f) => f.id === "document_test" && f.classification === "review"
    )
  );
  assert.notEqual(
    navigationCheck(result).student500_english.status,
    "complete"
  );
});
test("financial arithmetic, reported funding and access remain separate", () => {
  const account = {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    provider: "parent" as const,
    sources: ["savings" as const],
    accountHolder: "contributor" as const,
    institution: "Synthetic Bank",
    amount: "30000",
    currency: "AUD",
    access: "conditional" as const,
    notes: "Transfer pending",
  };
  const details = {
    fundingPath: "funds" as const,
    useStandardFundsBasis: true,
    tuitionDueAud: "1000",
    travelAud: "500",
    stayDays: "365",
    availableFunds: "70000",
    fundsCurrency: "AUD",
    fundingContributions: [account],
  };
  const financeEvidence = [
    {
      assetId,
      versionId,
      category: "finance",
      authorization: "available:ready:synthetic-grant",
      requirementIds: ["funds"],
      displayName: "synthetic-bank.pdf",
    },
  ];
  const financeField = [
    {
      key: "available_funds" as const,
      value: "AUD 70000",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
  ];
  const c = run({
    details,
    context: { ...base.context, dependants: "none" },
    evidence: financeEvidence,
    documentFields: financeField,
  });
  assert.ok(c.positiveChecks.some((p) => p.id === "funds_arithmetic"));
  assert.ok(
    c.positiveChecks.some(
      (p) => p.requirementId === "funds" && p.kind === "supported_field"
    )
  );
  assert.ok(
    c.positiveChecks.some(
      (p) =>
        p.requirementId === "funds" &&
        p.kind === "consistent_field" &&
        p.field === "availableFunds"
    )
  );
  const unspecifiedCurrency = run({
    details,
    context: { ...base.context, dependants: "none" },
    evidence: financeEvidence,
    documentFields: [{ ...financeField[0], value: "70000" }],
  });
  assert.ok(
    !unspecifiedCurrency.positiveChecks.some(
      (p) => p.kind === "consistent_field" && p.field === "availableFunds"
    )
  );
  assert.ok(c.findings.some((f) => f.id === "document_funds_access"));
  assert.ok(c.findings.some((f) => f.id === "funding_clarification"));
  assert.equal(c.comparison.contributions[0].access, "conditional");
  const stale = run({
    details,
    context: { ...base.context, dependants: "none" },
    evidence: financeEvidence,
    documentFields: financeField,
    rules: { ...base.rules, topics: { ...base.rules.topics, S12: "stale" } },
  });
  assert.ok(!stale.positiveChecks.some((p) => p.id === "funds_arithmetic"));
  assert.notEqual(navigationCheck(stale).student500_finance.status, "complete");
});
test("recorded information and cover comparison state their scope", () => {
  const c = run({
    details: {
      educationHistory: "Synthetic qualification",
      employmentStatus: "no_work",
      health: "No health history disclosed",
      character: "No character history disclosed",
      healthCoverStart: "2027-01-01",
      healthCoverEnd: "2028-12-31",
      courseStart: "2027-03-01",
      courseEnd: "2028-03-01",
      personalChecklistReference: "Applicant reference",
    },
  });
  for (const id of [
    "recorded_education",
    "recorded_employment",
    "recorded_health",
    "recorded_character",
    "cover_course_dates",
    "recorded_personal_list",
  ])
    assert.ok(
      c.positiveChecks.some((p) => p.id === id),
      id
    );
  assert.ok(!c.findings.some((f) => f.id === "employment_history"));
});
test("education and work document associations require supported applicant fields", async () => {
  const { matchingRequirements } = await import("./automatic-evidence");
  const resume = {
    documentType: "resume" as const,
    subject: "applicant" as const,
    fields: [],
    uncertainFields: [],
    truncated: false,
  };
  const supported = [
    {
      key: "education_institution" as const,
      value: "Synthetic University",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
    {
      key: "employer" as const,
      value: "Synthetic Employer",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
  ];
  assert.deepEqual(matchingRequirements(resume, supported), [
    "education",
    "employment_support",
    "gs_support",
  ]);
  assert.deepEqual(
    matchingRequirements({ ...resume, subject: "other_or_unclear" }, supported),
    []
  );
  assert.deepEqual(
    matchingRequirements(
      resume,
      supported.map((f) => ({ ...f, suggestionStatus: "checking" as const }))
    ),
    []
  );
});
test("identity and CoE comparisons require the matching exact authorized document", () => {
  const coeFields = [
    {
      key: "coe_provider" as const,
      value: "Synthetic University",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
    {
      key: "coe_course" as const,
      value: "Master of Computing",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
    {
      key: "course_start" as const,
      value: "2027-03-01",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
    {
      key: "course_end" as const,
      value: "2028-03-01",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
  ];
  const details = {
    provider: "Synthetic University",
    course: "Master of Computing",
    courseStart: "2027-03-01",
    courseEnd: "2028-03-01",
  };
  const coe = [
    { ...evidence[0], category: "study", requirementIds: ["course"] },
  ];
  const matched = run({ details, evidence: coe, documentFields: coeFields });
  assert.equal(
    matched.positiveChecks.filter(
      (p) => p.requirementId === "course" && p.kind === "consistent_field"
    ).length,
    4
  );
  assert.ok(!matched.findings.some((f) => f.id === "document_course"));
  const revoked = run({
    details,
    evidence: [{ ...coe[0], authorization: "unavailable" }],
    documentFields: coeFields,
  });
  assert.ok(!revoked.positiveChecks.some((p) => p.requirementId === "course"));
  const passportFields = [
    {
      key: "passport_number" as const,
      value: "SYN123",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
    {
      key: "passport_expiry" as const,
      value: "2030-01-01",
      document,
      corrected: false,
      suggestionStatus: "supported" as const,
    },
  ];
  const passport = run({
    details: {
      passportNumber: "SYN123",
      passportExpiry: "2030-01-01",
      passportCountry: "Synthetic",
    },
    evidence: [
      { ...evidence[0], category: "identity", requirementIds: ["identity"] },
    ],
    documentFields: passportFields,
  });
  assert.equal(
    passport.positiveChecks.filter(
      (p) => p.requirementId === "identity" && p.kind === "consistent_field"
    ).length,
    2
  );
  assert.ok(!passport.positiveChecks.some((p) => p.requirementId === "family"));
});

import { student500PreparationDetailsSchema } from "./preparation-details";
test("conditional materials distinguish declarations, applicable evidence and unavailable checks", () => {
  const empty = run({ evidence: [], documentFields: [] });
  const row = (c: typeof empty, id: string) =>
    c.requirements.find((r) => r.id === id)!;
  assert.ok(row(empty, "exceptions").question);
  assert.ok(!empty.findings.some((f) => f.id === "document_exceptions"));
  const adult = run({
    context: {
      ...base.context,
      dependants: "none",
      applicantAgeBand: "adult",
      historyDeclaration: "declared_none",
    },
    details: { employmentStatus: "no_work" },
  });
  for (const id of ["exceptions", "family", "minors", "employment_support"])
    assert.equal(row(adult, id).applicability, "not_applicable");
  assert.ok(adult.findings.some((f) => f.id === "family_declaration"));
  const family = run({
    context: {
      ...base.context,
      dependants: "one_or_more",
      historyDeclaration: "declared_some",
      applicationPlace: "onshore",
    },
    details: { employmentStatus: "has_work" },
  });
  for (const id of [
    "exceptions",
    "family",
    "current_visa",
    "employment_support",
  ])
    assert.equal(row(family, id).applicability, "applicable");
  assert.match(row(family, "current_visa").guidance, /grant notice/);
  assert.match(row(family, "education").guidance, /transcript/);
  for (const [authorization, expected] of [
    ["unavailable", "unavailable"],
    ["available:ready:no-ai-grant", "no_ai"],
    ["available:ready:grant", "provided"],
  ]) {
    const c = run({ evidence: [{ ...evidence[0], authorization }] });
    assert.equal(row(c, "test").evidenceState, expected);
  }
});
test("saved Chinese notes resolve only relevant GS gates, and optional gaps stay optional", () => {
  const details = student500PreparationDetailsSchema.parse({
    background: "我现在住在杭州，刚毕业",
    educationHistory: "计算机学士",
    employmentStatus: "no_work",
    provider: "Example University",
    course: "Master of IT",
    studyObjective: "我希望通过该校的软件工程项目学习澳洲的开发实践",
    gsUnderstanding: "两年课程包括项目设计与实习",
    gsBenefits: "掌握分布式系统设计能力",
    gsFuture: "回杭州从事后端开发",
    gsFutureUse: "work",
    gsOtherStatus: "none",
    previousStudentVisa: "no",
    gsNotesConfirmed: "confirmed",
  });
  const context = { ...base.context, applicationPlace: "offshore" as const };
  const check = (patch: Partial<typeof details>) =>
    run({ context, details: { ...details, ...patch } }).gsReadiness;
  assert.equal(run({ details: {} }).gsReadiness.ready, false);
  assert.equal(
    run({ details }).gsReadiness.questions[4].applicability,
    "unknown"
  );
  assert.ok(check({}).ready);
  assert.equal(
    check({
      gsFuture: "我昨天吃了一个苹果，今天早上喝了牛奶。",
      gsFutureUse: undefined,
    }).ready,
    false
  );
  assert.ok(check({}).questions[0].optional.length);
  for (const gsFuture of ["", "TBD", "待定", details.gsBenefits])
    assert.equal(check({ gsFuture }).ready, false);
  assert.equal(check({ previousStudentVisa: "yes" }).ready, false);
  assert.equal(check({ gsOther: "有研究成果需补充" }).ready, false);
  assert.equal(check({ employmentHistory: "软件工程师" }).ready, false);
  assert.equal(check({ gsNotesConfirmed: undefined }).ready, false);
  assert.ok(
    check({
      previousStudentVisa: "yes",
      gsVisaExplanation: "上次在澳洲学习软件设计，现在准备进一步深造",
    }).ready
  );
  assert.equal(check({ employmentStatus: "has_work" }).ready, false);
  assert.equal(
    check({ courseStart: "2027-03-01", courseEnd: "2026-04-01" }).ready,
    false
  );
});

import { selectedTaskSummary } from "@/lib/projects/student500-task-summary";
import { evidenceRefreshKey, shouldRefreshEvidence } from "./navigation-status";
test("local summary keeps confirmed fields and separates unrelated gaps", () => {
  const context = {
    ...base.context,
    applicationPlace: "offshore",
    applicantAgeBand: "adult",
    historyDeclaration: "declared_none",
    entryRoute: "no_school_application",
  } as const;
  const details = {
    background: "居住上海",
    studyObjective: "工业检测",
    course: "AI",
    educationHistory: "计算机",
    employmentHistory: "软件开发",
    passportNumber: "SECRET",
  };
  const check = run({ context, details });
  const s = selectedTaskSummary("student500_planning", check, context, details);
  assert.match(s.status, /No specific task gap/);
  assert.doesNotMatch(s.status, /oshc_evidence|health_cover/);
  assert.match(s.facts, /2026-12-01/);
  assert.match(s.facts, /工业检测/);
  const incomplete = { ...context, asOfDate: null };
  assert.match(
    selectedTaskSummary(
      "student500_planning",
      run({ context: incomplete, details }),
      incomplete,
      details
    ).status,
    /as_of_date/
  );
  assert.match(
    selectedTaskSummary("student500_education", check, context, details).facts,
    /软件开发/
  );
  assert.doesNotMatch(
    selectedTaskSummary("student500_identity", check, context, details).facts,
    /SECRET/
  );
});
test("verification completion refreshes matching rail without another save", () => {
  const snapshot = (pending: boolean, score: string, revision = 4) =>
    run({
      detailsRevision: revision,
      details: { ...base.details, englishRoute: "test", englishScore: score },
      documentFields: pending ? [] : fields,
      evidence: [
        {
          ...evidence[0],
          verificationState: pending ? "verification_pending" : "completed",
        },
      ],
      rules: { ...base.rules, topics: {} },
    });
  const before = snapshot(true, "6.0"),
    after = snapshot(false, "6.0"),
    corrected = snapshot(false, "7.0", 5);
  const key = (c: typeof before, scope = "project/app") =>
    evidenceRefreshKey(scope, 3, c.detailsRevision, c)!;
  let rail = navigationCheck(before);
  assert.equal(rail.student500_english.status, "review");
  assert.ok(!shouldRefreshEvidence(key(before), key(before)));
  assert.ok(!shouldRefreshEvidence(key(before), key(after, "project/other")));
  assert.ok(!shouldRefreshEvidence(key(before), key(after, "other/app")));
  assert.equal(evidenceRefreshKey("project/app", 4, 4, after), null);
  assert.ok(!shouldRefreshEvidence(key(corrected), key(before)));
  if (shouldRefreshEvidence(key(before), key(after)))
    rail = navigationCheck(after);
  assert.equal(rail.student500_english.status, "correction");
  assert.equal(navigationCheck(corrected).student500_english.status, "review");
});
