import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import type { student500PreparationComparison } from "./preparation-comparison";
import type { RequirementParameters } from "./requirement-parameters";

export type Applicability = "applicable" | "not_applicable" | "unknown";
export type RequirementBundle = {
  version: string;
  reviewedOn: string;
  sources: Record<string, { title: string; url: string }>;
  requirements: {
    id: string;
    step: Student500WorkspaceStep;
    title: string;
    information: string;
    evidence: string;
    condition: string;
    sources: string[];
  }[];
};
export type WorkingDraft = {
  actorUserId: string;
  projectId: string;
  applicationKey: string;
  applicationId: string | null;
  kind: "basic" | "preparation" | "gs" | "chat";
  step: Student500WorkspaceStep;
  revision: number;
  baseVersion: string;
  operationId: string;
  acknowledgedAt: string;
  content: Record<string, unknown> | null;
};
export type Finding = {
  id: string;
  step: Student500WorkspaceStep;
  classification: "missing" | "issue" | "review";
  fields: string[];
  basis: string;
  action: string;
  fingerprint: string;
};
export type PositivePreparationCheck = {
  id: string;
  step: Student500WorkspaceStep;
  requirementId: string;
  kind:
    | "evidence_provided"
    | "supported_field"
    | "consistent_field"
    | "confirmed_information"
    | "rule_comparison";
  field?: string;
  value?: string;
  documentName?: string | null;
  versionId?: string;
};
export type PreparationCheck = {
  gsReadiness: import("./preparation/gs-readiness").GsReadiness;
  parameters: RequirementParameters;
  comparison: ReturnType<typeof student500PreparationComparison>;
  identity: string;
  checkedAt: string;
  applicationRevision: number;
  detailsRevision: number;
  ruleVersion: string;
  refreshState: string;
  topicStates: Record<string, string>;
  evidence: {
    assetId: string;
    versionId: string;
    category: string;
    displayName?: string | null;
    authorization: string;
    uploadState?: string;
    verificationState?: string;
    runId?: string | null;
    requirementIds?: string[];
  }[];
  requirements: {
    id: string;
    step: Student500WorkspaceStep;
    applicability: Applicability;
    guidance: string;
    question?: [string, string];
    example?: [string, string];
    evidenceState:
      | "unavailable"
      | "processing"
      | "no_ai"
      | "linked"
      | "provided"
      | "none"
      | "not_applicable";
  }[];
  positiveChecks: PositivePreparationCheck[];
  startedSteps: Student500WorkspaceStep[];
  findings: Finding[];
};
