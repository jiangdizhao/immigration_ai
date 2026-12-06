"use client";

import { useId, useRef, useState } from "react";
import { PROJECT_GOALS, projectGoalSchema } from "@/lib/projects/project-goal";
import {
  type ProjectGoalSave,
  saveProjectGoal,
} from "@/lib/workspace/project-goal-client";
import {
  projectGoalCopy,
  projectGoalLabel,
  projectPreparationOrder,
} from "@/lib/workspace/project-goal-presentation";
import type { ProjectJourney } from "@/lib/workspace/project-journey";
import type { ProjectWorkspaceView } from "@/lib/workspace/project-workspace-view";

const sourceForView = {
  applications: "schoolApplications",
  admissions: "schoolAdmissions",
  student500: "student500",
} as const;

export function ProjectGoalPanel({
  journey,
  locale,
  busy,
  onSaved,
  onOpenWorkspace,
}: {
  journey: ProjectJourney;
  locale: string;
  busy: boolean;
  onSaved: (projectId: string, revision: number) => void;
  onOpenWorkspace: (view: ProjectWorkspaceView) => void;
}) {
  const { project } = journey;
  const copy = projectGoalCopy(locale);
  const selectId = useId();
  const current =
    project.purpose.state === "recorded" ? project.purpose.goal : "";
  const [choice, setChoice] = useState(current);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<"conflict" | "unavailable" | null>(null);
  const operation = useRef<ProjectGoalSave | null>(null);
  const inFlight = useRef(false);
  const canEdit = project.status === "active" && project.canEditGoal === true;

  async function save() {
    const goal = projectGoalSchema.safeParse(choice);
    if (
      !canEdit ||
      busy ||
      inFlight.current ||
      saved ||
      !goal.success ||
      goal.data === current
    ) {
      return;
    }
    if (operation.current?.goal !== goal.data) {
      operation.current = {
        projectId: project.id,
        expectedRevision: project.revision,
        operationId: crypto.randomUUID(),
        goal: goal.data,
      };
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    const result = await saveProjectGoal(operation.current);
    inFlight.current = false;
    setPending(false);
    if (result.kind === "saved") {
      setSaved(true);
      onSaved(result.project.id, result.project.revision);
    } else {
      setError(result.kind);
    }
  }

  const nextViews = projectPreparationOrder(project.purpose).filter((view) =>
    journey.sources.some(
      (source) =>
        source.key === sourceForView[view] && source.state === "available"
    )
  );

  return (
    <section
      aria-label={copy.title}
      className="space-y-3 rounded-xl border border-slate-200 p-3"
    >
      <h3 className="text-sm font-semibold text-slate-950">{copy.title}</h3>
      {canEdit ? (
        <form
          className="space-y-2"
          onSubmit={async (event) => {
            event.preventDefault();
            await save();
          }}
        >
          <label className="block text-xs text-slate-700" htmlFor={selectId}>
            {copy.prompt}
          </label>
          <select
            className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
            data-testid="project-goal-choice"
            disabled={busy || pending || saved}
            id={selectId}
            onChange={(event) =>
              setChoice(projectGoalSchema.parse(event.target.value))
            }
            value={choice}
          >
            <option disabled value="">
              {copy.choose}
            </option>
            {PROJECT_GOALS.map((goal) => (
              <option key={goal} value={goal}>
                {copy.labels[goal]}
              </option>
            ))}
          </select>
          <button
            className="min-h-9 rounded-md bg-blue-900 px-3 text-xs font-semibold text-white disabled:opacity-50"
            disabled={
              busy ||
              pending ||
              saved ||
              !choice ||
              choice === current ||
              error === "conflict"
            }
            type="submit"
          >
            {pending || saved ? copy.saving : copy.save}
          </button>
          {error ? (
            <p className="text-xs text-amber-950" role="alert">
              {error === "conflict" ? copy.conflict : copy.failed}
            </p>
          ) : null}
        </form>
      ) : (
        <p className="text-sm text-slate-700">
          {projectGoalLabel(project.purpose, locale)}
        </p>
      )}
      {project.status === "active" ? (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <h4 className="text-xs font-semibold text-slate-900">{copy.next}</h4>
          {project.purpose.state === "unknown" ||
          project.purpose.goal === "undecided" ? (
            <p className="text-xs text-slate-700">{copy.planning}</p>
          ) : null}
          {nextViews.map((view) => (
            <button
              className="block min-h-9 text-left text-xs font-medium text-blue-900 underline"
              disabled={busy || pending || saved}
              key={view}
              onClick={() => onOpenWorkspace(view)}
              type="button"
            >
              {copy.actions[view]}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
