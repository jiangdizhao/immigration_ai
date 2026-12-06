import type {
  BoundCourseResearchResultV1,
  CourseResearchCandidateV1,
} from "./course-research";

function comparableObservation(candidate: CourseResearchCandidateV1) {
  const code = candidate.fields.find(({ key }) => key === "cricos_code")?.value;
  if (
    typeof code !== "string" ||
    !/^\d{6}[A-Z0-9]$/u.test(code.trim().toUpperCase())
  ) {
    return null;
  }
  const urls = new Map(
    candidate.sources.map((source) => [source.sourceId, source.url])
  );
  return JSON.stringify([
    code.trim().toUpperCase(),
    candidate.institutionName.normalize("NFKC").trim().toLowerCase(),
    candidate.courseTitle.normalize("NFKC").trim().toLowerCase(),
    candidate.identityEvidenceLevel,
    candidate.identitySourceIds.map((id) => urls.get(id)).sort(),
    candidate.fields
      .map((item) => [
        item.key,
        item.value,
        item.applicabilityNote,
        item.evidenceLevel,
        item.sourceIds.map((id) => urls.get(id)).sort(),
        item.independentObservation,
      ])
      .sort(([left], [right]) =>
        String(left).localeCompare(String(right), "en")
      ),
    candidate.sources
      .map((item) => [
        item.url,
        item.authority,
        item.association,
        item.currentness,
        item.manifestId,
      ])
      .sort(([left], [right]) =>
        String(left).localeCompare(String(right), "en")
      ),
    [...candidate.limitations].sort(),
  ]);
}

export function courseBatchEntries(
  batches: readonly BoundCourseResearchResultV1[]
) {
  const observed = new Map<
    string,
    {
      batch: BoundCourseResearchResultV1;
      candidate: CourseResearchCandidateV1;
      dates: string[];
    }
  >();
  const entries: Array<{
    batch: BoundCourseResearchResultV1;
    candidate: CourseResearchCandidateV1;
    dates: string[];
  }> = [];
  for (const batch of batches) {
    for (const candidate of batch.candidates) {
      const observation = comparableObservation(candidate);
      const key = observation
        ? JSON.stringify([
            batch.catalogueScopeKey,
            batch.sourceRevisions,
            observation,
          ])
        : null;
      const previous = key ? observed.get(key) : undefined;
      if (previous) {
        if (!previous.dates.includes(batch.observedAt)) {
          previous.dates.push(batch.observedAt);
        }
        continue;
      }
      const entry = { batch, candidate, dates: [batch.observedAt] };
      entries.push(entry);
      if (key) {
        observed.set(key, entry);
      }
    }
  }
  return entries;
}
