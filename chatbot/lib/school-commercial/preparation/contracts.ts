import { z } from "zod";

export const COMMERCIAL_PREPARATION_CATEGORIES = [
  "intake_clarification",
  "application_information",
  "business_owner_review",
] as const;

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

export const customerPreparationActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("grant_consent"),
      assignmentId: uuid,
      expectedTargetRevision: z.number().int().positive(),
      aiContextAllowed: z.boolean().default(false),
      operationKey: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal("withdraw_consent"),
      consentId: uuid,
      expectedConsentRevision: z.number().int().positive(),
      operationKey: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal("respond"),
      requestId: uuid,
      responseText: z.string().trim().min(1).max(2000),
      operationKey: uuid,
    })
    .strict(),
]);

export const workerPreparationActionSchema = z
  .object({
    assignmentId: uuid,
    expectedTargetRevision: z.number().int().positive(),
    category: z.enum(COMMERCIAL_PREPARATION_CATEGORIES),
    requestText: z.string().trim().min(1).max(1600),
    operationKey: uuid,
  })
  .strict();

export const workerPreparationReadSchema = z
  .object({
    assignmentId: uuid,
  })
  .strict();

export const preparationSuggestionRequestSchema = z
  .object({
    assignmentId: uuid,
    language: z.enum(["en", "zh-CN", "bilingual"]).default("bilingual"),
  })
  .strict();

export type CommercialPreparationCategory =
  (typeof COMMERCIAL_PREPARATION_CATEGORIES)[number];
export type CustomerPreparationAction = z.infer<
  typeof customerPreparationActionSchema
>;
export type WorkerPreparationAction = z.infer<
  typeof workerPreparationActionSchema
>;
export type PreparationSuggestionRequest = z.infer<
  typeof preparationSuggestionRequestSchema
>;

export type CommercialPreparationRequestView = {
  requestId: string;
  category: CommercialPreparationCategory;
  requestText: string;
  status: "open" | "response_received";
  createdAt: string;
  responseText: string | null;
  respondedAt: string | null;
  responseProvenance: "customer_submitted_unverified" | null;
  canRespond: boolean;
};

export type CommercialPreparationCustomerView = {
  assignment: null | {
    assignmentId: string;
    status: "active" | "stale" | "unavailable";
    targetRevision: number;
    currentRevision: number;
    workerLabel: string;
  };
  consent: "not_granted" | "active" | "withdrawn";
  consentId: string | null;
  consentRevision: number | null;
  aiContextAllowed: boolean;
  canGrantConsent: boolean;
  canRespond: boolean;
  requests: readonly CommercialPreparationRequestView[];
  historyTruncated: boolean;
};

export type CommercialPreparationWorkerView = {
  consent: "not_granted" | "active" | "withdrawn";
  aiContextAllowed: boolean;
  applicationStatus: "draft" | "preparing" | "package_prepared";
  sourceStatus:
    | "unverified_customer_declared"
    | "unverified_catalog_match"
    | "synthetic_catalog_match";
  missingCategories: readonly "intake_not_recorded"[];
  requests: readonly CommercialPreparationRequestView[];
};

export type CommercialPreparationSuggestion = {
  category: CommercialPreparationCategory;
  requestText: string;
  source: "ai" | "deterministic_template";
};
