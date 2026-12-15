import { assessGs } from "./preparation/gs-readiness";
import { createHash } from "node:crypto";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import type { Student500Context } from "./contracts";
import type {
  Applicability,
  Finding,
  PreparationCheck,
  PositivePreparationCheck,
  RequirementBundle,
} from "./optimization-contracts";
import { canonicalJson } from "./preparation/contracts";
import { student500PreparationComparison } from "./preparation-comparison";
import type { Student500PreparationDetails } from "./preparation-details";
import {
  materialExamples,
  materialQuestions,
  materials,
} from "./requirement-materials";
import { parseIeltsOverall } from "./workspace-requirements";
import type { RequirementParameters } from "./requirement-parameters";
import baseline from "./requirements-baseline.json";

export const requirementBundle = baseline as RequirementBundle;
export const inputDigest = (value: unknown) =>
  createHash("sha256").update(canonicalJson(value)).digest("hex");
export type PublicRules = {
  version: string;
  state: string;
  wordLimit: number;
  checkedThrough: string;
  parameters: RequirementParameters;
  topics: Record<string, string>;
};
type Inputs = {
  applicationRevision: number;
  detailsRevision: number;
  context: Student500Context;
  details: Student500PreparationDetails;
  documentCatalogAvailable?: boolean;
  documentFields?: ReviewedDocumentField[];
  evidence: PreparationCheck["evidence"];
  rules: PublicRules;
  gsVersion: string | null;
  gsReviewed: boolean;
  gsWords?: number[] | null;
};

function applicability(
  condition: string,
  { context: c, details: d, evidence }: Inputs
): Applicability {
  const yes = (value: boolean) => (value ? "applicable" : "not_applicable");
  const exemption =
    d.englishRoute === "official_exemption" &&
    !!d.englishExemption?.trim() &&
    !!d.exemptionVersion &&
    evidence.some(
      (e) =>
        e.category === "english" &&
        e.versionId === d.exemptionVersion &&
        e.authorization.startsWith("available")
    );
  switch (condition) {
    case "always":
      return "applicable";
    case "exceptions":
      return c.historyDeclaration === "not_declared"
        ? "unknown"
        : yes(c.historyDeclaration === "declared_some");
    case "onshore":
      return c.applicationPlace === "unknown"
        ? "unknown"
        : yes(c.applicationPlace === "onshore");
    case "family":
      return c.dependants === "unknown"
        ? "unknown"
        : yes(c.dependants === "one_or_more");
    case "minor":
      return c.applicantAgeBand === "unknown"
        ? "unknown"
        : yes(c.applicantAgeBand === "under_18");
    case "employment":
      return d.employmentStatus
        ? yes(d.employmentStatus === "has_work")
        : "unknown";
    case "funds":
    case "income":
      return !d.fundingPath || d.fundingPath === "unsure"
        ? "unknown"
        : yes(
            d.fundingPath ===
              (condition === "funds" ? "funds" : "annual_income")
          );
    case "exemption":
      return exemption
        ? "applicable"
        : d.englishRoute === "test"
          ? "not_applicable"
          : "unknown";
    case "test":
      return exemption
        ? "not_applicable"
        : d.englishRoute === "test"
          ? "applicable"
          : "unknown";
    case "prior_visa":
      return d.previousStudentVisa === "yes" ||
        (c.applicationPlace === "onshore" &&
          !!c.currentVisaSubclass &&
          c.currentVisaSubclass !== "500")
        ? "applicable"
        : d.previousStudentVisa === "no" &&
            (c.applicationPlace === "offshore" ||
              (c.applicationPlace === "onshore" &&
                c.currentVisaSubclass === "500"))
          ? "not_applicable"
          : "unknown";
    default:
      return "unknown";
  }
}
const gaps: Record<string, [Student500WorkspaceStep, string]> = {
  identity_details: ["student500_identity", "Record the passport details."],
  education_history: [
    "student500_education",
    "Record qualifications and study dates.",
  ],
  employment_history: [
    "student500_education",
    "Record work history or confirm no employment history.",
  ],
  applicant_background: [
    "student500_planning",
    "Describe the applicant’s circumstances.",
  ],
  study_objective: ["student500_planning", "Record the study objective."],
  study_details: ["student500_study", "Record the provider, course and dates."],
  english_details: [
    "student500_english",
    "Record the applicable English evidence.",
  ],
  finance_details: [
    "student500_finance",
    "Record the budget, funds and currency.",
  ],
  finance_income_evidence: [
    "student500_finance",
    "Record the income route and qualifying contributor.",
  ],
  funding_clarification: [
    "student500_finance",
    "Clarify the funding sources and access.",
  ],
  health_cover: [
    "student500_other",
    "Record the OSHC arrangement or exception.",
  ],
};
export const stepFields: Partial<Record<Student500WorkspaceStep, string[]>> = {
  student500_planning: [
    "background",
    "studyObjective",
    "visaHistory",
    "travelHistory",
  ],
  student500_identity: [
    "currentName",
    "previousNames",
    "passportCountry",
    "passportNumber",
    "passportExpiry",
    "citizenships",
    "contactEmail",
    "contactPhone",
    "contactAddress",
    "representative",
    "dependants",
    "accompanyingPartners",
    "accompanyingChildren",
  ],
  student500_study: [
    "provider",
    "course",
    "courseCricos",
    "courseStart",
    "courseEnd",
    "studyEvidenceNotes",
  ],
  student500_education: [
    "background",
    "educationHistory",
    "employmentHistory",
    "employmentStatus",
  ],
  student500_english: [
    "englishRoute",
    "englishTest",
    "englishScore",
    "englishDate",
    "englishExemption",
    "exemptionVersion",
    "englishReportedProficiency",
    "englishPlannedExam",
  ],
  student500_finance: [
    "fundingPath",
    "availableFunds",
    "fundsCurrency",
    "tuitionDueAud",
    "travelAud",
    "stayDays",
    "fundingContributions",
    "fundingSource",
    "fundingIntentions",
    "fundingAnnualIncomeAud",
    "schoolCostsAud",
    "sponsor",
    "financeExplanation",
    "useStandardFundsBasis",
    "standardFamilySharesStay",
  ],
  student500_other: [
    "healthCover",
    "healthCoverStart",
    "healthCoverEnd",
    "health",
    "character",
  ],
  student500_gs: [
    "previousStudentVisa",
    "gsOtherStatus",
    "gsUnderstanding",
    "gsBenefits",
    "gsFuture",
    "gsOther",
    "gsVisaExplanation",
  ],
  student500_review: ["personalChecklistReference", "officialRequestReference"],
};

export function buildPreparationCheck(
  input: Inputs,
  checkedAt: string
): PreparationCheck {
  const { details: d, context, rules } = input;
  const findings: Finding[] = [];
  const positiveChecks: PositivePreparationCheck[] = [];
  const add = (
    id: string,
    step: Student500WorkspaceStep,
    classification: Finding["classification"],
    basis: string,
    action: string,
    fields: string[] = [],
    values: unknown = null
  ) => {
    findings.push({
      id,
      step,
      classification,
      basis,
      action,
      fields,
      fingerprint: inputDigest([id, step, basis, values]),
    });
  };
  const comparison = student500PreparationComparison(
    d,
    context,
    rules.parameters
  );
  const requirements: PreparationCheck["requirements"] =
    requirementBundle.requirements.map((r) => {
      const applies = applicability(
        r.id === "exceptions" ? "exceptions" : r.condition,
        input
      );
      const [title, instructions, kind, category] = materials[r.id];
      const example = materialExamples[r.id];
      const question =
        applies === "unknown" ? materialQuestions[r.id] : undefined;
      const candidates = input.evidence.filter(
        (e) =>
          e.requirementIds?.includes(r.id) ||
          (!e.requirementIds?.length && e.category === category)
      );
      const evidenceState =
        applies === "not_applicable"
          ? "not_applicable"
          : candidates.some(
                (e) =>
                  e.requirementIds?.includes(r.id) &&
                  e.authorization.startsWith("available:") &&
                  !e.authorization.endsWith(":no-ai-grant")
              )
            ? "provided"
            : candidates.some(
                  (e) =>
                    e.uploadState === "scanning" ||
                    ["queued", "processing", "pending"].includes(
                      e.verificationState ?? ""
                    )
                )
              ? "processing"
              : candidates.some((e) => e.authorization.endsWith(":no-ai-grant"))
                ? "no_ai"
                : candidates.some(
                      (e) =>
                        e.authorization.startsWith("available:") &&
                        !["unavailable", "failed"].includes(
                          e.verificationState ?? ""
                        )
                    )
                  ? "linked"
                  : candidates.length ||
                      (category && input.documentCatalogAvailable === false)
                    ? "unavailable"
                    : "none";
      const guidance = [
        title,
        kind,
        applies,
        question?.[0] ??
          (applies === "applicable" ? (example?.[0] ?? instructions) : ""),
        category || candidates.length ? "Evidence: " + evidenceState : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: r.id,
        step: r.step,
        applicability: applies,
        example,
        question,
        evidenceState,
        guidance,
      };
    });
  if (context.dependants === "none" && !d.dependants?.trim())
    add(
      "family_declaration",
      "student500_identity",
      "missing",
      "Family declaration",
      "Record non-accompanying family or confirm none.",
      ["dependants"]
    );
  for (const code of comparison.detailGaps) {
    const gap = gaps[code];
    if (
      !gap ||
      (code === "employment_history" && d.employmentStatus === "no_work") ||
      (code === "english_details" &&
        applicability("test", input) !== "applicable")
    ) {
      continue;
    }
    const missingFields =
      code === "finance_details"
        ? [
            ["tuitionDueAud", !d.tuitionDueAud],
            ["availableFunds", !d.availableFunds],
            ["fundsCurrency", !d.fundsCurrency],
            [
              "fundingSource",
              !d.fundingSource && !d.fundingContributions?.length,
            ],
          ]
            .filter(([, missing]) => missing)
            .map(([field]) => String(field))
        : code === "english_details"
          ? [
              ["englishTest", !d.englishTest],
              ["englishScore", !d.englishScore],
              ["englishDate", !d.englishDate],
            ]
              .filter(([, missing]) => missing)
              .map(([field]) => String(field))
          : [];
    const labels: Record<string, string> = {
      tuitionDueAud: "outstanding tuition",
      availableFunds: "reported funds",
      fundsCurrency: "currency",
      fundingSource: "funding source",
      englishTest: "test type",
      englishScore: "overall score",
      englishDate: "test date",
    };
    add(
      code,
      gap[0],
      code === "funding_clarification" ? "review" : "missing",
      "Saved preparation information",
      missingFields.length
        ? `Enter ${missingFields.map((f) => labels[f]).join(", ")}.`
        : gap[1],
      missingFields
    );
  }
  if (
    d.englishRoute === "official_exemption" &&
    applicability("exemption", input) !== "applicable"
  ) {
    add(
      "exemption_basis",
      "student500_english",
      "review",
      "Exemption basis or authorized supporting version needs review.",
      "Check the official decision and exact linked version."
    );
  }
  const comparisons = [
    ["coe_provider", "provider", "student500_study"],
    ["coe_course", "course", "student500_study"],
    ["course_cricos", "courseCricos", "student500_study"],
    ["course_start", "courseStart", "student500_study"],
    ["course_end", "courseEnd", "student500_study"],
    ["passport_name", "currentName", "student500_identity"],
    ["passport_number", "passportNumber", "student500_identity"],
    ["passport_expiry", "passportExpiry", "student500_identity"],
    ["english_test", "englishTest", "student500_english"],
    ["english_date", "englishDate", "student500_english"],
    ["english_overall", "englishScore", "student500_english"],
    ["tuition_outstanding_aud", "tuitionDueAud", "student500_finance"],
    ["available_funds", "availableFunds", "student500_finance"],
  ] as const;
  for (const [sourceKey, savedKey, step] of comparisons) {
    const savedValue = d[savedKey];
    if (!savedValue) continue;
    for (const field of input.documentFields ?? []) {
      if (field.key !== sourceKey || field.suggestionStatus !== "supported")
        continue;
      const authorized = input.evidence.some(
        (e) =>
          e.assetId === field.document.assetId &&
          e.versionId === field.document.versionId &&
          e.authorization.startsWith("available:") &&
          !e.authorization.endsWith(":no-ai-grant")
      );
      const normalize = (value: string) =>
        value
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[,$\s]/g, "");
      // Dates require an unambiguous ISO representation on both sides.
      const dateField =
        sourceKey.endsWith("_date") ||
        sourceKey.endsWith("_start") ||
        sourceKey.endsWith("_end") ||
        sourceKey.endsWith("_expiry");
      if (
        !authorized ||
        (dateField &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(field.value) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(savedValue)))
      )
        continue;
      const numberField =
        sourceKey === "english_overall" ||
        sourceKey === "tuition_outstanding_aud" ||
        sourceKey === "available_funds";
      // A bare amount does not establish its currency. Compare source funds
      // only when the exact supported value explicitly states AUD.
      if (
        sourceKey === "available_funds" &&
        (d.fundsCurrency !== "AUD" ||
          !/(?:^AUD\b|\bAUD$)/i.test(field.value.trim()))
      )
        continue;
      let different: boolean;
      if (numberField) {
        const numeric = (value: string) => {
          const match = value
            .trim()
            .match(/^(?:AUD\s*\$?\s*)?(\d[\d,]*(?:\.\d+)?)(?:\s*AUD)?$/i);
          return match ? Number(match[1].replaceAll(",", "")) : null;
        };
        const fromDocument = numeric(field.value);
        const fromSaved =
          sourceKey === "english_overall"
            ? parseIeltsOverall(savedValue)
            : numeric(savedValue);
        if (fromDocument === null || fromSaved === null) continue;
        different = fromDocument !== fromSaved;
      } else {
        different = normalize(field.value) !== normalize(savedValue);
      }
      if (!different) {
        const requirementId =
          step === "student500_study"
            ? "course"
            : step === "student500_identity"
              ? "identity"
              : step === "student500_english"
                ? "test"
                : "funds";
        if (
          input.evidence.some(
            (e) =>
              e.versionId === field.document.versionId &&
              e.requirementIds?.includes(requirementId)
          )
        ) {
          positiveChecks.push({
            id: `match_${savedKey}_${field.document.versionId}`,
            step,
            requirementId,
            kind: "consistent_field",
            field: savedKey,
            value: field.value,
            versionId: field.document.versionId,
            documentName: field.document.displayName,
          });
        }
      }
      if (different) {
        add(
          `document_conflict_${savedKey}_${field.document.versionId}`,
          step,
          "issue",
          `Saved ${savedKey} (${savedValue}) differs from the supported document value (${field.value}) in ${field.document.displayName ?? "the linked original"} (version ${field.document.versionId}).`,
          "Compare the saved value with the original document and correct or confirm it.",
          [savedKey],
          [savedValue, field.value, field.document.versionId]
        );
      }
    }
  }
  // A supported exact-version association is evidence provided, not legal sufficiency.
  // Only report a successful comparison when the corresponding comparison ran above.
  for (const requirement of requirements) {
    const [title, , kind, category] = materials[requirement.id];
    const rule = requirementBundle.requirements.find(
      (r) => r.id === requirement.id
    )!;
    const linked = input.evidence.filter(
      (e) =>
        e.requirementIds?.includes(requirement.id) &&
        e.authorization.startsWith("available:") &&
        !e.authorization.endsWith(":no-ai-grant")
    );
    for (const e of linked) {
      positiveChecks.push({
        id: `provided_${requirement.id}_${e.versionId}`,
        step: rule.step,
        requirementId: requirement.id,
        kind: "evidence_provided",
        versionId: e.versionId,
        documentName: e.displayName,
      });
      for (const field of input.documentFields ?? []) {
        if (
          field.document.assetId !== e.assetId ||
          field.document.versionId !== e.versionId ||
          field.suggestionStatus !== "supported"
        )
          continue;
        const allowed =
          requirement.id === "test"
            ? [
                "english_test",
                "english_overall",
                "english_date",
                "english_listening",
                "english_reading",
                "english_writing",
                "english_speaking",
              ]
            : requirement.id === "education"
              ? [
                  "education_record",
                  "education_institution",
                  "qualification",
                  "education_period",
                  "major",
                ]
              : ["employment_support", "gs_support"].includes(requirement.id)
                ? [
                    "education_record",
                    "education_institution",
                    "qualification",
                    "employment_record",
                    "employer",
                    "employment_role",
                    "employment_period",
                  ]
                : requirement.id === "course"
                  ? [
                      "coe_reference",
                      "coe_provider",
                      "coe_course",
                      "course_cricos",
                      "course_start",
                      "course_end",
                    ]
                  : requirement.id === "identity"
                    ? ["passport_name", "passport_number", "passport_expiry"]
                    : requirement.id === "funds"
                      ? ["available_funds"]
                      : requirement.id === "family"
                        ? ["family_relationship", "sponsor_relationship"]
                        : requirement.id === "cover"
                          ? ["oshc_policy", "oshc_provider"]
                          : [];
        if (allowed.includes(field.key))
          positiveChecks.push({
            id: `source_${requirement.id}_${field.key}_${e.versionId}`,
            step: rule.step,
            requirementId: requirement.id,
            kind: "supported_field",
            field: field.key,
            value: field.value,
            versionId: e.versionId,
            documentName: e.displayName,
          });
      }
    }
    if (
      requirement.applicability !== "applicable" ||
      !category ||
      kind === "support"
    )
      continue;
    if (!linked.length) {
      if (requirement.evidenceState !== "none") {
        const action = {
          unavailable: "Check file access or verification availability.",
          processing: "Wait for processing.",
          no_ai: "Review manually or authorize AI checking.",
          linked: "Confirm the linked file is relevant.",
          provided: "Review the original.",
          not_applicable: "",
        }[requirement.evidenceState];
        add("document_" + requirement.id, rule.step, "review", title, action);
        continue;
      }
      add(
        "document_" + requirement.id,
        rule.step,
        kind === "ordinary" && input.documentCatalogAvailable !== false
          ? "missing"
          : "review",
        title,
        input.documentCatalogAvailable === false
          ? "Originals are unavailable for verification. Review document access."
          : (requirement.example?.[0] ??
              (kind === "ordinary"
                ? "Link an available original or record the applicable alternative."
                : "Check the individual evidence requirement and exact supporting version."))
      );
      continue;
    }
    const requiredComparisons: Record<string, string[]> = {
      identity: ["passportNumber", "passportExpiry"],
      course: ["provider", "course", "courseStart", "courseEnd"],
      test: ["englishTest", "englishScore", "englishDate"],
    };
    const fields = requiredComparisons[requirement.id];
    const consistent =
      fields &&
      linked.some((document) =>
        fields.every((field) =>
          positiveChecks.some(
            (p) =>
              p.kind === "consistent_field" &&
              p.requirementId === requirement.id &&
              p.versionId === document.versionId &&
              p.field === field
          )
        )
      );
    const hasConflict = findings.some(
      (f) => f.classification === "issue" && f.step === rule.step
    );
    if (fields && !consistent && !hasConflict)
      add(
        "document_" + requirement.id,
        rule.step,
        "review",
        title,
        "Compare the saved details with the supported document information."
      );
    if (requirement.id === "funds")
      add(
        "document_funds_access",
        rule.step,
        "review",
        title,
        "Confirm the contributor's access to the reported funds and supporting evidence."
      );
    if (requirement.id === "cover")
      add(
        "document_cover_stay",
        rule.step,
        "review",
        title,
        "Confirm cover for the entire intended stay and everyone included."
      );
    if (!fields && !["funds", "cover"].includes(requirement.id))
      add(
        "document_" + requirement.id,
        rule.step,
        "review",
        title,
        "Confirm this evidence applies to the recorded circumstances."
      );
  }
  if (
    (!d.englishRoute || d.englishRoute === "unknown") &&
    positiveChecks.some(
      (p) => p.requirementId === "test" && p.kind === "evidence_provided"
    )
  ) {
    add(
      "english_pathway",
      "student500_english",
      "review",
      "A test report is available but the English pathway is not confirmed.",
      "Confirm whether you are using a test result or an exemption.",
      ["englishRoute"]
    );
  }
  if (d.englishRoute === "test")
    positiveChecks.push({
      id: "english_pathway_recorded",
      step: "student500_english",
      requirementId: "english_route",
      kind: "confirmed_information",
      field: "englishRoute",
      value: "test",
    });
  // These report only customer-saved information, not legal eligibility.
  const recorded: [boolean, Student500WorkspaceStep, string, string][] = [
    [
      context.applicationPlace !== "unknown" &&
        !!context.asOfDate &&
        !!d.studyObjective,
      "student500_planning",
      "route",
      "applicationCircumstances",
    ],
    [
      !!d.educationHistory,
      "student500_education",
      "education",
      "educationHistory",
    ],
    [
      !!d.employmentHistory || d.employmentStatus === "no_work",
      "student500_education",
      "employment",
      "employmentHistory",
    ],
    [
      !!d.fundingPath &&
        d.fundingPath !== "unsure" &&
        !!d.availableFunds &&
        !!d.fundsCurrency,
      "student500_finance",
      "budget",
      "fundingPath",
    ],
    [!!d.health, "student500_other", "health", "health"],
    [!!d.character, "student500_other", "character", "character"],
    [
      !!d.personalChecklistReference,
      "student500_review",
      "personal_list",
      "personalChecklistReference",
    ],
  ];
  for (const [present, step, requirementId, field] of recorded) {
    if (present)
      positiveChecks.push({
        id: `recorded_${requirementId}`,
        step,
        requirementId,
        field,
        kind: "confirmed_information",
      });
  }
  if (comparison.coverSpansCourse === true)
    positiveChecks.push({
      id: "cover_course_dates",
      step: "student500_other",
      requirementId: "cover",
      kind: "rule_comparison",
      field: "coverCourseDates",
    });
  if (
    input.gsReviewed &&
    input.gsWords &&
    input.gsWords.length >= 4 &&
    input.gsWords.slice(0, 4).every((n) => n > 0 && n <= rules.wordLimit)
  )
    positiveChecks.push({
      id: "gs_main_words",
      step: "student500_gs",
      requirementId: "gs_core",
      kind: "rule_comparison",
      field: "gsWords",
      value: String(rules.wordLimit),
    });
  if (
    input.gsReviewed &&
    input.gsWords &&
    applicability("prior_visa", input) === "applicable" &&
    input.gsWords[4] > 0 &&
    input.gsWords[4] <= rules.wordLimit
  )
    positiveChecks.push({
      id: "gs_additional_words",
      step: "student500_gs",
      requirementId: "gs_extra",
      kind: "rule_comparison",
      field: "gsExtraWords",
      value: String(rules.wordLimit),
    });
  if (d.englishRoute === "test" && rules.topics.S11 !== "checked") {
    add(
      "english_rule_pending",
      "student500_english",
      "review",
      "The applicable English rule has not been verified as current.",
      "Wait for the official-source check or review the applicable official rule.",
      ["englishRoute"]
    );
  } else if (d.englishRoute === "test" && !comparison.english) {
    add(
      "english_comparison_unavailable",
      "student500_english",
      "review",
      !context.asOfDate
        ? "The planned application date is missing."
        : "The recorded test, score or date cannot be compared with the supported standard reference.",
      !context.asOfDate
        ? "Enter the planned application date."
        : "Confirm the test type, overall score, test date and applicable pathway.",
      [!context.asOfDate ? "applicationDate" : "englishScore"]
    );
  }
  if (
    d.englishRoute === "test" &&
    comparison.english &&
    rules.topics.S11 === "checked"
  ) {
    if (
      comparison.english.withinTwoYears &&
      comparison.english.score >= comparison.standardIelts
    )
      positiveChecks.push({
        id: "ielts_standard_reference",
        step: "student500_english",
        requirementId: "test",
        kind: "rule_comparison",
        field: "englishScore",
        value: String(comparison.english.score),
      });
    else
      add(
        "english_standard_reference",
        "student500_english",
        "review",
        "The saved test result or date does not meet the selected standard-route reference.",
        "Check the test date, result and applicable pathway.",
        ["englishScore", "englishDate"]
      );
  }
  if (
    d.fundingPath === "funds" &&
    comparison.comparison &&
    rules.topics.S12 === "checked" &&
    comparison.comparison.difference >= 0
  )
    positiveChecks.push({
      id: "funds_arithmetic",
      step: "student500_finance",
      requirementId: "funds",
      kind: "rule_comparison",
      field: "availableFunds",
      value: String(comparison.comparison.difference),
    });
  if (!d.fundingPath || d.fundingPath === "unsure") {
    add(
      "funding_pathway",
      "student500_finance",
      "review",
      "The funding pathway is not confirmed.",
      "Select the relevant funds or annual-income pathway.",
      ["fundingPath"]
    );
  } else if (d.fundingPath === "funds" && !comparison.comparison) {
    const needed = [
      ["applicationDate", !context.asOfDate],
      ["tuitionDueAud", !d.tuitionDueAud],
      ["travelAud", !d.travelAud],
      ["stayDays", !d.stayDays],
      ["availableFunds", !d.availableFunds],
      ["fundsCurrency", d.fundsCurrency !== "AUD"],
      ["dependants", context.dependants === "unknown"],
      ["useStandardFundsBasis", !d.useStandardFundsBasis],
    ]
      .filter(([, missing]) => missing)
      .map(([field]) => String(field));
    if (needed.length)
      add(
        "funds_comparison_inputs",
        "student500_finance",
        "review",
        "A standard funds calculation needs additional confirmed inputs.",
        `Confirm or enter: ${needed.map((field) => (({ applicationDate: "planned application date", tuitionDueAud: "outstanding tuition", travelAud: "travel expenses", stayDays: "stay duration", availableFunds: "reported funds", fundsCurrency: "AUD currency for this comparison", dependants: "accompanying family", useStandardFundsBasis: "standard funds basis" }) as Record<string, string>)[field] ?? "the relevant information").join(", ")}.`,
        needed
      );
    else if (rules.topics.S12 !== "checked")
      add(
        "funds_rule_pending",
        "student500_finance",
        "review",
        "The relevant financial reference has not been verified as current.",
        "Wait for the official-source check or review the applicable official rule."
      );
    else
      add(
        "funds_comparison_inputs",
        "student500_finance",
        "review",
        "The saved family or date details do not support the standard calculation.",
        "Confirm the family numbers, school costs, stay dates and applicable reference.",
        ["dependants"]
      );
  }
  if (
    d.fundingPath === "funds" &&
    rules.topics.S12 === "checked" &&
    comparison.comparison &&
    comparison.comparison.difference < 0
  ) {
    add(
      "funds_reference",
      "student500_finance",
      "review",
      "The reported AUD funds fall below the selected standard-route preparation reference.",
      "Check the inputs, evidence and applicable route.",
      ["availableFunds", "tuitionDueAud", "travelAud"],
      comparison.comparison
    );
  }
  if (d.courseStart && d.courseEnd && d.courseEnd < d.courseStart) {
    add(
      "course_dates",
      "student500_study",
      "issue",
      "The saved end date precedes the start date.",
      "Check both dates against the CoE.",
      ["courseStart", "courseEnd"],
      [d.courseStart, d.courseEnd]
    );
  }
  if (comparison.coverSpansCourse === false) {
    add(
      "cover_dates",
      "student500_other",
      "issue",
      "The saved OSHC period does not cover the recorded course period.",
      "Review the policy and planned stay.",
      ["healthCoverStart", "healthCoverEnd", "courseStart", "courseEnd"],
      [d.healthCoverStart, d.healthCoverEnd, d.courseStart, d.courseEnd]
    );
  }
  if (comparison.itemizedDifference) {
    add(
      "funding_rows",
      "student500_finance",
      "review",
      "The reported aggregate differs from the itemized amounts.",
      "Reconcile the amounts and their evidence.",
      ["availableFunds", "fundingContributions"],
      comparison.itemizedDifference
    );
  }
  input.gsWords?.forEach((count, i) => {
    if (
      i === 4 &&
      applicability("prior_visa", input) !== "applicable" &&
      count === 0
    ) {
      return;
    }
    if (count === 0) {
      add(
        "gs_answer_" + i,
        "student500_gs",
        "missing",
        "GS question " + (i + 1),
        "Add a response or state that no additional information applies."
      );
    }
    if (count > rules.wordLimit) {
      add(
        "gs_limit_" + i,
        "student500_gs",
        rules.topics.S13 === "checked" ? "issue" : "review",
        `GS question ${i + 1} contains ${count} words. The reviewed limit is ${rules.wordLimit}.`,
        "Edit and save this question.",
        ["question_" + (i + 1)],
        [count, rules.wordLimit]
      );
    }
  });
  if (!input.gsReviewed) {
    add(
      "gs_review",
      "student500_gs",
      "review",
      "Saved GS version and currently readable sources",
      "Review the current answers and outstanding questions."
    );
  }
  if (!d.personalChecklistReference) {
    add(
      "personal_checklist",
      "student500_review",
      "review",
      "The individual official checklist has not been confirmed.",
      "Compare the current ImmiAccount checklist and record its reference."
    );
  }
  if (rules.state !== "checked") {
    add(
      "public_sources",
      "student500_review",
      "review",
      "Public requirements: " + rules.state,
      "Review the applicable official sources before lodgement."
    );
  }
  const evidenceCategoriesByStep: Partial<
    Record<Student500WorkspaceStep, string[]>
  > = {
    student500_identity: ["identity"],
    student500_study: ["study"],
    student500_education: ["background"],
    student500_english: ["english"],
    student500_finance: ["finance"],
    student500_other: ["other"],
  };
  const startedSteps = Object.entries(stepFields).flatMap(([step, keys]) => {
    const hasValue = keys.some((key) => {
      const value = (d as Record<string, unknown>)[key];
      return Array.isArray(value)
        ? value.length > 0
        : value !== undefined &&
            value !== null &&
            value !== "" &&
            value !== "unknown" &&
            value !== "unsure";
    });
    const hasEvidence = input.evidence.some(
      (e) =>
        e.authorization.startsWith("available") &&
        evidenceCategoriesByStep[step as Student500WorkspaceStep]?.includes(
          e.category
        )
    );
    const hasContext =
      (step === "student500_planning" &&
        (context.applicationPlace !== "unknown" ||
          !!context.asOfDate ||
          !!context.currentVisaSubclass ||
          context.historyDeclaration !== "not_declared")) ||
      (step === "student500_identity" &&
        (context.applicantAgeBand !== "unknown" ||
          context.dependants !== "unknown")) ||
      (step === "student500_study" && context.coeStatus !== "unknown") ||
      (step === "student500_english" &&
        context.englishEvidence !== "unknown") ||
      (step === "student500_finance" &&
        context.financialEvidence !== "unknown") ||
      (step === "student500_other" && context.oshcEvidence !== "unknown");
    return hasValue ||
      hasEvidence ||
      hasContext ||
      (step === "student500_gs" && !!input.gsVersion)
      ? [step as Student500WorkspaceStep]
      : [];
  });
  const evidence = [...input.evidence].sort((a, b) =>
    canonicalJson(a).localeCompare(canonicalJson(b))
  );
  return {
    gsReadiness: assessGs(
      d,
      applicability("prior_visa", input),
      findings,
      positiveChecks
    ),
    parameters: rules.parameters,
    comparison,
    identity: inputDigest({ ...input, evidence }),
    checkedAt,
    applicationRevision: input.applicationRevision,
    detailsRevision: input.detailsRevision,
    ruleVersion: rules.version,
    refreshState: rules.state,
    topicStates: rules.topics,
    evidence,
    requirements,
    positiveChecks,
    startedSteps,
    findings,
  };
}
