import { MATTER_DOCUMENT_MIME } from "@/lib/matter-documents/formats";
import type {
  ProjectDocumentFactRecognition,
  ProjectDocumentProcessingSummary,
} from "@/lib/project-documents/types";

/**
 * Phase 13 M9-A — Project document centre view model.
 *
 * Pure, dependency-free helpers over the *already authorized* M2 metadata list. The
 * server only ever returns versions the requesting actor holds a grant for, so this
 * module must not and cannot widen that list: it filters, searches and formats what
 * arrived.
 *
 * A listed row is metadata, not content. Nothing here implies the bytes are readable,
 * scanned clean or usable as AI evidence — those are separate grants and separate
 * server checks, and the UI says so.
 */

export const PROJECT_DOCUMENT_ORIGIN_KINDS = [
  "direct_upload",
  "explicit_chat_import",
] as const;
export type ProjectDocumentOriginKind =
  (typeof PROJECT_DOCUMENT_ORIGIN_KINDS)[number];

export const PROJECT_DOCUMENT_LIFECYCLES = [
  "active",
  "withdrawn",
  "deletion_pending",
  "deleted",
] as const;
export type ProjectDocumentLifecycle =
  (typeof PROJECT_DOCUMENT_LIFECYCLES)[number];

export const PROJECT_DOCUMENT_STORAGE_STATUSES = [
  "pending",
  "stored",
  "failed",
  "cleanup_pending",
] as const;
export type ProjectDocumentStorageStatus =
  (typeof PROJECT_DOCUMENT_STORAGE_STATUSES)[number];

export const PROJECT_DOCUMENT_SECURITY_STATUSES = [
  "pending",
  "clean",
  "rejected",
  "failed",
] as const;
export type ProjectDocumentSecurityStatus =
  (typeof PROJECT_DOCUMENT_SECURITY_STATUSES)[number];

export const PROJECT_DOCUMENT_INTERPRETATION_STATES = [
  "not_started",
  "not_authorized",
  "unavailable",
  "pending",
  "ready",
  "failed",
  "verification_required",
  "verification_queued",
  "verification_pending",
  "verified",
  "verification_incomplete",
  "verification_interrupted",
  "verification_unavailable",
] as const;
export type ProjectDocumentInterpretationState =
  (typeof PROJECT_DOCUMENT_INTERPRETATION_STATES)[number];

export function isDocumentVerificationPending(
  status: ProjectDocumentInterpretationState | undefined
) {
  return status === "verification_queued" || status === "verification_pending";
}

export type ProjectDocumentRow = {
  assetId: string;
  versionId: string;
  versionNumber: number;
  currentVersion?: boolean;
  lifecycle: ProjectDocumentLifecycle;
  originKind: ProjectDocumentOriginKind;
  canonicalMime: string;
  displayName?: string;
  byteSize: number;
  storageStatus: ProjectDocumentStorageStatus;
  securityStatus: ProjectDocumentSecurityStatus;
  processingAvailable?: boolean;
  aiGrantId?: string;
  downloadAvailable?: boolean;
  grantControlsAvailable?: boolean;
  createdAt?: string;
  processing?: ProjectDocumentProcessingSummary;
  interpretationStatus?: ProjectDocumentInterpretationState;
};

const RUN_STATUSES = [
  "not_started",
  "in_progress",
  "complete",
  "partial",
  "unsupported",
  "failed",
] as const;

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseProcessing(
  value: unknown
): ProjectDocumentProcessingSummary | null {
  if (
    !isRecord(value) ||
    !isOneOf(RUN_STATUSES, value.status) ||
    !nonnegativeInteger(value.candidateCount)
  ) {
    return null;
  }
  if (
    typeof value.runId !== "string" &&
    !(
      value.runId === null &&
      (value.status === "not_started" || value.status === "unsupported")
    )
  ) {
    return null;
  }
  return {
    status: value.status,
    runId: value.runId,
    candidateCount: value.candidateCount,
  };
}

export function parseProjectDocumentExtraction(value: unknown) {
  if (!isRecord(value)) {
    return null;
  }
  const evidence = parseProcessing(value.evidence);
  if (
    !evidence?.runId ||
    evidence.status === "not_started" ||
    evidence.status === "in_progress"
  ) {
    return null;
  }
  const facts = value.proposedFacts;
  const recognized =
    isRecord(facts) &&
    isOneOf(
      ["no_supported_fields", "already_recorded", "recognized"] as const,
      facts.recognition
    )
      ? (facts.recognition satisfies ProjectDocumentFactRecognition)
      : undefined;
  const proposedFacts =
    isRecord(facts) &&
    nonnegativeInteger(facts.proposedCount) &&
    nonnegativeInteger(facts.failedCount) &&
    typeof facts.skipped === "boolean"
      ? {
          proposedCount: facts.proposedCount,
          failedCount: facts.failedCount,
          skipped: facts.skipped,
          ...(recognized ? { recognition: recognized } : {}),
        }
      : null;
  return { evidence, proposedFacts };
}

export function formatProjectDocumentSize(bytes: number, locale: string) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (bytes >= 1024 ** 2) {
    return `${number.format(bytes / 1024 ** 2)} MiB`;
  }
  if (bytes >= 1024) {
    return `${number.format(bytes / 1024)} KiB`;
  }
  return `${number.format(bytes)} B`;
}

const fileTypes: Record<string, string> = {
  [MATTER_DOCUMENT_MIME.pdf]: "PDF",
  [MATTER_DOCUMENT_MIME.doc]: "Word",
  [MATTER_DOCUMENT_MIME.docx]: "Word",
  [MATTER_DOCUMENT_MIME.jpeg]: "JPG",
  [MATTER_DOCUMENT_MIME.png]: "PNG",
  [MATTER_DOCUMENT_MIME.xlsx]: "Excel",
  [MATTER_DOCUMENT_MIME.xls]: "Excel",
  [MATTER_DOCUMENT_MIME.markdown]: "Markdown",
  [MATTER_DOCUMENT_MIME.csv]: "CSV",
  [MATTER_DOCUMENT_MIME.json]: "JSON",
};

export function projectDocumentTypeLabel(mime: string, locale: string) {
  const zh = locale.startsWith("zh");
  if (mime === MATTER_DOCUMENT_MIME.txt) {
    return zh ? "文本文件" : "Text file";
  }
  const type = fileTypes[mime];
  return type
    ? zh
      ? `${type} 文件`
      : `${type} file`
    : zh
      ? "项目文件"
      : "Project file";
}

export function projectDocumentAddedLabel(createdAt: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(createdAt));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(
  values: readonly T[],
  candidate: unknown
): candidate is T {
  return (
    typeof candidate === "string" &&
    (values as readonly string[]).includes(candidate)
  );
}

/** Strict parse: an unknown enum value makes the whole response unusable. */
export function parseProjectDocumentRows(
  value: unknown,
  field: "documents" | "document"
): ProjectDocumentRow | ProjectDocumentRow[] | null {
  const single = field === "document";
  const raw = isRecord(value) ? value[field] : null;
  const rows = single ? (isRecord(raw) ? [raw] : null) : raw;
  if (!Array.isArray(rows)) {
    return null;
  }
  const parsed: ProjectDocumentRow[] = [];
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row.assetId !== "string" ||
      typeof row.versionId !== "string" ||
      !Number.isSafeInteger(row.versionNumber) ||
      (row.versionNumber as number) < 1 ||
      !isOneOf(PROJECT_DOCUMENT_LIFECYCLES, row.lifecycle) ||
      !isOneOf(PROJECT_DOCUMENT_ORIGIN_KINDS, row.originKind) ||
      typeof row.canonicalMime !== "string" ||
      !Number.isSafeInteger(row.byteSize) ||
      (row.byteSize as number) < 0 ||
      !isOneOf(PROJECT_DOCUMENT_STORAGE_STATUSES, row.storageStatus) ||
      !isOneOf(PROJECT_DOCUMENT_SECURITY_STATUSES, row.securityStatus)
    ) {
      return null;
    }
    const processing =
      row.processingAvailable === true &&
      row.lifecycle === "active" &&
      row.securityStatus === "clean" &&
      row.storageStatus === "stored"
        ? parseProcessing(row.processing)
        : null;
    parsed.push({
      assetId: row.assetId,
      byteSize: row.byteSize as number,
      canonicalMime: row.canonicalMime,
      ...(typeof row.displayName === "string" && row.displayName.length <= 255
        ? { displayName: row.displayName }
        : {}),
      lifecycle: row.lifecycle,
      originKind: row.originKind,
      securityStatus: row.securityStatus,
      storageStatus: row.storageStatus,
      ...(typeof row.processingAvailable === "boolean"
        ? { processingAvailable: row.processingAvailable }
        : {}),
      ...(typeof row.aiGrantId === "string"
        ? { aiGrantId: row.aiGrantId }
        : {}),
      ...(row.grantControlsAvailable === true
        ? { grantControlsAvailable: true }
        : {}),
      ...(row.downloadAvailable === true ? { downloadAvailable: true } : {}),
      ...(typeof row.createdAt === "string" &&
      Number.isFinite(Date.parse(row.createdAt))
        ? { createdAt: row.createdAt }
        : {}),
      ...(processing ? { processing } : {}),
      ...(isOneOf(
        PROJECT_DOCUMENT_INTERPRETATION_STATES,
        row.interpretationStatus
      )
        ? { interpretationStatus: row.interpretationStatus }
        : {}),
      ...(typeof row.currentVersion === "boolean"
        ? { currentVersion: row.currentVersion }
        : {}),
      versionId: row.versionId,
      versionNumber: row.versionNumber as number,
    });
  }
  return single ? (parsed[0] ?? null) : parsed;
}

export type ProjectDocumentFilter = {
  origin: "all" | ProjectDocumentOriginKind;
  state: "all" | "active" | "withdrawn" | "attention";
  search: string;
};

export const DEFAULT_DOCUMENT_FILTER: ProjectDocumentFilter = {
  origin: "all",
  search: "",
  state: "all",
};

/** Storage or scan work that is not finished, or that failed. */
export function documentNeedsAttention(row: ProjectDocumentRow): boolean {
  return (
    row.storageStatus !== "stored" ||
    row.securityStatus !== "clean" ||
    row.lifecycle !== "active"
  );
}

export function filterProjectDocuments(
  rows: readonly ProjectDocumentRow[],
  filter: ProjectDocumentFilter
): ProjectDocumentRow[] {
  const search = filter.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter.origin !== "all" && row.originKind !== filter.origin) {
      return false;
    }
    if (filter.state === "active" && row.lifecycle !== "active") {
      return false;
    }
    if (filter.state === "withdrawn" && row.lifecycle === "active") {
      return false;
    }
    if (filter.state === "attention" && !documentNeedsAttention(row)) {
      return false;
    }
    if (search.length === 0) {
      return true;
    }
    return (
      row.canonicalMime.toLowerCase().includes(search) ||
      String(row.versionNumber).includes(search) ||
      row.originKind.toLowerCase().includes(search)
    );
  });
}

/** A document selection is an exact **version**, never an asset alone. */
export type ProjectDocumentSelection = {
  assetId: string;
  versionId: string;
};

/**
 * Stable identity of one authorized document version.
 *
 * One asset can expose several granted versions, so a React key or a selected-state
 * comparison must include the version or two rows of the same asset would collapse
 * into one selection.
 */
export function projectDocumentVersionKey(
  row: Pick<ProjectDocumentRow, "assetId" | "versionId">
): string {
  return `${row.assetId}:${row.versionId}`;
}

/**
 * Resolve the selected row by exact asset **and** version identity.
 *
 * Returns `null` when the selection is not in the currently visible set, so a filtered
 * or refreshed list can never silently resolve to a different version of the same
 * asset.
 */
export function selectProjectDocumentVersion(
  rows: readonly ProjectDocumentRow[],
  selection: ProjectDocumentSelection | null
): ProjectDocumentRow | null {
  if (!selection) {
    return null;
  }
  return (
    rows.find(
      (row) =>
        row.assetId === selection.assetId &&
        row.versionId === selection.versionId
    ) ?? null
  );
}

/**
 * Downloads stay a server-authorization decision; this only builds the URL for the
 * exact selected version.
 */
export function projectDocumentDownloadUrl(input: {
  projectId: string;
  assetId: string;
  versionId: string;
}): string {
  return `/api/projects/${encodeURIComponent(input.projectId)}/documents/${encodeURIComponent(input.assetId)}/download?versionId=${encodeURIComponent(input.versionId)}`;
}
