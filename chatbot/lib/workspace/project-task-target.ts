import type { ActiveStepSelectionV1 } from "./active-step-context";
import type { ProjectWorkspaceView } from "./project-workspace-view";

type BusinessTarget = {
  kind: Exclude<ActiveStepSelectionV1["targetKind"], "project">;
  id: string;
};

export function businessKindForView(
  view: ProjectWorkspaceView
): BusinessTarget["kind"] | null {
  switch (view) {
    case "applications":
      return "school_application";
    case "admissions":
      return "school_admission_case";
    case "student500":
      return "student500_application";
    default:
      return null;
  }
}

/** The specialized view may only receive a business target from the active Project. */
export function businessTargetForSelection(
  projectId: string,
  selection: ActiveStepSelectionV1 | null
): BusinessTarget | null {
  if (
    !selection ||
    selection.projectId !== projectId ||
    selection.targetKind === "project"
  ) {
    return null;
  }
  return { kind: selection.targetKind, id: selection.targetId };
}
