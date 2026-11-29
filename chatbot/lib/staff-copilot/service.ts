import { isNonGuestServiceAccount } from "@/lib/service-engagement/policy";
import {
  MAX_STAFF_COPILOT_ASSIGNMENTS,
  type StaffCopilotAssignmentReadRow,
  type StaffCopilotDraftKind,
  type StaffCopilotDraftRequest,
  type StaffCopilotQueue,
  type StaffCopilotQueueItem,
  staffCopilotDraftRequestSchema,
} from "./contracts";

export type StaffCopilotStore = {
  listForWorker(
    actorUserId: string
  ): Promise<readonly StaffCopilotAssignmentReadRow[]>;
  readForWorker(input: {
    actorUserId: string;
    assignmentId: string;
  }): Promise<StaffCopilotAssignmentReadRow | null>;
};

export type StaffCopilotDraftGenerator = (input: {
  kind: StaffCopilotDraftKind;
  language: StaffCopilotDraftRequest["language"];
}) => Promise<string>;

export class StaffCopilotError extends Error {
  readonly code:
    | "invalid_request"
    | "queue_overflow"
    | "assignment_unavailable"
    | "draft_unavailable";

  constructor(code: StaffCopilotError["code"]) {
    super(code);
    this.code = code;
    this.name = "StaffCopilotError";
  }
}

function restricted(
  row: StaffCopilotAssignmentReadRow,
  reason: Extract<StaffCopilotQueueItem, { kind: "restricted" }>["reason"]
): StaffCopilotQueueItem {
  return {
    kind: "restricted",
    lane: "requires_escalation",
    assignmentId: row.assignmentId,
    assignmentRevision: row.assignmentRevision,
    purpose: "school_preparation",
    reason,
  };
}

/**
 * Defensive projection over the one-row-per-assignment SQL result. The SQL
 * predicates are the primary read boundary; this repeats actor, role, owner,
 * purpose, organization and revision checks before any customer metadata is
 * returned to the UI.
 */
export function projectStaffCopilotAssignment(
  actorUserId: string,
  row: StaffCopilotAssignmentReadRow
): StaffCopilotQueueItem | null {
  if (
    row.workerUserId !== actorUserId ||
    row.workerRole !== "user" ||
    !row.workerEmailVerifiedAt ||
    !isNonGuestServiceAccount(row.workerEmail) ||
    row.projectOwnerUserId !== row.schoolOwnerUserId ||
    row.purpose !== "school_preparation" ||
    row.organizationKind !== "domestic_intake" ||
    !["pending", "active"].includes(row.assignmentStatus)
  ) {
    return null;
  }

  if (row.projectStatus !== "active" || row.schoolStatus === "archived") {
    return restricted(row, "project_or_target_unavailable");
  }
  if (row.organizationStatus !== "active") {
    return restricted(row, "organization_unavailable");
  }
  if (row.schoolRevision !== row.targetRevision) {
    return restricted(row, "assignment_target_revision_changed");
  }
  if (
    !["not_granted", "active", "withdrawn"].includes(
      row.preparationConsentStatus
    ) ||
    !Number.isSafeInteger(row.openRequestCount) ||
    row.openRequestCount < 0 ||
    !Number.isSafeInteger(row.responseReceivedCount) ||
    row.responseReceivedCount < 0
  ) {
    return restricted(row, "application_requires_business_review");
  }

  if (row.assignmentStatus === "pending") {
    return {
      kind: "invitation",
      assignmentId: row.assignmentId,
      assignmentRevision: row.assignmentRevision,
      projectId: row.projectId,
      projectRevision: row.projectRevision,
      schoolApplicationId: row.schoolApplicationId,
      targetRevision: row.targetRevision,
      purpose: "school_preparation",
    };
  }

  if (row.schoolStatus === "stale") {
    return restricted(row, "application_requires_business_review");
  }
  if (
    !["draft", "preparing", "package_prepared"].includes(row.schoolStatus) ||
    row.institutionName === null ||
    row.courseTitle === null ||
    row.sourceStatus === null ||
    ![
      "unverified_customer_declared",
      "unverified_catalog_match",
      "synthetic_catalog_match",
    ].includes(row.sourceStatus)
  ) {
    return restricted(row, "application_requires_business_review");
  }

  return {
    kind: "application",
    lane:
      row.preparationConsentStatus === "active" && row.responseReceivedCount > 0
        ? "response_received"
        : row.preparationConsentStatus === "active" && row.openRequestCount > 0
          ? "waiting_for_student"
          : "needs_verification",
    assignmentId: row.assignmentId,
    assignmentRevision: row.assignmentRevision,
    projectId: row.projectId,
    schoolApplicationId: row.schoolApplicationId,
    targetRevision: row.targetRevision,
    purpose: "school_preparation",
    institutionName: row.institutionName,
    courseTitle: row.courseTitle,
    intakeLabel: row.intakeLabel,
    applicationStatus: row.schoolStatus as
      | "draft"
      | "preparing"
      | "package_prepared",
    sourceStatus: row.sourceStatus as
      | "unverified_customer_declared"
      | "unverified_catalog_match"
      | "synthetic_catalog_match",
    missingInformation: row.intakeLabel === null ? ["intake_not_recorded"] : [],
    customerAuthorization: row.preparationConsentStatus as
      | "not_granted"
      | "active"
      | "withdrawn",
    openRequestCount: row.openRequestCount,
    responseReceivedCount: row.responseReceivedCount,
    documents: "unavailable_without_content_authority",
    projectFacts: "unavailable_without_content_authority",
    privatePackage: "unavailable_pending_m8_staff_permission",
    sourceLocations: "unavailable_no_authorized_evidence",
    conflicts: "unavailable_without_source_comparison",
    studentMessaging: "unavailable_lawyer_scoped_channel",
    externalStatus: "not_observed_by_this_assignment",
  };
}

export function buildStaffCopilotQueue(
  actorUserId: string,
  rows: readonly StaffCopilotAssignmentReadRow[]
): StaffCopilotQueue {
  if (rows.length > MAX_STAFF_COPILOT_ASSIGNMENTS) {
    throw new StaffCopilotError("queue_overflow");
  }
  const items = rows
    .map((row) => projectStaffCopilotAssignment(actorUserId, row))
    .filter((item): item is StaffCopilotQueueItem => item !== null);
  return {
    items,
    laneAvailability: {
      needs_verification: "available",
      waiting_for_student: "available",
      response_received: "available",
      ready_for_team: "unavailable_no_authoritative_source",
      requires_escalation: "available",
    },
    overflow: false,
  };
}

const DRAFT_INSTRUCTIONS: Record<StaffCopilotDraftKind, string> = {
  missing_document_request:
    "Create a polite request template asking the recipient to review a human-confirmed list of documents. Use [human-confirmed document list] as a placeholder; do not name or imply that any document is legally or institutionally required.",
  student_follow_up:
    "Create a neutral follow-up template asking for an update. Do not imply that a deadline was missed, that a response is overdue, or that a message was already sent.",
  preparation_guidance:
    "Create a short internal administrative preparation checklist. Do not give immigration or legal advice and do not claim that an application is complete or ready to submit.",
  internal_handoff_summary:
    "Create a neutral internal handoff template with placeholders for confirmed facts, open questions, source/revision and the next human owner. Do not claim an agent or school received anything.",
  escalation_recommendation:
    "Create a cautious escalation note template that identifies the question to refer to a business owner or qualified professional. Do not reach a legal conclusion.",
};

/** The provider receives only this fixed instruction, kind and language. */
export function staffCopilotDraftPrompt(
  kind: StaffCopilotDraftKind,
  language: StaffCopilotDraftRequest["language"]
): string {
  const languageInstruction =
    language === "bilingual"
      ? "Write in both English and Simplified Chinese, with clearly labelled sections."
      : language === "zh-CN"
        ? "Write in Simplified Chinese."
        : "Write in English.";
  return [
    "Produce a brief, review-only administrative draft for an Australian education application support team.",
    DRAFT_INSTRUCTIONS[kind],
    languageInstruction,
    "Use placeholders instead of customer, school, course, date, identity or document details. Do not include legal advice, official-source claims, personal data, citations, external links, or sending instructions. This text will not be sent or saved automatically.",
  ].join(" ");
}

export function createStaffCopilotService(
  store: StaffCopilotStore,
  generateDraft: StaffCopilotDraftGenerator
) {
  return {
    async list(actorUserId: string): Promise<StaffCopilotQueue> {
      const rows = await store.listForWorker(actorUserId);
      return buildStaffCopilotQueue(actorUserId, rows);
    },

    async draft(
      actorUserId: string,
      rawRequest: unknown
    ): Promise<{ draft: string }> {
      const parsed = staffCopilotDraftRequestSchema.safeParse(rawRequest);
      if (!parsed.success) {
        throw new StaffCopilotError("invalid_request");
      }
      const row = await store.readForWorker({
        actorUserId,
        assignmentId: parsed.data.assignmentId,
      });
      const item = row ? projectStaffCopilotAssignment(actorUserId, row) : null;
      if (
        !item ||
        item.kind !== "application" ||
        item.assignmentId !== parsed.data.assignmentId
      ) {
        throw new StaffCopilotError("assignment_unavailable");
      }

      try {
        // Customer metadata and free text are intentionally not passed to the
        // provider. This call has no tools, search, conversation, or persistence.
        const draft = await generateDraft({
          kind: parsed.data.kind,
          language: parsed.data.language,
        });
        if (typeof draft !== "string" || !draft.trim() || draft.length > 6000) {
          throw new Error("invalid draft output");
        }
        return { draft: draft.trim() };
      } catch {
        throw new StaffCopilotError("draft_unavailable");
      }
    },
  };
}
