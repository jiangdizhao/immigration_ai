import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROJECT_APPLICATION_PANEL_COMPONENTS,
  projectApplicationPanelKey,
} from "./application-panel-key";

test("Project application sibling panels have distinct stable keys per target", () => {
  const projectId = "project-123";
  const applicationId = "application-456";
  const keys = PROJECT_APPLICATION_PANEL_COMPONENTS.map((component) =>
    projectApplicationPanelKey(component, projectId, applicationId)
  );

  assert.equal(new Set(keys).size, PROJECT_APPLICATION_PANEL_COMPONENTS.length);
  assert.deepEqual(keys, [
    `school-submission-package:${projectId}:${applicationId}`,
    `school-submission-authorization:${projectId}:${applicationId}`,
    `student-500-preparation:${projectId}:${applicationId}`,
    `student-500-deep-preparation:${projectId}:${applicationId}`,
    `student-500-submission-package:${projectId}:${applicationId}`,
    `student-500-submission-authorization:${projectId}:${applicationId}`,
  ]);
});
