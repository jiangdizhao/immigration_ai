import { createHash } from "node:crypto";
import {
  COMMERCIAL_PREPARATION_CATEGORIES,
  type CommercialPreparationCategory,
  type CommercialPreparationCustomerView,
  type CommercialPreparationSuggestion,
  type CommercialPreparationWorkerView,
  customerPreparationActionSchema,
  type PreparationSuggestionRequest,
  preparationSuggestionRequestSchema,
  type WorkerPreparationAction,
  workerPreparationActionSchema,
  workerPreparationReadSchema,
} from "./contracts";

export const COMMERCIAL_PREPARATION_NOTICE_VERSION =
  "m5-school-preparation-consent-v1" as const;
export const COMMERCIAL_PREPARATION_NOTICE =
  "I authorize the specifically named worker assigned to this School Application to send me limited administrative information requests and to read my replies for this Project, this School Application, and its current recorded revision. This does not authorize access to my documents, Project Facts, private Chats, Student 500 records, or submission-package contents; it does not permit application changes, professional advice, verification, external messages, or submission. My replies are customer-provided and are not verified evidence. If I separately allow AI drafting, only recorded application-status categories, source-provenance status categories, missing-information categories, and request/response status categories may be sent to the configured AI provider; names, email addresses, identifiers, course and institution names, request or response text, and document contents are excluded. I can withdraw this authorization at any time.";
export const COMMERCIAL_PREPARATION_NOTICE_SHA256 = createHash("sha256")
  .update(COMMERCIAL_PREPARATION_NOTICE, "utf8")
  .digest("hex");

export class CommercialPreparationError extends Error {
  readonly code:
    | "invalid_request"
    | "not_found"
    | "consent_required"
    | "state_conflict"
    | "revision_conflict"
    | "idempotency_conflict"
    | "duplicate_outstanding_request"
    | "unavailable";

  constructor(code: CommercialPreparationError["code"]) {
    super(code);
    this.code = code;
    this.name = "CommercialPreparationError";
  }
}

function sha256(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value), "utf8")
    .digest("hex");
}

export type CommercialPreparationStore = {
  readForCustomer(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
  }): Promise<CommercialPreparationCustomerView>;
  readForWorker(input: {
    actorUserId: string;
    assignmentId: string;
  }): Promise<CommercialPreparationWorkerView>;
  grantConsent(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    assignmentId: string;
    expectedTargetRevision: number;
    aiContextAllowed: boolean;
    operationKey: string;
    requestSha256: string;
    noticeVersion: string;
    noticeSha256: string;
  }): Promise<{ consentId: string; revision: number; replayed: boolean }>;
  withdrawConsent(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    consentId: string;
    expectedConsentRevision: number;
    operationKey: string;
    requestSha256: string;
  }): Promise<{ consentId: string; revision: number; replayed: boolean }>;
  respond(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    requestId: string;
    responseText: string;
    operationKey: string;
    requestSha256: string;
  }): Promise<{ requestId: string; replayed: boolean }>;
  createRequest(input: {
    actorUserId: string;
    assignmentId: string;
    expectedTargetRevision: number;
    category: CommercialPreparationCategory;
    requestText: string;
    operationKey: string;
    requestSha256: string;
  }): Promise<{ requestId: string; replayed: boolean }>;
};

export type SuggestionGenerator = (input: {
  category: CommercialPreparationCategory;
  language: PreparationSuggestionRequest["language"];
  context: {
    applicationStatus: CommercialPreparationWorkerView["applicationStatus"];
    sourceStatus: CommercialPreparationWorkerView["sourceStatus"];
    missingCategories: CommercialPreparationWorkerView["missingCategories"];
    openRequestCategories: readonly CommercialPreparationCategory[];
    responseReceivedCategories: readonly CommercialPreparationCategory[];
  };
}) => Promise<string | null>;

export function deterministicPreparationRequestSuggestion(input: {
  category: CommercialPreparationCategory;
  language: PreparationSuggestionRequest["language"];
}): string {
  const en: Record<CommercialPreparationCategory, string> = {
    intake_clarification:
      "Please share any intake timing information you would like the assigned staff member to consider. Your reply will not change the application record.",
    application_information:
      "Please share any additional application information you would like the assigned staff member to review. This is an administrative request, not a statement that a school requires particular material.",
    business_owner_review:
      "Please review the open administrative question and advise through the existing School Application process. No application change has been made.",
  };
  const zh: Record<CommercialPreparationCategory, string> = {
    intake_clarification:
      "请提供您希望分配员工考虑的入学时间信息。您的回复不会更改申请记录。",
    application_information:
      "请提供您希望分配员工查看的其他申请信息。这是行政信息请求，并不表示学校要求提供特定材料。",
    business_owner_review:
      "请通过现有学校申请流程查看尚未解决的行政问题并提供意见。当前未对申请作出更改。",
  };
  if (input.language === "en") {
    return en[input.category];
  }
  if (input.language === "zh-CN") {
    return zh[input.category];
  }
  return `${en[input.category]}\n\n${zh[input.category]}`;
}

function suggestedCategory(
  context: CommercialPreparationWorkerView
): CommercialPreparationCategory {
  const open = new Set(
    context.requests
      .filter((request) => request.status === "open")
      .map((request) => request.category)
  );
  if (
    context.missingCategories.includes("intake_not_recorded") &&
    !open.has("intake_clarification")
  ) {
    return "intake_clarification";
  }
  if (
    context.requests.some(
      (request) => request.status === "response_received"
    ) &&
    !open.has("business_owner_review")
  ) {
    return "business_owner_review";
  }
  return (
    COMMERCIAL_PREPARATION_CATEGORIES.find((category) => !open.has(category)) ??
    "application_information"
  );
}

export function createCommercialPreparationService(
  store: CommercialPreparationStore,
  options: {
    generateSuggestion?: SuggestionGenerator;
    contextualProviderEnabled?: () => boolean;
  } = {}
) {
  return {
    readForCustomer(
      actorUserId: string,
      projectId: string,
      schoolApplicationId: string
    ) {
      return store.readForCustomer({
        actorUserId,
        projectId,
        schoolApplicationId,
      });
    },

    async customerAction(
      actorUserId: string,
      projectId: string,
      schoolApplicationId: string,
      rawAction: unknown
    ) {
      const parsed = customerPreparationActionSchema.safeParse(rawAction);
      if (!parsed.success) {
        throw new CommercialPreparationError("invalid_request");
      }
      const action = parsed.data;
      if (action.action === "grant_consent") {
        const requestSha256 = sha256([
          action.action,
          projectId,
          schoolApplicationId,
          action.assignmentId,
          action.expectedTargetRevision,
          action.aiContextAllowed,
          COMMERCIAL_PREPARATION_NOTICE_VERSION,
          COMMERCIAL_PREPARATION_NOTICE_SHA256,
        ]);
        const result = await store.grantConsent({
          actorUserId,
          projectId,
          schoolApplicationId,
          assignmentId: action.assignmentId,
          expectedTargetRevision: action.expectedTargetRevision,
          aiContextAllowed: action.aiContextAllowed,
          operationKey: action.operationKey,
          requestSha256,
          noticeVersion: COMMERCIAL_PREPARATION_NOTICE_VERSION,
          noticeSha256: COMMERCIAL_PREPARATION_NOTICE_SHA256,
        });
        return { action: "grant_consent" as const, ...result };
      }
      if (action.action === "withdraw_consent") {
        const requestSha256 = sha256([
          action.action,
          projectId,
          schoolApplicationId,
          action.consentId,
          action.expectedConsentRevision,
        ]);
        const result = await store.withdrawConsent({
          actorUserId,
          projectId,
          schoolApplicationId,
          consentId: action.consentId,
          expectedConsentRevision: action.expectedConsentRevision,
          operationKey: action.operationKey,
          requestSha256,
        });
        return { action: "withdraw_consent" as const, ...result };
      }
      const requestSha256 = sha256([
        action.action,
        projectId,
        schoolApplicationId,
        action.requestId,
        action.responseText,
      ]);
      const result = await store.respond({
        actorUserId,
        projectId,
        schoolApplicationId,
        requestId: action.requestId,
        responseText: action.responseText,
        operationKey: action.operationKey,
        requestSha256,
      });
      return { action: "respond" as const, ...result };
    },

    workerRead(actorUserId: string, rawInput: unknown) {
      const parsed = workerPreparationReadSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new CommercialPreparationError("invalid_request");
      }
      return store.readForWorker({
        actorUserId,
        assignmentId: parsed.data.assignmentId,
      });
    },

    workerAction(actorUserId: string, rawInput: unknown) {
      const parsed = workerPreparationActionSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new CommercialPreparationError("invalid_request");
      }
      const action: WorkerPreparationAction = parsed.data;
      const requestSha256 = sha256([
        action.assignmentId,
        action.expectedTargetRevision,
        action.category,
        action.requestText,
      ]);
      return store.createRequest({
        actorUserId,
        assignmentId: action.assignmentId,
        expectedTargetRevision: action.expectedTargetRevision,
        category: action.category,
        requestText: action.requestText,
        operationKey: action.operationKey,
        requestSha256,
      });
    },

    async suggestRequest(
      actorUserId: string,
      rawInput: unknown
    ): Promise<CommercialPreparationSuggestion> {
      const parsed = preparationSuggestionRequestSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new CommercialPreparationError("invalid_request");
      }
      const context = await store.readForWorker({
        actorUserId,
        assignmentId: parsed.data.assignmentId,
      });
      const category = suggestedCategory(context);
      const safeContext = {
        applicationStatus: context.applicationStatus,
        sourceStatus: context.sourceStatus,
        missingCategories: context.missingCategories,
        openRequestCategories: context.requests
          .filter((request) => request.status === "open")
          .map((request) => request.category),
        responseReceivedCategories: context.requests
          .filter((request) => request.status === "response_received")
          .map((request) => request.category),
      };
      if (
        context.consent === "active" &&
        context.aiContextAllowed &&
        options.contextualProviderEnabled?.() === true &&
        options.generateSuggestion
      ) {
        try {
          const generated = await options.generateSuggestion({
            category,
            language: parsed.data.language,
            context: safeContext,
          });
          if (generated?.trim() && generated.length <= 1600) {
            return { category, requestText: generated.trim(), source: "ai" };
          }
        } catch {
          // The fixed deterministic template remains available when the provider fails.
        }
      }
      return {
        category,
        requestText: deterministicPreparationRequestSuggestion({
          category,
          language: parsed.data.language,
        }),
        source: "deterministic_template",
      };
    },
  };
}
