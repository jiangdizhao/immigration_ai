import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ProjectWorkflowProgressDetails,
  ProjectWorkflowProgressSummary,
  ProjectWorkflowStepList,
  ProjectWorkflowTaskDetails,
} from "../../components/project-workflow-components";
import { getWorkspaceCopy } from "../workspace-copy";
import type { ProjectJourney, ProjectJourneyNode } from "./project-journey";
import type {
  ProjectProgressV1,
  WorkflowTaskProjectionV1,
} from "./project-workflows";
import {
  PROJECT_WORKFLOW_DEFINITION_VERSION,
  workflowTaskId,
} from "./project-workflows";

const projectId = "project-workflow-ui";
const timestamp = "2026-11-23T09:00:00.000Z";

function task(input: {
  stepKey: WorkflowTaskProjectionV1["stepKey"];
  workflowKind: WorkflowTaskProjectionV1["workflowKind"];
  targetKind: WorkflowTaskProjectionV1["targetKind"];
  targetId: string;
  applicability?: WorkflowTaskProjectionV1["applicability"];
  progress?: WorkflowTaskProjectionV1["progress"];
  reasonCodes?: string[];
  sourceRevision?: number;
  dependencies?: string[];
  responsibleActor?: WorkflowTaskProjectionV1["responsibleActor"];
}): WorkflowTaskProjectionV1 {
  const sourceRevisions =
    input.sourceRevision === undefined
      ? []
      : [
          {
            revision: input.sourceRevision,
            targetId: input.targetId,
            targetKind: input.targetKind,
          },
        ];
  return {
    actionability: "read_only",
    applicability: input.applicability ?? "applicable",
    definitionVersion: PROJECT_WORKFLOW_DEFINITION_VERSION,
    dependencies: input.dependencies ?? [],
    dependencySemantics: input.dependencies?.length
      ? "recorded_relationship_only"
      : "none",
    panelKind: input.targetKind === "project" ? "planning" : "school",
    progress: input.progress ?? "needs_information",
    progressCreditKey: null,
    progressCreditOwner: true,
    projectId,
    reasonCodes: input.reasonCodes ?? ["school_course_source_unverified"],
    responsibleActor: input.responsibleActor ?? "customer",
    sourceRevision: input.sourceRevision ?? null,
    sourceRevisions,
    stepKey: input.stepKey,
    targetId: input.targetId,
    targetKind: input.targetKind,
    taskId: workflowTaskId(input),
    workflowKind: input.workflowKind,
  };
}

const schoolRecord = {
  applicationId: "school-a-application-001",
  course: { catalogId: null, title: "Recorded Diploma of Design" },
  institution: { catalogId: null, name: "Recorded School A" },
  intake: { id: null, label: "July 2027" },
  missingInformationCodes: ["course_details_missing"],
  package: {
    packageId: "package-a",
    version: 2,
    status: "stale",
    usable: false,
    contentSha256: "a".repeat(64),
    inputsSha256: "b".repeat(64),
    staleReasonCodes: ["material_inputs_changed"],
  },
  progress: "needs_information",
  provenance: { revision: 7 },
  source: {
    independentlyVerified: false,
    status: "unverified_customer_declared",
  },
  status: "stale",
} as unknown as NonNullable<ProjectJourneyNode["record"]>;

const schoolNode: ProjectJourneyNode = {
  actions: [],
  id: "school:school-a-application-001",
  issueCodes: [],
  kind: "school_application",
  missingInformationCodes: ["course_details_missing"],
  progress: "needs_information",
  provenance: null,
  record: schoolRecord,
  responsibleActor: "customer",
  route: null,
  sourceKey: "schoolApplications",
  subtitle: "Recorded Diploma of Design",
  targetId: "school-a-application-001",
  targetKind: "school_application",
  title: "Recorded School A",
};

const schoolTask = task({
  stepKey: "school_discovery",
  workflowKind: "school_application",
  targetKind: "school_application",
  targetId: schoolNode.targetId,
  applicability: "unavailable",
  progress: "unknown",
  reasonCodes: ["school_course_source_unverified"],
  sourceRevision: 7,
});

function progress(
  coverage: ProjectProgressV1["coverage"],
  percent: number | null
): ProjectProgressV1 {
  return {
    completedKnownApplicable: 1,
    coverage,
    definitionVersion: PROJECT_WORKFLOW_DEFINITION_VERSION,
    knownApplicableTotal: 3,
    notApplicableCount: 1,
    percent,
    unavailableCount: 1,
    unknownApplicabilityCount: 2,
    unknownProgressCount: 0,
  };
}

const journey = {
  edges: [],
  generatedAt: timestamp,
  nodes: [schoolNode],
  project: {
    id: projectId,
    purpose: { reasonCode: "project_purpose_not_recorded", state: "unknown" },
    revision: 4,
    serviceScope: { engagements: [], state: "available" },
    status: "active",
  },
  projectActions: [],
  projectIssues: [],
  schemaVersion: 1,
  sources: [],
  summary: {
    knownIncompleteWorkCount: 1,
    knownRecordCount: 1,
    unknownProgressCount: 1,
    unavailableSourceCount: 0,
  },
  workflowProjection: {
    definitionVersion: PROJECT_WORKFLOW_DEFINITION_VERSION,
    progress: progress("partial", null),
    tasks: [schoolTask],
  },
} as unknown as ProjectJourney;

test("workflow rail presents bilingual status without exposing internal identity", () => {
  const render = (locale: string) =>
    renderToStaticMarkup(
      createElement(ProjectWorkflowStepList, {
        locale,
        onSelectTask: () => undefined,
        selectedTaskId: schoolTask.taskId,
        tasks: [schoolTask],
      })
    );
  const en = render("en");
  assert.match(en, /School and course discovery/u);
  assert.match(en, /aria-pressed="true"/u);
  assert.doesNotMatch(
    en,
    /school-a-application-001|phase15\.project-workflows/u
  );
  const zh = render("zh-CN");
  assert.match(zh, /学校/u);
});

test("task details show localized purpose without internal revisions or dependencies", () => {
  const markup = renderToStaticMarkup(
    createElement(ProjectWorkflowTaskDetails, {
      journey,
      journeyCopy: getWorkspaceCopy("en").projectEntry.projectJourney,
      locale: "en",
      task: schoolTask,
    })
  );
  assert.match(markup, /School and course discovery/u);
  assert.match(markup, /not independently verified/u);
  assert.doesNotMatch(
    markup,
    /school-a-application-001|revision 7|phase15\.project-workflows|\bM1\b|\bE2\b/u
  );
});

test("progress keeps partial, unavailable and completed work distinct without invented percentages", () => {
  const completed = task({
    stepKey: "school_discovery",
    workflowKind: "school_application",
    targetKind: "school_application",
    targetId: "school-a",
    progress: "completed",
  });
  const pending = task({
    stepKey: "pre_submission",
    workflowKind: "school_application",
    targetKind: "school_application",
    targetId: "school-a",
    progress: "needs_information",
  });
  const projection = {
    definitionVersion: PROJECT_WORKFLOW_DEFINITION_VERSION,
    progress: progress("partial", null),
    tasks: [completed, pending],
  };
  const markup = renderToStaticMarkup(
    createElement(ProjectWorkflowProgressDetails, { locale: "en", projection })
  );
  assert.match(markup, /Some progress is available/u);
  assert.match(markup, /Completed/u);
  assert.match(markup, /Work to continue/u);
  assert.match(markup, /More information needed|Needs information/u);
  assert.doesNotMatch(markup, /<progress|school-a|revision|%/u);
  const unavailable = renderToStaticMarkup(
    createElement(ProjectWorkflowProgressSummary, {
      compact: true,
      locale: "zh-CN",
      progress: progress("unavailable", null),
    })
  );
  assert.match(unavailable, /进展暂不可用/u);
});
