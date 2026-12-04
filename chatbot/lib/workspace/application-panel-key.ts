export const PROJECT_APPLICATION_PANEL_COMPONENTS = [
  "school-submission-package",
  "school-submission-authorization",
  "student-500-preparation",
  "student-500-deep-preparation",
  "student-500-submission-package",
  "student-500-submission-authorization",
] as const;

export type ProjectApplicationPanelComponent =
  (typeof PROJECT_APPLICATION_PANEL_COMPONENTS)[number];

export function projectApplicationPanelKey(
  component: ProjectApplicationPanelComponent,
  projectId: string,
  applicationId: string
) {
  return `${component}:${projectId}:${applicationId}`;
}
