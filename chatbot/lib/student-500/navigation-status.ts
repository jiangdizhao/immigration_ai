import { STUDENT_500_WORKSPACE_STEPS } from "@/lib/projects/stage-keys";
import type {
  PreparationCheck,
  RequirementBundle,
} from "./optimization-contracts";
import baseline from "./requirements-baseline.json";

export type NavigationCheckStatus =
  | "not_started"
  | "in_progress"
  | "correction"
  | "complete"
  | "review";
export type NavigationCheck = Record<
  string,
  { status: NavigationCheckStatus; action?: string }
>;

/** A display projection of the same preparation check, never an eligibility decision. */
export function navigationCheck(
  check: PreparationCheck | null
): NavigationCheck {
  const bundle = baseline as RequirementBundle;
  return Object.fromEntries(
    STUDENT_500_WORKSPACE_STEPS.map((step) => {
      if (!check) return [step, { status: "review" }];
      const findings = check.findings.filter((f) => f.step === step);
      const issue = findings.find((f) => f.classification === "issue");
      const missing = findings.find((f) => f.classification === "missing");
      const review = findings.find((f) => f.classification === "review");
      const definitions = bundle.requirements.filter((r) => r.step === step);
      const requirements = definitions.map((d) =>
        check.requirements.find((r) => r.id === d.id)
      );
      const applicable = definitions.filter(
        (_, i) => requirements[i]?.applicability === "applicable"
      );
      const uncertain = requirements.some(
        (r) => !r || r.applicability === "unknown"
      );
      const stale = applicable.some((r) =>
        r.sources.some((source) => check.topicStates[source] !== "checked")
      );
      const started = check.startedSteps?.includes(step) ?? false;
      const completed = applicable.every((r) =>
        (check.positiveChecks ?? []).some(
          (p) =>
            p.requirementId === r.id &&
            (p.kind === "confirmed_information" ||
              p.kind === "consistent_field" ||
              p.kind === "rule_comparison")
        )
      );
      if (issue) return [step, { status: "correction", action: issue.action }];
      if (missing)
        return [
          step,
          {
            status: started ? "in_progress" : "not_started",
            action: missing.action,
          },
        ];
      if (review || uncertain || stale || !applicable.length || !completed)
        return [
          step,
          {
            status: "review",
            action:
              review?.action ??
              requirements.find((r) => r?.question)?.question?.[0],
          },
        ];
      return [step, { status: "complete" }];
    })
  );
}

// A poll can finish after Save and Check refreshed the rail. Invalidate only
// when a new authorized evidence snapshot reaches the current workspace.
export function evidenceRefreshKey(
  endpoint: string,
  applicationRevision: number,
  detailsRevision: number,
  check: PreparationCheck | null
) {
  if (
    !check ||
    check.applicationRevision !== applicationRevision ||
    check.detailsRevision !== detailsRevision
  )
    return null;
  return {
    endpoint,
    applicationRevision,
    detailsRevision,
    evidence: JSON.stringify(
      check.evidence
        .map((e) => [
          e.assetId,
          e.versionId,
          e.runId,
          e.authorization,
          e.uploadState,
          e.verificationState,
          e.requirementIds,
        ])
        .sort()
    ),
  };
}
type Snapshot = NonNullable<ReturnType<typeof evidenceRefreshKey>>;
export function shouldRefreshEvidence(
  previous: Snapshot | null,
  current: Snapshot
) {
  return (
    previous !== null &&
    previous.endpoint === current.endpoint &&
    current.applicationRevision >= previous.applicationRevision &&
    current.detailsRevision >= previous.detailsRevision &&
    previous.evidence !== current.evidence
  );
}
