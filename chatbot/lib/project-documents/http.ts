import { createHash } from "node:crypto";
import { z } from "zod";
import { MATTER_DOCUMENT_MIME_TYPES } from "@/lib/matter-documents/formats";
import {
  MAX_MATTER_DOCUMENT_BYTES,
  MatterDocumentValidationError,
  normalizeOriginalFilename,
  validateMatterDocument,
} from "@/lib/matter-documents/validation";
import { actionProposalSameOrigin } from "@/lib/workspace/action-proposal-origin";
import type { ProjectDocumentInterpretationState } from "@/lib/workspace/project-documents-view";
import {
  DOCUMENT_INTERPRETATION_NOTICE,
  type DocumentInterpretation,
  documentInterpretationSchema,
  type InterpretationReview,
  interpretationReview,
  interpretationReviewRequest,
  type ReviewedDocumentField,
  reviewedDocumentFields,
} from "./interpretation";
import {
  type DocumentVerificationView,
  verificationView,
} from "./semantic-verification";
import {
  MAX_PROJECT_DOCUMENT_CONTENT_PAGES,
  MAX_PROJECT_EVIDENCE_CANDIDATES,
  MAX_PROJECT_EVIDENCE_EXCERPT_CHARS,
  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
  PROJECT_DOCUMENT_CONTENT_PAGE_SIZE,
  PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
  PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION,
  type ProjectDocumentContentPage,
  type ProjectDocumentFactRecognition,
  type ProjectDocumentProcessingSummary,
} from "./types";

const UUID = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
  );
const OPERATION_ID = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
const EXPECTED_REVISION = z.number().int().positive().safe();
const JSON_BODY_LIMIT = 8 * 1024;

export { PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION } from "./types";

export type ProjectDocumentApplicationFailureCode =
  | "invalid_request"
  | "invalid_document"
  | "project_not_found"
  | "project_forbidden"
  | "project_closed"
  | "document_not_found"
  | "source_not_owned"
  | "consent_unverified"
  | "grant_required"
  | "document_not_clean"
  | "scan_unverified"
  | "revision_conflict"
  | "idempotency_conflict"
  | "state_conflict"
  | "storage_failed"
  | "recovery_needed"
  | "unavailable";

export class ProjectDocumentApplicationError extends Error {
  readonly code: ProjectDocumentApplicationFailureCode;

  constructor(code: ProjectDocumentApplicationFailureCode) {
    super(code);
    this.name = "ProjectDocumentApplicationError";
    this.code = code;
  }
}

export type ProjectDocumentPublicMetadata = {
  assetId: string;
  versionId: string;
  versionNumber: number;
  currentVersion?: boolean;
  lifecycle: "active" | "withdrawn" | "deletion_pending" | "deleted";
  originKind: "direct_upload" | "explicit_chat_import";
  canonicalMime: string;
  displayName?: string;
  byteSize: number;
  storageStatus: "pending" | "stored" | "failed" | "cleanup_pending";
  securityStatus: "pending" | "clean" | "rejected" | "failed";
  processingAvailable?: boolean;
  aiGrantId?: string;
  downloadAvailable?: boolean;
  grantControlsAvailable?: boolean;
  createdAt?: string;
  processing?: ProjectDocumentProcessingSummary;
  interpretationStatus?: ProjectDocumentInterpretationState;
};

export type ProjectDocumentOperationResponse = {
  operationId: string;
  assetId: string;
  versionId: string;
  status: "intent_created" | "stored" | "failed" | "cleanup_pending";
  storageStatus: "pending" | "stored" | "failed" | "cleanup_pending";
  securityStatus: "pending" | "clean" | "rejected" | "failed";
  projectRevision: number;
  replayed: boolean;
};

export type ProjectDocumentDownload = {
  filename: string;
  canonicalMime: string;
  bytes: Uint8Array;
  expectedSha256: string;
  expectedByteSize: number;
  storageStatus: "stored";
  securityStatus: "clean";
  /** Internal app capability asserts current grant + trusted exact-version scan audit. */
  exactVersionCleanAuthorized: boolean;
};

/**
 * The application adapter owns Project/membership/creator/grant authorization and
 * must recheck it around byte access. A1.0's in-memory repository is deliberately
 * not accepted here as a substitute for A1.1 persistence.
 */
export interface ProjectDocumentCustomerApplication {
  reviewedInformation?(input: {
    actorUserId: string;
    projectId: string;
    requireProjectAiConsent?: boolean;
    includeAuthorizedProposals?: boolean;
    includeProvisionalSuggestions?: boolean;
  }): Promise<ReviewedDocumentField[]>;
  interpretation?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
    runId: string;
    interpret: boolean;
    verificationAction?: "start" | "recover";
    verificationRecoveryToken?: string;
    requireProjectAiConsent?: boolean;
    review?: { revision: number; entries: InterpretationReview };
  }): Promise<{
    status: string;
    proposal?: DocumentInterpretation;
    verification?: DocumentVerificationView;
    review?: InterpretationReview;
    reviewRevision?: number;
  } | null>;
  listMetadata(input: {
    actorUserId: string;
    projectId: string;
    limit: number;
    offset?: number;
  }): Promise<ProjectDocumentPublicMetadata[]>;
  uploadProjectRevision?(input: {
    actorUserId: string;
    projectId: string;
  }): Promise<number>;
  createDirectUpload(input: {
    actorUserId: string;
    projectId: string;
    operationId: string;
    expectedProjectRevision: number;
    filename: string;
    declaredMimeType: string;
    canonicalMime: string;
    formatId: string;
    sha256: string;
    bytes: Uint8Array;
    localConsent?: true;
    projectAiConsent?: true;
    ownerDownloadConsent?: true;
  }): Promise<ProjectDocumentOperationResponse>;
  issueImportConsentAcknowledgement(input: {
    actorUserId: string;
    projectId: string;
    sourceChatId: string;
    sourceDocumentId: string;
    consentAccepted: true;
    noticeVersion: typeof PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION;
  }): Promise<{ acknowledgement: string }>;
  importOwnedChatDocument(input: {
    actorUserId: string;
    projectId: string;
    operationId: string;
    expectedProjectRevision: number;
    sourceChatId: string;
    sourceDocumentId: string;
    /** Versioned acceptance is bound to the authenticated actor by the server adapter. */
    consentAcknowledgement: string;
  }): Promise<ProjectDocumentOperationResponse>;
  getMetadata(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
  }): Promise<ProjectDocumentPublicMetadata | null>;
  download(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
  }): Promise<ProjectDocumentDownload | null>;
  withdraw(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<{
    assetId: string;
    lifecycle: "withdrawn";
    projectRevision: number;
    replayed: boolean;
  }>;
  /**
   * Phase 14-B R1-03: extract verified evidence for one stored, clean, exact version. The
   * composition performs the byte read, re-checks the authenticated scan attestation and
   * the extraction permission, then records the immutable run.
   */
  scanDocument?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
  }): Promise<{
    securityStatus: "pending" | "clean" | "rejected" | "failed";
    projectRevision: number;
  }>;
  processDocument?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
  }): Promise<{
    securityStatus: ProjectDocumentOperationResponse["securityStatus"];
    projectRevision: number;
    interpretationStatus?: ProjectDocumentInterpretationState;
    extraction?: Awaited<
      ReturnType<
        NonNullable<ProjectDocumentCustomerApplication["extractEvidence"]>
      >
    >;
  }>;
  readExtractedContent?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
    runId: string;
    page: number;
  }): Promise<ProjectDocumentContentPage | null>;
  extractEvidence?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<{
    runId: string;
    status: "complete" | "partial" | "unsupported" | "failed";
    candidateCount: number;
    generation: number;
    projectRevision: number;
  }>;
  authorizeExistingVersion?(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
    purpose: "ai_context" | "download";
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<{
    grantId: string;
    projectRevision: number;
    revokedAt: string | null;
  }>;
  revokeCreatorGrant(input: {
    actorUserId: string;
    projectId: string;
    grantId: string;
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<{ grantId: string; revoked: true; replayed: boolean }>;
}

export type ProjectDocumentHttpSession = {
  userId: string;
  type: "guest" | "regular";
};

export type ProjectDocumentHttpDependencies = {
  authenticate: () => Promise<ProjectDocumentHttpSession | null>;
  isRegisteredCustomer: (userId: string) => Promise<boolean>;
  schemaAvailable: () => Promise<boolean>;
  featureEnabled: () => boolean;
  /** Readiness of authorized metadata, with live readiness as the default. */
  catalogReadiness?: () => Promise<boolean>;
  /** Independent readiness gate for the selected runtime. */
  trustedLiveReadiness: () => Promise<boolean>;
  application: ProjectDocumentCustomerApplication | null;
  localNoticeVersion?: string;
  allowUser?: (userId: string) => boolean;
  uploadNotice?: { version: string; en: string; zh: string };
  publicOrigin?: string;
  afterDocumentResponse?: (work: () => Promise<void>) => void;
  onInterpretationReviewed?: (input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    interpretation: DocumentInterpretation;
  }) => Promise<{ proposedCount: number; failedCount: number }>;
  /**
   * Phase 14-B R1-03: invoked after a successful evidence extraction so the Project Facts
   * candidates are proposed. Optional and best effort: a failure here never turns a
   * successful extraction into an error, and nothing is ever auto-confirmed.
   */
  onEvidenceRunCompleted?: (input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    expectedProjectRevision: number;
  }) => Promise<{
    proposedCount: number;
    failedCount: number;
    skippedBecauseRunIncomplete: boolean;
    recognition?: ProjectDocumentFactRecognition;
  }>;
  rateLimit?: (input: {
    actorUserId: string;
    projectId: string;
    action:
      | "list"
      | "upload"
      | "import"
      | "read"
      | "download"
      | "withdraw"
      | "extract";
  }) => Promise<boolean>;
};
type ProjectDocumentHttpAction =
  | "list"
  | "upload"
  | "import"
  | "read"
  | "download"
  | "withdraw"
  /** Phase 14-B: explicit, authorised evidence extraction for a stored exact version. */
  | "extract";

const uploadHeadersSchema = z.object({
  operationId: OPERATION_ID,
  expectedProjectRevision: z.coerce.number().int().positive().safe(),
  filename: z.string().min(1).max(1024),
});
const importBodySchema = z
  .object({
    operationId: OPERATION_ID,
    expectedProjectRevision: EXPECTED_REVISION,
    sourceChatId: UUID,
    sourceDocumentId: UUID,
    consentAcknowledgement: z.string().min(32).max(2048),
  })
  .strict();
const importConsentBodySchema = z
  .object({
    sourceChatId: UUID,
    sourceDocumentId: UUID,
    accepted: z.literal(true),
    noticeVersion: z.literal(PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION),
  })
  .strict();
const withdrawBodySchema = z
  .object({
    operationId: OPERATION_ID,
    expectedProjectRevision: EXPECTED_REVISION,
  })
  .strict();
/** Phase 14-B: evidence extraction is bound to one exact, stored version. */
const extractBodySchema = z
  .object({
    operationId: OPERATION_ID,
    expectedProjectRevision: EXPECTED_REVISION,
    versionId: UUID,
    action: z.enum(["scan", "extract", "process"]).optional(),
  })
  .strict();
const contentPage = z
  .number()
  .int()
  .min(1)
  .max(MAX_PROJECT_DOCUMENT_CONTENT_PAGES);
const locatorPosition = z.number().int().nonnegative().safe();
const contentLocator = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("line"),
    start: locatorPosition,
    end: locatorPosition,
  }),
  z.object({
    kind: z.literal("row"),
    start: locatorPosition,
    end: locatorPosition,
  }),
  z.object({
    kind: z.literal("json_path"),
    path: z.string().max(MAX_PROJECT_EVIDENCE_EXCERPT_CHARS),
  }),
  z.object({ kind: z.literal("page"), page: locatorPosition }),
  z.object({
    kind: z.literal("block"),
    start: locatorPosition,
    end: locatorPosition,
  }),
  z.object({
    kind: z.literal("sheet_row"),
    sheet: z.string().max(128),
    start: locatorPosition,
    end: locatorPosition,
  }),
  z.object({ kind: z.literal("image"), image: locatorPosition }),
  z.object({ kind: z.literal("unsupported") }),
]);
const contentResponseSchema = z.object({
  versionId: UUID,
  runId: UUID,
  page: contentPage,
  status: z.enum(["complete", "partial"]),
  totalSections: z.number().int().min(0).max(MAX_PROJECT_EVIDENCE_CANDIDATES),
  sections: z
    .array(
      z.object({
        ordinal: z.number().int().min(1).max(MAX_PROJECT_EVIDENCE_CANDIDATES),
        locator: contentLocator,
        excerpt: z.string().max(MAX_PROJECT_EVIDENCE_EXCERPT_CHARS),
      })
    )
    .max(PROJECT_DOCUMENT_CONTENT_PAGE_SIZE),
});
const publicOperationResponseSchema = z.object({
  operationId: OPERATION_ID,
  assetId: UUID,
  versionId: UUID,
  status: z.enum(["intent_created", "stored", "failed", "cleanup_pending"]),
  storageStatus: z.enum(["pending", "stored", "failed", "cleanup_pending"]),
  securityStatus: z.enum(["pending", "clean", "rejected", "failed"]),
  projectRevision: EXPECTED_REVISION,
  replayed: z.boolean(),
});
const publicWithdrawalResponseSchema = z.object({
  assetId: UUID,
  lifecycle: z.literal("withdrawn"),
  projectRevision: EXPECTED_REVISION,
  replayed: z.boolean(),
});
const publicGrantRevocationResponseSchema = z.object({
  grantId: UUID,
  revoked: z.literal(true),
  replayed: z.boolean(),
});

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", Pragma: "no-cache" },
  });
}

function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

function applicationFailureResponse(
  cause: unknown,
  fallbackMessage = "Project documents are unavailable."
): Response {
  if (!(cause instanceof ProjectDocumentApplicationError)) {
    return error(fallbackMessage, 503);
  }
  switch (cause.code) {
    case "invalid_request":
    case "invalid_document":
      return error("Invalid document request.", 400);
    case "project_closed":
    case "revision_conflict":
    case "idempotency_conflict":
    case "state_conflict":
      return error(
        "Project document state changed. Refresh and try again.",
        409
      );
    case "project_not_found":
    case "project_forbidden":
    case "document_not_found":
    case "source_not_owned":
    case "grant_required":
      return error("Document not found.", 404);
    case "consent_unverified":
    case "document_not_clean":
    case "scan_unverified":
    case "storage_failed":
    case "recovery_needed":
    case "unavailable":
      return error(fallbackMessage, 503);
    default:
      return error(fallbackMessage, 503);
  }
}

async function boundedJson(
  request: Request,
  limit = JSON_BODY_LIMIT
): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    throw new TypeError("invalid_json");
  }
  const declared = request.headers.get("content-length");
  if (
    declared !== null &&
    (!/^\d+$/u.test(declared) || Number(declared) > limit)
  ) {
    throw new RangeError("body_too_large");
  }
  if (!request.body) {
    throw new TypeError("invalid_json");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new RangeError("body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function boundedBytes(request: Request): Promise<Uint8Array> {
  const contentLength = request.headers.get("content-length");
  if (
    contentLength !== null &&
    (!/^\d+$/u.test(contentLength) ||
      Number(contentLength) > MAX_MATTER_DOCUMENT_BYTES)
  ) {
    throw new RangeError("body_too_large");
  }
  if (!request.body) {
    throw new MatterDocumentValidationError("The selected file is empty.");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > MAX_MATTER_DOCUMENT_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new RangeError("body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function safeMetadata(value: ProjectDocumentPublicMetadata) {
  return {
    assetId: value.assetId,
    versionId: value.versionId,
    versionNumber: value.versionNumber,
    ...(typeof value.currentVersion === "boolean"
      ? { currentVersion: value.currentVersion }
      : {}),
    lifecycle: value.lifecycle,
    originKind: value.originKind,
    canonicalMime: value.canonicalMime,
    ...(value.lifecycle === "active" &&
    typeof value.displayName === "string" &&
    value.displayName.length <= 255
      ? { displayName: value.displayName }
      : {}),
    byteSize: value.byteSize,
    storageStatus: value.storageStatus,
    securityStatus: value.securityStatus,
    ...(typeof value.processingAvailable === "boolean"
      ? { processingAvailable: value.processingAvailable }
      : {}),
    ...(value.createdAt ? { createdAt: value.createdAt } : {}),
    ...(value.grantControlsAvailable === true
      ? { grantControlsAvailable: true }
      : {}),
    ...(value.aiGrantId && UUID.safeParse(value.aiGrantId).success
      ? { aiGrantId: value.aiGrantId }
      : {}),
    ...(value.interpretationStatus
      ? { interpretationStatus: value.interpretationStatus }
      : {}),
    ...(value.downloadAvailable === true ? { downloadAvailable: true } : {}),
    ...(value.processing &&
    value.processingAvailable === true &&
    value.lifecycle === "active" &&
    value.storageStatus === "stored" &&
    value.securityStatus === "clean"
      ? {
          processing: {
            status: value.processing.status,
            runId: value.processing.runId,
            candidateCount: value.processing.candidateCount,
          },
        }
      : {}),
  };
}

function safeOperationResponse(value: unknown, expectedOperationId: string) {
  const parsed = publicOperationResponseSchema.parse(value);
  if (parsed.operationId !== expectedOperationId) {
    throw new TypeError("invalid_application_result");
  }
  return parsed;
}

function safeWithdrawalResponse(value: unknown, expectedAssetId: string) {
  const parsed = publicWithdrawalResponseSchema.parse(value);
  if (parsed.assetId !== expectedAssetId) {
    throw new TypeError("invalid_application_result");
  }
  return parsed;
}

function safeGrantRevocationResponse(value: unknown, expectedGrantId: string) {
  const parsed = publicGrantRevocationResponseSchema.parse(value);
  if (parsed.grantId !== expectedGrantId) {
    throw new TypeError("invalid_application_result");
  }
  return parsed;
}

export function createProjectDocumentHandlers(
  deps: ProjectDocumentHttpDependencies
) {
  type AccessResult =
    | { response: Response }
    | { actorUserId: string; application: ProjectDocumentCustomerApplication };
  async function access(
    request: Request,
    projectId: string,
    action: ProjectDocumentHttpAction
  ): Promise<AccessResult> {
    if (!UUID.safeParse(projectId).success) {
      return { response: error("Invalid document request.", 400) } as const;
    }
    let session: ProjectDocumentHttpSession | null;
    try {
      session = await deps.authenticate();
    } catch {
      return {
        response: error("Authentication is temporarily unavailable.", 503),
      } as const;
    }
    if (!session?.userId || session.type !== "regular") {
      return { response: error("Authentication required.", 401) } as const;
    }
    if (deps.allowUser && !deps.allowUser(session.userId)) {
      return { response: error("Customer account access required.", 403) };
    }
    if (
      deps.uploadNotice &&
      request.method !== "GET" &&
      (request.headers.get("sec-fetch-site") === "cross-site" ||
        !actionProposalSameOrigin(request, deps.publicOrigin))
    ) {
      return { response: error("Invalid document request.", 403) };
    }
    let ready = false;
    try {
      const readiness =
        action === "list"
          ? (deps.catalogReadiness ?? deps.trustedLiveReadiness)
          : deps.trustedLiveReadiness;
      ready = deps.featureEnabled() && (await readiness());
    } catch {
      ready = false;
    }
    if (!ready || !deps.application) {
      return {
        response: error("Project documents are unavailable.", 503),
      } as const;
    }
    let registered = false;
    try {
      registered = await deps.isRegisteredCustomer(session.userId);
    } catch {
      return {
        response: error("Project documents are unavailable.", 503),
      } as const;
    }
    if (!registered) {
      return {
        response: error("Customer account access required.", 403),
      } as const;
    }
    try {
      if (!(await deps.schemaAvailable())) {
        return {
          response: error("Project documents are unavailable.", 503),
        } as const;
      }
    } catch {
      return {
        response: error("Project documents are unavailable.", 503),
      } as const;
    }
    if (deps.rateLimit) {
      let allowed = false;
      try {
        allowed = await deps.rateLimit({
          actorUserId: session.userId,
          projectId,
          action,
        });
      } catch {
        allowed = false;
      }
      if (!allowed) {
        return {
          response: error("Too many document requests. Try again later.", 429),
        } as const;
      }
    }
    return {
      actorUserId: session.userId,
      application: deps.application,
    } as const;
  }

  function scheduleDocumentVerification(
    application: ProjectDocumentCustomerApplication,
    target: Parameters<
      NonNullable<ProjectDocumentCustomerApplication["interpretation"]>
    >[0]
  ) {
    deps.afterDocumentResponse?.(async () => {
      try {
        await application.interpretation?.(target);
      } catch {
        // The exact-version reservation remains recoverable. Never log source data.
      }
    });
  }

  async function processStoredDocument(
    application: ProjectDocumentCustomerApplication,
    target: Parameters<
      NonNullable<ProjectDocumentCustomerApplication["processDocument"]>
    >[0]
  ) {
    if (!application.processDocument) {
      throw new ProjectDocumentApplicationError("unavailable");
    }
    const result = await application.processDocument(target);
    const extraction = result.extraction;
    if (extraction && result.interpretationStatus === "verification_queued") {
      scheduleDocumentVerification(application, {
        ...target,
        runId: extraction.runId,
        interpret: false,
        verificationAction: "start",
      });
    }
    let proposedFacts:
      | Awaited<ReturnType<NonNullable<typeof deps.onEvidenceRunCompleted>>>
      | undefined;
    if (
      extraction &&
      (extraction.status === "complete" || extraction.status === "partial")
    ) {
      proposedFacts = await deps
        .onEvidenceRunCompleted?.({
          actorUserId: target.actorUserId,
          projectId: target.projectId,
          runId: extraction.runId,
          expectedProjectRevision: extraction.projectRevision,
        })
        .catch(() => undefined);
    }
    return {
      ...result,
      proposedFacts: proposedFacts
        ? {
            proposedCount: proposedFacts.proposedCount,
            failedCount: proposedFacts.failedCount,
            skipped: proposedFacts.skippedBecauseRunIncomplete,
            recognition: proposedFacts.recognition,
          }
        : null,
    };
  }

  return {
    async readReviewedInformation(request: Request, projectId: string) {
      const auth = await access(request, projectId, "read");
      if ("response" in auth) {
        return auth.response;
      }
      if (!auth.application.reviewedInformation) {
        return error("Reviewed information is unavailable.", 503);
      }
      try {
        const fields = await auth.application.reviewedInformation({
          actorUserId: auth.actorUserId,
          projectId,
        });
        return json({ fields: reviewedDocumentFields.parse(fields) });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Reviewed information is unavailable."
        );
      }
    },
    async interpretDocument(
      request: Request,
      projectId: string,
      assetId: string
    ) {
      const interpret = request.method === "POST";
      const reviewing = request.method === "PATCH";
      const auth = await access(
        request,
        projectId,
        interpret || reviewing ? "extract" : "read"
      );
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      const target = z.object({ versionId: UUID, runId: UUID });
      const search = new URL(request.url).searchParams;
      let parsed: z.SafeParseReturnType<
        unknown,
        { versionId: string; runId: string }
      >;
      let review: z.infer<typeof interpretationReviewRequest> | undefined;
      let verificationAction: "start" | "recover" | undefined;
      let verificationRecoveryToken: string | undefined;
      if (interpret || reviewing) {
        const origin = request.headers.get("origin");
        const requestUrl = new URL(request.url);
        const host = request.headers.get("host");
        if (
          request.headers.get("sec-fetch-site") === "cross-site" ||
          (!deps.uploadNotice &&
            origin &&
            origin !== requestUrl.origin &&
            origin !== `${requestUrl.protocol}//${host}`)
        ) {
          return error("Invalid document request.", 403);
        }
        try {
          const body = await boundedJson(
            request,
            reviewing ? 21_000 : JSON_BODY_LIMIT
          );
          if (reviewing) {
            const result = target
              .extend({ review: interpretationReviewRequest })
              .strict()
              .safeParse(body);
            parsed = result;
            review = result.success ? result.data.review : undefined;
          } else {
            const result = target
              .extend({
                consent: z.literal(
                  deps.uploadNotice
                    ? `${DOCUMENT_INTERPRETATION_NOTICE}:${deps.uploadNotice.version}`
                    : DOCUMENT_INTERPRETATION_NOTICE
                ),
                verificationAction: z.enum(["start", "recover"]).optional(),
                verificationRecoveryToken: z
                  .union([UUID, z.literal("required")])
                  .optional(),
              })
              .strict()
              .refine(
                (value) =>
                  (value.verificationAction === "recover") ===
                  (value.verificationRecoveryToken !== undefined)
              )
              .safeParse(body);
            parsed = result;
            verificationAction = result.success
              ? result.data.verificationAction
              : undefined;
            verificationRecoveryToken = result.success
              ? result.data.verificationRecoveryToken
              : undefined;
          }
        } catch (cause) {
          return error(
            "Invalid document request.",
            cause instanceof RangeError ? 413 : 400
          );
        }
      } else {
        parsed = target.safeParse({
          versionId: search.get("versionId"),
          runId: search.get("runId"),
        });
      }
      if (!parsed.success) {
        return error("Invalid document request.", 400);
      }
      if (!auth.application.interpretation) {
        return error("Document interpretation is unavailable.", 503);
      }
      try {
        const operation = {
          ...target.parse(parsed.data),
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
          interpret: interpret && !verificationAction,
          review,
        };
        const result = await auth.application.interpretation({
          ...operation,
          ...(verificationAction ? { verificationAction } : {}),
          ...(verificationRecoveryToken ? { verificationRecoveryToken } : {}),
        });
        if (!result) {
          return error("Document not found.", 404);
        }
        if (operation.interpret && result.verification?.status === "queued") {
          scheduleDocumentVerification(auth.application, {
            ...operation,
            interpret: false,
            verificationAction: "start",
          });
        }
        let facts: { proposedCount: number; failedCount: number } | undefined;
        if (
          reviewing &&
          result.proposal &&
          result.review &&
          deps.onInterpretationReviewed
        ) {
          const proposal = result.proposal;
          const fields = proposal.fields.filter(
            (field, index) =>
              (field.key === "applicant_name" || field.key === "birth_date") &&
              result.review?.some(
                (entry) =>
                  entry.index === index &&
                  entry.decision === "accept" &&
                  entry.value === field.value
              )
          );
          if (fields.length) {
            try {
              const outcome = await deps.onInterpretationReviewed({
                actorUserId: auth.actorUserId,
                projectId,
                runId: parsed.data.runId,
                interpretation: { ...proposal, fields },
              });
              facts = {
                proposedCount: outcome.proposedCount,
                failedCount: outcome.failedCount,
              };
            } catch {
              facts = { proposedCount: 0, failedCount: fields.length };
            }
          }
        }
        return json(
          {
            status: result.status,
            ...(result.proposal
              ? {
                  proposal: documentInterpretationSchema.parse(result.proposal),
                }
              : {}),
            ...(result.verification
              ? { verification: verificationView.parse(result.verification) }
              : {}),
            ...(result.review
              ? {
                  review: interpretationReview.parse(result.review),
                  reviewRevision: result.reviewRevision,
                }
              : {}),
            ...(facts ? { facts } : {}),
          },
          result.status === "conflict" ? 409 : 200
        );
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Document interpretation is unavailable."
        );
      }
    },
    async readExtractedContent(
      request: Request,
      projectId: string,
      assetId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "read");
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      const search = new URL(request.url).searchParams;
      const versionId = UUID.safeParse(search.get("versionId"));
      const runId = UUID.safeParse(search.get("runId"));
      const page = contentPage.safeParse(Number(search.get("page") ?? "1"));
      if (!versionId.success || !runId.success || !page.success) {
        return error("Invalid document request.", 400);
      }
      if (!auth.application.readExtractedContent) {
        return error("Extracted content is unavailable.", 503);
      }
      try {
        const content = await auth.application.readExtractedContent({
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
          versionId: versionId.data,
          runId: runId.data,
          page: page.data,
        });
        if (!content) {
          return error("Extracted content not found.", 404);
        }
        const view = contentResponseSchema.parse(content);
        if (
          view.versionId !== versionId.data ||
          view.runId !== runId.data ||
          view.page !== page.data
        ) {
          throw new TypeError("invalid_content_page");
        }
        return json({ content: view });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Extracted content is unavailable."
        );
      }
    },

    async list(request: Request, projectId: string): Promise<Response> {
      const auth = await access(request, projectId, "list");
      if ("response" in auth) {
        return auth.response;
      }
      const search = new URL(request.url).searchParams;
      const offsetParam = search.get("offset");
      const limit = 50;
      const offset = offsetParam === null ? undefined : Number(offsetParam);
      if (
        offset !== undefined &&
        (!Number.isSafeInteger(offset) || offset < 0)
      ) {
        return error("Invalid file page.", 400);
      }
      try {
        const scope = { actorUserId: auth.actorUserId, projectId };
        const [rows, uploadProjectRevision] = await Promise.all([
          auth.application.listMetadata({
            ...scope,
            limit: offset === undefined ? limit : limit + 1,
            ...(offset === undefined ? {} : { offset }),
          }),
          search.get("uploadRevision") === "1"
            ? auth.application
                .uploadProjectRevision?.(scope)
                .catch(() => undefined)
            : undefined,
        ]);
        return json({
          documents: rows.slice(0, limit).map(safeMetadata),
          uploadNotice: deps.uploadNotice,
          ...(Number.isSafeInteger(uploadProjectRevision)
            ? { uploadProjectRevision }
            : {}),
          ...(offset !== undefined && rows.length > limit
            ? { nextOffset: offset + limit }
            : {}),
        });
      } catch (cause) {
        return applicationFailureResponse(cause);
      }
    },

    async upload(request: Request, projectId: string): Promise<Response> {
      const auth = await access(request, projectId, "upload");
      if ("response" in auth) {
        return auth.response;
      }
      const localConsent = deps.uploadNotice
        ? request.headers.get("x-project-document-consent") ===
          deps.uploadNotice.version
        : deps.localNoticeVersion
          ? request.headers.get("x-project-document-local-consent") ===
            deps.localNoticeVersion
          : undefined;
      if (localConsent === false) {
        return error("Accept the file preparation notice to continue.", 400);
      }
      const headers = uploadHeadersSchema.safeParse({
        operationId: request.headers.get("x-operation-id"),
        expectedProjectRevision: request.headers.get(
          "x-expected-project-revision"
        ),
        filename: request.headers.get("x-original-filename"),
      });
      if (!headers.success) {
        return error("Invalid document request.", 400);
      }
      try {
        const bytes = await boundedBytes(request);
        let decodedFilename: string;
        try {
          decodedFilename = decodeURIComponent(headers.data.filename);
        } catch {
          return error("Invalid document request.", 400);
        }
        const filename = normalizeOriginalFilename(decodedFilename);
        const declaredMimeType =
          request.headers.get("content-type")?.split(";", 1)[0]?.trim() ?? "";
        const validated = await validateMatterDocument({
          bytes,
          filename,
          declaredMimeType,
        });
        if (
          localConsent &&
          !["pdf", "docx", "jpeg", "png"].includes(validated.format.id)
        ) {
          return error("Upload a PDF, DOCX, JPG or PNG file.", 415);
        }
        const receipt = safeOperationResponse(
          await auth.application.createDirectUpload({
            actorUserId: auth.actorUserId,
            projectId,
            operationId: headers.data.operationId,
            expectedProjectRevision: headers.data.expectedProjectRevision,
            filename: validated.originalFilename,
            declaredMimeType,
            canonicalMime: validated.mimeType,
            formatId: validated.format.id,
            sha256: sha256(bytes),
            bytes,
            ...(localConsent ? { localConsent: true as const } : {}),
            ...(localConsent &&
            request.headers.get("x-project-document-ai-consent") ===
              PROJECT_DOCUMENT_AI_NOTICE_VERSION
              ? { projectAiConsent: true as const }
              : {}),
            ...(localConsent &&
            request.headers.get("x-project-document-download-consent") ===
              PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION
              ? { ownerDownloadConsent: true as const }
              : {}),
          }),
          headers.data.operationId
        );
        let automaticProcessing:
          | {
              storage: "stored";
              scan?: ProjectDocumentOperationResponse["securityStatus"];
              extraction?: ProjectDocumentProcessingSummary["status"];
              interpretation?: ProjectDocumentInterpretationState;
              recoveryRequired: boolean;
            }
          | undefined;
        if (
          localConsent &&
          receipt.storageStatus === "stored" &&
          auth.application.processDocument
        ) {
          try {
            const result = await processStoredDocument(auth.application, {
              actorUserId: auth.actorUserId,
              projectId,
              assetId: receipt.assetId,
              versionId: receipt.versionId,
            });
            receipt.securityStatus = result.securityStatus;
            receipt.projectRevision = result.projectRevision;
            automaticProcessing = {
              storage: "stored",
              scan: result.securityStatus,
              extraction: result.extraction?.status,
              interpretation: result.interpretationStatus,
              recoveryRequired: result.securityStatus === "pending",
            };
          } catch {
            automaticProcessing = { storage: "stored", recoveryRequired: true };
          }
        }
        return json(
          { document: receipt, automaticProcessing },
          receipt.replayed ? 200 : 201
        );
      } catch (cause) {
        if (cause instanceof RangeError) {
          return error("The selected file is too large.", 413);
        }
        if (cause instanceof MatterDocumentValidationError) {
          return error(cause.message, cause.status);
        }
        if (
          cause instanceof ProjectDocumentApplicationError &&
          cause.code === "revision_conflict"
        ) {
          return json(
            {
              error: "Project document state changed. Refresh and try again.",
              code: "revision_conflict",
            },
            409
          );
        }
        return applicationFailureResponse(cause);
      }
    },

    async importChatDocument(
      request: Request,
      projectId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "import");
      if ("response" in auth) {
        return auth.response;
      }
      let raw: unknown;
      try {
        raw = await boundedJson(request);
      } catch (cause) {
        return error(
          "Invalid document request.",
          cause instanceof RangeError ? 413 : 400
        );
      }
      const body = importBodySchema.safeParse(raw);
      if (!body.success) {
        return error(
          "Explicit versioned import acknowledgement is required.",
          400
        );
      }
      try {
        const receipt = safeOperationResponse(
          await auth.application.importOwnedChatDocument({
            actorUserId: auth.actorUserId,
            projectId,
            ...body.data,
          }),
          body.data.operationId
        );
        return json({ document: receipt }, receipt.replayed ? 200 : 201);
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Project document import is unavailable."
        );
      }
    },

    async createImportConsentAcknowledgement(
      request: Request,
      projectId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "import");
      if ("response" in auth) {
        return auth.response;
      }
      let raw: unknown;
      try {
        raw = await boundedJson(request);
      } catch (cause) {
        return error(
          "Invalid consent request.",
          cause instanceof RangeError ? 413 : 400
        );
      }
      const body = importConsentBodySchema.safeParse(raw);
      if (!body.success) {
        return error("Explicit import consent is required.", 400);
      }
      try {
        const receipt =
          await auth.application.issueImportConsentAcknowledgement({
            actorUserId: auth.actorUserId,
            projectId,
            sourceChatId: body.data.sourceChatId,
            sourceDocumentId: body.data.sourceDocumentId,
            consentAccepted: true,
            noticeVersion: body.data.noticeVersion,
          });
        if (
          typeof receipt.acknowledgement !== "string" ||
          receipt.acknowledgement.length < 32 ||
          receipt.acknowledgement.length > 2048
        ) {
          return error("Consent service is unavailable.", 503);
        }
        return json({ acknowledgement: receipt.acknowledgement }, 201);
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Consent service is unavailable."
        );
      }
    },

    async metadata(
      request: Request,
      projectId: string,
      assetId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "read");
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      try {
        const value = await auth.application.getMetadata({
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
        });
        return value
          ? json({ document: safeMetadata(value) })
          : error("Document not found.", 404);
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Document lookup is unavailable."
        );
      }
    },

    async download(
      request: Request,
      projectId: string,
      assetId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "download");
      if ("response" in auth) {
        return auth.response;
      }
      const versionId =
        new URL(request.url).searchParams.get("versionId") ?? "";
      if (
        !UUID.safeParse(assetId).success ||
        !UUID.safeParse(versionId).success
      ) {
        return error("Document not found.", 404);
      }
      try {
        const value = await auth.application.download({
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
          versionId,
        });
        if (!value) {
          return error("Document not found.", 404);
        }
        if (
          value.exactVersionCleanAuthorized !== true ||
          value.storageStatus !== "stored" ||
          value.securityStatus !== "clean" ||
          value.bytes.byteLength !== value.expectedByteSize ||
          sha256(value.bytes) !== value.expectedSha256
        ) {
          return error("Document content is not available.", 503);
        }
        if (
          !MATTER_DOCUMENT_MIME_TYPES.some(
            (mime) => mime === value.canonicalMime
          )
        ) {
          return error("Document content is not available.", 503);
        }
        const filename = normalizeOriginalFilename(value.filename);
        const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(filename).replaceAll("'", "%27")}`;
        return new Response(value.bytes, {
          status: 200,
          headers: {
            "Cache-Control": "private, no-store",
            Pragma: "no-cache",
            "Content-Type": value.canonicalMime,
            "Content-Length": String(value.bytes.byteLength),
            "Content-Disposition": disposition,
            "X-Content-Type-Options": "nosniff",
          },
        });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Document content is not available."
        );
      }
    },

    async withdraw(
      request: Request,
      projectId: string,
      assetId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "withdraw");
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      let raw: unknown;
      try {
        raw = await boundedJson(request);
      } catch (cause) {
        return error(
          "Invalid document request.",
          cause instanceof RangeError ? 413 : 400
        );
      }
      const body = withdrawBodySchema.safeParse(raw);
      if (!body.success) {
        return error("Invalid document request.", 400);
      }
      try {
        const result = safeWithdrawalResponse(
          await auth.application.withdraw({
            actorUserId: auth.actorUserId,
            projectId,
            assetId,
            ...body.data,
          }),
          assetId
        );
        return json({ document: result });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Document withdrawal is unavailable."
        );
      }
    },

    /**
     * Phase 14-B R1-03: the explicit processing action that completes the
     * Document → Evidence → proposed-Facts path. It is gated by exactly the same
     * authentication, feature flag, trusted-readiness, schema and rate-limit checks as the
     * rest of the customer document surface, so it is unreachable while the documents
     * runtime is closed.
     */
    async extractEvidence(
      request: Request,
      projectId: string,
      assetId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "extract");
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      let raw: unknown;
      try {
        raw = await boundedJson(request);
      } catch (cause) {
        return error(
          "Invalid document request.",
          cause instanceof RangeError ? 413 : 400
        );
      }
      const body = extractBodySchema.safeParse(raw);
      if (!body.success) {
        return error("Invalid document request.", 400);
      }
      if (body.data.action === "process") {
        try {
          const result = await processStoredDocument(auth.application, {
            actorUserId: auth.actorUserId,
            projectId,
            assetId,
            versionId: body.data.versionId,
          });
          return json({
            scan: {
              securityStatus: result.securityStatus,
              projectRevision: result.projectRevision,
            },
            ...(result.extraction ? { evidence: result.extraction } : {}),
            interpretationStatus: result.interpretationStatus,
            proposedFacts: result.proposedFacts,
          });
        } catch (cause) {
          return applicationFailureResponse(
            cause,
            "Document processing is unavailable."
          );
        }
      }
      if (body.data.action === "scan") {
        if (!auth.application.scanDocument) {
          return error("Document scanning is unavailable.", 503);
        }
        try {
          const result = await auth.application.scanDocument({
            actorUserId: auth.actorUserId,
            projectId,
            assetId,
            versionId: body.data.versionId,
          });
          return json({
            scan: {
              securityStatus: result.securityStatus,
              projectRevision: result.projectRevision,
            },
          });
        } catch (cause) {
          return applicationFailureResponse(
            cause,
            "Document scanning is unavailable."
          );
        }
      }
      // Evidence extraction exists only where the runtime composes it (storage + scan).
      if (!auth.application.extractEvidence) {
        return error("Document processing is unavailable.", 503);
      }
      let result: Awaited<
        ReturnType<
          NonNullable<ProjectDocumentCustomerApplication["extractEvidence"]>
        >
      >;
      try {
        result = await auth.application.extractEvidence({
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
          versionId: body.data.versionId,
          operationId: body.data.operationId,
          expectedProjectRevision: body.data.expectedProjectRevision,
        });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Document processing is unavailable."
        );
      }
      // Proposed Project Facts are a follow-on effect: a failure here is reported to the
      // caller but never turns a successful extraction into an error, and nothing is
      // auto-confirmed.
      let facts: {
        proposedCount: number;
        failedCount: number;
        skipped: boolean;
        recognition?: ProjectDocumentFactRecognition;
      } | null = null;
      if (
        deps.onEvidenceRunCompleted &&
        (result.status === "complete" || result.status === "partial")
      ) {
        try {
          const hookResult = await deps.onEvidenceRunCompleted({
            actorUserId: auth.actorUserId,
            projectId,
            runId: result.runId,
            expectedProjectRevision: result.projectRevision,
          });
          facts = {
            proposedCount: hookResult.proposedCount,
            failedCount: hookResult.failedCount,
            skipped: hookResult.skippedBecauseRunIncomplete,
            recognition: hookResult.recognition,
          };
        } catch {
          facts = null;
        }
      }
      return json({
        evidence: {
          runId: result.runId,
          status: result.status,
          candidateCount: result.candidateCount,
          generation: result.generation,
        },
        proposedFacts: facts,
      });
    },

    async authorizeExistingVersion(
      request: Request,
      projectId: string,
      assetId: string
    ) {
      const auth = await access(request, projectId, "withdraw");
      if ("response" in auth) {
        return auth.response;
      }
      if (
        request.headers.get("sec-fetch-site") === "cross-site" ||
        !actionProposalSameOrigin(request, deps.publicOrigin)
      ) {
        return error("Invalid document request.", 403);
      }
      if (!auth.application.authorizeExistingVersion) {
        return error("Document permission is unavailable.", 503);
      }
      if (!UUID.safeParse(assetId).success) {
        return error("Document not found.", 404);
      }
      try {
        const body = z
          .object({
            versionId: UUID,
            purpose: z.enum(["ai_context", "download"]),
            operationId: UUID,
            expectedProjectRevision: EXPECTED_REVISION,
            acceptedNotice: z.string(),
          })
          .strict()
          .safeParse(await boundedJson(request));
        if (!body.success) {
          return error("Invalid document request.", 400);
        }
        const { acceptedNotice, ...grant } = body.data;
        const notice =
          grant.purpose === "ai_context"
            ? PROJECT_DOCUMENT_AI_NOTICE_VERSION
            : PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION;
        if (acceptedNotice !== notice) {
          return error("Document permission requires consent.", 400);
        }
        const outcome = await auth.application.authorizeExistingVersion({
          ...grant,
          actorUserId: auth.actorUserId,
          projectId,
          assetId,
        });
        if (outcome.revokedAt) {
          return error(
            "This permission was revoked. Confirm a new authorization.",
            409
          );
        }
        return json({
          grant: {
            id: outcome.grantId,
            purpose: grant.purpose,
            projectRevision: outcome.projectRevision,
          },
        });
      } catch (cause) {
        if (
          cause instanceof SyntaxError ||
          cause instanceof RangeError ||
          cause instanceof TypeError
        ) {
          return error(
            "Invalid document request.",
            cause instanceof RangeError ? 413 : 400
          );
        }
        return applicationFailureResponse(
          cause,
          "Document permission is unavailable."
        );
      }
    },

    async revokeGrant(
      request: Request,
      projectId: string,
      grantId: string
    ): Promise<Response> {
      const auth = await access(request, projectId, "withdraw");
      if ("response" in auth) {
        return auth.response;
      }
      if (!UUID.safeParse(grantId).success) {
        return error("Grant not found.", 404);
      }
      let raw: unknown;
      try {
        raw = await boundedJson(request);
      } catch (cause) {
        return error(
          "Invalid document request.",
          cause instanceof RangeError ? 413 : 400
        );
      }
      const body = withdrawBodySchema.safeParse(raw);
      if (!body.success) {
        return error("Invalid document request.", 400);
      }
      try {
        const result = safeGrantRevocationResponse(
          await auth.application.revokeCreatorGrant({
            actorUserId: auth.actorUserId,
            projectId,
            grantId,
            ...body.data,
          }),
          grantId
        );
        return json({ grant: result });
      } catch (cause) {
        return applicationFailureResponse(
          cause,
          "Grant revocation is unavailable."
        );
      }
    },
  };
}
