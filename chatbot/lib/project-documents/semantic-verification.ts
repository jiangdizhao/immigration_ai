import { z } from "zod";
import {
  canReviewInterpretationField,
  type DocumentInterpretation,
  type InterpretationFieldKey,
  type InterpretationReview,
  type InterpretationSection,
} from "./interpretation";
import { SEMANTIC_VERIFICATION_VERSION } from "./semantic-verification-contract";

const verdict = z.enum([
  "supported",
  "contradicted",
  "not_supported",
  "ambiguous",
]);
const reference = z
  .object({ ordinal: z.number().int(), quote: z.string() })
  .strict();
const addition = z
  .object({
    subject: z.string(),
    role: z.enum(["applicant", "other", "unclear"]),
    predicate: z.string(),
    value: z.union([z.string(), z.number()]),
    record_label: z.string().nullable(),
    state: z.enum([
      "reported",
      "planned",
      "completed",
      "confirmed",
      "negative",
      "uncertain",
      "unknown",
    ]),
    currency: z.string().nullable(),
    evidence: z.array(reference),
    reason: z.string(),
  })
  .strict();

export const verifierResponse = z
  .object({
    verdicts: z.array(
      z
        .object({
          claim_id: z.string(),
          verdict,
          evidence: z.array(reference),
          reason: z.string(),
        })
        .strict()
    ),
    additional_claims: z.array(addition),
  })
  .strict();

const claimOutcome = z.union([verdict, z.literal("unverified")]);
export type VerificationClaimOutcome = z.infer<typeof claimOutcome>;

// Keep only the source-backed proposal details needed for customer review.
export const documentVerificationAddition = addition
  .omit({ reason: true })
  .extend({
    subject: z.string().trim().min(1).max(160),
    predicate: z.string().trim().min(1).max(100),
    value: z.union([z.string().trim().min(1).max(350), z.number()]),
    record_label: z.string().trim().max(160).nullable(),
    currency: z.string().trim().max(12).nullable(),
    evidence: z
      .array(
        reference.extend({
          ordinal: z.number().int().positive(),
          quote: z.string().trim().min(2).max(600),
        })
      )
      .min(1)
      .max(3),
  });
export const documentVerificationFailure = z.enum([
  "timeout",
  "provider_unavailable",
  "malformed_response",
]);
export type VerificationFailure = z.infer<typeof documentVerificationFailure>;

const verdicts = z.array(claimOutcome).max(36);
const additions = z.array(documentVerificationAddition).max(6);
const binding = {
  version: z.literal(SEMANTIC_VERIFICATION_VERSION),
  grantId: z.string().uuid(),
  candidateDigest: z.string().length(64),
};

export const storedDocumentVerification = z.discriminatedUnion("state", [
  z.object({ ...binding, state: z.literal("queued") }).strict(),
  z
    .object({
      ...binding,
      state: z.literal("pending"),
      attemptId: z.string().uuid(),
      requestedAt: z.number().int().nonnegative(),
      sectionsDigest: z.string().length(64),
    })
    .strict(),
  z
    .object({
      ...binding,
      state: z.literal("resolved"),
      outcomes: verdicts,
      incomplete: z.boolean(),
      additions,
      sectionsDigest: z.string().length(64),
    })
    .strict(),
  z
    .object({
      ...binding,
      state: z.literal("unavailable"),
      attemptId: z.string().uuid(),
      failure: documentVerificationFailure,
    })
    .strict(),
]);
export type StoredDocumentVerification = z.infer<
  typeof storedDocumentVerification
>;

export const verificationView = z
  .object({
    status: z.enum([
      "not_authorized",
      "required",
      "queued",
      "pending",
      "interrupted",
      "completed",
      "incomplete",
      "unavailable",
    ]),
    outcomes: verdicts.optional(),
    additions: additions.optional(),
    failure: documentVerificationFailure.optional(),
    recoveryToken: z
      .union([z.string().uuid(), z.literal("required")])
      .optional(),
  })
  .strict();
export type DocumentVerificationView = z.infer<typeof verificationView>;

const predicateByField: Partial<Record<InterpretationFieldKey, string>> = {
  applicant_name: "name",
  education_institution: "institution",
  education_period: "period",
  graduation_date: "graduation",
  academic_average: "grade",
  english_reported_proficiency: "proficiency",
  english_planned_exam: "exam",
  funding_intentions: "funding",
  english_test: "exam",
  english_date: "date",
  english_overall: "score_overall",
  english_listening: "score_listening",
  english_reading: "score_reading",
  english_writing: "score_writing",
  english_speaking: "score_speaking",
  employment_role: "role",
  employment_period: "period",
  sponsor_relationship: "relationship",
  family_relationship: "relationship",
  available_funds: "balance",
  intended_school: "institution",
  intended_course: "course",
  intended_intake: "intake",
};

// These describe the flat-field meanings given to the frozen verifier. They do not decide a verdict.
const planned = new Set<InterpretationFieldKey>([
  "intended_school",
  "intended_course",
  "intended_intake",
  "english_planned_exam",
  "funding_intentions",
  "career_plan",
]);
const completed = new Set<InterpretationFieldKey>([
  "english_test",
  "english_date",
  "graduation_date",
  "english_overall",
  "english_listening",
  "english_reading",
  "english_writing",
  "english_speaking",
]);

export function verificationInput(
  proposal: DocumentInterpretation,
  sections: readonly InterpretationSection[]
) {
  return {
    sections,
    candidate_claims: proposal.fields.map(({ key, value, sources }, index) => ({
      claim_id: `c${String(index + 1).padStart(2, "0")}`,
      predicate: predicateByField[key] ?? key,
      value,
      existing_references: sources,
      document_subject_scope: proposal.subject,
      document_type: proposal.documentType,
      flat_field: key,
      extractor_flagged_uncertain: proposal.uncertainFields.includes(key),
      status: planned.has(key)
        ? "planned"
        : completed.has(key)
          ? "completed"
          : undefined,
    })),
  };
}

function normalizeEvidence(text: string) {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/^[ .;:，。]+|[ .;:，。]+$/gu, "")
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/gu, "")
    .replace(/[–—]/gu, "-")
    .replace(/\b(\d+)\.0+(?!\d)/gu, "$1")
    .replace(/\s*-\s*/gu, "-")
    .trim()
    .replace(/\s+/gu, " ");
}

export function applyDocumentVerdicts(
  proposal: DocumentInterpretation,
  sections: readonly InterpretationSection[],
  response: z.infer<typeof verifierResponse>
) {
  const excerpts = new Map(
    sections.map(({ ordinal, excerpt }) => [
      ordinal,
      normalizeEvidence(excerpt),
    ])
  );
  function referenced({ ordinal, quote }: z.infer<typeof reference>) {
    const text = normalizeEvidence(quote);
    return Boolean(text && excerpts.get(ordinal)?.includes(text));
  }

  const byId = new Map<string, (typeof response.verdicts)[number][]>();
  for (const item of response.verdicts) {
    const previous = byId.get(item.claim_id) ?? [];
    byId.set(item.claim_id, [...previous, item]);
  }
  const candidates = verificationInput(proposal, sections).candidate_claims;
  const outcomes = candidates.map<VerificationClaimOutcome>((candidate) => {
    const items = byId.get(candidate.claim_id);
    if (items?.length !== 1) {
      return "unverified";
    }
    const [item] = items;
    return item.evidence.every(referenced) &&
      (item.verdict !== "supported" ||
        (item.evidence.length > 0 &&
          candidate.existing_references.every(referenced)))
      ? item.verdict
      : "unverified";
  });
  const proposals = response.additional_claims
    .slice(0, 6)
    .flatMap(({ reason: _reason, ...item }) => {
      const parsed = documentVerificationAddition.safeParse(item);
      return parsed.success && parsed.data.evidence.every(referenced)
        ? [parsed.data]
        : [];
    });
  return {
    outcomes,
    incomplete:
      byId.size !== candidates.length || outcomes.includes("unverified"),
    additions: proposals,
  };
}

export function reviewedInterpretationFields(
  proposal: DocumentInterpretation,
  review: InterpretationReview,
  verification: DocumentVerificationView | undefined,
  includeAuthorizedProposals: boolean,
  includeProvisionalSuggestions = false
) {
  if (proposal.subject === "other_or_unclear") {
    return [];
  }
  return proposal.fields.flatMap((field, index) => {
    const entry = review.find((item) => item.index === index);
    const confirmed = entry?.decision === "accept";
    const extracted =
      !entry &&
      includeAuthorizedProposals &&
      (verification?.status === "completed" ||
        verification?.status === "incomplete") &&
      verification.outcomes?.[index] === "supported" &&
      !proposal.uncertainFields.includes(field.key);
    const provisional =
      !entry &&
      includeProvisionalSuggestions &&
      verification?.status !== "not_authorized" &&
      !proposal.uncertainFields.includes(field.key);
    if (
      (!confirmed && !extracted && !provisional) ||
      !canReviewInterpretationField(proposal, field.key) ||
      (includeAuthorizedProposals &&
        proposal.subject !== "applicant" &&
        ![
          "funding_intentions",
          "sponsor_relationship",
          "family_relationship",
          "funds_source",
        ].includes(field.key))
    ) {
      return [];
    }
    return [
      {
        key: field.key,
        value: confirmed ? entry.value : field.value,
        ordinal: field.sources[0].ordinal,
        corrected: confirmed && entry.value !== field.value,
        ...(extracted || provisional ? { extracted: true as const } : {}),
        ...(confirmed &&
        includeProvisionalSuggestions &&
        entry.value === field.value &&
        (verification?.status === "completed" ||
          verification?.status === "incomplete") &&
        verification.outcomes?.[index] === "supported"
          ? { suggestionStatus: "supported" as const }
          : {}),
        ...(provisional
          ? {
              suggestionStatus: extracted
                ? ("supported" as const)
                : verification?.outcomes?.[index] === "ambiguous" ||
                    verification?.outcomes?.[index] === "contradicted" ||
                    verification?.outcomes?.[index] === "not_supported"
                  ? ("clarification" as const)
                  : verification?.status === "unavailable" ||
                      verification?.status === "interrupted" ||
                      verification?.status === "required"
                    ? ("unavailable" as const)
                    : ("checking" as const),
            }
          : {}),
      },
    ];
  });
}
