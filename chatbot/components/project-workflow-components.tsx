"use client";

import type { ProjectJourney } from "@/lib/workspace/project-journey";
import { getProjectWorkflowCopy } from "@/lib/workspace/project-workflow-copy";
import type {
  ProjectProgressV1,
  ProjectWorkflowProjectionV1,
  WorkflowTaskProjectionV1,
} from "@/lib/workspace/project-workflows";
import type { WorkspaceCopy } from "@/lib/workspace-copy";

function taskStatus(task: WorkflowTaskProjectionV1, locale: string) {
  const copy = getProjectWorkflowCopy(locale);
  return task.applicability === "applicable"
    ? copy.progress[task.progress]
    : copy.applicability[task.applicability];
}

export function ProjectWorkflowStepList({
  locale,
  onSelectTask,
  selectedTaskId,
  tasks,
}: {
  locale: string;
  onSelectTask: (taskId: string) => void;
  selectedTaskId: string | null;
  tasks: readonly WorkflowTaskProjectionV1[];
}) {
  const copy = getProjectWorkflowCopy(locale);
  if (!tasks.length) {
    return null;
  }
  return (
    <ol
      aria-label={copy.railHeading}
      className="space-y-1"
      data-testid="project-workflow-step-list"
    >
      {tasks.map((task) => (
        <li key={task.taskId}>
          <button
            aria-pressed={selectedTaskId === task.taskId}
            className={`w-full rounded-lg border px-2 py-1.5 text-left ${selectedTaskId === task.taskId ? "border-blue-700 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
            data-testid="project-workflow-step"
            onClick={() => onSelectTask(task.taskId)}
            type="button"
          >
            <span className="block text-xs font-semibold text-slate-900">
              {copy.stepTitles[task.stepKey]}
            </span>
            <span className="block text-xs text-slate-600">
              {taskStatus(task, locale)}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function ProjectWorkflowTaskDetails({
  locale,
  task,
}: {
  journey: ProjectJourney;
  journeyCopy: WorkspaceCopy["projectEntry"]["projectJourney"];
  locale: string;
  task: WorkflowTaskProjectionV1 | null;
}) {
  const copy = getProjectWorkflowCopy(locale);
  if (!task) {
    return <p className="text-xs text-slate-600">{copy.selectStep}</p>;
  }
  const reasons = [
    ...new Set(
      task.reasonCodes.map((code) => copy.reasons[code] ?? copy.genericReason)
    ),
  ];
  return (
    <section
      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
      data-testid="project-workflow-task-details"
    >
      <h3 className="text-sm font-semibold text-slate-950">
        {copy.stepTitles[task.stepKey]}
      </h3>
      <p className="text-xs leading-5 text-slate-600">
        {copy.stepDescriptions[task.stepKey]}
      </p>
      <p className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">
        {taskStatus(task, locale)}
      </p>
      {reasons.length > 0 ? (
        <ul className="space-y-1 text-xs leading-5 text-slate-600">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function ProjectWorkflowProgressSummary({
  compact = false,
  progress,
  locale,
}: {
  compact?: boolean;
  progress: ProjectProgressV1;
  locale: string;
}) {
  const zh = locale.startsWith("zh");
  const text =
    progress.coverage === "complete" && progress.knownApplicableTotal === 0
      ? zh
        ? "尚无已记录的申请进展"
        : "No application progress recorded yet"
      : progress.coverage === "complete"
        ? zh
          ? "查看已记录的进展"
          : "View recorded progress"
        : progress.coverage === "partial"
          ? zh
            ? "部分进展可查看"
            : "Some progress is available"
          : zh
            ? "进展暂不可用"
            : "Progress is unavailable";
  return (
    <output
      aria-live="polite"
      className={
        compact
          ? "rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-700"
          : "rounded-lg bg-slate-50 p-3 text-sm text-slate-700"
      }
      data-testid="project-workflow-progress-summary"
      data-variant={compact ? "compact" : "detailed"}
    >
      {text}
    </output>
  );
}

export function ProjectWorkflowProgressDetails({
  projection,
  locale,
}: {
  projection: ProjectWorkflowProjectionV1;
  locale: string;
}) {
  const copy = getProjectWorkflowCopy(locale);
  const completed = projection.tasks.filter(
    (task) =>
      task.applicability === "applicable" && task.progress === "completed"
  );
  const next = projection.tasks.filter(
    (task) =>
      task.applicability === "applicable" &&
      [
        "not_started",
        "in_progress",
        "needs_information",
        "waiting",
        "blocked",
      ].includes(task.progress)
  );
  const zh = locale.startsWith("zh");
  return (
    <section
      className="space-y-3"
      data-testid="project-workflow-progress-details"
    >
      <ProjectWorkflowProgressSummary
        locale={locale}
        progress={projection.progress}
      />
      {[
        { title: zh ? "已完成" : "Completed", tasks: completed },
        { title: zh ? "可继续的工作" : "Work to continue", tasks: next },
      ].map((group) =>
        group.tasks.length ? (
          <div key={group.title}>
            <h3 className="text-sm font-semibold">{group.title}</h3>
            <ul className="space-y-1">
              {group.tasks.map((task) => (
                <li
                  className="rounded-lg bg-slate-50 p-2 text-xs"
                  key={task.taskId}
                >
                  {copy.stepTitles[task.stepKey]} · {taskStatus(task, locale)}
                </li>
              ))}
            </ul>
          </div>
        ) : null
      )}
    </section>
  );
}
