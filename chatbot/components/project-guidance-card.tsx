import {
  type BusinessSave,
  currentBusinessSave,
  type GuidanceDestination,
  type GuidanceInteraction,
  projectGuidance,
  recommendedProjectGuidance,
} from "@/lib/workspace/project-guidance";
import type {
  ProjectJourney,
  ProjectJourneyNode,
} from "@/lib/workspace/project-journey";
import type { WorkflowTaskProjectionV1 } from "@/lib/workspace/project-workflows";

export function ProjectGuidanceCard({
  journey,
  node,
  task,
  locale,
  busy,
  saved,
  interaction,
  onNavigate,
}: {
  journey: ProjectJourney;
  node: ProjectJourneyNode | null;
  task: WorkflowTaskProjectionV1 | null;
  locale: string;
  busy: boolean;
  saved?: BusinessSave | null;
  interaction?: GuidanceInteraction;
  onNavigate: (destination: GuidanceDestination) => void;
}) {
  const language = locale.startsWith("zh") ? 1 : 0;
  const matchingSave = currentBusinessSave(journey, node, saved);
  const guidance = projectGuidance(journey, node, task, saved, interaction);
  const recommended =
    interaction?.view !== "documents" &&
    !interaction?.course &&
    (!matchingSave || matchingSave.operation === "details") &&
    journey.workflowProjection
      ? recommendedProjectGuidance(journey)
      : null;
  const showRecommended =
    recommended && recommended.title[0] !== guidance?.title[0];
  if (!guidance && !matchingSave && !recommended) {
    return null;
  }
  const heading = matchingSave
    ? language
      ? "已保存，继续准备"
      : "Saved. Continue preparation"
    : language
      ? "行动指南"
      : "Action Guide";
  return (
    <section
      aria-label={language ? "行动指南" : "Action Guide"}
      className="space-y-2.5 rounded-xl border border-sky-300 bg-sky-50 p-4 text-sm text-slate-900 shadow-sm"
      data-testid="project-action-guide"
      tabIndex={-1}
    >
      <p
        className="font-semibold text-sky-950"
        role={matchingSave ? "status" : undefined}
      >
        {heading}
      </p>
      {showRecommended ? (
        <aside
          className="space-y-1 border-b border-sky-200 pb-2"
          data-testid="project-next-action"
        >
          <p className="font-semibold">
            {language ? "项目下一步" : "Project next action"}
          </p>
          {recommended.destination ? (
            <button
              className="min-h-9 text-left font-semibold text-blue-900 underline disabled:opacity-50"
              disabled={busy}
              onClick={() => {
                if (recommended.destination) {
                  onNavigate(recommended.destination);
                }
              }}
              type="button"
            >
              {recommended.title[language]}
            </button>
          ) : (
            <p className="font-medium">{recommended.title[language]}</p>
          )}
          <p>{recommended.reason[language]}</p>
        </aside>
      ) : null}
      {guidance ? (
        <>
          {showRecommended ? (
            <p className="text-xs font-semibold">
              {language ? "当前事项" : "Current task"}
            </p>
          ) : null}
          <h3 className="text-lg font-bold leading-snug">
            {guidance.title[language]}
          </h3>
          {interaction?.course?.candidateLabel || node?.title ? (
            <p className="font-medium text-slate-700">
              {interaction?.course?.candidateLabel ??
                [node?.title, node?.subtitle].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <p className="leading-5">{guidance.reason[language]}</p>
          {guidance.destination ? (
            <button
              className="min-h-10 rounded-lg bg-blue-900 px-4 py-2 text-left font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-900 disabled:opacity-50"
              disabled={busy}
              onClick={() => {
                if (guidance.destination) {
                  onNavigate(guidance.destination);
                }
              }}
              type="button"
            >
              {guidance.title[language]}
            </button>
          ) : null}
          {[
            guidance.upload,
            guidance.alternative,
            guidance.parallel,
            guidance.returnToSchool,
            guidance.assistance,
          ].map((option) =>
            option ? (
              <div
                className="space-y-1 border-t border-sky-200 pt-2"
                key={option.label[0]}
              >
                <button
                  className="min-h-9 rounded-lg border border-blue-800 bg-white px-3 py-1.5 text-left font-semibold text-blue-950 hover:bg-blue-50 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => onNavigate(option.destination)}
                  type="button"
                >
                  {option.label[language]}
                </button>
                {option.description ? (
                  <p className="text-slate-700">
                    {option.description[language]}
                  </p>
                ) : null}
              </div>
            ) : null
          )}
        </>
      ) : null}
    </section>
  );
}
