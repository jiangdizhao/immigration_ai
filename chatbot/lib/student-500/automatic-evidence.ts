import type { DocumentInterpretation } from "@/lib/project-documents/interpretation";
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
