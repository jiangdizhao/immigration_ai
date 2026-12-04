import { z } from "zod";
import { type ProjectGoal, projectGoalSchema } from "../projects/project-goal";

const projectGoalReadback = z.object({
  project: z.object({
    id: z.string(),
    goal: projectGoalSchema,
    revision: z.number().int().positive().safe(),
  }),
  replayed: z.boolean(),
});

export type ProjectGoalSave = {
  projectId: string;
  expectedRevision: number;
  operationId: string;
  goal: ProjectGoal;
};

export async function saveProjectGoal(input: ProjectGoalSave, send = fetch) {
  const { projectId, ...body } = input;
  try {
    const response = await send(
      `/api/projects/${encodeURIComponent(projectId)}/goal`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    if (response.status === 409) {
      return { kind: "conflict" } as const;
    }
    if (!response.ok) {
      return { kind: "unavailable" } as const;
    }
    const result = projectGoalReadback.safeParse(await response.json());
    if (!result.success || result.data.project.id !== projectId) {
      return { kind: "unavailable" } as const;
    }
    const { project, replayed } = result.data;
    if (
      (replayed && project.revision <= body.expectedRevision) ||
      (!replayed &&
        (project.revision !== body.expectedRevision + 1 ||
          project.goal !== body.goal))
    ) {
      return { kind: "unavailable" } as const;
    }
    return { kind: "saved", project } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
