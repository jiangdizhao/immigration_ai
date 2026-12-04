import { z } from "zod";

export const DOCUMENT_INTERPRETATION_NOTICE = "selected-document-for-ai.v1";
export const MAX_INTERPRETATION_EXCERPT_CHARS = 24_000;
export const MAX_INTERPRETATION_SECTIONS = 100;

export const interpretationFieldLabels = {
  applicant_name: ["Applicant name", "申请人姓名"],
  birth_date: ["Date of birth", "出生日期"],
  citizenship: ["Citizenship", "国籍"],
  residence: ["Current residence", "当前居住地"],
  education_institution: ["Previous institution", "以往就读院校"],
  qualification: ["Previous qualification", "已获学历"],
  major: ["Previous field of study", "以往所学专业"],
  education_period: ["Previous study period", "以往学习期间"],
  graduation_date: ["Graduation date", "毕业日期"],
  academic_average: ["Academic average", "学业平均成绩"],
  english_test: ["English test", "英语考试"],
  english_date: ["English test date", "英语考试日期"],
  english_overall: ["Overall English score", "英语总分"],
  english_listening: ["Listening score", "听力成绩"],
  english_reading: ["Reading score", "阅读成绩"],
  english_writing: ["Writing score", "写作成绩"],
  english_speaking: ["Speaking score", "口语成绩"],
  employer: ["Employer", "雇主"],
  employment_role: ["Work role", "工作岗位"],
  employment_period: ["Employment period", "工作期间"],
  sponsor_relationship: ["Financial supporter", "资金支持人与申请人的关系"],
  available_funds: ["Reported funds", "申报的可用资金"],
  funds_source: ["Source of funds", "资金来源"],
  tuition_budget: ["Tuition budget", "学费预算"],
  intended_school: ["Intended institution", "计划就读院校"],
  intended_course: ["Intended course", "计划就读课程"],
  intended_intake: ["Intended intake", "计划入学时间"],
  study_reason: ["Reasons for study", "学习原因"],
  career_plan: ["Career intentions", "职业计划"],
} as const;

export const interpretationDocumentLabels = {
  resume: ["Résumé", "简历"],
  qualification: ["Qualification record", "学历记录"],
  transcript: ["Academic transcript", "成绩单"],
  english_result: ["English result", "英语成绩"],
  funding_declaration: ["Funding declaration", "资金支持声明"],
  study_plan: ["Study plan", "学习计划"],
  other: ["Other document", "其他文件"],
} as const;

const fieldKey = z.enum(
  Object.keys(interpretationFieldLabels) as [
    keyof typeof interpretationFieldLabels,
    ...(keyof typeof interpretationFieldLabels)[],
  ]
);
const sourceReference = z
  .object({
    ordinal: z.number().int().positive().max(200),
    quote: z.string().trim().min(2).max(600),
  })
  .strict();
const interpretationField = z
  .object({
    key: fieldKey,
    value: z.string().trim().min(1).max(350),
    sources: z.array(sourceReference).min(1).max(3),
  })
  .strict();

export const documentInterpretationOutput = z
  .object({
    documentType: z.enum([
      "resume",
      "qualification",
      "transcript",
      "english_result",
      "funding_declaration",
      "study_plan",
      "other",
    ]),
    subject: z.enum([
      "applicant",
      "sponsor_about_applicant",
      "other_or_unclear",
    ]),
    fields: z.array(interpretationField).max(36),
    uncertainFields: z.array(fieldKey).max(36),
  })
  .strict();

export const documentInterpretationSchema = documentInterpretationOutput.extend(
  {
    truncated: z.boolean(),
  }
);
export type DocumentInterpretation = z.infer<
  typeof documentInterpretationSchema
>;
export type InterpretationFieldKey = z.infer<typeof fieldKey>;
export type InterpretationSection = { ordinal: number; excerpt: string };

const prospectiveFields: readonly InterpretationFieldKey[] = [
  "intended_school",
  "intended_course",
  "intended_intake",
  "study_reason",
  "career_plan",
];

export function canReviewInterpretationField(
  document: Pick<DocumentInterpretation, "documentType">,
  key: InterpretationFieldKey
) {
  if (key === "study_reason" || key === "career_plan") {
    return (
      document.documentType === "study_plan" ||
      document.documentType === "resume"
    );
  }
  return (
    !prospectiveFields.includes(key) ||
    ["study_plan", "resume", "funding_declaration"].includes(
      document.documentType
    )
  );
}

const fieldReview = z.discriminatedUnion("decision", [
  z
    .object({
      index: z.number().int().min(0).max(35),
      decision: z.literal("accept"),
      value: z.string().trim().min(1).max(350),
    })
    .strict(),
  z
    .object({
      index: z.number().int().min(0).max(35),
      decision: z.literal("reject"),
    })
    .strict(),
]);
export const interpretationReview = z
  .array(fieldReview)
  .max(36)
  .refine(
    (entries) =>
      new Set(entries.map(({ index }) => index)).size === entries.length &&
      new TextEncoder().encode(JSON.stringify(entries)).byteLength <= 19_000
  );
export const interpretationReviewRequest = z
  .object({
    revision: z.number().int().min(0),
    entries: interpretationReview,
  })
  .strict();
export type InterpretationReview = z.infer<typeof interpretationReview>;

export const reviewedDocumentFields = z
  .array(
    z.object({
      key: fieldKey,
      value: z.string().min(1).max(350),
      document: z.object({
        assetId: z.string().uuid(),
        versionId: z.string().uuid(),
        versionNumber: z.number().int().positive(),
        runId: z.string().uuid(),
        displayName: z.string().max(255).nullable(),
        ordinal: z.number().int().positive(),
      }),
      corrected: z.boolean(),
    })
  )
  .max(288);
export type ReviewedDocumentField = z.infer<
  typeof reviewedDocumentFields
>[number];

function matchingText(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/\s+/gu, " ")
    .trim();
}

export function validateInterpretation(
  result: unknown,
  sections: readonly InterpretationSection[],
  truncated: boolean
): DocumentInterpretation {
  const parsed = documentInterpretationOutput.parse(result);
  const excerpts = new Map(
    sections.map((section) => [section.ordinal, matchingText(section.excerpt)])
  );
  const uncertainFields = new Set(parsed.uncertainFields);
  const seen = new Set<string>();
  const fields = parsed.fields.filter((field) => {
    const sourcesAreExact = field.sources.every((source) =>
      excerpts.get(source.ordinal)?.includes(matchingText(source.quote))
    );
    const value = matchingText(field.value);
    const sourcesContainValue = field.sources.some((source) =>
      matchingText(source.quote).includes(value)
    );
    if (
      !canReviewInterpretationField(parsed, field.key) ||
      !sourcesAreExact ||
      !sourcesContainValue
    ) {
      uncertainFields.add(field.key);
      return false;
    }
    if (
      prospectiveFields.includes(field.key) &&
      !field.sources.some((source) =>
        /\b(?:intend(?:ed|s)?|plan(?:ned|s)?|proposed|prospective|hope|career objective|career plan|want to)\b|拟|计划|打算|希望/iu.test(
          excerpts.get(source.ordinal) ?? ""
        )
      )
    ) {
      uncertainFields.add(field.key);
      return false;
    }
    const id = JSON.stringify([field.key, value]);
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
  return documentInterpretationSchema.parse({
    ...parsed,
    fields,
    uncertainFields: [...uncertainFields],
    truncated,
  });
}
