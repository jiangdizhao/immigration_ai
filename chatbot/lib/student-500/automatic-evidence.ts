import type {
  ReviewedDocumentField,
  DocumentInterpretation,
} from "@/lib/project-documents/interpretation";
import type { Student500PreparationDetails } from "./preparation-details";

type Evidence = NonNullable<Student500PreparationDetails["evidence"]>[number];
type Category = Evidence["category"];

/** Suggest relevance from existing interpretation fields. This does not establish legal sufficiency. */
export function evidenceCategories(
  proposal: DocumentInterpretation
): Category[] {
  const categories = new Set<Category>();
  if (proposal.subject === "other_or_unclear") return [];
  const typeCategories: Partial<
    Record<DocumentInterpretation["documentType"], Category>
  > = {
    resume: "background",
    qualification: "background",
    transcript: "background",
    english_result: "english",
    funding_declaration: "finance",
    study_plan: "study",
    coe_record: "study",
    passport: "identity",
    family_relationship_record: "identity",
    oshc: "other",
  };
  const category = typeCategories[proposal.documentType];
  if (category) categories.add(category);
  for (const { key } of proposal.fields) {
    if (
      [
        "intended_school",
        "intended_course",
        "intended_intake",
        "study_reason",
      ].includes(key)
    )
      categories.add("study");
    if (key.startsWith("english_")) categories.add("english");
    if (
      [
        "funding_intentions",
        "funds_source",
        "available_funds",
        "tuition_budget",
        "sponsor_relationship",
      ].includes(key)
    )
      categories.add("finance");
    if (
      [
        "education_institution",
        "qualification",
        "major",
        "education_period",
        "graduation_date",
        "academic_average",
        "employer",
        "employment_role",
        "employment_period",
      ].includes(key)
    )
      categories.add("background");
  }
  return [...categories];
}

/** Matches supported fields and the interpreted document type for one exact version.
 * These associations indicate relevance, not authenticity or legal sufficiency. */
export function matchingRequirements(
  proposal: DocumentInterpretation | undefined,
  fields: readonly ReviewedDocumentField[]
): string[] {
  if (!proposal || proposal.subject === "other_or_unclear") return [];
  const has = (...keys: string[]) =>
    fields.some(
      (field) =>
        field.suggestionStatus === "supported" && keys.includes(field.key)
    );
  const applicant = proposal.subject === "applicant";
  const result: string[] = [];
  if (
    applicant &&
    ["resume", "qualification", "transcript"].includes(proposal.documentType) &&
    has(
      "education_record",
      "education_institution",
      "qualification",
      "education_period"
    )
  )
    result.push("education");
  if (
    applicant &&
    proposal.documentType === "resume" &&
    has("employment_record", "employer", "employment_role", "employment_period")
  )
    result.push("employment_support");
  if (
    applicant &&
    proposal.documentType === "resume" &&
    has(
      "education_record",
      "employment_record",
      "education_institution",
      "qualification",
      "employer",
      "employment_role"
    )
  )
    result.push("gs_support");
  if (
    applicant &&
    proposal.documentType === "passport" &&
    has("passport_number", "passport_name")
  )
    result.push("identity");
  if (
    applicant &&
    proposal.documentType === "coe_record" &&
    has("coe_reference")
  )
    result.push("course");
  if (
    applicant &&
    proposal.documentType === "english_result" &&
    has("english_overall")
  )
    result.push("test");
  if (proposal.documentType === "funding_declaration" && has("available_funds"))
    result.push("funds");
  if (
    proposal.documentType === "family_relationship_record" &&
    has("family_relationship")
  )
    result.push("family");
  if (
    proposal.documentType === "funding_declaration" &&
    fields.some(
      (field) =>
        field.suggestionStatus === "supported" &&
        field.key === "sponsor_relationship" &&
        ["parent", "mother", "father", "spouse", "partner", "child"].includes(
          field.value.trim().toLowerCase()
        )
    )
  )
    result.push("family");
  if (
    applicant &&
    proposal.documentType === "oshc" &&
    has("oshc_policy", "oshc_provider")
  )
    result.push("cover");
  return result;
}

export function combineEvidence(
  saved: Student500PreparationDetails,
  suggested: readonly Evidence[]
): Evidence[] {
  const selected = [...(saved.evidence ?? [])];
  for (const item of suggested) {
    const matches = (other: Evidence) =>
      other.assetId === item.assetId &&
      other.versionId === item.versionId &&
      other.category === item.category;
    if (
      !selected.some(matches) &&
      !(saved.evidenceExclusions ?? []).some(matches) &&
      selected.length < 30
    )
      selected.push(item);
  }
  return selected;
}

/** One original per exact asset and version, irrespective of association count. */
export function distinctOriginals(entries: readonly Evidence[]): Evidence[] {
  return [
    ...new Map(
      entries.map((entry) => [`${entry.assetId}:${entry.versionId}`, entry])
    ).values(),
  ];
}
