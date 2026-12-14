import assert from "node:assert/strict";
import test from "node:test";
import baseline from "./requirements-baseline.json";
import type { PreparationCheck } from "./optimization-contracts";
import { navigationCheck } from "./navigation-status";

const check = (): PreparationCheck =>
  ({
    applicationRevision: 2,
    detailsRevision: 1,
    evidence: [],
    requirements: baseline.requirements.map((r) => ({
      id: r.id,
      applicability: "applicable",
    })),
    findings: [],
    startedSteps: ["student500_study"],
    positiveChecks: baseline.requirements.map((r) => ({
      id: r.id,
      step: r.step,
      requirementId: r.id,
      kind: "confirmed_information",
    })),
    topicStates: Object.fromEntries(
      Object.keys(baseline.sources).map((s) => [s, "checked"])
    ),
  }) as unknown as PreparationCheck;
test("navigation distinguishes missing, issue, current and unavailable checks", () => {
  const c = check();
  assert.equal(navigationCheck(c).student500_study.status, "complete");
  c.findings = [
    {
      id: "x",
      step: "student500_study",
      classification: "issue",
      action: "Correct the date",
      basis: "",
      fields: [],
      fingerprint: "x",
    },
  ];
  assert.equal(navigationCheck(c).student500_study.status, "correction");
  c.findings[0].classification = "missing";
  assert.equal(navigationCheck(c).student500_study.status, "in_progress");
  c.applicationRevision = 1;
  c.detailsRevision = 0;
  c.startedSteps = [];
  assert.equal(navigationCheck(c).student500_study.status, "not_started");
  c.findings = [];
  c.topicStates = {};
  assert.equal(navigationCheck(c).student500_study.status, "review");
  assert.equal(navigationCheck(null).student500_study.status, "review");
});
test("unknown applicability cannot be green", () => {
  const c = check();
  c.requirements = c.requirements.map((r) => ({
    ...r,
    applicability: "unknown",
  }));
  assert.equal(navigationCheck(c).student500_study.status, "review");
});
test("pending, failed and stale sources never produce a completed step", () => {
  for (const state of [
    "queued",
    "checking",
    "failed",
    "stale",
    "review_required",
  ]) {
    const c = check();
    c.topicStates = Object.fromEntries(
      Object.keys(baseline.sources).map((s) => [s, state])
    );
    assert.equal(navigationCheck(c).student500_study.status, "review", state);
  }
});
