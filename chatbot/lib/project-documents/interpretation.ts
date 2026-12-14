import { z } from "zod";

export const DOCUMENT_INTERPRETATION_NOTICE = "selected-document-for-ai.v1";
export const MAX_INTERPRETATION_EXCERPT_CHARS = 24_000;
export const MAX_INTERPRETATION_SECTIONS = 100;

export const interpretationFieldLabels = {
  applicant_name: ["Applicant name", "申请人姓名"],
  birth_date: ["Date of birth", "出生日期"],
  citizenship: ["Citizenship", "国籍"],
  residence: ["Current residence", "当前居住地"],
  passport_name: ["Name on the passport", "护照姓名"],
  passport_country: ["Passport issuing country", "护照签发国"],
  passport_number: ["Passport number", "护照号码"],
  passport_expiry: ["Passport expiry date", "护照到期日"],
  education_record: ["One complete education record", "一段完整学历经历"],
  employment_record: ["One complete employment record", "一段完整工作经历"],
  education_institution: ["Previous institution", "以往就读院校"],
  qualification: ["Previous qualification", "已获学历"],
  major: ["Previous field of study", "以往所学专业"],
  education_period: ["Previous study period", "以往学习期间"],
  graduation_date: ["Graduation date", "毕业日期"],
  academic_average: ["Academic average", "学业平均成绩"],
  english_reported_proficiency: [
    "Self-reported English proficiency",
    "自报英语水平",
  ],
  english_planned_exam: ["Planned English examination", "计划参加的英语考试"],
  funding_intentions: ["Intended sources of funds", "拟用资金来源"],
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
  family_relationship: [
    "Family relationship stated in the document",
    "文件所述家庭关系",
  ],
  available_funds: ["Reported funds", "申报的可用资金"],
  funds_source: ["Source of funds", "资金来源"],
  tuition_budget: ["Tuition budget", "学费预算"],
  intended_school: ["Intended institution", "计划就读院校"],
  intended_course: ["Intended course", "计划就读课程"],
  intended_intake: ["Intended intake", "计划入学时间"],
  coe_provider: ["Provider named in the CoE or offer", "录取或 CoE 所列院校"],
  coe_course: ["Course named in the CoE or offer", "录取或 CoE 所列课程"],
  course_start: [
    "Course start date on the CoE or offer",
    "录取或 CoE 所列开课日期",
  ],
  course_end: [
    "Course end date on the CoE or offer",
    "录取或 CoE 所列结课日期",
  ],
  course_cricos: ["Course CRICOS code", "课程 CRICOS 编号"],
  coe_reference: ["CoE reference number", "CoE 编号"],
  tuition_outstanding_aud: [
    "Explicit outstanding tuition after payments in AUD",
    "已扣款的澳元待付学费",
  ],
  oshc_provider: ["OSHC insurer", "OSHC 保险公司"],
  oshc_policy: ["OSHC policy reference", "OSHC 保单编号"],
  oshc_start: ["OSHC cover start date", "OSHC 保障起始日期"],
  oshc_end: ["OSHC cover end date", "OSHC 保障结束日期"],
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
  coe_record: ["Offer or CoE record", "录取或 CoE 记录"],
  passport: ["Passport information", "护照资料"],
  family_relationship_record: ["Family relationship record", "家庭关系证明"],
  oshc: ["OSHC record", "OSHC 记录"],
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
    documentType: z.enum(
      Object.keys(interpretationDocumentLabels) as [
        keyof typeof interpretationDocumentLabels,
        ...(keyof typeof interpretationDocumentLabels)[],
      ]
    ),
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
  "english_planned_exam",
  "funding_intentions",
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
  if (key.startsWith("passport_")) return document.documentType === "passport";
  if (key === "family_relationship")
    return document.documentType === "family_relationship_record";
  if (key.startsWith("oshc_")) return document.documentType === "oshc";
  if (
    [
      "coe_provider",
      "coe_course",
      "course_start",
      "course_end",
      "course_cricos",
      "coe_reference",
      "tuition_outstanding_aud",
    ].includes(key)
  ) {
    return document.documentType === "coe_record";
  }
  if (key === "study_reason" || key === "career_plan") {
    return (
      document.documentType === "study_plan" ||
      document.documentType === "resume"
    );
  }
  return (
    !prospectiveFields.includes(key) ||
    ["study_plan", "resume", "funding_declaration", "english_result"].includes(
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
      extracted: z.literal(true).optional(),
      suggestionStatus: z
        .enum(["checking", "unavailable", "supported", "clarification"])
        .optional(),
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

export function restrictClippedInterpretation(
  proposal: DocumentInterpretation,
  legacyClippedSections: readonly InterpretationSection[]
) {
  const clipped = new Map(
    legacyClippedSections.map(({ ordinal, excerpt }) => [
      ordinal,
      matchingText(excerpt),
    ])
  );
  const uncertainFields = new Set(proposal.uncertainFields);
  for (const field of proposal.fields) {
    const value = matchingText(field.value);
    const supportingQuotes = field.sources.filter(({ quote }) =>
      matchingText(quote).includes(value)
    );
    if (
      supportingQuotes.length &&
      supportingQuotes.every(({ ordinal, quote }) => {
        const source = clipped.get(ordinal);
        const exactQuote = matchingText(quote);
        return (
          source?.endsWith(exactQuote) &&
          exactQuote.endsWith(value) &&
          /[\p{L}\p{N}]$/u.test(value)
        );
      })
    )
      uncertainFields.add(field.key);
  }
  return { ...proposal, uncertainFields: [...uncertainFields] };
}

function supportsWholeValue(text: string, quote: string, value: string) {
  if (!value) return false;
  const token = /[\p{Script=Latin}\p{N}]/u;
  for (
    let start = text.indexOf(quote);
    start !== -1;
    start = text.indexOf(quote, start + 1)
  ) {
    for (
      let offset = quote.indexOf(value);
      offset !== -1;
      offset = quote.indexOf(value, offset + 1)
    ) {
      const before = text.charAt(start + offset - 1);
      const after = text.charAt(start + offset + value.length);
      if (
        !(token.test(value.charAt(0)) && token.test(before)) &&
        !(token.test(value.at(-1) ?? "") && token.test(after))
      )
        return true;
    }
  }
  return false;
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
  const anchored = parsed.fields.map((field) => ({
    ...field,
    sources: field.sources.map((source) => {
      const excerpt = excerpts.get(source.ordinal);
      if (!excerpt || excerpt.includes(matchingText(source.quote)))
        return source;
      // PDF extraction can put a space before a sentence delimiter. Keep only
      // the exact contiguous prefix and let the regular value and source
      // checks validate it. Internal wording and punctuation stay untouched.
      const quote = source.quote.replace(/[.!?。！？]$/u, "").trimEnd();
      return quote.length >= 2 && excerpt.includes(matchingText(quote))
        ? { ...source, quote }
        : source;
    }),
  }));
  const fields = anchored.filter((field) => {
    const sourcesAreExact = field.sources.every((source) =>
      excerpts.get(source.ordinal)?.includes(matchingText(source.quote))
    );
    const value = matchingText(field.value);
    const sourcesContainValue = field.sources.some((source) =>
      supportsWholeValue(
        excerpts.get(source.ordinal) ?? "",
        matchingText(source.quote),
        value
      )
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
