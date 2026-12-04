import { z } from "zod";

export const PROJECT_GOALS = [
  "school",
  "student_500",
  "school_and_student_500",
  "undecided",
] as const;

export const projectGoalSchema = z.enum(PROJECT_GOALS);
export type ProjectGoal = z.infer<typeof projectGoalSchema>;

export const projectPurposeSchema = z.discriminatedUnion("state", [
  z
    .object({
      state: z.literal("unknown"),
      reasonCode: z.literal("project_purpose_not_recorded"),
    })
    .strict(),
  z
    .object({
      state: z.literal("recorded"),
      goal: projectGoalSchema,
    })
    .strict(),
]);

export type ProjectPurpose = z.infer<typeof projectPurposeSchema>;
