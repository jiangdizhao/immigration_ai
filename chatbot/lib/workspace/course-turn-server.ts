import { extractAssistantMetadata } from "@/lib/conversations/message-parts";
import type { CatalogueScope } from "@/lib/course-catalogue/catalogue";
import {
  catalogueManifest,
  catalogueScopeKey,
  readCatalogue,
} from "@/lib/course-catalogue/runtime";
import type { ProjectContextPacket } from "@/lib/projects/project-context";
import { ActiveStepContextError } from "./active-step-context";
import { exactRevisions, isCourseResearchScope } from "./course-research";
import type { CourseTurn } from "./course-turn";

export async function courseTurnProviderPayload(input: {
  turn: CourseTurn;
  packet: ProjectContextPacket | null;
  chatId: string | null;
}) {
  const { turn, packet, chatId } = input;
  const context = packet?.assistantContext;
  const active = context?.activeStep;
  const project = context?.project;
  if (
    !active ||
    !project ||
    !chatId ||
    active.chatId !== chatId ||
    active.projectId !== packet?.projectId ||
    project.id !== active.projectId ||
    project.status !== "active" ||
    context.availability !== "available" ||
    !isCourseResearchScope(active)
  ) {
    throw new ActiveStepContextError("active_step_selection_invalid");
  }

  const collection = "collection" in turn ? turn.collection : undefined;
  const references =
    "assistantMessageId" in turn
      ? turn.candidateIds.map((candidateId) => ({
          source: "research" as const,
          assistantMessageId: turn.assistantMessageId,
          candidateId,
        }))
      : (collection?.references ?? []);
  const catalogueScope = collection?.catalogue;
  const catalogue = catalogueScope
    ? await resolveCatalogueScope(catalogueScope)
    : null;
  const byMessage = new Map<
    string,
    Awaited<ReturnType<typeof readBoundResult>>
  >();
  const candidates: object[] = [];
  for (const reference of references) {
    if (reference.source === "catalogue") {
      const course = catalogue?.matches.find(({ id }) => id === reference.id);
      if (!course) {
        throw new ActiveStepContextError("active_step_selection_invalid");
      }
      candidates.push(catalogueCourseForModel(course));
      continue;
    }
    let result = byMessage.get(reference.assistantMessageId);
    if (!result) {
      result = await readBoundResult(reference.assistantMessageId, active);
      byMessage.set(reference.assistantMessageId, result);
    }
    const candidate = result.candidates.find(
      ({ candidateId }) => candidateId === reference.candidateId
    );
    if (!candidate) {
      throw new ActiveStepContextError("active_step_selection_invalid");
    }
    candidates.push({
      source: "saved_ai_research",
      observedAt: result.observedAt,
      researchLimitations: result.limitations,
      institution: candidate.institutionName,
      course: candidate.courseTitle,
      limitations: candidate.limitations,
      fields: candidate.fields.map(
        ({ key, value, applicabilityNote, evidenceLevel, sourceIds }) => ({
          key,
          value,
          applicabilityNote,
          evidenceLevel,
          sourceIds,
        })
      ),
      sources: candidate.sources.map(
        ({ sourceId, url, authority, association, currentness }) => ({
          sourceId,
          url,
          authority,
          association,
          currentness,
        })
      ),
    });
  }

  const selection =
    collection || candidates.length
      ? JSON.stringify({
          catalogue:
            catalogue && catalogueScope
              ? {
                  snapshotDate: catalogueManifest.snapshotDate,
                  snapshot: catalogueScope.snapshot,
                  query: catalogueScope.query,
                  scope:
                    "Complete matched CRICOS snapshot, not a live or exhaustive list of specialisations.",
                  totalMatches: catalogue.stats.total,
                  directMatches: catalogue.stats.direct,
                  knownTotalCourseCosts: catalogue.stats.costKnown,
                  matchedCoursesByState: catalogue.stats.locations,
                  lowestReportedTotalCourseCosts:
                    catalogue.stats.lowestReportedTotalCosts.map(
                      ({ id, title, institution, cost }) => ({
                        id,
                        title,
                        institution,
                        costCents: cost,
                        currency: "AUD",
                      })
                    ),
                  sampleIndex: catalogue.matches
                    .slice(0, 8)
                    .map(({ id, title, institution }) => ({
                      id,
                      title,
                      institution,
                    })),
                  sampleCoverage: Math.min(catalogue.matches.length, 8),
                  limitations: catalogueManifest.limitations,
                }
              : undefined,
          candidates,
        })
      : undefined;
  if (selection && new TextEncoder().encode(selection).byteLength > 24_000) {
    throw new ActiveStepContextError("active_step_selection_invalid");
  }

  const schoolScope =
    active.targetKind === "school_application"
      ? (context.indexes.schoolApplications
          ?.filter((row) => row.applicationId === active.targetId)
          .map(({ applicationId, provenanceRevision, status, commercial }) => ({
            applicationId,
            provenanceRevision,
            status,
            commercial,
          })) ?? [])
      : [];
  return {
    course_turn: { operation: turn.operation, selection },
    project_assistant_context: {
      schemaVersion: context.schemaVersion,
      contextOrigin: context.contextOrigin,
      availability: context.availability,
      consistency: context.consistency,
      project: {
        id: project.id,
        status: project.status,
        revision: project.revision,
      },
      factContext: {},
      indexes: {
        schoolApplications: schoolScope,
        linkedAdmissions: [],
        standaloneAdmissions: [],
        unresolvedLinkedAdmissions: [],
        student500Applications: [],
      },
      matters: {
        schoolApplications: [],
        standaloneAdmissions: [],
        unresolvedLinkedAdmissions: [],
        student500Applications: [],
      },
      unresolvedIssues: [],
      nextActions: [],
      omissions: context.omissions,
      activeStep: { ...active, matter: null },
    },
    project_context: null,
    frontend_messages: [],
    intake_facts: {},
    current_intake_facts: null,
    customer_document_evidence: { documents: [] },
    customer_document_summary: null,
    matter_id: null,
  };
}

type Active = NonNullable<
  NonNullable<ProjectContextPacket["assistantContext"]>["activeStep"]
>;

async function readBoundResult(assistantMessageId: string, active: Active) {
  const { getMessageById } = await import("@/lib/db/queries");
  const [message] = await getMessageById({ id: assistantMessageId });
  const result =
    message?.chatId === active.chatId && message.role === "assistant"
      ? extractAssistantMetadata(message.parts).courseResearchResult
      : null;
  if (
    !result ||
    result.assistantMessageId !== assistantMessageId ||
    result.projectId !== active.projectId ||
    result.chatId !== active.chatId ||
    result.taskId !== active.taskId ||
    result.definitionVersion !== active.definitionVersion ||
    result.targetId !== active.targetId ||
    result.targetKind !== active.targetKind ||
    result.workflowKind !== active.workflowKind ||
    result.stepKey !== active.stepKey
  ) {
    throw new ActiveStepContextError("active_step_selection_invalid");
  }
  if (!exactRevisions(result.sourceRevisions, active.sourceRevisions)) {
    throw new ActiveStepContextError("active_step_selection_stale");
  }
  return result;
}

async function resolveCatalogueScope(scope: CatalogueScope) {
  if (scope.snapshot !== catalogueManifest.artifactSha256) {
    throw new ActiveStepContextError("active_step_selection_stale");
  }
  const index = await readCatalogue();
  const matches = index.all(scope.query);
  return { matches, stats: index.summary(matches) };
}

function catalogueCourseForModel(
  course: Awaited<ReturnType<typeof resolveCatalogueScope>>["matches"][number]
) {
  return {
    source: "cricos_snapshot",
    snapshotDate: catalogueManifest.snapshotDate,
    id: course.id,
    institution: course.institution,
    course: course.title,
    qualification: course.qualification,
    durationWeeks: course.weeks,
    locations: course.locations.slice(0, 8),
    additionalLocations: Math.max(0, course.locations.length - 8),
    reportedTuitionCents: course.tuition,
    reportedTotalCourseCostCents: course.cost,
    feeCurrency: "AUD",
    feeBasis: "whole course",
    fieldsOfEducation: course.fields,
    intake: null,
    academicEntryRequirements: null,
    englishEntryRequirements: null,
    register: catalogueManifest.registerUrl,
  };
}

export function catalogueResearchScopeKey(turn: CourseTurn | undefined) {
  const scope =
    turn && "collection" in turn ? turn.collection?.catalogue : null;
  return scope ? catalogueScopeKey(scope) : undefined;
}
