import { z } from "zod";

export const catalogueIdSchema = z
  .string()
  .regex(/^\d{5}[A-Z]:\d{6}[A-Z0-9]$/u);
export const catalogueSnapshotSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const catalogueQuerySchema = z
  .object({
    keywords: z.string().trim().max(160).default(""),
    location: z.string().trim().max(100).default(""),
    qualification: z.string().trim().max(100).default(""),
    field: z.string().trim().max(100).default(""),
    maximumCost: z.number().int().positive().max(100_000_000).optional(),
    sort: z.enum(["relevance", "cost"]).default("relevance"),
  })
  .strict();

export type CatalogueQuery = z.infer<typeof catalogueQuerySchema>;
export const catalogueScopeSchema = z
  .object({
    snapshot: catalogueSnapshotSchema,
    query: catalogueQuerySchema,
  })
  .strict();
export type CatalogueScope = z.infer<typeof catalogueScopeSchema>;
export type CatalogueLocation = readonly [
  name: string,
  city: string,
  state: string,
  type: string | null,
];
type CourseRow = readonly [
  providerCode: string,
  courseCode: string,
  title: string,
  qualification: string,
  weeks: number | null,
  tuition: number | null,
  nonTuition: number | null,
  cost: number | null,
  fields: string[],
  language: string | null,
  workComponent: boolean,
  locations: CatalogueLocation[],
  vetCode: string | null,
];
type ProviderRow = readonly [
  name: string,
  tradingName: string,
  website: string | null,
];

export type CatalogueCourse = {
  id: string;
  providerCode: string;
  courseCode: string;
  institution: string;
  title: string;
  qualification: string;
  weeks: number | null;
  tuition: number | null;
  nonTuition: number | null;
  cost: number | null;
  fields: string[];
  language: string | null;
  workComponent: boolean;
  locations: CatalogueLocation[];
  vetCode: string | null;
  website: string | null;
};
export type CatalogueRows = {
  providers: Record<string, ProviderRow>;
  courses: CourseRow[];
};
export type CatalogueMatch = CatalogueCourse & { match: "direct" | "field" };
export const CATALOGUE_PAGE_SIZE = 12;

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Common abbreviations and study-level wording, independent of any test query.
function searchTerms(value: string) {
  return normalize(value)
    .replace(/\bartificial intelligence\b/gu, "ai")
    .replace(/\binformation technology\b/gu, "it")
    .replace(
      /\b(?:masters?|bachelors?|degrees?|programmes?|programs?|courses?)\b/gu,
      ""
    )
    .split(/\s+/u)
    .filter(Boolean);
}

const regions: Record<string, string> = {
  "new south wales": "nsw",
  victoria: "vic",
  queensland: "qld",
  "south australia": "sa",
  "western australia": "wa",
  tasmania: "tas",
  "northern territory": "nt",
  "australian capital territory": "act",
};

export function createCatalogueIndex(data: CatalogueRows) {
  const entries = data.courses.map(
    ([
      providerCode,
      courseCode,
      title,
      qualification,
      weeks,
      tuition,
      nonTuition,
      cost,
      fields,
      language,
      workComponent,
      locations,
      vetCode,
    ]) => {
      const [institution, tradingName, website] = data.providers[providerCode];
      const course: CatalogueCourse = {
        id: `${providerCode}:${courseCode}`,
        providerCode,
        courseCode,
        title,
        qualification,
        weeks,
        tuition,
        nonTuition,
        cost,
        fields,
        language,
        workComponent,
        locations,
        vetCode,
        website,
        institution,
      };
      return {
        course,
        direct: new Set(
          searchTerms(
            [institution, tradingName, title, providerCode, courseCode, vetCode]
              .filter(Boolean)
              .join(" ")
          )
        ),
        categories: new Set(searchTerms(fields.join(" "))),
        fieldText: fields.map(normalize),
        level: normalize(qualification),
        places: locations.map(([name, city, state]) =>
          normalize(`${name} ${city} ${state}`)
        ),
      };
    }
  );
  const byId = new Map(entries.map(({ course }) => [course.id, course]));
  const qualifications = Array.from(
    new Set(entries.map(({ course }) => course.qualification))
  ).sort();
  const fields = Array.from(
    new Set(
      entries.flatMap(({ course }) =>
        course.fields.filter((field) => /^\d\d - /u.test(field))
      )
    )
  ).sort();

  function all(query: CatalogueQuery): CatalogueMatch[] {
    const terms = searchTerms(query.keywords);
    const location = normalize(query.location);
    const region = regions[location] ?? location;
    const qualification = normalize(query.qualification);
    const field = normalize(query.field);
    const code = query.keywords.replace(/\s/gu, "").toUpperCase();
    const matches: CatalogueMatch[] = [];
    for (const entry of entries) {
      const { course } = entry;
      if (qualification && !entry.level.includes(qualification)) {
        continue;
      }
      if (
        region &&
        !entry.places.some((place) => ` ${place} `.includes(` ${region} `))
      ) {
        continue;
      }
      if (
        field &&
        !entry.fieldText.some((category) => category.includes(field))
      ) {
        continue;
      }
      if (
        query.maximumCost &&
        (course.cost === null || course.cost > query.maximumCost * 100)
      ) {
        continue;
      }
      const exact = code === course.courseCode || code === course.providerCode;
      const direct = exact || terms.every((term) => entry.direct.has(term));
      if (
        !direct &&
        !terms.every(
          (term) => entry.direct.has(term) || entry.categories.has(term)
        )
      ) {
        continue;
      }
      matches.push({ ...course, match: direct ? "direct" : "field" });
    }
    return matches.sort((left, right) => {
      const costOrder =
        query.sort === "cost"
          ? (left.cost ?? Number.POSITIVE_INFINITY) -
            (right.cost ?? Number.POSITIVE_INFINITY)
          : 0;
      return (
        costOrder ||
        Number(right.courseCode === code) - Number(left.courseCode === code) ||
        Number(left.match === "field") - Number(right.match === "field") ||
        left.institution.localeCompare(right.institution, "en") ||
        left.title.localeCompare(right.title, "en") ||
        left.id.localeCompare(right.id, "en")
      );
    });
  }

  function summary(matches: readonly CatalogueMatch[]) {
    const locations: Record<string, number> = {};
    const lowest: CatalogueMatch[] = [];
    let withCost = 0;
    for (const course of matches) {
      for (const state of new Set(
        course.locations.map((row) => row[2]).filter(Boolean)
      )) {
        locations[state] = (locations[state] ?? 0) + 1;
      }
      if (course.cost === null) {
        continue;
      }
      withCost += 1;
      lowest.push(course);
    }
    lowest.sort(
      (left, right) =>
        (left.cost ?? Number.POSITIVE_INFINITY) -
          (right.cost ?? Number.POSITIVE_INFINITY) ||
        left.id.localeCompare(right.id, "en")
    );
    return {
      total: matches.length,
      direct: matches.filter((course) => course.match === "direct").length,
      costKnown: withCost,
      locations,
      lowestReportedTotalCosts: lowest.slice(0, 5),
    };
  }

  return { all, byId, fields, qualifications, summary };
}
