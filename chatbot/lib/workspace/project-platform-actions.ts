import { z } from "zod";
import type { ProjectContextPacket } from "@/lib/projects/project-context";
import {
  type Guidance,
  projectGuidance,
  recommendedProjectGuidance,
} from "./project-guidance";
import type { ProjectJourney } from "./project-journey";

export const boundProjectNavigationSchema = z
  .object({
    key: z.string().min(1).max(180),
    projectId: z.string().uuid(),
    chatId: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    version: z.string().max(640),
  })
  .strict();

export type BoundProjectNavigation = z.infer<
  typeof boundProjectNavigationSchema
>;

const supportedControls = new Set([
  "course-research-workspace",
  "admissions-application",
  "admissions-detail",
  "admissions-draft",
  "admissions-prepare",
  "prep-draft-create",
  "prep-draft-editor",
  "prep-facts",
  "prep-snapshot-create",
  "prep-study-evidence",
  "school-application-edit-open",
  "school-application-build-package",
  "school-supporting-materials",
  "student500-create-open",
  "student500-edit-open",
  "student500-financial-open",
]);

export type ProjectPlatformAction = {
  key: string;
  version: string;
  guidance: Guidance & { destination: NonNullable<Guidance["destination"]> };
};

/** Builds navigation candidates from the same authorized projection as the Guide.
 * A provider never supplies a target or locator.
 */
export function projectPlatformActions(
  journey: ProjectJourney,
  activeTaskId?: string
): ProjectPlatformAction[] {
  const actions = new Map<string, ProjectPlatformAction>();
  function add(guidance: Guidance | null) {
    const destination = guidance?.destination;
    if (
      !guidance ||
      !destination?.control ||
      !(
        supportedControls.has(destination.control) ||
        destination.control.startsWith("school-reference-")
      )
    ) {
      return;
    }
    const node = journey.nodes.find((entry) => entry.id === destination.nodeId);
    if (destination.nodeId && (!node || node.progress === "archived")) {
      return;
    }
    const record = node?.record;
    const key = `${destination.view}:${node?.targetId ?? "project"}:${destination.control}`;
    if (!actions.has(key)) {
      actions.set(key, {
        key,
        version: JSON.stringify([
          record?.provenance.revision,
          node?.missingInformationCodes,
          record && "preparation" in record
            ? [
                record.preparation.state,
                record.preparation.drafts.at(-1)?.draftId,
                record.preparation.drafts.at(-1)?.stale,
                record.preparation.snapshots.at(-1)?.snapshotId,
                record.preparation.snapshots.at(-1)?.stale,
                record.preparation.schoolContext?.current,
              ]
            : null,
          record && "preparationVersion" in record
            ? [
                record.preparationVersion,
                record.preparationStale,
                record.preparationConfirmed,
              ]
            : null,
        ]),
        guidance: { ...guidance, destination },
      });
    }
  }

  const selected = journey.workflowProjection.tasks.find(
    (task) => task.taskId === activeTaskId
  );
  if (selected) {
    const node = journey.nodes.find(
      (entry) =>
        entry.targetId === selected.targetId &&
        entry.targetKind === selected.targetKind
    );
    if (node) {
      add(projectGuidance(journey, node, selected));
    }
  }
  add(recommendedProjectGuidance(journey));
  const discovery = journey.workflowProjection.tasks.find(
    (task) =>
      task.targetKind === "project" &&
      task.stepKey === "school_discovery" &&
      task.applicability === "applicable"
  );
  if (discovery && journey.project.status === "active") {
    add({
      category: "start",
      title: ["Research courses in this conversation", "在当前对话中研究课程"],
      reason: [
        "Prepare a public course research question in the selected mode.",
        "使用所选模式准备公开课程研究问题。",
      ],
      destination: {
        view: "home",
        taskId: discovery.taskId,
        control: "course-research-workspace",
        openCourseChat: true,
      },
    });
  }
  for (const node of journey.nodes) {
    if (
      node.kind === "route_entry" ||
      !node.record ||
      node.progress === "archived"
    ) {
      continue;
    }
    add(projectGuidance(journey, node, null));
    if (node.kind === "student500_application") {
      for (const task of journey.workflowProjection.tasks.filter(
        (entry) =>
          entry.targetId === node.targetId &&
          entry.targetKind === node.targetKind &&
          [
            "visa_planning",
            "study_evidence_coe",
            "genuine_student_preparation",
            "financial_capacity",
            "pre_lodgement",
          ].includes(entry.stepKey)
      )) {
        add(projectGuidance(journey, node, task));
      }
    }
  }
  return Array.from(actions.values());
}

export function resolveProjectNavigation(
  binding: BoundProjectNavigation,
  journey: ProjectJourney,
  chatId: string
): ProjectPlatformAction | undefined {
  if (
    binding.projectId !== journey.project.id ||
    binding.chatId !== chatId ||
    binding.revision !== journey.project.revision
  ) {
    return undefined;
  }
  return projectPlatformActions(journey).find(
    (entry) => entry.key === binding.key && entry.version === binding.version
  );
}

/** A terminal, position-only selection is presentation metadata, not an action request. */
export function readProjectNavigationSelection(
  text: string,
  offered: readonly ProjectPlatformAction[],
  scope: { projectId: string; projectRevision: number; chatId: string }
): { text: string; navigation: BoundProjectNavigation | null } {
  const terminal = /(?:^|\n)\[\[project-action:([1-8])\]\]\s*$/u.exec(text);
  const tokens = text.match(/\[\[project-action:[^\]\r\n]*\]\]/gu);
  const clean = tokens
    ? text.replace(/\[\[project-action:[^\]\r\n]*\]\]/gu, "").trimEnd()
    : text;
  const action =
    terminal && tokens?.length === 1 && clean.trim()
      ? offered[Number(terminal[1]) - 1]
      : undefined;
  const parsed =
    action &&
    boundProjectNavigationSchema.safeParse({
      key: action.key,
      version: action.version,
      projectId: scope.projectId,
      revision: scope.projectRevision,
      chatId: scope.chatId,
    });
  return {
    text: clean,
    navigation: parsed?.success ? parsed.data : null,
  };
}

export function bindProjectNavigationAnswer(
  answer: string,
  packet: ProjectContextPacket | null,
  chatId: string | null | undefined
) {
  const scope = packet?.assistantContext?.project;
  if (!scope || !chatId || scope.id !== packet?.projectId) {
    return {
      text: answer
        .replace(/\[\[project-action:[^\]\r\n]*(?:\]\]|$)/gmu, "")
        .trimEnd(),
      navigation: null,
    };
  }
  return readProjectNavigationSelection(
    answer,
    packet.navigationCandidates ?? [],
    {
      projectId: scope.id,
      projectRevision: scope.revision,
      chatId,
    }
  );
}
