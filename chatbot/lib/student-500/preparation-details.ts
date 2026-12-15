import { z } from "zod";
import { baselineParameters } from "./requirement-parameters";

export const student500EvidenceCategories = [
  "background",
  "identity",
  "study",
  "english",
  "finance",
  "other",
] as const;
const text = z.string().trim().max(240);
const narrative = z.string().trim().max(2000);
const date = z.union([z.literal(""), z.string().date()]);
const amount = z.string().regex(/^(?:\d{1,9}(?:\.\d{1,2})?)?$/);

export const fundingProviders = [
  "self",
  "parent",
  "partner",
  "other_person",
  "institution",
  "unknown",
] as const;
export const fundingSources = [
  "salary",
  "business",
  "savings",
  "scholarship",
  "loan",
  "other",
  "unknown",
] as const;
export const fundingAccountHolders = [
  "applicant",
  "contributor",
  "joint",
  "other",
  "unknown",
] as const;
export const fundingAccessOptions = [
  "available",
  "conditional",
  "unknown",
] as const;
const fundingContribution = z
  .object({
    id: z.string().uuid(),
    provider: z.enum(fundingProviders),
    sources: z.array(z.enum(fundingSources)).max(fundingSources.length),
    accountHolder: z.enum(fundingAccountHolders),
    institution: text,
    amount,
    currency: z.string().regex(/^(?:[A-Z]{3})?$/),
    access: z.enum(fundingAccessOptions),
    notes: z.string().trim().max(500),
  })
  .strict();
export type FundingContribution = z.infer<typeof fundingContribution>;

export const student500PreparationDetailsSchema = z
  .object({
    employmentStatus: z.enum(["has_work", "no_work"]).optional(),
    englishRoute: z.enum(["test", "official_exemption", "unknown"]).optional(),
    exemptionVersion: z.string().uuid().optional(),
    gsUnderstanding: narrative.optional(),
    gsBenefits: narrative.optional(),
    gsFuture: narrative.optional(),
    gsFutureUse: z.enum(["work", "enterprise", "study", "other"]).optional(),
    gsOther: narrative.optional(),
    gsOtherStatus: z.enum(["none", "provided"]).optional(),
    gsVisaExplanation: narrative.optional(),
    gsNotesConfirmed: z.literal("confirmed").optional(),
    previousStudentVisa: z.enum(["yes", "no", "unknown"]).optional(),
    personalChecklistReference: text.optional(),
    officialRequestReference: text.optional(),
    currentName: text.optional(),
    previousNames: text.optional(),
    passportCountry: text.optional(),
    passportNumber: text.optional(),
    passportExpiry: date.optional(),
    citizenships: text.optional(),
    contactEmail: text.optional(),
    contactPhone: text.optional(),
    contactAddress: narrative.optional(),
    representative: text.optional(),
    educationHistory: narrative.optional(),
    employmentHistory: narrative.optional(),
    travelHistory: narrative.optional(),
    courseCricos: text.optional(),
    healthCoverStart: date.optional(),
    healthCoverEnd: date.optional(),
    fundingContributions: z.array(fundingContribution).max(6).optional(),
    fundingPath: z.enum(["funds", "annual_income", "unsure"]).optional(),
    fundingAnnualIncomeAud: amount.optional(),
    background: narrative.optional(),
    studyObjective: narrative.optional(),
    visaHistory: narrative.optional(),
    provider: text.optional(),
    course: text.optional(),
    courseStart: date.optional(),
    courseEnd: date.optional(),
    studyEvidenceNotes: narrative.optional(),
    englishReportedProficiency: text.optional(),
    englishPlannedExam: text.optional(),
    fundingIntentions: narrative.optional(),
    englishTest: text.optional(),
    englishScore: text.optional(),
    englishDate: date.optional(),
    englishExemption: text.optional(),
    tuitionDueAud: amount.optional(),
    travelAud: amount.optional(),
    stayDays: z
      .string()
      .regex(/^(?:[1-9]\d{0,3})?$/)
      .optional(),
    useStandardFundsBasis: z.boolean().optional(),
    availableFunds: amount.optional(),
    fundsCurrency: z
      .string()
      .regex(/^(?:[A-Z]{3})?$/)
      .optional(),
    sponsor: text.optional(),
    fundingSource: narrative.optional(),
    financeExplanation: narrative.optional(),
    healthCover: text.optional(),
    health: text.optional(),
    character: text.optional(),
    dependants: narrative.optional(),
    accompanyingPartners: z.enum(["", "0", "1"]).optional(),
    accompanyingChildren: z
      .string()
      .regex(/^(?:\d{1,2})?$/)
      .optional(),
    schoolCostsAud: amount.optional(),
    standardFamilySharesStay: z.boolean().optional(),
    evidenceExclusions: z
      .array(
        z
          .object({
            assetId: z.string().uuid(),
            versionId: z.string().uuid(),
            category: z.enum(student500EvidenceCategories),
          })
          .strict()
      )
      .max(100)
      .optional(),
    evidence: z
      .array(
        z
          .object({
            assetId: z.string().uuid(),
            versionId: z.string().uuid(),
            category: z.enum(student500EvidenceCategories),
          })
          .strict()
      )
      .max(30)
      .optional(),
  })
  .strict();

export type Student500PreparationDetails = z.infer<
  typeof student500PreparationDetailsSchema
>;
export type Student500PreparationDetailsVersion = {
  revision: number;
  createdAt: string;
  details: Student500PreparationDetails;
};

export function preparationDetailGaps(details: Student500PreparationDetails) {
  return [
    ...(!details.passportCountry ||
    !details.passportNumber ||
    !details.passportExpiry
      ? ["identity_details"]
      : []),
    ...(!details.educationHistory && !details.background
      ? ["education_history"]
      : []),
    ...(details.employmentHistory || details.employmentStatus === "no_work"
      ? []
      : ["employment_history"]),
    ...(details.background ? [] : ["applicant_background"]),
    ...(details.studyObjective ? [] : ["study_objective"]),
    ...(!details.provider ||
    !details.course ||
    !details.courseStart ||
    !details.courseEnd
      ? ["study_details"]
      : []),
    ...(details.courseStart &&
    details.courseEnd &&
    details.courseStart > details.courseEnd
      ? ["course_date_conflict"]
      : []),
    ...(!details.englishExemption &&
    (!details.englishTest || !details.englishScore || !details.englishDate)
      ? ["english_details"]
      : []),
    ...(details.fundingPath === "annual_income"
      ? !details.fundingAnnualIncomeAud ||
        !details.fundingContributions?.some(
          ({ provider }) => provider === "parent" || provider === "partner"
        )
        ? ["finance_income_evidence"]
        : []
      : !details.tuitionDueAud ||
          !details.availableFunds ||
          !details.fundsCurrency ||
          (!details.fundingSource && !details.fundingContributions?.length)
        ? ["finance_details"]
        : []),
    ...(details.fundingContributions?.some(
      (item) =>
        item.provider === "unknown" ||
        item.accountHolder === "unknown" ||
        item.access !== "available" ||
        !item.amount ||
        !item.currency ||
        !item.sources.length ||
        item.sources.includes("unknown")
    )
      ? ["funding_clarification"]
      : []),
    ...(details.healthCover ? [] : ["health_cover"]),
  ];
}

export function student500FundsComparison(
  details: Student500PreparationDetails,
  dependants: string,
  referenceDate: string | null,
  parameters = baselineParameters
) {
  if (
    !referenceDate ||
    referenceDate < "2024-05-10" ||
    referenceDate > parameters.fundsCheckedThrough ||
    details.fundingPath === "annual_income" ||
    !details.useStandardFundsBasis ||
    dependants === "unknown" ||
    details.fundsCurrency !== "AUD" ||
    !details.tuitionDueAud ||
    !details.travelAud ||
    !details.availableFunds ||
    !details.stayDays
  ) {
    return null;
  }
  const days = Math.min(Number(details.stayDays), 365);
  const family = dependants === "one_or_more";
  // Compare family costs only when the customer has supplied the numbers and
  // confirmed that the same duration applies. Travel includes the whole party.
  if (
    family &&
    (!details.standardFamilySharesStay ||
      !details.accompanyingPartners ||
      !details.accompanyingChildren ||
      !details.schoolCostsAud ||
      Number(details.accompanyingPartners) +
        Number(details.accompanyingChildren) ===
        0)
  ) {
    return null;
  }
  const annual =
    100 * parameters.studentAnnualAud +
    (family
      ? 100 *
          parameters.partnerAnnualAud *
          Number(details.accompanyingPartners) +
        100 * parameters.childAnnualAud * Number(details.accompanyingChildren)
      : 0);
  const living = Math.round((annual * days) / 365);
  const cents = (value: string) => Math.round(Number(value) * 100);
  const target =
    living +
    cents(details.tuitionDueAud) +
    cents(details.travelAud) +
    (family ? cents(details.schoolCostsAud ?? "0") : 0);
  return {
    living: living / 100,
    target: target / 100,
    difference: (cents(details.availableFunds) - target) / 100,
  };
}

export function student500SavedProgress(details: Student500PreparationDetails) {
  const detailGaps = preparationDetailGaps(details);
  return {
    detailGaps,
    identity: Boolean(
      details.passportCountry &&
        details.passportNumber &&
        details.passportExpiry
    ),
    education: Boolean(
      (details.educationHistory || details.background) &&
        (details.employmentHistory || details.employmentStatus === "no_work")
    ),
    study: Boolean(
      details.provider &&
        details.course &&
        details.courseStart &&
        details.courseEnd
    ),
    english: Boolean(
      details.englishTest && details.englishScore && details.englishDate
    ),
    funding: !detailGaps.some(
      (code) => code.startsWith("finance") || code === "funding_clarification"
    ),
    insurance: Boolean(details.healthCover),
  };
}
export type Student500SavedProgress = Omit<
  ReturnType<typeof student500SavedProgress>,
  "detailGaps"
> & {
  detailGaps?: string[];
  navigationCheck?: import("./navigation-status").NavigationCheck;
};
