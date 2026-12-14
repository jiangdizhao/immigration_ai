"use client";

import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  FileText,
  FolderKanban,
  RefreshCw,
  School,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ProjectPreparationProgress } from "@/components/project-preparation-progress";
import {
  courseResearchWorkspaceContextKey,
  projectActionProposalContextKey,
} from "@/lib/workspace/action-proposal-context-key";
import type { ActiveStepSelectionV1 } from "@/lib/workspace/active-step-context";
import {
  type BoundAIActionSuggestionV1,
  boundSuggestionMatchesTask,
} from "@/lib/workspace/ai-action-suggestions";
import {
  type BoundCourseResearchResultV1,
  type CourseResearchDiagnosticsV1,
  courseResearchDiagnosticsForTask,
  courseResearchResultMatchesTask,
  isCourseResearchScope,
} from "@/lib/workspace/course-research";
import type { CourseSelection } from "@/lib/workspace/course-turn";
import type { ProjectEntryProject } from "@/lib/workspace/project-entry";
import {
  projectGoalCopy,
  projectGoalLabel,
} from "@/lib/workspace/project-goal-presentation";
import type {
  BusinessSave,
  CourseGuideState,
  GuidanceDestination,
  MaterialProgress,
} from "@/lib/workspace/project-guidance";
import {
  bringWorkspaceControlIntoView,
  locateGuidanceControl,
} from "@/lib/workspace/project-guidance-navigation";
import type {
  ProjectJourney,
  ProjectJourneyEdge,
  ProjectJourneyNode,
} from "@/lib/workspace/project-journey";
import type { ProjectJourneyClientLoad } from "@/lib/workspace/project-journey-client";
import type { ProjectStateCommercialTarget } from "@/lib/workspace/project-state";
import {
  linkedAdmissionsNodeIds,
  projectWorkbenchEffectiveTask,
  projectWorkbenchNodeById,
  projectWorkbenchPanelKind,
  recordedRoutesForTarget,
} from "@/lib/workspace/project-workbench-model";
import { getProjectWorkflowCopy } from "@/lib/workspace/project-workflow-copy";
import {
  type WorkflowTaskProjectionV1,
  workflowTasksForTarget,
} from "@/lib/workspace/project-workflows";
import type { ProjectWorkspaceView } from "@/lib/workspace/project-workspace-view";
import type { WorkspaceCopy } from "@/lib/workspace-copy";
import { CommercialPreparationPanel } from "./commercial-preparation-panel";
import { CourseDiscoveryForm } from "./course-discovery-form";
import { CourseResearchWorkspace } from "./course-research-workspace";
import { ProjectActionProposalPanel } from "./project-action-proposal-panel";
import { ProjectGoalPanel } from "./project-goal-panel";
import { ProjectGuidanceCard } from "./project-guidance-card";
import { student500TaskGuidance } from "@/lib/workspace/student-500-task-guidance";
import {
  ProjectWorkflowProgressDetails,
  ProjectWorkflowProgressSummary,
  ProjectWorkflowStepList,
  ProjectWorkflowTaskDetails,
} from "./project-workflow-components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

type ProjectJourneyCopy = WorkspaceCopy["projectEntry"]["projectJourney"];
type ProjectWorkbenchCopy = WorkspaceCopy["projectEntry"]["projectWorkbench"];

function nodeTitle(node: ProjectJourneyNode, copy: ProjectJourneyCopy): string {
  if (node.kind === "route_entry" && node.route) {
    return copy.route[node.route.kind];
  }
  return node.title.trim() || copy.genericReason;
}

function nodeStatus(
  node: ProjectJourneyNode,
  copy: ProjectJourneyCopy
): string {
  if (node.kind === "route_entry") {
    return node.route ? copy.route[node.route.kind] : copy.status.unknown;
  }
  return node.progress && node.progress !== "route_recorded"
    ? copy.status[node.progress]
    : copy.status.unknown;
}

function statusStyle(progress: ProjectJourneyNode["progress"]): string {
  switch (progress) {
    case "completed":
      return "bg-emerald-50 text-emerald-950";
    case "needs_information":
    case "waiting":
      return "bg-amber-50 text-amber-950";
    case "blocked":
      return "bg-rose-50 text-rose-950";
    case "archived":
    case "not_applicable":
      return "bg-slate-100 text-slate-700";
    case "unknown":
    case null:
      return "bg-slate-50 text-slate-800";
    default:
      return "bg-blue-50 text-blue-950";
  }
}

function StatusMark({
  progress,
}: {
  progress: ProjectJourneyNode["progress"];
}) {
  const className = "size-3.5 shrink-0";
  if (progress === "completed") {
    return <CheckCircle2 aria-hidden="true" className={className} />;
  }
  if (progress === "needs_information") {
    return <TriangleAlert aria-hidden="true" className={className} />;
  }
  if (progress === "blocked") {
    return <ShieldAlert aria-hidden="true" className={className} />;
  }
  if (progress === "unknown" || progress === null) {
    return <CircleHelp aria-hidden="true" className={className} />;
  }
  return <CircleDashed aria-hidden="true" className={className} />;
}

function SourceState({
  source,
  fallbackSourceKey,
  copy,
}: {
  source: ProjectJourney["sources"][number] | undefined;
  fallbackSourceKey: ProjectJourney["sources"][number]["key"];
  copy: ProjectJourneyCopy;
}) {
  const sourceKey = source?.key ?? fallbackSourceKey;
  const sourceState = source?.state ?? "unavailable";
  return (
    <div
      className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
      data-testid={`project-workbench-source-${sourceKey}`}
    >
      <span className="min-w-0 break-words text-slate-700">
        {copy.sourceNames[sourceKey]}
      </span>
      <span
        className={`shrink-0 rounded-full px-2 py-1 font-semibold ${sourceState === "available" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}
      >
        {copy.capability[sourceState]}
      </span>
    </div>
  );
}

function WorkflowTaskGroup({
  label,
  locale,
  onSelectTask,
  selectedTaskId,
  tasks,
}: {
  label: string;
  locale: string;
  onSelectTask: (taskId: string) => void;
  selectedTaskId: string | null;
  tasks: readonly WorkflowTaskProjectionV1[];
}) {
  if (!tasks.length) {
    return null;
  }
  return (
    <details
      className="rounded-lg border border-slate-200 bg-white p-1.5"
      data-testid="project-workflow-task-group"
      open={tasks.some((task) => task.taskId === selectedTaskId)}
    >
      <summary className="cursor-pointer list-none break-words px-1 py-1 text-[10px] font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800">
        {label} · {tasks.length}
      </summary>
      <div className="mt-1">
        <ProjectWorkflowStepList
          locale={locale}
          onSelectTask={onSelectTask}
          selectedTaskId={selectedTaskId}
          tasks={tasks}
        />
      </div>
    </details>
  );
}

export function ProjectWorkbenchTargetRail({
  journeyLoad,
  locale,
  onRefresh,
  onSelectTarget,
  onSelectWorkflowTask,
  selectedNodeId,
  selectedWorkflowTaskId,
  workbenchCopy,
  journeyCopy,
}: {
  journeyLoad: ProjectJourneyClientLoad;
  locale: string;
  onRefresh: () => void;
  onSelectTarget: (nodeId: string) => void;
  onSelectWorkflowTask: (taskId: string) => void;
  selectedNodeId: string | null;
  selectedWorkflowTaskId: string | null;
  workbenchCopy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
}) {
  if (journeyLoad.status === "idle" || journeyLoad.status === "loading") {
    return (
      <section
        aria-busy="true"
        className="space-y-3 border-t border-slate-200 pt-3"
        data-testid="project-target-rail-loading"
      >
        <h3 className="text-xs font-semibold text-slate-800">
          {workbenchCopy.railTitle}
        </h3>
        <p className="text-xs leading-5 text-slate-600">
          {journeyCopy.loading}
        </p>
      </section>
    );
  }

  if (journeyLoad.status === "failed") {
    const message =
      journeyLoad.reason === "unauthorized"
        ? journeyCopy.unauthorized
        : journeyLoad.reason === "not_found"
          ? journeyCopy.notFound
          : journeyLoad.reason === "invalid_response"
            ? journeyCopy.invalidResponse
            : journeyLoad.reason === "network_error"
              ? journeyCopy.networkError
              : journeyCopy.unavailable;
    return (
      <section
        aria-label={workbenchCopy.railTitle}
        className="space-y-2 border-t border-slate-200 pt-3"
        data-testid="project-target-rail-unavailable"
      >
        <h3 className="text-xs font-semibold text-slate-800">
          {workbenchCopy.railTitle}
        </h3>
        <p className="text-xs leading-5 text-amber-950" role="alert">
          {message}
        </p>
        <button
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 disabled:opacity-60"
          onClick={onRefresh}
          type="button"
        >
          <RefreshCw aria-hidden="true" className="size-3.5" />
          {journeyCopy.refresh}
        </button>
      </section>
    );
  }

  const { journey } = journeyLoad;
  const workflowCopy = getProjectWorkflowCopy(locale);
  const schools = journey.nodes.filter(
    (node) => node.kind === "school_application"
  );
  const admissions = journey.nodes.filter(
    (node) => node.kind === "admission_case"
  );
  const studentApplications = journey.nodes.filter(
    (node) => node.kind === "student500_application"
  );
  const sourceByKey = new Map(
    journey.sources.map((source) => [source.key, source])
  );
  const schoolSource = sourceByKey.get("schoolApplications");
  const admissionsSource = sourceByKey.get("schoolAdmissions");
  const studentSource = sourceByKey.get("student500");
  const linkedAdmissions = linkedAdmissionsNodeIds(journey);
  const independentAdmissions = admissions.filter(
    (node) => !linkedAdmissions.has(node.id)
  );
  const renderedRouteIds = new Set<string>();

  const workflowSteps = (node: ProjectJourneyNode) => (
    <WorkflowTaskGroup
      label={
        workflowCopy.profileLabels[
          node.kind === "school_application"
            ? "school_application"
            : node.kind === "admission_case"
              ? "school_admissions"
              : "student_500"
        ]
      }
      locale={locale}
      onSelectTask={onSelectWorkflowTask}
      selectedTaskId={selectedWorkflowTaskId}
      tasks={workflowTasksForTarget(
        journey.workflowProjection.tasks,
        node.targetKind,
        node.targetId
      )}
    />
  );

  const nodeButton = (node: ProjectJourneyNode, nested = false) => {
    const title = nodeTitle(node, journeyCopy);
    const selected = node.id === selectedNodeId;
    return (
      <button
        aria-label={`${title}. ${nodeStatus(node, journeyCopy)}`}
        aria-pressed={selected}
        className={`w-full min-w-0 rounded-lg border px-2.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 ${nested ? "ml-2 w-[calc(100%-0.5rem)]" : ""} ${selected ? "border-blue-700 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 bg-white hover:bg-slate-50"}`}
        data-node-id={node.id}
        data-testid={`project-target-${node.kind}`}
        key={node.id}
        onClick={() => onSelectTarget(node.id)}
        type="button"
      >
        <span className="flex min-w-0 items-start gap-2">
          {node.kind === "school_application" ? (
            <School
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-blue-800"
            />
          ) : node.kind === "student500_application" ? (
            <BookOpenCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-blue-800"
            />
          ) : node.kind === "route_entry" ? (
            <ArrowRight
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-indigo-700"
            />
          ) : (
            <FileText
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-blue-800"
            />
          )}
          <span className="min-w-0 flex-1">
            <span className="block break-words text-xs font-semibold leading-5 text-slate-950">
              {title}
            </span>
            {node.subtitle && node.kind !== "route_entry" ? (
              <span className="mt-0.5 block break-words text-[10px] leading-4 text-slate-600">
                {node.subtitle}
              </span>
            ) : null}
          </span>
        </span>
        <span
          className={`mt-2 inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${statusStyle(node.progress)}`}
        >
          <StatusMark progress={node.progress} />
          <span className="break-words">{nodeStatus(node, journeyCopy)}</span>
        </span>
      </button>
    );
  };

  const renderRoutes = (parentId: string) =>
    recordedRoutesForTarget(journey, parentId).map((route) => {
      renderedRouteIds.add(route.id);
      return nodeButton(route, true);
    });

  return (
    <nav
      aria-label={workbenchCopy.railTitle}
      className="space-y-4 border-t border-slate-200 pt-3"
      data-testid="project-target-rail"
    >
      <h3 className="text-xs font-semibold text-slate-800">
        {workbenchCopy.railTitle}
      </h3>
      {journey.project.status === "closed" ? (
        <p className="rounded-lg bg-slate-100 p-2 text-[11px] leading-4 text-slate-700">
          {journeyCopy.closedTitle} · {journeyCopy.closedMessage}
        </p>
      ) : null}
      <section
        className="space-y-2"
        data-testid="project-workflow-project-profile"
      >
        <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {workflowCopy.profileLabels.project_planning}
        </h4>
        <WorkflowTaskGroup
          label={workflowCopy.profileLabels.project_planning}
          locale={locale}
          onSelectTask={onSelectWorkflowTask}
          selectedTaskId={selectedWorkflowTaskId}
          tasks={journey.workflowProjection.tasks.filter(
            (task) =>
              task.targetKind === "project" &&
              task.workflowKind === "project_planning"
          )}
        />
        {(
          ["school_application", "school_admissions", "student_500"] as const
        ).map((workflowKind) => {
          const tasks = journey.workflowProjection.tasks.filter(
            (task) =>
              task.targetKind === "project" &&
              task.workflowKind === workflowKind
          );
          return (
            <WorkflowTaskGroup
              key={workflowKind}
              label={`${workflowCopy.profileLabels[workflowKind]} · ${workflowCopy.stepTitles.source_coverage}`}
              locale={locale}
              onSelectTask={onSelectWorkflowTask}
              selectedTaskId={selectedWorkflowTaskId}
              tasks={tasks}
            />
          );
        })}
      </section>
      <div className="space-y-2">
        <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {journeyCopy.groups.schools}
        </h4>
        {schoolSource?.state !== "available" ? (
          <SourceState
            copy={journeyCopy}
            fallbackSourceKey="schoolApplications"
            source={schoolSource}
          />
        ) : schools.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-2 text-[11px] leading-4 text-slate-600">
            {journeyCopy.emptyRecords}
          </p>
        ) : (
          <ul className="space-y-2">
            {schools.map((school) => {
              const linked = journey.edges
                .filter(
                  (edge) =>
                    edge.kind === "school_admissions_link" &&
                    edge.fromNodeId === school.id
                )
                .map((edge) =>
                  admissions.find((admission) => admission.id === edge.toNodeId)
                )
                .filter(
                  (node): node is ProjectJourneyNode => node !== undefined
                );
              return (
                <li className="space-y-1.5" key={school.id}>
                  {nodeButton(school)}
                  {workflowSteps(school)}
                  {linked.map((admission) => (
                    <div className="space-y-1.5" key={admission.id}>
                      <p className="ml-3 border-l-2 border-slate-300 pl-2 text-[9px] text-slate-500">
                        {journeyCopy.relationship.schoolAdmissions}
                      </p>
                      {nodeButton(admission, true)}
                      {workflowSteps(admission)}
                      {renderRoutes(admission.id)}
                    </div>
                  ))}
                  {renderRoutes(school.id)}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {independentAdmissions.length > 0 ||
      admissionsSource?.state !== "available" ? (
        <div className="space-y-2">
          <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {journeyCopy.groups.admissions}
          </h4>
          {admissionsSource?.state !== "available" ? (
            <SourceState
              copy={journeyCopy}
              fallbackSourceKey="schoolAdmissions"
              source={admissionsSource}
            />
          ) : (
            independentAdmissions.map((node) => (
              <div className="space-y-1.5" key={node.id}>
                {nodeButton(node)}
                {workflowSteps(node)}
                {renderRoutes(node.id)}
              </div>
            ))
          )}
        </div>
      ) : admissions.length > 0 ? (
        <p
          className="rounded-lg bg-slate-50 p-2 text-[10px] leading-4 text-slate-600"
          data-testid="project-target-admissions-linked"
        >
          {journeyCopy.admissionsShownWithSchools}
        </p>
      ) : null}

      <div className="space-y-2">
        <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {journeyCopy.groups.student500}
        </h4>
        {studentSource?.state !== "available" ? (
          <SourceState
            copy={journeyCopy}
            fallbackSourceKey="student500"
            source={studentSource}
          />
        ) : studentApplications.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-2 text-[11px] leading-4 text-slate-600">
            {journeyCopy.emptyRecords}
          </p>
        ) : (
          <ul className="space-y-2">
            {studentApplications.map((node) => (
              <li className="space-y-1.5" key={node.id}>
                {nodeButton(node)}
                {workflowSteps(node)}
                {renderRoutes(node.id)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {journey.sources.some((source) => source.state !== "available") ? (
        <div className="space-y-2" data-testid="project-target-other-sources">
          {journey.sources
            .filter(
              (source) =>
                source.state !== "available" &&
                ![
                  "schoolApplications",
                  "schoolAdmissions",
                  "student500",
                ].includes(source.key)
            )
            .map((source) => (
              <SourceState
                copy={journeyCopy}
                fallbackSourceKey={source.key}
                key={source.key}
                source={source}
              />
            ))}
        </div>
      ) : null}
      {journey.nodes.some(
        (node) => node.kind === "route_entry" && !renderedRouteIds.has(node.id)
      ) ? (
        <div className="space-y-2" data-testid="project-target-recorded-routes">
          <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {journeyCopy.groups.routes}
          </h4>
          {journey.nodes
            .filter(
              (node) =>
                node.kind === "route_entry" && !renderedRouteIds.has(node.id)
            )
            .map((route) => nodeButton(route))}
        </div>
      ) : null}
    </nav>
  );
}

function _connectedEdges(
  journey: ProjectJourney,
  node: ProjectJourneyNode
): ProjectJourneyEdge[] {
  return journey.edges.filter(
    (edge) => edge.fromNodeId === node.id || edge.toNodeId === node.id
  );
}

function destinationForNode(node: ProjectJourneyNode): ProjectWorkspaceView {
  const targetNode =
    node.kind === "route_entry" ? node.route?.parentNodeId : node.id;
  if (targetNode?.startsWith("school:")) {
    return "applications";
  }
  if (targetNode?.startsWith("admissions:")) {
    return "admissions";
  }
  return "student500";
}

function _actionText(code: string, copy: ProjectJourneyCopy): string {
  return copy.actionLabels[code] ?? copy.genericReason;
}

function _relationshipText(
  edge: ProjectJourneyEdge,
  copy: ProjectJourneyCopy
): string {
  switch (edge.kind) {
    case "school_admissions_link":
      return copy.relationship.schoolAdmissions;
    case "student_school_dependency":
      return copy.relationship.studentSchool;
    case "student_admissions_dependency":
      return copy.relationship.studentAdmissions;
    case "recorded_route":
      return copy.relationship.recordedRoute;
    default:
      return copy.genericReason;
  }
}

function commercialText(
  labels: Readonly<Record<string, string>>,
  value: string | null | undefined,
  fallback: string
) {
  return value ? (labels[value] ?? fallback) : fallback;
}

function ProjectCommercialStatusPanel({
  projectId,
  projectRevision,
  targetId,
  targetKind,
  targetRevision,
  status,
  closed,
  locale,
  copy,
  journeyCopy,
  onChanged,
}: {
  projectId: string;
  projectRevision: number;
  targetId: string;
  targetKind: "managed_school_application" | "student_500_visa_application";
  targetRevision: number;
  status: ProjectStateCommercialTarget;
  closed: boolean;
  locale: string;
  copy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
  onChanged: () => void;
}) {
  const [intent, setIntent] = useState<
    "" | "self_service" | "managed_requested"
  >("");
  const [route, setRoute] = useState<"" | "diy" | "managed_unselected">("");
  const [busy, setBusy] = useState<"intent" | "route" | null>(null);
  const [error, setError] = useState<"intent" | "route" | null>(null);
  const [saved, setSaved] = useState<"intent" | "route" | null>(null);
  const unavailable = status.sourceState !== "available";
  const canWrite = !closed && !unavailable;

  async function saveIntent() {
    if (!intent || !canWrite || status.intent.source === "admission_case") {
      return;
    }
    setBusy("intent");
    setError(null);
    setSaved(null);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/engagements/intent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            targetKind,
            targetId,
            intent,
            expectedProjectRevision: projectRevision,
            expectedIntentRevision: status.intent.revision ?? 0,
            operationId: crypto.randomUUID(),
          }),
        }
      );
      if (!response.ok) {
        throw new Error("intent_update_failed");
      }
      setSaved("intent");
      setIntent("");
      onChanged();
    } catch {
      setError("intent");
    } finally {
      setBusy(null);
    }
  }

  async function saveRoute() {
    if (!route || !canWrite || targetKind !== "managed_school_application") {
      return;
    }
    setBusy("route");
    setError(null);
    setSaved(null);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/schools/${encodeURIComponent(targetId)}/commercial-route`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            projectId,
            schoolApplicationId: targetId,
            expectedProjectRevision: projectRevision,
            expectedTargetRevision: targetRevision,
            expectedRouteRevision: status.route.revision ?? 0,
            operationKey: crypto.randomUUID(),
            mode: route,
          }),
        }
      );
      if (!response.ok) {
        throw new Error("route_update_failed");
      }
      setSaved("route");
      setRoute("");
      onChanged();
    } catch {
      setError("route");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
      data-testid="project-commercial-status"
    >
      <h4 className="text-xs font-semibold text-slate-800">
        {copy.commercialTitle}
      </h4>
      <p className="text-xs leading-5 text-slate-600">
        {commercialText(
          copy.commercialSourceState,
          status.sourceState,
          copy.commercialUnavailable
        )}
      </p>
      {unavailable ? (
        <p className="text-xs leading-5 text-amber-900">
          {copy.commercialUnavailable}
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-700">
            <strong>{copy.commercialIntent}:</strong>{" "}
            {commercialText(
              copy.commercialIntentValue,
              status.intent.value,
              copy.commercialIntentValue.unknown
            )}
          </p>
          <p className="text-xs text-slate-700">
            <strong>{copy.commercialEngagement}:</strong>{" "}
            {commercialText(
              copy.commercialEngagementState,
              status.engagement.state,
              copy.commercialEngagementState.unavailable
            )}
          </p>
          <p className="text-xs text-slate-600">
            {locale.startsWith("zh")
              ? "服务意向本身不构成协议、付款、代理或递交授权。"
              : "A support preference does not itself establish an agreement, payment, representation or submission authority."}
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold">
              {locale.startsWith("zh")
                ? "查看服务及授权详情"
                : "View service and authorization details"}
            </summary>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-5">
              <dt className="text-slate-500">{copy.commercialIntent}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialIntentValue,
                  status.intent.value,
                  copy.commercialIntentValue.unknown
                )}
              </dd>
              <dt className="text-slate-500">{copy.commercialEngagement}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialEngagementState,
                  status.engagement.state,
                  copy.commercialEngagementState.unavailable
                )}
              </dd>
              <dt className="text-slate-500">{copy.commercialAgreement}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialAgreementState,
                  status.engagement.agreement,
                  copy.commercialAgreementState.unknown
                )}
              </dd>
              {status.engagement.lifecycle ? (
                <>
                  <dt className="text-slate-500">{copy.commercialLifecycle}</dt>
                  <dd className="break-words text-right text-slate-800">
                    {commercialText(
                      copy.commercialLifecycleState,
                      status.engagement.lifecycle,
                      copy.commercialLifecycleState.unknown
                    )}
                  </dd>
                </>
              ) : null}
              <dt className="text-slate-500">{copy.commercialRoute}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialRouteState,
                  status.route.state,
                  copy.commercialRouteState.unavailable
                )}
                {" · "}
                {commercialText(
                  copy.commercialRouteMode,
                  status.route.mode,
                  copy.commercialRouteMode.unknown
                )}
              </dd>
              <dt className="text-slate-500">{copy.commercialForm}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialFormApplicability,
                  status.form.applicability,
                  copy.commercialFormApplicability.unknown
                )}
                {" · "}
                {commercialText(
                  copy.commercialFormAvailability,
                  status.form.availability,
                  copy.commercialFormAvailability.unknown
                )}
                {status.form.version === null
                  ? ""
                  : ` · v${status.form.version}`}
              </dd>
              <dt className="text-slate-500">{copy.commercialAssignment}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialAssignmentState,
                  status.assignment.state,
                  copy.commercialAssignmentState.unavailable
                )}
              </dd>
              <dt className="text-slate-500">{copy.commercialHandoff}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialAuthorization,
                  status.handoff.authorization,
                  copy.commercialAuthorization.unknown
                )}
                {" · "}
                {commercialText(
                  copy.commercialHandoffState,
                  status.handoff.lifecycle,
                  copy.commercialHandoffState.not_recorded
                )}
              </dd>
              <dt className="text-slate-500">{copy.nextAction}</dt>
              <dd className="break-words text-right text-slate-800">
                {commercialText(
                  copy.commercialNextAction,
                  status.handoff.nextAction,
                  copy.commercialNextAction.unavailable
                )}
                {" · "}
                {commercialText(
                  copy.commercialNextParty,
                  status.handoff.nextParty,
                  copy.commercialNextParty.unknown
                )}
              </dd>
            </dl>
          </details>

          {status.intent.source === "admission_case" ? (
            <p className="text-xs leading-5 text-slate-600">
              {copy.intentManagedByAdmissions}
            </p>
          ) : canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="sr-only"
                htmlFor={`commercial-intent-${targetId}`}
              >
                {copy.commercialIntent}
              </label>
              <select
                className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800"
                id={`commercial-intent-${targetId}`}
                onChange={(event) =>
                  setIntent(event.currentTarget.value as typeof intent)
                }
                value={intent}
              >
                <option value="">{copy.commercialIntentValue.unknown}</option>
                <option value="self_service">
                  {copy.commercialIntentValue.self_service}
                </option>
                <option value="managed_requested">
                  {copy.commercialIntentValue.managed_requested}
                </option>
              </select>
              <button
                className="min-h-9 rounded-lg bg-blue-800 px-3 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
                disabled={!intent || busy !== null}
                onClick={saveIntent}
                type="button"
              >
                {busy === "intent" ? journeyCopy.loading : copy.setIntent}
              </button>
            </div>
          ) : null}
          {saved === "intent" ? (
            <output className="block text-xs text-emerald-800">
              {copy.intentSaved}
            </output>
          ) : null}
          {error === "intent" ? (
            <p className="text-xs text-rose-800" role="alert">
              {copy.intentError}
            </p>
          ) : null}

          {targetKind === "managed_school_application" && canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="sr-only"
                htmlFor={`commercial-route-${targetId}`}
              >
                {copy.commercialRoute}
              </label>
              <select
                className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800"
                id={`commercial-route-${targetId}`}
                onChange={(event) =>
                  setRoute(event.currentTarget.value as typeof route)
                }
                value={route}
              >
                <option value="">{copy.commercialRouteMode.unknown}</option>
                <option value="diy">{copy.commercialRouteMode.diy}</option>
                <option value="managed_unselected">
                  {copy.commercialRouteMode.managed_unselected}
                </option>
              </select>
              <button
                className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                disabled={!route || busy !== null}
                onClick={saveRoute}
                type="button"
              >
                {busy === "route" ? journeyCopy.loading : copy.saveRoute}
              </button>
            </div>
          ) : null}
          {saved === "route" ? (
            <output className="block text-xs text-emerald-800">
              {copy.routeSaved}
            </output>
          ) : null}
          {error === "route" ? (
            <p className="text-xs text-rose-800" role="alert">
              {copy.routeError}
            </p>
          ) : null}

          {status.handoff.reasonCodes.length > 0 ||
          status.blockers.length > 0 ? (
            <div className="space-y-1 text-xs leading-5 text-amber-900">
              <p className="font-semibold">{copy.commercialBlockers}</p>
              <ul className="list-disc pl-5">
                {Array.from(
                  new Set([...status.handoff.reasonCodes, ...status.blockers])
                ).map((code) => (
                  <li key={code}>
                    {journeyCopy.reasonLabels[code] ??
                      journeyCopy.genericReason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-1" data-testid="project-commercial-timeline">
            <p className="text-xs font-semibold text-slate-700">
              {copy.commercialTimeline}
            </p>
            {status.externalRecords.length === 0 ? (
              <p className="text-xs leading-5 text-slate-600">
                {copy.noExternalRecords}
              </p>
            ) : (
              <ol className="space-y-1.5">
                {status.externalRecords.map((item, index) => (
                  <li
                    className="rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-700"
                    key={`${item.kind}-${item.stage}-${item.recordedAt}-${index}`}
                  >
                    <p className="font-semibold">
                      {commercialText(
                        copy.externalRecord,
                        item.kind,
                        copy.commercialUnavailable
                      )}
                      {" · "}
                      {commercialText(
                        copy.externalStage,
                        item.stage,
                        journeyCopy.genericReason
                      )}
                    </p>
                    <p>
                      {commercialText(
                        copy.externalRecipient,
                        item.recipient,
                        copy.externalRecipient.unknown
                      )}
                      {" · "}
                      {commercialText(
                        copy.externalProvenance,
                        item.provenance,
                        copy.externalProvenance.customer_reported
                      )}
                      {" · "}
                      {commercialText(
                        copy.externalVerification,
                        item.verification,
                        copy.externalVerification.unverified
                      )}
                    </p>
                    <p className="text-slate-500">
                      {new Date(item.recordedAt).toLocaleString(locale, {
                        timeZone: "UTC",
                      })}{" "}
                      UTC
                      {item.packageVersion === null
                        ? ""
                        : ` · v${item.packageVersion}`}
                    </p>
                  </li>
                ))}
              </ol>
            )}
            {status.externalRecords.some(
              (item) =>
                item.recipient === "first_tier" ||
                item.stage === "first_tier_dispatch" ||
                item.stage === "first_tier_acknowledgement"
            ) ? (
              <p className="text-xs leading-5 text-slate-600">
                {copy.externalRecordsAreNotSchoolReceipt}
              </p>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

function TargetRecordDetails({
  journey,
  node,
  workbenchCopy,
  journeyCopy,
  locale,
  projectId,
  onMutation,
  showCommercial = false,
}: {
  journey: ProjectJourney;
  node: ProjectJourneyNode;
  workbenchCopy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
  locale: string;
  projectId: string;
  onMutation: () => void;
  showCommercial?: boolean;
}) {
  const record = node.record;
  if (!record) {
    return null;
  }

  if (
    node.kind === "school_application" &&
    "institution" in record &&
    "course" in record
  ) {
    return (
      <section className="space-y-2" data-testid="project-task-school-details">
        <h4 className="text-xs font-semibold text-slate-800">
          {workbenchCopy.projectTaskDetails}
        </h4>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-5">
          <dt className="text-slate-500">{workbenchCopy.courseLabel}</dt>
          <dd className="break-words text-right text-slate-800">
            {record.course.title.trim() || journeyCopy.unknownCourse}
          </dd>
          <dt className="text-slate-500">{workbenchCopy.intakeLabel}</dt>
          <dd className="break-words text-right text-slate-800">
            {record.intake.label?.trim() || journeyCopy.unknownIntake}
          </dd>
          <dt className="text-slate-500">{journeyCopy.responsibilityTitle}</dt>
          <dd className="break-words text-right text-slate-800">
            {journeyCopy.responsibility[record.responsibleActor]}
          </dd>
        </dl>
        {record.package ? (
          <div className="rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-700">
            <p>
              {locale.startsWith("zh")
                ? "准备材料已生成；此记录不代表已递交。"
                : "Preparation package generated; this record does not establish submission."}
            </p>
            <p>
              {record.package.usable
                ? journeyCopy.packageUsable
                : journeyCopy.packageStale}
            </p>
            {record.package.staleReasonCodes.length > 0 ? (
              <p className="mt-1 text-slate-600">
                {record.package.staleReasonCodes
                  .map(
                    (code) =>
                      journeyCopy.reasonLabels[code] ??
                      journeyCopy.genericReason
                  )
                  .join(" · ")}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-xs leading-5 text-slate-600">
            {journeyCopy.packageNotRecorded}
          </p>
        )}
        {record.source.independentlyVerified ? null : (
          <p className="text-xs leading-5 text-amber-900">
            {journeyCopy.sourceNotVerified}
          </p>
        )}
        {showCommercial ? (
          <ProjectCommercialStatusPanel
            closed={journey.project.status === "closed"}
            copy={workbenchCopy}
            journeyCopy={journeyCopy}
            key={`${projectId}:${record.applicationId}:${record.commercial.sourceRevision}`}
            locale={locale}
            onChanged={onMutation}
            projectId={projectId}
            projectRevision={journey.project.revision}
            status={record.commercial}
            targetId={record.applicationId}
            targetKind="managed_school_application"
            targetRevision={record.commercial.sourceRevision}
          />
        ) : null}
      </section>
    );
  }

  if (node.kind === "admission_case" && "outcomes" in record) {
    return (
      <section
        className="space-y-2"
        data-testid="project-task-admissions-details"
      >
        <h4 className="text-xs font-semibold text-slate-800">
          {workbenchCopy.projectTaskDetails}
        </h4>
        {record.outcomes.length === 0 ? (
          <p className="text-xs leading-5 text-slate-600">
            {journeyCopy.outcomeStatusNotInterpreted}
          </p>
        ) : (
          <ul className="space-y-2">
            {record.outcomes.map((outcome) => (
              <li
                className="rounded-lg border border-slate-200 bg-white p-2 text-xs leading-5"
                key={outcome.outcomeId}
              >
                <p className="font-semibold text-slate-800">
                  {outcome.kind === "offer"
                    ? journeyCopy.offer
                    : journeyCopy.coe}
                </p>
                <p className="text-slate-600">
                  {outcome.independentlyVerified
                    ? journeyCopy.independentlyVerified
                    : journeyCopy.notIndependentlyVerified}
                  {" · "}
                  {outcome.evidenceAttached
                    ? journeyCopy.evidenceAttached
                    : journeyCopy.evidenceNotRecorded}
                </p>
                {outcome.superseded ? (
                  <p className="text-slate-600">{journeyCopy.superseded}</p>
                ) : null}
                <p className="text-slate-500">
                  {journeyCopy.outcomeStatusNotInterpreted}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs leading-5 text-slate-600">
          {journeyCopy.receiptUnrecorded}
        </p>
        <p className="text-xs leading-5 text-slate-600">
          {journeyCopy.handoffLabel}:{" "}
          {journeyCopy.handoffState[record.externalHandoff.status]}
          {" · "}
          {journeyCopy.handoffIsNotReceipt}
        </p>
        {record.externalActions.length > 0 ? (
          <p className="text-xs leading-5 text-slate-600">
            {journeyCopy.externalActionsReported(record.externalActions.length)}
          </p>
        ) : null}
      </section>
    );
  }

  if (node.kind === "student500_application" && "preparation" in record) {
    const routes = recordedRoutesForTarget(journey, node.id);
    const staleArtifacts =
      record.preparation.drafts.some((draft) => draft.stale) ||
      record.preparation.snapshots.some((snapshot) => snapshot.stale);
    return (
      <section
        className="space-y-2"
        data-testid="project-task-student500-details"
      >
        <h4 className="text-xs font-semibold text-slate-800">
          {journeyCopy.studentPreparation}
        </h4>
        <p className="text-xs leading-5 text-slate-700">
          {journeyCopy.preparationState[record.preparation.state]}
        </p>
        {record.preparation.state === "available" ? (
          <>
            <p className="text-xs leading-5 text-slate-600">
              {journeyCopy.preparationArtifacts(
                record.preparation.drafts.length,
                record.preparation.snapshots.length
              )}
            </p>
            {staleArtifacts ? (
              <p className="text-xs leading-5 text-amber-900">
                {journeyCopy.packageStale}
              </p>
            ) : null}
          </>
        ) : null}
        {routes.map((route) => (
          <p
            className="rounded-lg bg-indigo-50 p-2 text-xs leading-5 text-indigo-950"
            key={route.id}
          >
            {workbenchCopy.recordedAlternative}:{" "}
            {route.route
              ? journeyCopy.route[route.route.kind]
              : journeyCopy.genericReason}
          </p>
        ))}
        {showCommercial ? (
          <ProjectCommercialStatusPanel
            closed={journey.project.status === "closed"}
            copy={workbenchCopy}
            journeyCopy={journeyCopy}
            key={`${projectId}:${record.applicationId}:${record.commercial.sourceRevision}`}
            locale={locale}
            onChanged={onMutation}
            projectId={projectId}
            projectRevision={journey.project.revision}
            status={record.commercial}
            targetId={record.applicationId}
            targetKind="student_500_visa_application"
            targetRevision={record.commercial.sourceRevision}
          />
        ) : null}
      </section>
    );
  }

  return null;
}

function ServiceDisclosure({
  journey,
  node,
  locale,
  projectId,
  onMutation,
  onBusinessSaved,
  journeyCopy,
  workbenchCopy,
  commercialPreparationCopy,
}: {
  journey: ProjectJourney;
  node: ProjectJourneyNode;
  locale: string;
  projectId: string;
  onMutation: () => void;
  onBusinessSaved?: (save: BusinessSave) => void;
  journeyCopy: ProjectJourneyCopy;
  workbenchCopy: ProjectWorkbenchCopy;
  commercialPreparationCopy: WorkspaceCopy["commercialPreparation"];
}) {
  const [visited, setVisited] = useState(false);
  return (
    <details
      className="mb-4 rounded-lg border border-slate-200 p-3"
      data-testid="project-service-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setVisited(true);
        }
      }}
    >
      <summary className="cursor-pointer text-xs font-semibold">
        {locale.startsWith("zh")
          ? "服务意向与协作"
          : "Service preference and support"}
      </summary>
      {visited ? (
        <div className="mt-3 space-y-3">
          <TargetRecordDetails
            journey={journey}
            journeyCopy={journeyCopy}
            locale={locale}
            node={node}
            onMutation={onMutation}
            projectId={projectId}
            showCommercial
            workbenchCopy={workbenchCopy}
          />
          {node.kind === "school_application" ? (
            <CommercialPreparationPanel
              copy={commercialPreparationCopy}
              key={`${projectId}:${node.targetId}`}
              locale={locale}
              onSaved={() =>
                onBusinessSaved?.({
                  kind: "school_application",
                  targetId: node.targetId,
                  operation: "collaboration",
                })
              }
              pendingStaff={Boolean(
                node.record &&
                  "commercial" in node.record &&
                  node.record.commercial.assignment.state === "pending"
              )}
              projectId={projectId}
              schoolApplicationId={node.targetId}
            />
          ) : null}
        </div>
      ) : null}
    </details>
  );
}

function SelectedMatterDetails({
  journey,
  locale,
  node,
  workbenchCopy,
  journeyCopy,
  onOpenWorkspace,
  onMutation,
  navigationBusy,
}: {
  journey: ProjectJourney;
  locale: string;
  node: ProjectJourneyNode | null;
  workbenchCopy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
  onOpenWorkspace: (view: ProjectWorkspaceView) => void;
  onMutation?: () => void;
  navigationBusy: boolean;
}) {
  const zh = locale.startsWith("zh");
  if (!node) {
    return (
      <div className="space-y-2" data-testid="project-task-no-target">
        <p className="text-sm text-slate-700">{workbenchCopy.noTarget}</p>
        <p className="text-xs text-slate-600">{workbenchCopy.chooseTarget}</p>
      </div>
    );
  }
  if (
    projectWorkbenchPanelKind(journey, node, journey.project.id) ===
    "unavailable"
  ) {
    return <p role="alert">{workbenchCopy.targetUnavailable}</p>;
  }
  const destination = destinationForNode(node);
  const actionLabel =
    destination === "applications"
      ? zh
        ? "准备学校申请"
        : "Prepare school application"
      : destination === "admissions"
        ? zh
          ? "准备申请及记录 Offer / CoE"
          : "Prepare admissions and record Offer / CoE"
        : destination === "student500"
          ? zh
            ? "准备学生签证"
            : "Prepare student visa"
          : zh
            ? "查看相关工作"
            : "View related work";
  const missing = [
    ...new Set(
      node.missingInformationCodes.map(
        (code) => journeyCopy.reasonLabels[code] ?? journeyCopy.genericReason
      )
    ),
  ];
  const issues = [
    ...new Set(
      node.issueCodes.map(
        (code) => journeyCopy.reasonLabels[code] ?? journeyCopy.genericReason
      )
    ),
  ];
  return (
    <div className="space-y-3" data-testid="project-task-selected">
      <div>
        <h3 className="text-sm font-semibold text-slate-950">
          {nodeTitle(node, journeyCopy)}
        </h3>
        {node.subtitle ? (
          <p className="text-xs text-slate-600">{node.subtitle}</p>
        ) : null}
        <p className="text-xs text-slate-600">
          {nodeStatus(node, journeyCopy)}
        </p>
      </div>
      <TargetRecordDetails
        journey={journey}
        journeyCopy={journeyCopy}
        locale={locale}
        node={node}
        onMutation={onMutation ?? (() => undefined)}
        projectId={journey.project.id}
        workbenchCopy={workbenchCopy}
      />
      {journey.project.status === "closed" ? (
        <p
          className="rounded-lg bg-slate-100 p-2 text-xs"
          data-testid="project-task-closed-read-only"
        >
          {journeyCopy.closedActionNotice}
        </p>
      ) : (
        <button
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
          disabled={navigationBusy}
          onClick={() => onOpenWorkspace(destination)}
          type="button"
        >
          {actionLabel}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </button>
      )}
      {missing.length || issues.length ? (
        <section className="rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-950">
          <h4 className="font-semibold">
            {zh ? "需要留意" : "Needs attention"}
          </h4>
          <ul>
            {[...new Set([...missing, ...issues])].map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {node.provenance?.history.length ? (
        <details
          className="text-xs text-slate-600"
          data-testid="project-task-record-history"
        >
          <summary className="cursor-pointer font-semibold">
            {zh ? "记录历史" : "Record history"}
          </summary>
          <ul>
            {node.provenance.history.map((event) => (
              <li
                key={`${event.eventType}:${event.revision}:${event.createdAt}`}
              >
                {new Date(event.createdAt).toLocaleString(locale)} ·{" "}
                {zh ? "已记录的操作" : "Recorded activity"}
              </li>
            ))}
          </ul>
          {node.provenance.historyTruncated ? (
            <p>{journeyCopy.historyTruncated}</p>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}

export function ProjectTaskWorkspacePanel({
  aiActionSuggestion,
  courseResearchDiagnostics,
  courseResearchResults,
  catalogueViewerId,
  onCourseAnalyzeQuery,
  children,
  chatId,
  journeyLoad,
  onOpenWorkspace,
  onRefresh,
  onMutation,
  onGoalSaved,
  onReturnToTarget,
  projectId,
  selectedNodeId,
  selectedWorkflowTaskId,
  selectedWorkflowTaskSelection,
  workbenchCopy,
  journeyCopy,
  commercialPreparationCopy,
  projectView,
  locale,
  navigationBusy,
  businessTargetId,
  dedicatedStudentTask = false,
  openedCourseResultId,
  onBusinessSaved,
  onGuidanceNavigate,
  onOpenCourseChat,
  onCourseSearch,
  onCourseSelection,
  onCourseAnalyze,
  researchFeedback,
  researchBusy = false,
  businessSave,
  controlFocus,
  materialProgress,
  returnToMaterialOrigin,
}: {
  children?: ReactNode;
  aiActionSuggestion?: BoundAIActionSuggestionV1 | null;
  courseResearchDiagnostics?: CourseResearchDiagnosticsV1 | null;
  courseResearchResults?: readonly BoundCourseResearchResultV1[];
  catalogueViewerId?: string;
  chatId?: string | null;
  journeyLoad: ProjectJourneyClientLoad;
  onOpenWorkspace: (view: ProjectWorkspaceView) => void;
  onRefresh: () => void;
  onMutation?: () => void;
  onGoalSaved?: (projectId: string, revision: number) => void;
  onReturnToTarget: () => void;
  projectId: string;
  selectedNodeId: string | null;
  selectedWorkflowTaskId: string | null;
  selectedWorkflowTaskSelection?: ActiveStepSelectionV1 | null;
  workbenchCopy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
  commercialPreparationCopy: WorkspaceCopy["commercialPreparation"];
  projectView: ProjectWorkspaceView;
  locale: string;
  navigationBusy: boolean;
  businessTargetId?: string | null;
  dedicatedStudentTask?: boolean;
  openedCourseResultId?: string | null;
  onBusinessSaved?: (save: BusinessSave) => void;
  onGuidanceNavigate?: (destination: GuidanceDestination) => void;
  onOpenCourseChat?: () => void;
  onCourseSearch?: (
    question: string,
    task: WorkflowTaskProjectionV1,
    selection?: CourseSelection | null
  ) => void;
  onCourseAnalyzeQuery?: (
    selection: CourseSelection,
    task: WorkflowTaskProjectionV1
  ) => void;
  onCourseSelection?: (selection: CourseSelection | null) => void;
  onCourseAnalyze?: (
    selection: CourseSelection,
    task: WorkflowTaskProjectionV1
  ) => void;
  researchFeedback?: string | null;
  researchBusy?: boolean;
  businessSave?: BusinessSave | null;
  controlFocus?: GuidanceDestination | null;
  materialProgress?: MaterialProgress | null;
  returnToMaterialOrigin?: GuidanceDestination;
}) {
  const lastJourney = useRef<ProjectJourney | null>(null);
  if (
    journeyLoad.status === "ready" &&
    journeyLoad.journey.project.id === projectId
  ) {
    lastJourney.current = journeyLoad.journey;
  } else if (
    journeyLoad.status === "failed" ||
    lastJourney.current?.project.id !== projectId
  ) {
    lastJourney.current = null;
  }
  const journey =
    journeyLoad.status === "ready"
      ? journeyLoad.journey
      : projectView !== "home" &&
          journeyLoad.status === "loading" &&
          lastJourney.current?.project.id === projectId
        ? lastJourney.current
        : null;
  const selectedNode = projectWorkbenchNodeById(journey, selectedNodeId);
  const formRegion = useRef<HTMLDivElement | null>(null);
  const [located, setLocated] = useState<{
    destination: GuidanceDestination;
    found: boolean;
  } | null>(null);
  const [courseGuide, setCourseGuide] = useState<CourseGuideState | null>(null);
  useEffect(() => {
    const region = formRegion.current;
    if (
      !region ||
      controlFocus?.view !== projectView ||
      !controlFocus.control ||
      (dedicatedStudentTask &&
        controlFocus.taskId &&
        controlFocus.taskId !== selectedWorkflowTaskId) ||
      (controlFocus.nodeId && controlFocus.nodeId !== selectedNodeId)
    ) {
      return;
    }

    let removeHighlight: (() => void) | null = null;
    function applyFocus() {
      if (!(region && controlFocus)) {
        return false;
      }
      removeHighlight = locateGuidanceControl(region, controlFocus);
      if (!removeHighlight) {
        return false;
      }
      setLocated({ destination: controlFocus, found: true });
      return true;
    }

    const observer = new MutationObserver(() => {
      if (applyFocus()) {
        observer.disconnect();
        window.clearTimeout(deadline);
      }
    });
    const deadline = window.setTimeout(() => {
      if (!dedicatedStudentTask) observer.disconnect();
      setLocated({ destination: controlFocus, found: false });
    }, 8000);
    if (applyFocus()) {
      window.clearTimeout(deadline);
    } else {
      observer.observe(region, {
        attributes: true,
        attributeFilter: ["disabled", "data-guidance-control"],
        childList: true,
        subtree: true,
      });
    }
    return () => {
      observer.disconnect();
      window.clearTimeout(deadline);
      removeHighlight?.();
    };
  }, [
    controlFocus,
    dedicatedStudentTask,
    projectView,
    selectedNodeId,
    selectedWorkflowTaskId,
  ]);
  const navigationFeedback = controlFocus?.control ? (
    <output className="block text-xs font-medium text-slate-700">
      {located?.destination === controlFocus
        ? located.found
          ? locale.startsWith("zh")
            ? "已定位并标出所选位置。"
            : "The requested section is highlighted."
          : locale.startsWith("zh")
            ? "此位置暂不可用。您可刷新或检查当前表单。"
            : "This destination is unavailable. Refresh or check the current form."
        : locale.startsWith("zh")
          ? "正在查找所选位置…"
          : "Locating the requested section…"}
    </output>
  ) : null;
  const effectiveTask = journey
    ? projectWorkbenchEffectiveTask({
        journey,
        selectedNodeId,
        selectedTaskId: selectedWorkflowTaskId,
        selectedTaskSelection: selectedWorkflowTaskSelection ?? null,
      })
    : null;
  const selectedWorkflowTask =
    effectiveTask?.status === "available" ? effectiveTask.task : null;
  const discoveryTask =
    selectedWorkflowTask && isCourseResearchScope(selectedWorkflowTask)
      ? selectedWorkflowTask
      : !selectedWorkflowTask && journey?.project.purpose.state === "recorded"
        ? (journey ?? lastJourney.current)?.workflowProjection.tasks.find(
            (task) =>
              task.targetKind === "project" &&
              task.applicability === "applicable" &&
              isCourseResearchScope(task)
          )
        : null;
  const discoveryEntry =
    !catalogueViewerId &&
    onCourseSearch &&
    discoveryTask &&
    discoveryTask.projectId === projectId &&
    (journey ?? lastJourney.current)?.project.status === "active" ? (
      <CourseDiscoveryForm
        busy={navigationBusy || researchBusy}
        key={discoveryTask.taskId}
        locale={locale}
        onSearch={(question) => onCourseSearch(question, discoveryTask)}
      />
    ) : null;
  const courseTask = catalogueViewerId ? discoveryTask : selectedWorkflowTask;
  const batchResults = courseTask
    ? (courseResearchResults ?? []).filter((result) =>
        courseResearchResultMatchesTask({
          result,
          projectId,
          chatId: chatId ?? null,
          task: courseTask,
        })
      )
    : [];
  const courseResearchResult = courseTask
    ? ([...(courseResearchResults ?? [])].reverse().find(
        (result) =>
          (!openedCourseResultId ||
            result.assistantMessageId === openedCourseResultId) &&
          courseResearchResultMatchesTask({
            result,
            projectId,
            chatId: chatId ?? null,
            task: courseTask,
          })
      ) ?? null)
    : null;

  const courseScopeKey = courseTask
    ? courseResearchWorkspaceContextKey({
        chatId: chatId ?? null,
        projectId,
        task: courseTask,
        researchAssistantMessageId:
          courseResearchResult?.assistantMessageId ?? null,
      })
    : "";

  const courseWorkspace =
    journey && courseTask && isCourseResearchScope(courseTask) ? (
      <CourseResearchWorkspace
        batches={batchResults}
        catalogueViewerId={catalogueViewerId}
        chatId={chatId ?? null}
        diagnostics={courseResearchDiagnosticsForTask({
          value: courseResearchDiagnostics,
          projectId,
          chatId: chatId ?? null,
          task: courseTask,
        })}
        key={
          catalogueViewerId
            ? `${catalogueViewerId}:${projectId}:${courseTask.taskId}`
            : courseScopeKey
        }
        locale={locale}
        onAnalyze={
          onCourseAnalyze
            ? (selection) => onCourseAnalyze(selection, courseTask)
            : undefined
        }
        onAnalyzeQuery={
          onCourseAnalyzeQuery
            ? (selection) => onCourseAnalyzeQuery(selection, courseTask)
            : undefined
        }
        onApplied={(targetId) =>
          onBusinessSaved
            ? onBusinessSaved({
                kind: "school_application",
                targetId,
                operation: "course",
              })
            : (onMutation ?? onRefresh)()
        }
        onGuideChange={setCourseGuide}
        onRefine={
          discoveryEntry
            ? () => {
                formRegion.current
                  ?.querySelector<HTMLInputElement>(
                    '[data-testid="course-discovery-query"]'
                  )
                  ?.focus();
              }
            : undefined
        }
        onRefresh={onRefresh}
        onResearch={
          onCourseSearch
            ? (question, selection) =>
                onCourseSearch(question, courseTask, selection)
            : undefined
        }
        onSelectionChange={onCourseSelection}
        openedResultId={openedCourseResultId}
        projectId={projectId}
        researchBusy={researchBusy || navigationBusy}
        result={courseResearchResult}
        schools={journey.nodes
          .filter(
            (node) =>
              node.kind === "school_application" &&
              node.progress !== "archived" &&
              node.record &&
              "institution" in node.record &&
              !node.record.linkedAdmissionsCase &&
              !journey.edges.some(
                (edge) =>
                  edge.kind === "student_school_dependency" &&
                  (edge.fromNodeId === node.id || edge.toNodeId === node.id)
              )
          )
          .map((node) => ({
            id: node.targetId,
            label: [node.title, node.subtitle].filter(Boolean).join(" · "),
          }))}
        task={courseTask}
      />
    ) : null;

  const lastSelectedNode =
    journeyLoad.status === "loading" &&
    lastJourney.current?.project.id === projectId
      ? projectWorkbenchNodeById(lastJourney.current, selectedNodeId)
      : null;
  const checkingSuccess =
    businessSave &&
    lastSelectedNode?.targetKind === businessSave.kind &&
    lastSelectedNode.targetId === businessSave.targetId &&
    (businessTargetId === undefined ||
      businessTargetId === businessSave.targetId) ? (
      <output className="block text-xs text-slate-700">
        {locale.startsWith("zh")
          ? "已保存，正在读取下一步。"
          : "Saved. Checking what comes next."}
      </output>
    ) : null;
  const studentGuide =
    dedicatedStudentTask && journey
      ? student500TaskGuidance(journey, selectedNode, selectedWorkflowTask)
      : null;
  const guidance =
    journeyLoad.status === "ready" &&
    journey?.project.id === projectId &&
    onGuidanceNavigate &&
    (!dedicatedStudentTask ||
      (studentGuide !== null &&
        (businessTargetId === undefined ||
          businessTargetId === selectedNode?.targetId))) &&
    (projectView !== "home" ||
      selectedWorkflowTaskId === null ||
      effectiveTask?.status === "available") ? (
      <ProjectGuidanceCard
        busy={navigationBusy}
        interaction={{
          view: projectView,
          material: materialProgress,
          returnToMaterialOrigin,
          course:
            courseGuide && courseGuide.scopeKey === courseScopeKey
              ? courseGuide
              : courseResearchResult?.candidates.length
                ? {
                    phase: "review",
                    resultId: courseResearchResult.assistantMessageId,
                    scopeKey: courseScopeKey,
                  }
                : undefined,
        }}
        journey={journey}
        locale={locale}
        node={selectedNode}
        onNavigate={(destination) => {
          if (destination.openCourseChat) {
            onOpenCourseChat?.();
          } else {
            onGuidanceNavigate(destination);
          }
        }}
        saved={businessSave}
        studentGuide={studentGuide}
        task={selectedWorkflowTask}
      />
    ) : null;

  return (
    <section
      aria-label={workbenchCopy.panelTitle}
      className="flex min-h-0 min-w-0 flex-col bg-white"
      data-testid="project-task-workspace"
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
        <h2 className="min-w-0 text-sm font-semibold text-slate-950">
          {dedicatedStudentTask
            ? locale.startsWith("zh")
              ? "申请资料"
              : "Application details"
            : projectView === "home"
              ? workbenchCopy.panelTitle
              : workbenchCopy.selectedTarget}
        </h2>
        {dedicatedStudentTask ? null : (
          <button
            className="shrink-0 rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-900 disabled:opacity-50"
            disabled={navigationBusy}
            onClick={() => onOpenWorkspace("documents")}
            type="button"
          >
            {locale.startsWith("zh") ? "项目文件" : "Project files"}
          </button>
        )}
        {guidance ? (
          <button
            className="ml-auto shrink-0 rounded-md border border-sky-300 px-2 py-1 text-sm font-semibold text-sky-950"
            onClick={() => {
              const guide = formRegion.current?.querySelector<HTMLElement>(
                '[data-testid="project-action-guide"]'
              );
              if (guide) {
                bringWorkspaceControlIntoView(guide);
                guide.focus({ preventScroll: true });
              }
            }}
            type="button"
          >
            {locale.startsWith("zh") ? "行动指南" : "Action Guide"}
          </button>
        ) : null}
        <button
          aria-label={workbenchCopy.refresh}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:opacity-50"
          disabled={
            journeyLoad.status === "loading" || journeyLoad.status === "idle"
          }
          onClick={onRefresh}
          type="button"
        >
          <RefreshCw aria-hidden="true" className="size-4" />
        </button>
        {dedicatedStudentTask && (
          <div className="w-full" data-testid="student500-save-action-slot" />
        )}
      </header>
      {journeyLoad.status === "ready" && journeyLoad.refreshFailed ? (
        <div className="px-3 py-2 text-sm text-amber-900">
          <output>
            {locale.startsWith("zh")
              ? "项目进度暂时无法更新。"
              : "Project progress could not be refreshed."}{" "}
          </output>
          <button className="underline" onClick={onRefresh} type="button">
            {locale.startsWith("zh") ? "重试" : "Try again"}
          </button>
        </div>
      ) : null}
      {projectView !== "home" && journey ? (
        <div
          className="min-h-0 flex-1 overflow-y-auto p-3 xl:overscroll-y-contain"
          data-testid="project-task-existing-workspace"
          ref={formRegion}
        >
          {journey.project.id !== projectId ? (
            <p
              className="rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-950"
              role="alert"
            >
              {workbenchCopy.targetUnavailable}
            </p>
          ) : journey.project.status === "closed" ? (
            <p className="rounded-lg bg-slate-100 p-3 text-sm leading-6 text-slate-700">
              {journeyCopy.closedMessage}
            </p>
          ) : (
            <>
              {checkingSuccess}
              {navigationFeedback}
              {businessTargetId === undefined ||
              businessTargetId === selectedNode?.targetId
                ? guidance
                : null}
              {dedicatedStudentTask ? null : (
                <button
                  className="mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  disabled={navigationBusy}
                  onClick={onReturnToTarget}
                  type="button"
                >
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 rotate-180"
                  />
                  {workbenchCopy.selectedTarget}
                </button>
              )}
              {!dedicatedStudentTask &&
              selectedNode &&
              (businessTargetId === undefined ||
                businessTargetId === selectedNode.targetId) &&
              ((selectedNode.kind === "school_application" &&
                projectView === "applications") ||
                (selectedNode.kind === "student500_application" &&
                  projectView === "student500")) ? (
                <ServiceDisclosure
                  commercialPreparationCopy={commercialPreparationCopy}
                  journey={journey}
                  journeyCopy={journeyCopy}
                  key={`${projectId}:${selectedNode.id}`}
                  locale={locale}
                  node={selectedNode}
                  onBusinessSaved={onBusinessSaved}
                  onMutation={onMutation ?? onRefresh}
                  projectId={projectId}
                  workbenchCopy={workbenchCopy}
                />
              ) : null}
              {children}
            </>
          )}
        </div>
      ) : (
        <div
          className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 xl:overscroll-y-contain"
          ref={formRegion}
        >
          {discoveryEntry}
          {researchFeedback ? (
            <output className="block text-xs text-slate-700">
              {researchFeedback}
            </output>
          ) : null}
          {courseWorkspace}
          {guidance}
          {navigationFeedback}
          {checkingSuccess}
          {journeyLoad.status === "idle" || journeyLoad.status === "loading" ? (
            <p
              aria-busy="true"
              className="text-sm leading-6 text-slate-600"
              data-testid="project-task-loading"
            >
              {journeyCopy.loading}
            </p>
          ) : journeyLoad.status === "failed" ? (
            <p
              className="rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-950"
              data-testid="project-task-unavailable"
              role="alert"
            >
              {journeyLoad.reason === "unauthorized"
                ? journeyCopy.unauthorized
                : journeyLoad.reason === "not_found"
                  ? journeyCopy.notFound
                  : journeyLoad.reason === "invalid_response"
                    ? journeyCopy.invalidResponse
                    : journeyLoad.reason === "network_error"
                      ? journeyCopy.networkError
                      : journeyCopy.unavailable}
            </p>
          ) : journey === null ? (
            <p className="text-sm leading-6 text-amber-950" role="alert">
              {workbenchCopy.targetUnavailable}
            </p>
          ) : journey.project.id !== projectId ? (
            <p className="text-sm leading-6 text-amber-950" role="alert">
              {workbenchCopy.targetUnavailable}
            </p>
          ) : selectedWorkflowTask?.stepKey === "project_goal" ? (
            <ProjectGoalPanel
              busy={navigationBusy}
              journey={journey}
              key={`${journey.project.id}:${journey.project.revision}`}
              locale={locale}
              onOpenWorkspace={onOpenWorkspace}
              onSaved={onGoalSaved ?? onRefresh}
            />
          ) : (
            <div
              className="space-y-3"
              data-testid="project-task-workflow-context"
            >
              {selectedWorkflowTaskId !== null &&
              effectiveTask?.status === "unavailable" ? (
                <p
                  className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-950"
                  data-testid="project-workflow-task-selection-unavailable"
                  role="alert"
                >
                  {workbenchCopy.targetUnavailable}
                </p>
              ) : (
                <ProjectWorkflowTaskDetails
                  journey={journey}
                  journeyCopy={journeyCopy}
                  locale={locale}
                  task={selectedWorkflowTask}
                />
              )}
              <SelectedMatterDetails
                journey={journey}
                journeyCopy={journeyCopy}
                locale={locale}
                navigationBusy={
                  navigationBusy ||
                  (selectedWorkflowTaskId !== null &&
                    effectiveTask?.status === "unavailable")
                }
                node={selectedNode}
                onMutation={onMutation ?? onRefresh}
                onOpenWorkspace={onOpenWorkspace}
                workbenchCopy={workbenchCopy}
              />
              {selectedWorkflowTask ? (
                <ProjectActionProposalPanel
                  aiActionSuggestion={
                    boundSuggestionMatchesTask({
                      suggestion: aiActionSuggestion,
                      projectId,
                      chatId: chatId ?? null,
                      task: selectedWorkflowTask,
                    })
                      ? aiActionSuggestion
                      : null
                  }
                  chatId={chatId ?? null}
                  key={projectActionProposalContextKey({
                    chatId: chatId ?? null,
                    projectId,
                    task: selectedWorkflowTask,
                  })}
                  locale={locale}
                  onApplied={(targetId) => {
                    if (
                      onBusinessSaved &&
                      (selectedWorkflowTask.targetKind ===
                        "school_application" ||
                        selectedWorkflowTask.targetKind ===
                          "student500_application")
                    ) {
                      onBusinessSaved({
                        kind: selectedWorkflowTask.targetKind,
                        targetId,
                        operation: "details",
                      });
                    } else {
                      (onMutation ?? onRefresh)();
                    }
                  }}
                  projectId={projectId}
                  task={selectedWorkflowTask}
                />
              ) : null}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function ProjectWorkbenchHeader({
  journeyLoad,
  locale,
  navigationBusy,
  onRefresh,
  onSelectGoal,
  project,
  projectId,
  selectedNodeId,
  mobileSurface,
  onMobileSurfaceChange,
  workbenchCopy,
  journeyCopy,
}: {
  enabledSections: Record<
    "applications" | "admissions" | "student500",
    boolean
  >;
  journeyLoad: ProjectJourneyClientLoad;
  locale: string;
  navigationBusy: boolean;
  onRefresh: () => void;
  onSelectNode: (nodeId: string) => void;
  onSelectGoal?: () => void;
  project: ProjectEntryProject | null;
  projectId: string;
  selectedNodeId: string | null;
  mobileSurface: "chat" | "task";
  onMobileSurfaceChange: (surface: "chat" | "task") => void;
  onSelectView: (view: ProjectWorkspaceView) => void;
  workbenchCopy: ProjectWorkbenchCopy;
  journeyCopy: ProjectJourneyCopy;
}) {
  const [progressOpen, setProgressOpen] = useState(false);
  const selected =
    journeyLoad.status === "ready"
      ? projectWorkbenchNodeById(journeyLoad.journey, selectedNodeId)
      : null;
  const title = project?.displayName?.trim() || workbenchCopy.unnamedProject;
  const selectedContext = selected ? nodeTitle(selected, journeyCopy) : null;
  const goalCopy = projectGoalCopy(locale);
  const isReady =
    journeyLoad.status === "ready" &&
    journeyLoad.journey.project.id === projectId;
  const workflowCopy = getProjectWorkflowCopy(locale);
  const projectStatus = isReady
    ? journeyLoad.journey.project.status === "closed"
      ? workbenchCopy.closedStatus
      : workbenchCopy.activeStatus
    : journeyLoad.status === "failed"
      ? journeyCopy.unavailable
      : journeyCopy.loading;
  const workflowProgress = isReady
    ? journeyLoad.journey.workflowProjection.progress
    : null;

  return (
    <>
      <header
        className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:px-4 xl:min-h-[84px] xl:px-5"
        data-testid="project-workbench-header"
      >
        <div className="flex min-w-0 flex-col gap-2 xl:min-h-[64px] xl:flex-row xl:items-center xl:justify-between xl:gap-6">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <FolderKanban
                aria-hidden="true"
                className="size-5 shrink-0 text-blue-800"
              />
              <h1
                className="min-w-0 flex-1 line-clamp-2 break-normal text-base font-semibold text-slate-950 sm:text-lg xl:line-clamp-1 xl:text-xl"
                title={title}
              >
                {title}
              </h1>
              <span
                className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${isReady && journeyLoad.journey.project.status === "closed" ? "bg-slate-100 text-slate-700" : "bg-blue-50 text-blue-900"}`}
              >
                {projectStatus}
              </span>
            </div>
            {isReady ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700">
                <span>
                  {goalCopy.title}:{" "}
                  {projectGoalLabel(
                    journeyLoad.journey.project.purpose,
                    locale
                  )}
                </span>
                {onSelectGoal && journeyLoad.journey.project.canEditGoal ? (
                  <button
                    className="min-h-7 font-semibold text-blue-900 underline"
                    disabled={navigationBusy}
                    onClick={onSelectGoal}
                    type="button"
                  >
                    {journeyLoad.journey.project.purpose.state === "recorded"
                      ? goalCopy.change
                      : goalCopy.choose}
                  </button>
                ) : null}
              </div>
            ) : null}
            {selectedContext ? (
              <p
                className="mt-0.5 truncate text-xs leading-4 text-slate-600"
                title={selectedContext}
              >
                {selectedContext}
              </p>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 xl:shrink-0 xl:flex-nowrap xl:justify-end">
            {workflowProgress ? (
              <ProjectWorkflowProgressSummary
                compact
                locale={locale}
                progress={workflowProgress}
              />
            ) : (
              <p className="text-xs font-semibold text-slate-800">
                {workbenchCopy.progressNotDetermined}
              </p>
            )}
            <button
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-blue-700 bg-white px-2 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 sm:px-3"
              data-testid="view-project-progress"
              onClick={() => setProgressOpen(true)}
              type="button"
            >
              <FolderKanban aria-hidden="true" className="size-4" />
              {workbenchCopy.viewProgress}
            </button>
          </div>
        </div>
        <fieldset className="mt-2 flex min-w-0 gap-2 border-0 p-0 xl:hidden">
          <legend className="sr-only">{workbenchCopy.panelTitle}</legend>
          <button
            aria-controls="project-chat-region"
            aria-pressed={mobileSurface === "chat"}
            className={`min-h-10 flex-1 rounded-lg border px-3 text-sm font-semibold ${mobileSurface === "chat" ? "border-blue-700 bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700"}`}
            data-testid="project-mobile-chat-tab-label"
            onClick={() => onMobileSurfaceChange("chat")}
            type="button"
          >
            {workbenchCopy.chatTab}
          </button>
          <button
            aria-controls="project-task-region"
            aria-pressed={mobileSurface === "task"}
            className={`min-h-10 flex-1 rounded-lg border px-3 text-sm font-semibold ${mobileSurface === "task" ? "border-blue-700 bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700"}`}
            data-testid="project-mobile-task-tab-label"
            onClick={() => onMobileSurfaceChange("task")}
            type="button"
          >
            {workbenchCopy.taskTab}
          </button>
        </fieldset>
      </header>

      <Dialog onOpenChange={setProgressOpen} open={progressOpen}>
        <DialogContent className="max-h-[92dvh] w-[min(96vw,1500px)] max-w-[1500px] overflow-hidden p-3 sm:p-5">
          <DialogHeader className="pr-10">
            <DialogTitle>{workflowCopy.progressTitle}</DialogTitle>
            <DialogDescription>
              {
                workflowCopy.coverage[
                  workflowProgress?.coverage ?? "unavailable"
                ]
              }
            </DialogDescription>
          </DialogHeader>
          <div
            className="min-h-0 overflow-y-auto pr-1"
            data-testid="project-progress-details"
          >
            {journeyLoad.status === "ready" && isReady ? (
              <div className="space-y-6">
                <ProjectPreparationProgress
                  journey={journeyLoad.journey}
                  locale={locale}
                />
                <ProjectWorkflowProgressDetails
                  locale={locale}
                  projection={journeyLoad.journey.workflowProjection}
                />
              </div>
            ) : journeyLoad.status === "failed" ? (
              <div
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"
                role="alert"
              >
                {journeyLoad.reason === "unauthorized"
                  ? journeyCopy.unauthorized
                  : journeyLoad.reason === "not_found"
                    ? journeyCopy.notFound
                    : journeyLoad.reason === "invalid_response"
                      ? journeyCopy.invalidResponse
                      : journeyLoad.reason === "network_error"
                        ? journeyCopy.networkError
                        : journeyCopy.unavailable}
                <button
                  className="ml-3 font-semibold underline"
                  onClick={onRefresh}
                  type="button"
                >
                  {journeyCopy.refresh}
                </button>
              </div>
            ) : (
              <p aria-busy="true" className="p-4 text-sm text-slate-700">
                {journeyCopy.loading}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
