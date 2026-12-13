/**
 * Phase 13 M9-A — the closed vocabulary of Project workflow steps that may own a
 * persisted step conversation.
 *
 * This module is intentionally dependency-free so the same constants are used by
 * the database schema, the server route, the pure view layer and the client UI
 * without dragging Drizzle or server-only code into a browser bundle.
 *
 * The list is a *navigation* vocabulary, not a legal checklist: it names the real
 * workspace surfaces the product already has, and nothing here implies that a step
 * is required, complete, eligible or approved.
 */
export const STUDENT_500_CHAT_STAGES = [
  "student500_planning",
  "student500_study",
  "student500_english",
  "student500_finance",
  "student500_gs",
  "student500_other",
  "student500_review",
  "student500_package",
] as const;

export const STUDENT_500_WORKSPACE_STEPS = [
  ...STUDENT_500_CHAT_STAGES,
  "student500_identity",
  "student500_education",
] as const;

export type Student500WorkspaceStep =
  (typeof STUDENT_500_WORKSPACE_STEPS)[number];

export function isStudent500WorkspaceStep(
  value: string | null
): value is Student500WorkspaceStep {
  return STUDENT_500_WORKSPACE_STEPS.some((step) => value === step);
}

export const student500TaskStages = {
  visa_planning: "student500_planning",
  identity_contact_family: "student500_identity",
  education_employment_history: "student500_education",
  study_evidence_coe: "student500_study",
  english_evidence: "student500_english",
  financial_capacity: "student500_finance",
  genuine_student_preparation: "student500_gs",
  conditional_supporting_requirements: "student500_other",
  pre_lodgement: "student500_review",
  preparation_package: "student500_package",
} as const satisfies Record<string, Student500WorkspaceStep>;

export function student500WorkspaceStepForTask(
  step: string
): Student500WorkspaceStep | undefined {
  return Object.hasOwn(student500TaskStages, step)
    ? student500TaskStages[step as keyof typeof student500TaskStages]
    : undefined;
}

export function student500StageForTask(step: string) {
  const workspaceStep = student500WorkspaceStepForTask(step);
  // The existing persisted vocabulary has eight Student 500 Chat stages.
  // These related tasks keep distinct form and context identities in Planning's Chat.
  return workspaceStep === "student500_identity" ||
    workspaceStep === "student500_education"
    ? "student500_planning"
    : workspaceStep;
}

export const PROJECT_CONVERSATION_STAGE_KEYS = [
  "school_applications",
  "school_admissions",
  "student500",
  ...STUDENT_500_CHAT_STAGES,
] as const;

export type ProjectConversationStageKey =
  (typeof PROJECT_CONVERSATION_STAGE_KEYS)[number];

export function isProjectConversationStageKey(
  value: unknown
): value is ProjectConversationStageKey {
  return (
    typeof value === "string" &&
    (PROJECT_CONVERSATION_STAGE_KEYS as readonly string[]).includes(value)
  );
}
