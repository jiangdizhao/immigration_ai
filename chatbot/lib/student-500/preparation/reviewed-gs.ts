import { copyReadyGsText, gsQuestions, gsWordCount } from "./gs-questions";
import { z } from "zod";
import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import { STUDENT_500_GS_SECTION_KEYS } from "./gs-section-keys";

export const REVIEWED_GS_NOTICE = "student500-reviewed-draft-ai.v1";
export const reviewedGsFieldKeys = [
  "qualification",
  "education_institution",
  "major",
  "education_period",
  "academic_average",
  "employment_role",
  "employment_period",
  "intended_school",
  "intended_course",
  "intended_intake",
  "study_reason",
  "career_plan",
] as const;

export function reviewedGsSourceId(field: ReviewedDocumentField) {
  return JSON.stringify([
    field.document.versionId,
    field.document.runId,
    field.document.ordinal,
    field.key,
    field.value,
  ]);
}

export const reviewedGsRequest = z
  .object({
    draftId: z.string().uuid().nullable(),
    sources: z
      .array(z.string().max(550))
      .max(12)
      .refine((entries) => new Set(entries).size === entries.length),
    locale: z.enum(["en", "zh-CN"]),
    consent: z.literal(REVIEWED_GS_NOTICE),
    includeProjectSources: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (request) =>
      request.sources.length > 0 || request.includeProjectSources === true
  );

const sectionKeys = [
  ...STUDENT_500_GS_SECTION_KEYS,
  "other_relevant_information",
  "additional_student_visa_history",
] as const;
export const reviewedGsOutput = z
  .object({
    sections: z
      .array(
        z
          .object({
            sectionKey: z.enum(sectionKeys),
            text: z.string().max(1200),
            translation: z.string().max(1600),
            sources: z.array(z.number().int().min(1).max(12)).max(12),
            question: z.string().max(260).nullable(),
          })
          .strict()
      )
      .max(sectionKeys.length),
  })
  .strict();

export function selectReviewedGsSources(
  fields: readonly ReviewedDocumentField[],
  ids: readonly string[]
) {
  const eligible = new Map(
    fields
      .filter((field) => reviewedGsFieldKeys.some((key) => key === field.key))
      .map((field) => [reviewedGsSourceId(field), field])
  );
  const selected = ids.map((id) => eligible.get(id));
  return selected.every(
    (field): field is ReviewedDocumentField => field !== undefined
  )
    ? selected
    : null;
}

export function validateReviewedGsOutput(
  output: unknown,
  count: number,
  options: { extra: boolean; wordLimit: number }
) {
  const result = reviewedGsOutput.safeParse(output);
  if (!result.success) return null;
  const sections = result.data.sections.map((s) => ({
    ...s,
    text: copyReadyGsText(s.text),
    translation: s.translation.trim(),
  }));
  const expected = gsQuestions.slice(0, options.extra ? 5 : 4);
  const keys = expected.flatMap((q) => [...q.sections]);
  if (
    sections.length !== keys.length ||
    new Set(sections.map((s) => s.sectionKey)).size !== keys.length ||
    sections.some(
      (s) =>
        !keys.includes(s.sectionKey) ||
        !/[a-z]/i.test(s.text) ||
        /\p{Script=Han}/u.test(s.text) ||
        !/[\p{Script=Han}]/u.test(s.translation) ||
        !s.sources.length ||
        s.sources.some((n) => n > count)
    ) ||
    sections.reduce((total, s) => total + s.text.length, 0) > 4800
  )
    return null;
  if (
    expected.some(
      (q) =>
        gsWordCount(
          sections
            .filter((s) =>
              (q.sections as readonly string[]).includes(s.sectionKey)
            )
            .map((s) => s.text)
            .join(" ")
        ) > options.wordLimit
    )
  )
    return null;
  return { sections };
}

// A fixed object at the provider boundary prevents duplicate and missing keys.
// The existing grouped validator still checks the normalized editor sections.
export function gsGenerationSchema(extra: boolean, sourceCount: number) {
  const section = reviewedGsOutput.shape.sections.element
    .omit({ sectionKey: true })
    .extend({
      sources: z.array(z.number().int().min(1).max(sourceCount)).min(1).max(12),
    });
  const required = gsQuestions
    .slice(0, extra ? 5 : 4)
    .flatMap((q) => [...q.sections]);
  const keys: Record<string, typeof section> = Object.fromEntries(
    required.map((k) => [k, section])
  );
  const insufficient = z
    .object({
      status: z.literal("insufficient"),
      section: z.enum(required as [string, ...string[]]),
      action: z.string().min(1).max(300),
    })
    .strict();
  const complete = z
    .object({
      status: z.literal("complete"),
      sections: z.object(keys).strict(),
    })
    .strict();
  return z.object({ result: z.union([insufficient, complete]) }).strict();
}

export function generationMessage(
  status: string,
  zh: boolean,
  section?: string,
  action?: string
) {
  if (status === "sources_changed")
    return zh
      ? "资料或授权已变化。请刷新并核对最新版本。"
      : "Sources or permissions changed. Refresh and review the latest version.";
  if (status === "information_required") {
    const group = gsQuestions.findIndex((q) =>
      q.sections.some((k) => k === section)
    );
    if (group >= 0 && action?.trim())
      return (
        (zh
          ? "请补充第 " + (group + 1) + " 题 · "
          : "Update question " + (group + 1) + " · ") + action.trim()
      );
    return zh
      ? "请补充并保存上方所列资料。"
      : "Complete and save the missing information above.";
  }
  return zh
    ? "本次未能生成合格的双语草稿。已保存的资料不受影响，可稍后重试。"
    : "We could not produce a valid bilingual draft. Your saved details are unchanged. Try again later.";
}
