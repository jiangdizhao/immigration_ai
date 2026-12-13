import { createHash, randomUUID } from "node:crypto";
import type { SourceLocator } from "@/lib/matter-documents/processing/types";
import {
  parseProjectEvidenceDocument,
  projectEvidenceFormat,
  projectEvidenceMaxBytes,
  supportsProjectOcr,
} from "./evidence-formats";
import {
  MAX_PROJECT_EVIDENCE_CANDIDATES,
  MAX_PROJECT_EVIDENCE_EXCERPT_CHARS,
} from "./types";

export type ProjectEvidenceLocator = (
  | { kind: "line"; start: number; end: number }
  | { kind: "row"; start: number; end: number }
  | { kind: "json_path"; path: string }
  | { kind: "page"; page: number }
  | { kind: "block"; start: number; end: number }
  | { kind: "sheet_row"; sheet: string; start: number; end: number }
  | { kind: "image"; image: number }
  | { kind: "unsupported" }
) & { textStart?: number; textEnd?: number };

export type ProjectEvidenceCandidate = {
  ordinal: number;
  locator: ProjectEvidenceLocator;
  excerpt: string;
  excerptSha256: string;
  extractionMethod: "native" | "vision_fallback";
  provenance: Record<string, string | number | boolean | null>;
};

export type ProjectEvidenceRunStatus =
  | "complete"
  | "partial"
  | "unsupported"
  | "failed";

export type ProjectEvidenceRun = {
  id: string;
  projectId: string;
  assetId: string;
  versionId: string;
  generation: number;
  sourceSha256: string;
  parserVersion: string;
  status: ProjectEvidenceRunStatus;
  errorCode: string | null;
  candidates: readonly ProjectEvidenceCandidate[];
};

export type VerifiedEvidenceSource = {
  projectId: string;
  assetId: string;
  versionId: string;
  generation: number;
  lifecycle: "active" | "withdrawn" | "deletion_pending" | "deleted";
  storageStatus: "pending" | "stored" | "failed" | "cleanup_pending";
  securityStatus: "pending" | "clean" | "rejected" | "failed";
  storageKey: string;
  objectVersionId: string | null;
  sha256: string;
  byteSize: number;
  canonicalMime: string;
};

export type AuthenticatedScanAttestation = {
  projectId: string;
  versionId: string;
  generation: number;
  objectVersionId: string;
  sha256: string;
  verdict: "clean";
  authenticated: true;
};

export type ProjectEvidenceReferenceRequest = {
  actorUserId: string;
  projectId: string;
  evidenceRef: string;
};

export interface ProjectDocumentEvidencePersistence {
  findSource(input: {
    projectId: string;
    assetId: string;
    versionId: string;
  }): Promise<VerifiedEvidenceSource | null>;
  canExtract(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
  }): Promise<boolean>;
  findReplay(input: {
    actorUserId: string;
    source: VerifiedEvidenceSource;
    parserVersion: string;
  }): Promise<ProjectEvidenceRun | null>;
  findRunForReferenceIssue(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
  }): Promise<ProjectEvidenceRun | null>;
  saveRun(input: {
    run: ProjectEvidenceRun;
    source: VerifiedEvidenceSource;
    actorUserId: string;
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<ProjectEvidenceRun>;
  issueReference(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    candidateOrdinal: number;
  }): Promise<string>;
  issueReferences?(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    candidateOrdinals: readonly number[];
  }): Promise<string[]>;
  resolveReference(input: ProjectEvidenceReferenceRequest): Promise<{
    run: ProjectEvidenceRun;
    candidate: ProjectEvidenceCandidate;
  } | null>;
}

export interface ExactProjectDocumentReader {
  readExactVersion(input: {
    storageKey: string;
    objectVersionId: string;
    expectedSha256: string;
    expectedByteSize: number;
  }): Promise<Uint8Array>;
}

/** This verifier must be composed only with an authenticated scan attestation source. */
export type AuthenticatedScanVerifier = (input: {
  source: VerifiedEvidenceSource;
}) => Promise<AuthenticatedScanAttestation | null>;

export class ProjectEvidenceError extends Error {
  readonly code:
    | "forbidden"
    | "source_unavailable"
    | "scan_unverified"
    | "integrity_mismatch"
    | "revision_conflict"
    | "stale_source"
    | "invalid_request"
    | "recovery_needed";

  constructor(code: ProjectEvidenceError["code"]) {
    super(code);
    this.name = "ProjectEvidenceError";
    this.code = code;
  }
}

export const PROJECT_EVIDENCE_PARSER_VERSION = "native_pdf_docx_text_v1";
export function projectEvidenceParserVersion(mime: string) {
  return supportsProjectOcr(projectEvidenceFormat(mime)?.format)
    ? "native_with_ocr_v2"
    : PROJECT_EVIDENCE_PARSER_VERSION;
}
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function mapLocator(locator: SourceLocator): ProjectEvidenceLocator {
  if (locator.kind === "lines") {
    return { kind: "line", start: locator.lineStart, end: locator.lineEnd };
  }
  if (locator.kind === "rows") {
    return { kind: "row", start: locator.rowStart, end: locator.rowEnd };
  }
  if (locator.kind === "json_path") {
    return { kind: "json_path", path: locator.path };
  }
  if (locator.kind === "page") {
    return { kind: "page", page: locator.pageNumber };
  }
  if (locator.kind === "document_block") {
    return {
      kind: "block",
      start: locator.paragraphStart,
      end: locator.paragraphEnd,
    };
  }
  if (locator.kind === "sheet_rows") {
    return {
      kind: "sheet_row",
      sheet: locator.sheetName,
      start: locator.rowStart,
      end: locator.rowEnd,
    };
  }
  if (locator.kind === "image") {
    return { kind: "image", image: locator.imageNumber };
  }
  return { kind: "unsupported" };
}

function* evidenceSpans(text: string) {
  const limit = MAX_PROJECT_EVIDENCE_EXCERPT_CHARS;
  if (text.length <= limit) {
    yield { start: 0, end: text.length };
    return;
  }
  let start = 0;
  for (const { index, segment } of new Intl.Segmenter(undefined, {
    granularity: "word",
  }).segment(text)) {
    const end = index + segment.length;
    if (end - start <= limit) continue;
    if (index > start) yield { start, end: index };
    start = index;
    if (segment.length > limit) {
      // Omit an overlong token and report partial evidence. A slice of an
      // identifier is itself unsafe to use as an applicant value.
      if (segment.trim()) yield null;
      start = end;
    }
  }
  if (start < text.length) yield { start, end: text.length };
}

export function isAttestationForSource(
  proof: AuthenticatedScanAttestation | null,
  source: VerifiedEvidenceSource
): proof is AuthenticatedScanAttestation {
  return (
    proof?.authenticated === true &&
    proof.verdict === "clean" &&
    proof.projectId === source.projectId &&
    proof.versionId === source.versionId &&
    proof.generation === source.generation &&
    proof.objectVersionId === source.objectVersionId &&
    proof.sha256 === source.sha256
  );
}

export async function issueRunEvidenceReferences(
  persistence: Pick<
    ProjectDocumentEvidencePersistence,
    "issueReference" | "issueReferences"
  >,
  input: { actorUserId: string; projectId: string; run: ProjectEvidenceRun }
) {
  const target = {
    actorUserId: input.actorUserId,
    projectId: input.projectId,
    runId: input.run.id,
  };
  if (persistence.issueReferences) {
    return persistence.issueReferences({
      ...target,
      candidateOrdinals: input.run.candidates.map(({ ordinal }) => ordinal),
    });
  }
  const refs: string[] = [];
  for (const { ordinal } of input.run.candidates) {
    refs.push(
      await persistence.issueReference({ ...target, candidateOrdinal: ordinal })
    );
  }
  return refs;
}

export function createProjectDocumentEvidenceService(input: {
  persistence: ProjectDocumentEvidencePersistence;
  reader: ExactProjectDocumentReader;
  verifyAuthenticatedScan?: AuthenticatedScanVerifier;
  parserVersion?: string;
}) {
  if (
    input.parserVersion &&
    !/^[a-z0-9_.-]{1,64}$/u.test(input.parserVersion)
  ) {
    throw new TypeError("invalid_parser_version");
  }

  return {
    async extract(inputValue: {
      actorUserId: string;
      projectId: string;
      assetId: string;
      versionId: string;
      operationId: string;
      expectedProjectRevision: number;
    }): Promise<ProjectEvidenceRun> {
      if (
        !inputValue.actorUserId ||
        !inputValue.projectId ||
        !inputValue.assetId ||
        !inputValue.versionId ||
        !inputValue.operationId ||
        !Number.isSafeInteger(inputValue.expectedProjectRevision) ||
        inputValue.expectedProjectRevision < 1
      ) {
        throw new ProjectEvidenceError("invalid_request");
      }
      const source = await input.persistence.findSource(inputValue);
      if (
        !source ||
        source.projectId !== inputValue.projectId ||
        source.assetId !== inputValue.assetId ||
        source.versionId !== inputValue.versionId ||
        source.lifecycle !== "active" ||
        source.storageStatus !== "stored" ||
        source.securityStatus !== "clean" ||
        !source.objectVersionId
      ) {
        throw new ProjectEvidenceError("source_unavailable");
      }
      if (
        !input.verifyAuthenticatedScan ||
        !isAttestationForSource(
          await input.verifyAuthenticatedScan({ source }),
          source
        )
      ) {
        throw new ProjectEvidenceError("scan_unverified");
      }
      if (
        !(await input.persistence.canExtract({
          actorUserId: inputValue.actorUserId,
          projectId: source.projectId,
          assetId: source.assetId,
          versionId: source.versionId,
        }))
      ) {
        throw new ProjectEvidenceError("forbidden");
      }
      const parserVersion =
        input.parserVersion ??
        projectEvidenceParserVersion(source.canonicalMime);
      const replay = await input.persistence.findReplay({
        actorUserId: inputValue.actorUserId,
        source,
        parserVersion,
      });
      if (replay) {
        return replay;
      }
      if (
        source.byteSize < 1 ||
        source.byteSize >
          (projectEvidenceMaxBytes(source.canonicalMime) ??
            DEFAULT_MAX_BYTES) ||
        !/^[0-9a-f]{64}$/u.test(source.sha256)
      ) {
        throw new ProjectEvidenceError("source_unavailable");
      }
      const bytes = await input.reader.readExactVersion({
        storageKey: source.storageKey,
        objectVersionId: source.objectVersionId,
        expectedSha256: source.sha256,
        expectedByteSize: source.byteSize,
      });
      if (
        bytes.byteLength !== source.byteSize ||
        digest(bytes) !== source.sha256
      ) {
        throw new ProjectEvidenceError("integrity_mismatch");
      }
      // Recheck the independent scan and permission after I/O to close revocation races.
      const [currentSource, stillAllowed, currentProof] = await Promise.all([
        input.persistence.findSource(inputValue),
        input.persistence.canExtract({
          actorUserId: inputValue.actorUserId,
          projectId: source.projectId,
          assetId: source.assetId,
          versionId: source.versionId,
        }),
        input.verifyAuthenticatedScan({ source }),
      ]);
      if (
        !currentSource ||
        currentSource.lifecycle !== "active" ||
        currentSource.generation !== source.generation ||
        currentSource.objectVersionId !== source.objectVersionId ||
        currentSource.sha256 !== source.sha256 ||
        currentSource.securityStatus !== "clean"
      ) {
        throw new ProjectEvidenceError("stale_source");
      }
      if (!stillAllowed) {
        throw new ProjectEvidenceError("forbidden");
      }
      if (!isAttestationForSource(currentProof, source)) {
        throw new ProjectEvidenceError("scan_unverified");
      }

      let parsed: Awaited<ReturnType<typeof parseProjectEvidenceDocument>> =
        null;
      let errorCode: string | null = null;
      try {
        parsed = await parseProjectEvidenceDocument({
          bytes,
          canonicalMime: source.canonicalMime,
        });
      } catch (error) {
        errorCode =
          error instanceof Error && error.message === "malformed_document"
            ? "malformed_document"
            : "processing_failed";
      }
      const units = parsed?.units ?? [];
      const candidates: ProjectEvidenceCandidate[] = [];
      let capped = false;
      unitsLoop: for (const unit of units) {
        const locator = mapLocator(unit.locator);
        for (const span of evidenceSpans(unit.extractedText)) {
          if (!span) {
            capped = true;
            continue;
          }
          if (candidates.length === MAX_PROJECT_EVIDENCE_CANDIDATES) {
            capped = true;
            break unitsLoop;
          }
          const excerpt = unit.extractedText.slice(span.start, span.end);
          if (!excerpt.trim()) continue;
          candidates.push({
            ordinal: candidates.length + 1,
            locator:
              span.start === 0 && span.end === unit.extractedText.length
                ? locator
                : { ...locator, textStart: span.start, textEnd: span.end },
            excerpt,
            excerptSha256: digest(Buffer.from(excerpt, "utf8")),
            extractionMethod: unit.extractionMethod,
            provenance: { ...unit.provenance, contentUntrusted: true },
          });
        }
      }
      const status: ProjectEvidenceRunStatus = errorCode
        ? "failed"
        : parsed
          ? parsed.truncated || parsed.status !== "complete" || capped
            ? "partial"
            : "complete"
          : "unsupported";
      return input.persistence.saveRun({
        source,
        actorUserId: inputValue.actorUserId,
        operationId: inputValue.operationId,
        expectedProjectRevision: inputValue.expectedProjectRevision,
        run: {
          id: randomUUID(),
          projectId: source.projectId,
          assetId: source.assetId,
          versionId: source.versionId,
          generation: source.generation,
          sourceSha256: source.sha256,
          parserVersion,
          status,
          errorCode,
          candidates,
        },
      });
    },

    async issueEvidenceRefs(inputValue: {
      actorUserId: string;
      projectId: string;
      runId: string;
    }) {
      const run = await input.persistence.findRunForReferenceIssue(inputValue);
      if (
        !run ||
        run.projectId !== inputValue.projectId ||
        (run.status !== "complete" && run.status !== "partial")
      ) {
        throw new ProjectEvidenceError("forbidden");
      }
      return issueRunEvidenceReferences(input.persistence, {
        ...inputValue,
        run,
      });
    },

    resolveEvidenceRef(inputValue: {
      actorUserId: string;
      projectId: string;
      evidenceRef: string;
    }) {
      return input.persistence.resolveReference(inputValue);
    },
  };
}
