import { copyReadyGsText } from "./gs-questions";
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
    draftId: z.string().uuid(),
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

export const reviewedGsOutput = z
  .object({
    sections: z
      .array(
        z
          .object({
            sectionKey: z.enum(STUDENT_500_GS_SECTION_KEYS),
            text: z.string().max(1200),
            sources: z.array(z.number().int().min(1).max(12)).max(12),
            question: z.string().max(260).nullable(),
          })
          .strict()
      )
      .max(STUDENT_500_GS_SECTION_KEYS.length),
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

export function validateReviewedGsOutput(output: unknown, count: number) {
  const value = reviewedGsOutput.parse(output);
  if (
    new Set(value.sections.map(({ sectionKey }) => sectionKey)).size !==
      value.sections.length ||
    value.sections.some(
      (section) =>
        section.sources.some((index) => index > count) ||
        (section.text.trim() && !section.sources.length)
    )
  ) {
    return null;
  }
  return {
    sections: value.sections.map((section) => ({
      ...section,
      text: copyReadyGsText(section.text),
    })),
  };
}
