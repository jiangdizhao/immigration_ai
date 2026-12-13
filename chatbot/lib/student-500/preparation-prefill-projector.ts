import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import type { projectFactServices } from "@/lib/project-facts/runtime";
import {
  type Student500PreparationDetails,
  student500PreparationDetailsSchema,
} from "./preparation-details";

type TextField = Exclude<
  keyof Student500PreparationDetails,
  "evidence" | "evidenceExclusions" | "useStandardFundsBasis"
>;
type Candidate = {
  value: string;
  source: string;
  status:
    | "extracted"
    | "customer_reviewed"
    | "confirmed_fact"
    | "checking"
    | "unavailable"
    | "supported"
    | "clarification";
};

export type PreparationPrefill = Partial<
  Record<
    TextField,
    {
      value?: string;
      candidates: Candidate[];
    }
  >
>;

const documentFields = {
  education_institution: "background",
  qualification: "background",
  major: "background",
  education_period: "background",
  employer: "background",
  employment_role: "background",
  employment_period: "background",
  education_record: "educationHistory",
  employment_record: "employmentHistory",
  intended_school: "provider",
  coe_provider: "provider",
  coe_course: "course",
  course_start: "courseStart",
  course_end: "courseEnd",
  course_cricos: "courseCricos",
  coe_reference: "studyEvidenceNotes",
  tuition_outstanding_aud: "tuitionDueAud",
  passport_name: "currentName",
  passport_country: "passportCountry",
  passport_number: "passportNumber",
  passport_expiry: "passportExpiry",
  oshc_start: "healthCoverStart",
  oshc_end: "healthCoverEnd",
  english_test: "englishTest",
  english_date: "englishDate",
  intended_course: "course",
  study_reason: "studyObjective",
  english_reported_proficiency: "englishReportedProficiency",
  english_planned_exam: "englishPlannedExam",
  funding_intentions: "fundingIntentions",
} as const satisfies Record<string, TextField>;

const scoreParts = {
  english_overall: "Overall",
  english_listening: "Listening",
  english_reading: "Reading",
  english_writing: "Writing",
  english_speaking: "Speaking",
} as const;
const coverParts = { oshc_provider: "Insurer", oshc_policy: "Policy" } as const;
const educationKeys = new Set([
  "education_institution",
  "qualification",
  "major",
  "education_period",
]);
const statusByRestriction: Candidate["status"][] = [
  "clarification",
  "unavailable",
  "checking",
  "extracted",
  "supported",
  "customer_reviewed",
  "confirmed_fact",
];

function commentValue(key: ReviewedDocumentField["key"], value: string) {
  if (key === "coe_reference") return `CoE reference: ${value}`;
  if (key === "tuition_outstanding_aud") {
    return value
      .match(
        /^(?:AUD\s*\$?\s*)?((?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,2})?)(?:\s*AUD)?$/i
      )?.[1]
      ?.replaceAll(",", "");
  }
  return value;
}

const factFields = {
  "study.course_name": "course",
  "study.provider": "provider",
  "study.objective": "studyObjective",
} as const satisfies Record<string, TextField>;

export function projectPreparationPrefill(
  actorUserId: string,
  saved: Student500PreparationDetails,
  documents: readonly ReviewedDocumentField[],
  facts: Awaited<
    ReturnType<typeof projectFactServices.facts.stableProjection>
  > | null
): PreparationPrefill {
  const grouped = new Map<TextField, Map<string, Candidate[]>>();
  function append(
    field: TextField | undefined,
    group: string,
    candidate: Candidate
  ) {
    if (!field || saved[field] !== undefined) {
      return;
    }
    const groups = grouped.get(field) ?? new Map<string, Candidate[]>();
    const candidates = groups.get(group) ?? [];
    if (
      !candidates.some(
        (entry) =>
          entry.value === candidate.value && entry.source === candidate.source
      )
    ) {
      groups.set(group, [...candidates, candidate]);
    }
    grouped.set(field, groups);
  }
  const versions = new Map<string, ReviewedDocumentField[]>();
  const courseEvidenceKeys = new Set(
    documents
      .filter(({ suggestionStatus }) => suggestionStatus !== "clarification")
      .map(({ key }) => key)
  );
  for (const entry of documents) {
    const identity = entry.document.versionId;
    const rows = versions.get(identity) ?? [];
    rows.push(entry);
    versions.set(identity, rows);
  }
  const sourced = ({
    document,
    extracted,
    suggestionStatus,
  }: ReviewedDocumentField) => ({
    source: `${document.displayName ?? "Project document"} · v${document.versionNumber} · §${document.ordinal}`,
    status:
      suggestionStatus ??
      (extracted ? ("extracted" as const) : ("customer_reviewed" as const)),
  });
  for (const rows of versions.values()) {
    // Composition is local to an exact source version. Distinct documented
    // exams or two different values for one component require clarification.
    const ambiguousExam = ["english_test", "english_date"].some(
      (key) =>
        new Set(
          rows.filter((entry) => entry.key === key).map(({ value }) => value)
        ).size > 1
    );
    for (const [field, parts] of [
      ["englishScore", scoreParts],
      ["healthCover", coverParts],
    ] as const) {
      const values: string[] = [];
      const statuses: Candidate["status"][] = [];
      const sources = new Set<string>();
      let ambiguous = field === "englishScore" && ambiguousExam;
      for (const [key, label] of Object.entries(parts)) {
        const matches = rows.filter((entry) => entry.key === key);
        const unique = [...new Set(matches.map(({ value }) => value))];
        if (unique.length > 1) ambiguous = true;
        for (const match of matches) {
          const provenance = sourced(match);
          statuses.push(provenance.status);
          sources.add(provenance.source);
        }
        if (unique.length) values.push(`${label} ${unique.join(" / ")}`);
      }
      if (values.length) {
        append(field, "value", {
          value: values.join(" · "),
          source: [...sources].join(", "),
          status: ambiguous
            ? "clarification"
            : (statusByRestriction.find((status) =>
                statuses.includes(status)
              ) ?? "clarification"),
        });
      }
    }
    const completeHistoryKeys = new Set(rows.map(({ key }) => key));
    for (const entry of rows) {
      const { key, value } = entry;
      if (
        (key === "intended_school" && courseEvidenceKeys.has("coe_provider")) ||
        (key === "intended_course" && courseEvidenceKeys.has("coe_course"))
      )
        continue;
      const field = documentFields[key as keyof typeof documentFields];
      if (field === "background") {
        const education = educationKeys.has(key);
        const label = key.replaceAll("_", " ");
        const historyField = education
          ? "educationHistory"
          : "employmentHistory";
        // With legacy flat evidence each line retains its own label and
        // provenance. Never pair an employer, role and date by array order.
        const candidate = { ...sourced(entry), value: `${label}: ${value}` };
        if (key !== "education_period") append("background", key, candidate);
        if (
          !completeHistoryKeys.has(
            education ? "education_record" : "employment_record"
          )
        ) {
          append(historyField, candidate.value, candidate);
        }
        continue;
      }
      const mapped = commentValue(key, value);
      if (mapped !== undefined) {
        const multiple =
          key === "education_record" || key === "employment_record";
        append(field, multiple ? mapped : "value", {
          ...sourced(entry),
          value: mapped,
        });
      }
    }
  }
  for (const fact of facts?.authorizedForAI ?? []) {
    if (
      fact.originKind === "customer_stated" &&
      fact.createdByUserId === actorUserId &&
      !fact.sourceEvidenceRef &&
      typeof fact.value === "string"
    ) {
      append(
        Object.hasOwn(factFields, fact.key)
          ? factFields[fact.key as keyof typeof factFields]
          : undefined,
        "value",
        {
          value: fact.value,
          source: "Confirmed Project fact",
          status: "confirmed_fact",
        }
      );
    }
  }
  const result: PreparationPrefill = {};
  for (const [field, groups] of grouped) {
    const candidates = [...groups.values()].flat();
    const values = [...groups.values()].map((group) => [
      ...new Set(group.map(({ value }) => value)),
    ]);
    const value =
      !candidates.some(({ status }) => status === "clarification") &&
      values.every((group) => group.length === 1)
        ? values.flat().join("\n")
        : undefined;
    if (
      !value ||
      student500PreparationDetailsSchema.safeParse({ [field]: value }).success
    ) {
      result[field] = { value, candidates };
    }
  }
  return result;
}
