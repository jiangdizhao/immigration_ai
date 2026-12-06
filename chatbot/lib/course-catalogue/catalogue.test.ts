import assert from "node:assert/strict";
import test from "node:test";
import {
  issueCatalogueCourseToken,
  verifyCatalogueCourseToken,
  verifyProjectCourseToken,
} from "@/lib/workspace/action-proposals";
import type {
  BoundCourseResearchResultV1,
  CourseResearchCandidateV1,
} from "@/lib/workspace/course-research";
import {
  collectionRequestIdentity,
  courseTurnSchema,
} from "@/lib/workspace/course-turn";
import { courseTurnProviderPayload } from "@/lib/workspace/course-turn-server";
import { courseBatchEntries } from "@/lib/workspace/hybrid-course-collection";
import { CATALOGUE_PAGE_SIZE, catalogueQuerySchema } from "./catalogue";
import { catalogueManifest, catalogueScopeKey, readCatalogue } from "./runtime";

const projectId = "31000000-0000-4000-8000-000000000001";
const chatId = "31000000-0000-4000-8000-000000000002";
const actorUserId = "31000000-0000-4000-8000-000000000003";
const snapshot = catalogueManifest.artifactSha256;
const query = catalogueQuerySchema.parse({
  location: "NSW",
  qualification: "Masters Degree",
  field: "Information Technology",
});

test("the official CRICOS snapshot joins provider, course and delivery and searches separate subject scopes", async () => {
  const index = await readCatalogue();
  assert.equal(index.byId.size, catalogueManifest.counts.includedCourses);
  const ai = index.all(
    catalogueQuerySchema.parse({
      keywords: "AI",
      location: "New South Wales",
      qualification: "Masters Degree",
    })
  );
  assert.ok(ai.length > 0);
  assert.ok(
    ai.every((item) => item.locations.some((place) => place[2] === "NSW"))
  );
  assert.ok(
    ai.every((item) => item.qualification.startsWith("Masters Degree"))
  );
  const macquarie = index.all(
    catalogueQuerySchema.parse({ keywords: "120162F" })
  );
  assert.equal(macquarie.length, 1);
  assert.equal(macquarie[0].providerCode, "00002J");
  assert.equal(macquarie[0].title, "Master of Artificial Intelligence");
  assert.equal(macquarie[0].cost, 9_334_600);
  assert.ok(
    index
      .all(
        catalogueQuerySchema.parse({
          keywords: "Nursing",
          location: "VIC",
          qualification: "Bachelor",
        })
      )
      .some((item) => item.match === "field")
  );
  const affordable = index.all({ ...query, maximumCost: 60_000, sort: "cost" });
  assert.ok(affordable.length > 0);
  assert.ok(
    affordable.every(
      (course) => course.cost !== null && course.cost <= 6_000_000
    )
  );
  assert.deepEqual(
    affordable.map(({ cost }) => cost),
    affordable.map(({ cost }) => cost).sort((a, b) => (a ?? 0) - (b ?? 0))
  );
});

test("selected IDs and complete catalogue fee statistics are server resolved beyond the first page", async () => {
  const index = await readCatalogue();
  const results = index.all(query);
  const stats = index.summary(results);
  const lowest = stats.lowestReportedTotalCosts[0];
  assert.ok(
    results.findIndex(({ id }) => id === lowest.id) >= CATALOGUE_PAGE_SIZE
  );
  const active = {
    projectId,
    chatId,
    targetId: projectId,
    targetKind: "project",
    stepKey: "school_discovery",
    workflowKind: "project_planning",
    matter: null,
  };
  const packet = {
    projectId,
    assistantContext: {
      activeStep: active,
      availability: "available",
      project: { id: projectId, status: "active", revision: 4 },
      indexes: {},
    },
  } as Parameters<typeof courseTurnProviderPayload>[0]["packet"];
  const turn = courseTurnSchema.parse({
    operation: "analyze",
    collection: {
      catalogue: { snapshot, query },
      references: [{ source: "catalogue", id: lowest.id }],
    },
  });
  const response = await courseTurnProviderPayload({ turn, packet, chatId });
  const selection = JSON.parse(response.course_turn.selection ?? "null");
  assert.equal(selection.catalogue.totalMatches, results.length);
  assert.equal(
    selection.catalogue.lowestReportedTotalCourseCosts[0].id,
    lowest.id
  );
  assert.equal(selection.candidates[0].course, lowest.title);
  assert.equal(
    selection.candidates[0].reportedTotalCourseCostCents,
    lowest.cost
  );
  assert.equal(selection.candidates[0].englishEntryRequirements, null);
  assert.deepEqual(response.frontend_messages, []);
  assert.equal(response.project_context, null);
  for (const invalid of [
    { catalogue: { query, snapshot: "0".repeat(64) }, references: [] },
    {
      catalogue: { query, snapshot },
      references: [{ source: "catalogue", id: "00002J:120162Z" }],
    },
  ]) {
    await assert.rejects(
      courseTurnProviderPayload({
        chatId,
        packet,
        turn: courseTurnSchema.parse({
          operation: "analyze",
          collection: invalid,
        }),
      }),
      /active_step_selection_(invalid|stale)/u
    );
  }
  assert.equal(
    courseTurnSchema.safeParse({
      operation: "analyze",
      collection: {
        catalogue: { snapshot, query },
        references: [{ source: "catalogue", id: lowest.id, cost: 3 }],
      },
    }).success,
    false
  );
  assert.notEqual(
    collectionRequestIdentity(turn),
    collectionRequestIdentity({
      operation: "analyze",
      collection: { catalogue: { snapshot, query }, references: [] },
    })
  );
});

test("catalogue confirmation remains a separate actor-bound token", () => {
  const issuedAt = 30_000;
  const secret = "test-key";
  const token = issueCatalogueCourseToken(
    {
      actorUserId,
      projectId,
      snapshot,
      courseId: "00002J:120162F",
      operationId: chatId,
      kind: "create_school_from_cricos",
      issuedAt,
      expiresAt: issuedAt + 8000,
    },
    secret
  );
  const input = { token, secret, actorUserId, now: issuedAt + 1000 };
  assert.equal(verifyCatalogueCourseToken(input)?.projectId, projectId);
  assert.equal(
    verifyCatalogueCourseToken({ ...input, actorUserId: chatId }),
    null
  );
  assert.equal(
    verifyCatalogueCourseToken({ ...input, now: issuedAt + 8001 }),
    null
  );
  assert.equal(verifyProjectCourseToken(input), null);
});

test("batch append collapses identical strong observations and preserves dates and conflicts", () => {
  const candidate = {
    candidateId: actorUserId,
    institutionName: "Sample University",
    courseTitle: "Computing",
    identityEvidenceLevel: "model_research_lead",
    identitySourceIds: [],
    sources: [],
    limitations: [],
    verificationState: "not_requested",
    fields: [
      {
        key: "cricos_code",
        value: "120162F",
        sourceIds: [],
        evidenceLevel: "model_research_lead",
        applicabilityNote: null,
        independentObservation: null,
      },
    ],
  } satisfies CourseResearchCandidateV1;
  const scope = catalogueScopeKey({ snapshot, query });
  const batch = (
    day: number,
    candidates: CourseResearchCandidateV1[]
  ): BoundCourseResearchResultV1 => ({
    schemaVersion: "phase15.course-research-result.v1",
    assistantMessageId: actorUserId,
    projectId,
    chatId,
    targetId: projectId,
    sourceRevisions: [],
    definitionVersion: "phase15.project-workflows.v1",
    taskId: "project-course-discovery",
    workflowKind: "project_planning",
    stepKey: "school_discovery",
    targetKind: "project",
    observedAt: `2026-12-0${day}T00:00:00.000Z`,
    researchStatus: "completed",
    catalogueScopeKey: scope,
    candidates,
    limitations: [],
    diagnostics: {
      invalidCandidateCount: 0,
      invalidFieldCount: 0,
      rejectedSourceLocatorCount: 0,
    },
  });
  const conflicting = {
    ...candidate,
    candidateId: chatId,
    fields: [
      ...candidate.fields,
      {
        ...candidate.fields[0],
        key: "campus_location" as const,
        value: "Perth",
      },
    ],
  };
  const entries = courseBatchEntries([
    batch(1, [candidate]),
    batch(2, [{ ...candidate, candidateId: projectId }, conflicting]),
    batch(3, []),
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].candidate.candidateId, actorUserId);
  assert.equal(entries[0].dates.length, 2);
  assert.equal(entries[1].candidate.fields.at(-1)?.value, "Perth");
  assert.equal(
    courseBatchEntries([
      batch(1, [{ ...candidate, fields: [] }]),
      batch(2, [{ ...candidate, fields: [] }]),
    ]).length,
    2
  );
});
