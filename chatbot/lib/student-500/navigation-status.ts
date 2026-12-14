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
        return [step, { status: "review", action: review?.action }];
      return [step, { status: "complete" }];
    })
  );
}
