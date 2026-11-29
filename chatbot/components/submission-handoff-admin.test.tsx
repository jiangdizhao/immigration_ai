import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SubmissionHandoffAdmin } from "./submission-handoff-admin";

test("handoff admin starts with scope inputs and no client-granted authority", () => {
  const markup = renderToStaticMarkup(<SubmissionHandoffAdmin />);
  assert.match(markup, /Internal handoff and external observations/u);
  assert.match(markup, /Project ID/u);
  assert.match(markup, /School Application ID/u);
  assert.match(markup, /Load authorized state/u);
  assert.match(markup, /never sends, submits, or verifies external materials/u);
  assert.doesNotMatch(markup, /name="recipientUserId"/u);
  assert.doesNotMatch(markup, /name="provenance"/u);
  assert.doesNotMatch(markup, /provider_verified/u);
  assert.doesNotMatch(markup, /data-testid="submission-handoff-admin-state"/u);
});
