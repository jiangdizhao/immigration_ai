import type { Student500Context } from "@/lib/student-500/contracts";
import type { PreparationCheck } from "@/lib/student-500/optimization-contracts";
import type { Student500PreparationDetails } from "@/lib/student-500/preparation-details";
import {
  stepFields,
  requirementBundle,
} from "@/lib/student-500/preparation-check";
import { navigationCheck } from "@/lib/student-500/navigation-status";
import { student500MissingFactCodes } from "@/lib/student-500/requirement-resolver";
import type { Student500WorkspaceStep } from "./stage-keys";

export const privatePreparationFields = new Set([
  "currentName",
  "previousNames",
  "passportNumber",
  "passportExpiry",
  "contactEmail",
  "contactPhone",
  "contactAddress",
  "representative",
]);

// Keep individual records intact inside the existing private preparation budget.
function bounded(lines: string[]) {
  let text = "";
  let omitted = 0;
  for (const line of lines) {
    if (text.length + line.length > 1150) {
      omitted++;
      continue;
    }
    text += line + "\n";
  }
  return text + (omitted ? omitted + " more records omitted" : "");
}

export function selectedTaskSummary(
  step: Student500WorkspaceStep,
  check: PreparationCheck,
  context: Student500Context,
  details: Student500PreparationDetails
) {
  const planning = step === "student500_planning";
  const all = step === "student500_package" || step === "student500_review";
  const rows = check.requirements.filter((r) => r.step === step);
  const actions = check.findings
    .filter((f) => all || f.step === step)
    .map((f) => f.classification + " " + f.id + ": " + f.action);
  const basics = student500MissingFactCodes(context).filter(
    (code) =>
      all ||
      {
        application_place: "student500_planning",
        as_of_date: "student500_planning",
        current_visa_subclass: "student500_planning",
        immigration_history: "student500_planning",
        applicant_age_band: "student500_planning",
        dependants: "student500_identity",
        study_evidence_route: "student500_study",
        linked_school_application: "student500_study",
        english_evidence: "student500_english",
        financial_evidence: "student500_finance",
        oshc_evidence: "student500_other",
      }[code] === step
  );
  const uncertain = rows
    .filter((r) => r.applicability === "unknown")
    .map((r) => r.question?.[0] ?? r.id);
  const review = requirementBundle.requirements
    .filter(
      (r) =>
        r.step === step &&
        rows.some(
          (row) => row.id === r.id && row.applicability === "applicable"
        ) &&
        r.sources.some((source) => check.topicStates[source] !== "checked")
    )
    .map((r) => r.id);
  const status = navigationCheck(check)[step];
  const keys = [
    ...(planning ? ["provider", "course", "courseStart", "courseEnd"] : []),
    ...(stepFields[step] ?? []),
  ];
  const facts = keys.flatMap((key) => {
    const v = details[key as keyof Student500PreparationDetails];
    if (!v || typeof v !== "string") return [];
    return [
      key +
        "=" +
        (privatePreparationFields.has(key)
          ? "recorded (private)"
          : JSON.stringify(
              v.length > 185 ? v.slice(0, 175) + "… [excerpt]" : v
            )),
    ];
  });
  if (planning)
    facts.unshift(
      JSON.stringify({
        place: context.applicationPlace,
        plannedDate: context.asOfDate,
        visaSubclass: context.currentVisaSubclass,
        history: context.historyDeclaration,
        ageBand: context.applicantAgeBand,
      })
    );
  if (step === "student500_identity")
    facts.unshift("Accompanying family: " + context.dependants);
  return {
    status: bounded([
      step +
        " | " +
        status.status +
        " | saved revision " +
        check.detailsRevision,
      ...basics.map((code) => "Missing: " + code),
      ...uncertain.map((q) => "Clarify: " + q),
      ...actions,
      ...(!basics.length && !uncertain.length && !actions.length
        ? ["No specific task gap identified in this check."]
        : []),
      ...(review.length
        ? [
            "Review current official requirements for " +
              review.join(", ") +
              ". This is not a missing file.",
          ]
        : []),
      ...rows.map(
        (r) => r.id + " " + r.applicability + " evidence=" + r.evidenceState
      ),
    ]),
    facts: bounded(facts),
  };
}
