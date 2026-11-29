import { z } from "zod";

export const STAFF_COPILOT_DRAFT_KINDS = [
  "missing_document_request",
  "student_follow_up",
  "preparation_guidance",
  "internal_handoff_summary",
  "escalation_recommendation",
] as const;

export const STAFF_COPILOT_LANES = [
  "needs_verification",
  "waiting_for_student",
  "response_received",
  "ready_for_team",
  "requires_escalation",
] as const;

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

export const staffCopilotDraftRequestSchema = z
  .object({
    assignmentId: uuid,
    kind: z.enum(STAFF_COPILOT_DRAFT_KINDS),
    language: z.enum(["en", "zh-CN", "bilingual"]).default("bilingual"),
  })
  .strict();

export type StaffCopilotDraftKind = (typeof STAFF_COPILOT_DRAFT_KINDS)[number];
export type StaffCopilotLane = (typeof STAFF_COPILOT_LANES)[number];
export type StaffCopilotLanguage = "en" | "zh-CN" | "bilingual";
export type StaffCopilotDraftRequest = z.infer<
  typeof staffCopilotDraftRequestSchema
>;

export type StaffCopilotUnavailableReason =
  | "assignment_target_revision_changed"
  | "project_or_target_unavailable"
  | "organization_unavailable"
  | "application_requires_business_review";

export type StaffCopilotQueueItem =
  | {
      kind: "invitation";
      assignmentId: string;
      assignmentRevision: number;
      projectId: string;
      projectRevision: number;
      schoolApplicationId: string;
      targetRevision: number;
      purpose: "school_preparation";
    }
  | {
      kind: "restricted";
      lane: "requires_escalation";
      assignmentId: string;
      assignmentRevision: number;
      purpose: "school_preparation";
      reason: StaffCopilotUnavailableReason;
    }
  | {
      kind: "application";
      lane: "needs_verification" | "waiting_for_student" | "response_received";
      assignmentId: string;
      assignmentRevision: number;
      projectId: string;
      schoolApplicationId: string;
      targetRevision: number;
      purpose: "school_preparation";
      institutionName: string;
      courseTitle: string;
      intakeLabel: string | null;
      applicationStatus: "draft" | "preparing" | "package_prepared";
      sourceStatus:
        | "unverified_customer_declared"
        | "unverified_catalog_match"
        | "synthetic_catalog_match";
      missingInformation: readonly "intake_not_recorded"[];
      customerAuthorization: "not_granted" | "active" | "withdrawn";
      openRequestCount: number;
      responseReceivedCount: number;
      documents: "unavailable_without_content_authority";
      projectFacts: "unavailable_without_content_authority";
      privatePackage: "unavailable_pending_m8_staff_permission";
      sourceLocations: "unavailable_no_authorized_evidence";
      conflicts: "unavailable_without_source_comparison";
      studentMessaging: "unavailable_lawyer_scoped_channel";
      externalStatus: "not_observed_by_this_assignment";
    };

export type StaffCopilotQueue = {
  items: readonly StaffCopilotQueueItem[];
  laneAvailability: Readonly<
    Record<
      StaffCopilotLane,
      "available" | "unavailable_no_authoritative_source"
    >
  >;
  overflow: false;
};

export type StaffCopilotAssignmentReadRow = {
  assignmentId: string;
  projectId: string;
  schoolApplicationId: string;
  targetRevision: number;
  workerUserId: string;
  purpose: string;
  assignmentStatus: string;
  assignmentRevision: number;
  projectOwnerUserId: string;
  projectStatus: string;
  projectRevision: number;
  schoolOwnerUserId: string;
  schoolStatus: string;
  schoolRevision: number;
  institutionName: string | null;
  courseTitle: string | null;
  intakeLabel: string | null;
  sourceStatus: string | null;
  workerRole: string;
  workerEmail: string;
  workerEmailVerifiedAt: Date | null;
  organizationKind: string;
  organizationStatus: string;
  preparationConsentStatus: string;
  openRequestCount: number;
  responseReceivedCount: number;
};

export const MAX_STAFF_COPILOT_ASSIGNMENTS = 50;
