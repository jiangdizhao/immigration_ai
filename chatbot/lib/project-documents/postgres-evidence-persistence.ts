// biome-ignore-all lint/suspicious/useAwait: Methods implement the async persistence port and return Drizzle transaction promises.
import "server-only";

import { randomUUID } from "node:crypto";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { guestRegex } from "@/lib/constants";
import {
  hashProjectOperationRequest,
  validateProjectOperationId,
} from "@/lib/db/project-foundation-utils";
import type { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  projectDocumentAsset,
  projectDocumentEvidenceUnit,
  projectDocumentGrant,
  projectDocumentProcessingRun,
  projectDocumentVersion,
  projectEvent,
  projectEvidenceRef,
  projectMembership,
  projectOperation,
  studyJourneyProject,
  user,
} from "@/lib/db/schema";
import type {
  AuthenticatedScanVerifier,
  ProjectDocumentEvidencePersistence,
  ProjectEvidenceCandidate,
  ProjectEvidenceReferenceRequest,
  ProjectEvidenceRun,
  VerifiedEvidenceSource,
} from "./evidence";
import {
  isAttestationForSource,
  PROJECT_EVIDENCE_PARSER_VERSION,
  ProjectEvidenceError,
} from "./evidence";
import { projectEvidenceFormat } from "./evidence-formats";
import {
  canReviewInterpretationField,
  type DocumentInterpretation,
  documentInterpretationSchema,
  type InterpretationReview,
  interpretationReview,
  MAX_INTERPRETATION_EXCERPT_CHARS,
  MAX_INTERPRETATION_SECTIONS,
} from "./interpretation";
import {
  MAX_PROJECT_DOCUMENT_CONTENT_PAGES,
  MAX_PROJECT_EVIDENCE_CANDIDATES,
  PROJECT_DOCUMENT_CONTENT_PAGE_SIZE,
  type ProjectDocumentContentPage,
  type ProjectDocumentProcessingSummary,
} from "./types";

type Database = ReturnType<typeof getLazyDatabase>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type QueryContext = Database | Transaction;
type DocumentTarget = Pick<
  VerifiedEvidenceSource,
  "projectId" | "assetId" | "versionId"
>;
type ExtractionRun = typeof projectDocumentProcessingRun.$inferSelect;
type InterpretationTarget = DocumentTarget & {
  actorUserId: string;
  runId: string;
};

function extractionStatus(run: ExtractionRun): ProjectEvidenceRun["status"] {
  if (run.status === "failed") {
    return "failed";
  }
  switch (run.verdict) {
    case "complete":
      return "complete";
    case "partial":
    case "unsupported":
      return run.verdict;
    default:
      return "failed";
  }
}

function runEvidenceUnits(source: VerifiedEvidenceSource, runId: string) {
  return and(
    eq(projectDocumentEvidenceUnit.projectId, source.projectId),
    eq(projectDocumentEvidenceUnit.assetId, source.assetId),
    eq(projectDocumentEvidenceUnit.versionId, source.versionId),
    eq(projectDocumentEvidenceUnit.generation, source.generation),
    eq(projectDocumentEvidenceUnit.processingRunId, runId)
  );
}

function invalid(
  code: "forbidden" | "invalid_request" | "integrity_mismatch"
): never {
  const error = new Error(code);
  Object.assign(error, { code });
  throw error;
}

function candidateFromRow(
  row: typeof projectDocumentEvidenceUnit.$inferSelect
): ProjectEvidenceCandidate {
  return {
    ordinal: row.ordinal,
    locator: row.locator as ProjectEvidenceCandidate["locator"],
    excerpt: row.excerpt,
    excerptSha256: row.excerptSha256,
    extractionMethod: "native",
    provenance: row.provenance as ProjectEvidenceCandidate["provenance"],
  };
}

/**
 * Synchronous user-initiated extraction is audited as the acting customer.
 * Future async workers require a separately authorized service-principal audit
 * path instead of borrowing the initiating user's attribution.
 */
export class PostgresProjectDocumentEvidencePersistence
  implements ProjectDocumentEvidencePersistence
{
  private readonly database: Database;
  private readonly allowUser: (actorUserId: string) => boolean;
  private readonly verifyAuthenticatedScan: AuthenticatedScanVerifier;

  constructor(
    database: Database,
    verifyAuthenticatedScan: AuthenticatedScanVerifier,
    allowUser: (actorUserId: string) => boolean = () => true
  ) {
    this.database = database;
    this.allowUser = allowUser;
    this.verifyAuthenticatedScan = verifyAuthenticatedScan;
  }

  async findSource(
    input: DocumentTarget,
    query: QueryContext = this.database
  ): Promise<VerifiedEvidenceSource | null> {
    const [row] = await query
      .select({ asset: projectDocumentAsset, version: projectDocumentVersion })
      .from(projectDocumentAsset)
      .innerJoin(
        projectDocumentVersion,
        and(
          eq(projectDocumentVersion.projectId, projectDocumentAsset.projectId),
          eq(projectDocumentVersion.assetId, projectDocumentAsset.id)
        )
      )
      .where(
        and(
          eq(projectDocumentAsset.projectId, input.projectId),
          eq(projectDocumentAsset.id, input.assetId),
          eq(projectDocumentVersion.versionId, input.versionId)
        )
      )
      .limit(1);
    if (!row) {
      return null;
    }
    return {
      projectId: row.version.projectId,
      assetId: row.version.assetId,
      versionId: row.version.versionId,
      generation: row.version.processingGeneration,
      lifecycle: row.asset.lifecycle,
      storageStatus: row.version.storageStatus,
      securityStatus: row.version.securityStatus,
      storageKey: row.version.storageKey,
      objectVersionId: row.version.storageObjectVersionId,
      sha256: row.version.sha256,
      byteSize: row.version.byteSize,
      canonicalMime: row.version.canonicalMime,
    };
  }

  private async verifySource(
    input: DocumentTarget
  ): Promise<VerifiedEvidenceSource | null> {
    // Readiness can use the filesystem, run ClamAV, and read from the pool.
    // Only call this before opening a transaction.
    const source = await this.findSource(input);
    if (
      !source ||
      source.lifecycle !== "active" ||
      source.storageStatus !== "stored" ||
      source.securityStatus !== "clean" ||
      !source.objectVersionId
    ) {
      return null;
    }
    const proof = await this.verifyAuthenticatedScan({ source });
    return isAttestationForSource(proof, source) ? source : null;
  }

  private async currentSource(
    tx: Transaction,
    actorUserId: string,
    verified: VerifiedEvidenceSource
  ) {
    if (!(await this.authorized(tx, { ...verified, actorUserId }))) {
      return false;
    }
    // Completed scan attestations are immutable. Recheck the live state and every
    // part of the verified source identity while holding the Project lock, which
    // also serializes grant revocation, withdrawal, and version changes.
    const current = await this.findSource(verified, tx);
    return Boolean(
      current &&
        current.lifecycle === "active" &&
        current.storageStatus === "stored" &&
        current.securityStatus === "clean" &&
        current.generation === verified.generation &&
        current.storageKey === verified.storageKey &&
        current.objectVersionId === verified.objectVersionId &&
        current.sha256 === verified.sha256 &&
        current.byteSize === verified.byteSize &&
        current.canonicalMime === verified.canonicalMime
    );
  }

  private async authorized(
    tx: Transaction,
    input: {
      actorUserId: string;
      projectId: string;
      assetId: string;
      versionId: string;
    }
  ) {
    if (!this.allowUser(input.actorUserId)) {
      return null;
    }
    const [project] = await tx
      .select({
        id: studyJourneyProject.id,
        ownerUserId: studyJourneyProject.ownerUserId,
        status: studyJourneyProject.status,
        revision: studyJourneyProject.revision,
      })
      .from(studyJourneyProject)
      .where(eq(studyJourneyProject.id, input.projectId))
      .for("update")
      .limit(1);
    const [actor] = await tx
      .select({ email: user.email, role: user.role })
      .from(user)
      .where(eq(user.id, input.actorUserId))
      .limit(1);
    if (
      !project ||
      project.status !== "active" ||
      !actor ||
      actor.role !== "user" ||
      guestRegex.test(actor.email)
    ) {
      return null;
    }
    let membershipOk = project.ownerUserId === input.actorUserId;
    if (!membershipOk) {
      const [membership] = await tx
        .select({ status: projectMembership.status })
        .from(projectMembership)
        .where(
          and(
            eq(projectMembership.projectId, input.projectId),
            eq(projectMembership.userId, input.actorUserId)
          )
        )
        .for("update")
        .limit(1);
      membershipOk = membership?.status === "active";
    }
    if (!membershipOk) {
      return null;
    }
    const [grant] = await tx
      .select({ id: projectDocumentGrant.id })
      .from(projectDocumentGrant)
      .where(
        and(
          eq(projectDocumentGrant.projectId, input.projectId),
          eq(projectDocumentGrant.assetId, input.assetId),
          eq(projectDocumentGrant.versionId, input.versionId),
          eq(projectDocumentGrant.granteeKind, "user"),
          eq(projectDocumentGrant.granteeUserId, input.actorUserId),
          eq(projectDocumentGrant.purpose, "extract"),
          isNull(projectDocumentGrant.revokedAt)
        )
      )
      .limit(1);
    if (!grant) {
      return null;
    }
    const [asset] = await tx
      .select({ lifecycle: projectDocumentAsset.lifecycle })
      .from(projectDocumentAsset)
      .where(
        and(
          eq(projectDocumentAsset.projectId, input.projectId),
          eq(projectDocumentAsset.id, input.assetId)
        )
      )
      .limit(1);
    return asset?.lifecycle === "active" ? project : null;
  }

  async canExtract(input: {
    actorUserId: string;
    projectId: string;
    assetId: string;
    versionId: string;
  }) {
    return this.database.transaction(async (tx) =>
      Boolean(await this.authorized(tx, input))
    );
  }

  private async loadRun(
    tx: Transaction,
    run: typeof projectDocumentProcessingRun.$inferSelect
  ): Promise<ProjectEvidenceRun> {
    const units = await tx
      .select()
      .from(projectDocumentEvidenceUnit)
      .where(
        and(
          eq(projectDocumentEvidenceUnit.projectId, run.projectId),
          eq(projectDocumentEvidenceUnit.processingRunId, run.id)
        )
      )
      .orderBy(projectDocumentEvidenceUnit.ordinal);
    const [version] = await tx
      .select({ assetId: projectDocumentVersion.assetId })
      .from(projectDocumentVersion)
      .where(
        and(
          eq(projectDocumentVersion.projectId, run.projectId),
          eq(projectDocumentVersion.versionId, run.versionId)
        )
      )
      .limit(1);
    return {
      id: run.id,
      projectId: run.projectId,
      assetId: version?.assetId ?? units[0]?.assetId ?? "",
      versionId: run.versionId,
      generation: run.generation,
      sourceSha256: run.objectSha256,
      parserVersion: run.providerCode,
      status: extractionStatus(run),
      errorCode: run.errorCode,
      candidates: units.map(candidateFromRow),
    };
  }

  private async findExtractionRun(
    input: {
      projectId: string;
      versionId: string;
      generation: number;
      parserVersion: string;
      sourceSha256: string;
    },
    query: Transaction
  ) {
    const [run] = await query
      .select()
      .from(projectDocumentProcessingRun)
      .where(
        and(
          eq(projectDocumentProcessingRun.projectId, input.projectId),
          eq(projectDocumentProcessingRun.versionId, input.versionId),
          eq(projectDocumentProcessingRun.generation, input.generation),
          eq(projectDocumentProcessingRun.operationKind, "extract"),
          eq(projectDocumentProcessingRun.providerCode, input.parserVersion),
          eq(projectDocumentProcessingRun.objectSha256, input.sourceSha256)
        )
      )
      .limit(1);
    return run;
  }

  private async loadReplay(
    input: Parameters<
      PostgresProjectDocumentEvidencePersistence["findExtractionRun"]
    >[0],
    query: Transaction
  ) {
    const run = await this.findExtractionRun(input, query);
    if (run?.status === "started") {
      throw new ProjectEvidenceError("recovery_needed");
    }
    return run ? this.loadRun(query, run) : null;
  }

  async readProcessingSummary(
    input: DocumentTarget & { actorUserId: string }
  ): Promise<ProjectDocumentProcessingSummary | null> {
    const verified = await this.verifySource(input);
    if (!verified) {
      return null;
    }
    return this.database.transaction(async (tx) => {
      if (!(await this.currentSource(tx, input.actorUserId, verified))) {
        return null;
      }
      const run = await this.findExtractionRun(
        {
          ...verified,
          sourceSha256: verified.sha256,
          parserVersion: PROJECT_EVIDENCE_PARSER_VERSION,
        },
        tx
      );
      if (!run) {
        return {
          status: projectEvidenceFormat(verified.canonicalMime)
            ? "not_started"
            : "unsupported",
          runId: null,
          candidateCount: 0,
        };
      }
      if (run.status === "started") {
        return { status: "in_progress", candidateCount: 0, runId: run.id };
      }
      const [units] = await tx
        .select({ total: count() })
        .from(projectDocumentEvidenceUnit)
        .where(runEvidenceUnits(verified, run.id));
      return {
        status: extractionStatus(run),
        candidateCount: units?.total ?? 0,
        runId: run.id,
      };
    });
  }

  async readExtractedContent(
    input: DocumentTarget & { actorUserId: string; runId: string; page: number }
  ): Promise<ProjectDocumentContentPage | null> {
    if (
      !Number.isSafeInteger(input.page) ||
      input.page < 1 ||
      input.page > MAX_PROJECT_DOCUMENT_CONTENT_PAGES
    ) {
      return null;
    }
    const verified = await this.verifySource(input);
    if (!verified) {
      return null;
    }
    return this.database.transaction(async (tx) => {
      if (!(await this.currentSource(tx, input.actorUserId, verified))) {
        return null;
      }
      const run = await this.findExtractionRun(
        {
          ...verified,
          sourceSha256: verified.sha256,
          parserVersion: PROJECT_EVIDENCE_PARSER_VERSION,
        },
        tx
      );
      if (!run || run.id !== input.runId || run.status !== "completed") {
        return null;
      }
      const status = extractionStatus(run);
      if (status !== "complete" && status !== "partial") {
        return null;
      }
      const filter = runEvidenceUnits(verified, run.id);
      const [total] = await tx
        .select({ sections: count() })
        .from(projectDocumentEvidenceUnit)
        .where(filter);
      const rows = await tx
        .select({
          ordinal: projectDocumentEvidenceUnit.ordinal,
          locator: projectDocumentEvidenceUnit.locator,
          excerpt: projectDocumentEvidenceUnit.excerpt,
        })
        .from(projectDocumentEvidenceUnit)
        .where(filter)
        .orderBy(projectDocumentEvidenceUnit.ordinal)
        .limit(PROJECT_DOCUMENT_CONTENT_PAGE_SIZE)
        .offset((input.page - 1) * PROJECT_DOCUMENT_CONTENT_PAGE_SIZE);
      return {
        versionId: verified.versionId,
        runId: run.id,
        status,
        page: input.page,
        totalSections: total?.sections ?? 0,
        sections: rows.map((row) => ({
          ...row,
          locator: row.locator as ProjectEvidenceCandidate["locator"],
        })),
      };
    });
  }

  private async withOwnedExtraction<T>(
    input: InterpretationTarget,
    read: (tx: Transaction, source: VerifiedEvidenceSource) => Promise<T>
  ): Promise<T | null> {
    const verified = await this.verifySource(input);
    if (!verified) {
      return null;
    }
    return this.database.transaction(async (tx) => {
      if (!(await this.currentSource(tx, input.actorUserId, verified))) {
        return null;
      }
      const [owner] = await tx
        .select({ actor: projectDocumentVersion.uploadedByUserId })
        .from(projectDocumentVersion)
        .where(
          and(
            eq(projectDocumentVersion.projectId, input.projectId),
            eq(projectDocumentVersion.versionId, input.versionId)
          )
        )
        .limit(1);
      const run = await this.findExtractionRun(
        {
          ...verified,
          sourceSha256: verified.sha256,
          parserVersion: PROJECT_EVIDENCE_PARSER_VERSION,
        },
        tx
      );
      if (
        owner?.actor !== input.actorUserId ||
        run?.id !== input.runId ||
        !["complete", "partial"].includes(extractionStatus(run))
      ) {
        return null;
      }
      return read(tx, verified);
    });
  }

  readInterpretation(input: InterpretationTarget) {
    return this.withOwnedExtraction(input, async (tx) => {
      const [row] = await tx.execute<{
        status: string;
        proposal: unknown;
        review: unknown;
        reviewRevision: number;
      }>(sql`
        select "status", "proposal", "review", "reviewRevision" from "ProjectDocumentInterpretation"
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId}
      `);
      if (row?.status === "ready") {
        return {
          status: "ready" as const,
          proposal: documentInterpretationSchema.parse(row.proposal),
          review: interpretationReview.parse(row.review),
          reviewRevision: row.reviewRevision,
        };
      }
      if (row?.status === "pending" || row?.status === "failed") {
        return { status: row.status } as const;
      }
      return { status: "not_started" as const };
    });
  }

  reviewInterpretation(
    input: InterpretationTarget & {
      revision: number;
      entries: InterpretationReview;
    }
  ) {
    return this.withOwnedExtraction(input, async (tx) => {
      const [row] = await tx.execute<{
        proposal: unknown;
        reviewRevision: number;
      }>(sql`
        select "proposal", "reviewRevision" from "ProjectDocumentInterpretation"
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId} and "status" = 'ready'
      `);
      if (!row) {
        return { status: "unavailable" as const };
      }
      if (row.reviewRevision !== input.revision) {
        return { status: "conflict" as const };
      }
      const proposal = documentInterpretationSchema.parse(row.proposal);
      if (
        input.entries.some(
          ({ index, decision }) =>
            !proposal.fields[index] ||
            (decision === "accept" &&
              !canReviewInterpretationField(
                proposal,
                proposal.fields[index].key
              ))
        )
      ) {
        return { status: "unavailable" as const };
      }
      const [saved] = await tx.execute<{ reviewRevision: number }>(sql`
        update "ProjectDocumentInterpretation" set "review" = ${JSON.stringify(input.entries)}::jsonb,
          "reviewRevision" = "reviewRevision" + 1
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId}
          and "reviewRevision" = ${input.revision}
        returning "reviewRevision"
      `);
      return saved
        ? {
            status: "ready" as const,
            proposal,
            review: input.entries,
            reviewRevision: saved.reviewRevision,
          }
        : { status: "conflict" as const };
    });
  }

  reserveInterpretation(input: InterpretationTarget) {
    return this.withOwnedExtraction(input, async (tx, verified) => {
      const attemptId = randomUUID();
      const rows = await tx
        .select({
          ordinal: projectDocumentEvidenceUnit.ordinal,
          excerpt: projectDocumentEvidenceUnit.excerpt,
        })
        .from(projectDocumentEvidenceUnit)
        .where(runEvidenceUnits(verified, input.runId))
        .orderBy(projectDocumentEvidenceUnit.ordinal)
        .limit(MAX_INTERPRETATION_SECTIONS + 1);
      const sections: (typeof rows)[number][] = [];
      let remaining = MAX_INTERPRETATION_EXCERPT_CHARS;
      for (const row of rows.slice(0, MAX_INTERPRETATION_SECTIONS)) {
        // Only send complete excerpts. Mark the result limited when later sections are omitted.
        if (row.excerpt.length > remaining) {
          break;
        }
        sections.push(row);
        remaining -= row.excerpt.length;
      }
      if (!sections.length) {
        return { status: "no_text" as const };
      }
      const [reservation] = await tx.execute<{ attemptId: string }>(sql`
        insert into "ProjectDocumentInterpretation" ("projectId", "versionId", "runId", "actorUserId", "attemptId", "status")
        values (${input.projectId}, ${input.versionId}, ${input.runId}, ${input.actorUserId}, ${attemptId}, 'pending')
        on conflict ("versionId", "runId", "actorUserId") do update
          set "status" = 'pending', "attemptId" = excluded."attemptId", "requestedAt" = now()
        where "ProjectDocumentInterpretation"."status" = 'failed'
          or ("ProjectDocumentInterpretation"."status" = 'pending' and "ProjectDocumentInterpretation"."requestedAt" < now() - interval '90 seconds')
        returning "attemptId"
      `);
      return reservation
        ? {
            status: "reserved" as const,
            attemptId,
            sections,
            truncated: sections.length < rows.length,
          }
        : { status: "existing" as const };
    });
  }

  completeInterpretation(
    input: InterpretationTarget & {
      attemptId: string;
      proposal: DocumentInterpretation | null;
    }
  ) {
    return this.withOwnedExtraction(input, async (tx) => {
      const [row] = await tx.execute<{ status: string }>(sql`
        update "ProjectDocumentInterpretation"
        set "status" = ${input.proposal ? "ready" : "failed"}, "proposal" = ${input.proposal ? JSON.stringify(input.proposal) : null}::jsonb
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId}
          and "attemptId" = ${input.attemptId} and "status" = 'pending'
        returning "status"
      `);
      return Boolean(row);
    });
  }

  async findReplay(
    input: Parameters<ProjectDocumentEvidencePersistence["findReplay"]>[0]
  ) {
    return this.database.transaction(async (tx) => {
      if (!(await this.currentSource(tx, input.actorUserId, input.source))) {
        invalid("forbidden");
      }
      return this.loadReplay(
        {
          ...input.source,
          parserVersion: input.parserVersion,
          sourceSha256: input.source.sha256,
        },
        tx
      );
    });
  }

  async saveRun(input: {
    run: ProjectEvidenceRun;
    source: VerifiedEvidenceSource;
    actorUserId: string;
    operationId: string;
    expectedProjectRevision: number;
  }): Promise<ProjectEvidenceRun> {
    const operationId = validateProjectOperationId(input.operationId);
    const request = {
      actorUserId: input.actorUserId,
      projectId: input.run.projectId,
      assetId: input.run.assetId,
      versionId: input.run.versionId,
      generation: input.run.generation,
      parserVersion: input.run.parserVersion,
      sourceSha256: input.run.sourceSha256,
      status: input.run.status,
      errorCode: input.run.errorCode,
    };
    const requestHash = hashProjectOperationRequest({
      operationType: "project_evidence_extract",
      ...request,
    });
    return this.database.transaction(async (tx) => {
      const project = await this.authorized(tx, {
        ...input.run,
        actorUserId: input.actorUserId,
      });
      if (!project) {
        invalid("forbidden");
      }
      const [prior] = await tx
        .select()
        .from(projectOperation)
        .where(
          and(
            eq(projectOperation.actorUserId, input.actorUserId),
            eq(projectOperation.operationType, "project_evidence_extract"),
            eq(projectOperation.operationId, operationId)
          )
        )
        .for("update")
        .limit(1);
      if (prior) {
        if (
          prior.requestHash !== requestHash ||
          prior.resultKind !== "document_extraction_run"
        ) {
          invalid("integrity_mismatch");
        }
        const [priorRun] = await tx
          .select()
          .from(projectDocumentProcessingRun)
          .where(
            and(
              eq(projectDocumentProcessingRun.projectId, input.run.projectId),
              eq(projectDocumentProcessingRun.id, prior.resultId)
            )
          )
          .limit(1);
        return priorRun
          ? this.loadRun(tx, priorRun)
          : invalid("integrity_mismatch");
      }
      const [version] = await tx
        .select()
        .from(projectDocumentVersion)
        .where(
          and(
            eq(projectDocumentVersion.projectId, input.run.projectId),
            eq(projectDocumentVersion.assetId, input.run.assetId),
            eq(projectDocumentVersion.versionId, input.run.versionId),
            eq(
              projectDocumentVersion.processingGeneration,
              input.run.generation
            ),
            eq(projectDocumentVersion.sha256, input.run.sourceSha256),
            eq(projectDocumentVersion.storageStatus, "stored"),
            eq(projectDocumentVersion.securityStatus, "clean")
          )
        )
        .for("update")
        .limit(1);
      if (
        !version ||
        !version.storageObjectVersionId ||
        version.storageObjectVersionId !== input.source.objectVersionId
      ) {
        invalid("integrity_mismatch");
      }
      // Another request may have committed this exact extraction while this
      // request was parsing. Reuse the terminal run before applying the CAS.
      const concurrent = await this.loadReplay(request, tx);
      if (concurrent) {
        return concurrent;
      }
      if (project.revision !== input.expectedProjectRevision) {
        throw new ProjectEvidenceError("revision_conflict");
      }
      const [operation] = await tx
        .insert(projectOperation)
        .values({
          actorUserId: input.actorUserId,
          actorKind: "user",
          operationType: "project_evidence_extract",
          operationId,
          requestHash,
          resultKind: "document_extraction_run",
          resultId: input.run.id,
        })
        .onConflictDoNothing()
        .returning();
      if (!operation) {
        invalid("integrity_mismatch");
      }
      const [run] = await tx
        .insert(projectDocumentProcessingRun)
        .values({
          id: input.run.id,
          projectId: input.run.projectId,
          versionId: input.run.versionId,
          generation: input.run.generation,
          operationKind: "extract",
          providerCode: input.run.parserVersion,
          providerEventId: null,
          initiatedByUserId: input.actorUserId,
          servicePrincipalCode: null,
          objectSha256: input.run.sourceSha256,
          eventFingerprint: requestHash,
          status: "started",
        })
        .returning();
      if (!run) {
        invalid("integrity_mismatch");
      }
      if (input.run.candidates.length > 500) {
        invalid("invalid_request");
      }
      if (input.run.candidates.length) {
        await tx.insert(projectDocumentEvidenceUnit).values(
          input.run.candidates.map((candidate) => ({
            projectId: input.run.projectId,
            assetId: input.run.assetId,
            versionId: input.run.versionId,
            processingRunId: input.run.id,
            generation: input.run.generation,
            ordinal: candidate.ordinal,
            parserVersion: input.run.parserVersion,
            locator: candidate.locator,
            excerpt: candidate.excerpt,
            excerptSha256: candidate.excerptSha256,
            provenance: candidate.provenance,
          }))
        );
      }
      const failed = input.run.status === "failed";
      const verdict = failed ? null : input.run.status;
      const errorCode = failed
        ? (input.run.errorCode ?? "processing_failed")
        : null;
      const [terminal] = await tx
        .update(projectDocumentProcessingRun)
        .set({
          status: failed ? "failed" : "completed",
          verdict,
          errorCode,
          completedAt: new Date(),
        })
        .where(
          and(
            eq(projectDocumentProcessingRun.id, input.run.id),
            eq(projectDocumentProcessingRun.status, "started")
          )
        )
        .returning();
      if (!terminal) {
        invalid("integrity_mismatch");
      }
      const nextRevision = project.revision + 1;
      const [updatedProject] = await tx
        .update(studyJourneyProject)
        .set({ revision: nextRevision, updatedAt: new Date() })
        .where(
          and(
            eq(studyJourneyProject.id, project.id),
            eq(studyJourneyProject.revision, project.revision),
            eq(studyJourneyProject.status, "active")
          )
        )
        .returning({ id: studyJourneyProject.id });
      if (!updatedProject) {
        invalid("integrity_mismatch");
      }
      await tx.insert(projectEvent).values({
        projectId: project.id,
        actorKind: "user",
        actorUserId: input.actorUserId,
        projectRevision: nextRevision,
        eventType: "project_evidence_extraction_completed",
        subjectKind: "document_extraction_run",
        subjectId: input.run.id,
        operationRecordId: operation.id,
      });
      return this.loadRun(tx, terminal);
    });
  }

  private async findCompletedRun(input: { projectId: string; runId: string }) {
    const [run] = await this.database
      .select()
      .from(projectDocumentProcessingRun)
      .where(
        and(
          eq(projectDocumentProcessingRun.id, input.runId),
          eq(projectDocumentProcessingRun.projectId, input.projectId),
          eq(projectDocumentProcessingRun.operationKind, "extract"),
          eq(projectDocumentProcessingRun.status, "completed")
        )
      )
      .limit(1);
    return run;
  }

  private async verifyRunSource(run: ExtractionRun, assetId: string) {
    const source = await this.verifySource({
      projectId: run.projectId,
      assetId,
      versionId: run.versionId,
    });
    return source &&
      source.generation === run.generation &&
      source.sha256 === run.objectSha256
      ? source
      : null;
  }

  async findRunForReferenceIssue(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
  }): Promise<ProjectEvidenceRun | null> {
    const run = await this.findCompletedRun(input);
    if (!run) {
      return null;
    }
    const [unit] = await this.database
      .select({ assetId: projectDocumentEvidenceUnit.assetId })
      .from(projectDocumentEvidenceUnit)
      .where(
        and(
          eq(projectDocumentEvidenceUnit.projectId, input.projectId),
          eq(projectDocumentEvidenceUnit.processingRunId, run.id)
        )
      )
      .limit(1);
    const verified = unit && (await this.verifyRunSource(run, unit.assetId));
    if (!verified) {
      return null;
    }
    return this.database.transaction(async (tx) =>
      (await this.currentSource(tx, input.actorUserId, verified))
        ? this.loadRun(tx, run)
        : null
    );
  }

  async issueReference(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    candidateOrdinal: number;
  }): Promise<string> {
    const [ref] = await this.issueReferences({
      ...input,
      candidateOrdinals: [input.candidateOrdinal],
    });
    return ref ?? invalid("integrity_mismatch");
  }

  async issueReferences(input: {
    actorUserId: string;
    projectId: string;
    runId: string;
    candidateOrdinals: readonly number[];
  }): Promise<string[]> {
    if (input.candidateOrdinals.length === 0) {
      return [];
    }
    const ordinals = [...new Set(input.candidateOrdinals)];
    if (input.candidateOrdinals.length > MAX_PROJECT_EVIDENCE_CANDIDATES) {
      invalid("invalid_request");
    }
    const run = await this.findCompletedRun(input);
    if (!run) {
      invalid("forbidden");
    }
    const units = await this.database
      .select({
        id: projectDocumentEvidenceUnit.id,
        assetId: projectDocumentEvidenceUnit.assetId,
        ordinal: projectDocumentEvidenceUnit.ordinal,
      })
      .from(projectDocumentEvidenceUnit)
      .where(
        and(
          eq(projectDocumentEvidenceUnit.projectId, input.projectId),
          eq(projectDocumentEvidenceUnit.processingRunId, run.id),
          inArray(projectDocumentEvidenceUnit.ordinal, ordinals)
        )
      );
    const assetId = units[0]?.assetId;
    if (
      !assetId ||
      units.length !== ordinals.length ||
      units.some((unit) => unit.assetId !== assetId)
    ) {
      invalid("forbidden");
    }
    const verified = await this.verifyRunSource(run, assetId);
    if (!verified) {
      invalid("forbidden");
    }
    // Extraction runs and their evidence units are immutable. Serialize the live
    // authorization check and the bounded batch insert on one connection.
    return this.database.transaction(async (tx) => {
      if (!(await this.currentSource(tx, input.actorUserId, verified))) {
        invalid("forbidden");
      }
      await tx
        .insert(projectEvidenceRef)
        .values(
          units.map((unit) => ({
            projectId: input.projectId,
            processingRunId: run.id,
            unitId: unit.id,
            createdByUserId: input.actorUserId,
          }))
        )
        .onConflictDoNothing();
      const active = await tx
        .select({
          id: projectEvidenceRef.id,
          unitId: projectEvidenceRef.unitId,
        })
        .from(projectEvidenceRef)
        .where(
          and(
            eq(projectEvidenceRef.projectId, input.projectId),
            eq(projectEvidenceRef.processingRunId, run.id),
            inArray(
              projectEvidenceRef.unitId,
              units.map(({ id }) => id)
            ),
            isNull(projectEvidenceRef.revokedAt)
          )
        );
      const byUnit = new Map(active.map((ref) => [ref.unitId, ref.id]));
      const byOrdinal = new Map(
        units.map(({ id, ordinal }) => [ordinal, byUnit.get(id)])
      );
      return input.candidateOrdinals.map(
        (ordinal) => byOrdinal.get(ordinal) ?? invalid("integrity_mismatch")
      );
    });
  }

  private async findReference(
    query: QueryContext,
    input: ProjectEvidenceReferenceRequest,
    lock = false
  ) {
    const lookup = query
      .select({
        ref: projectEvidenceRef,
        unit: projectDocumentEvidenceUnit,
        run: projectDocumentProcessingRun,
      })
      .from(projectEvidenceRef)
      .innerJoin(
        projectDocumentEvidenceUnit,
        and(
          eq(
            projectDocumentEvidenceUnit.projectId,
            projectEvidenceRef.projectId
          ),
          eq(projectDocumentEvidenceUnit.id, projectEvidenceRef.unitId),
          eq(
            projectDocumentEvidenceUnit.processingRunId,
            projectEvidenceRef.processingRunId
          )
        )
      )
      .innerJoin(
        projectDocumentProcessingRun,
        and(
          eq(
            projectDocumentProcessingRun.projectId,
            projectDocumentEvidenceUnit.projectId
          ),
          eq(
            projectDocumentProcessingRun.id,
            projectDocumentEvidenceUnit.processingRunId
          )
        )
      )
      .where(
        and(
          eq(projectEvidenceRef.projectId, input.projectId),
          eq(projectEvidenceRef.id, input.evidenceRef),
          isNull(projectEvidenceRef.revokedAt),
          eq(projectDocumentProcessingRun.operationKind, "extract"),
          eq(projectDocumentProcessingRun.status, "completed")
        )
      );
    const [row] = await (lock
      ? lookup.for("share", { of: projectEvidenceRef })
      : lookup
    ).limit(1);
    return row;
  }

  private async prepareReference(input: ProjectEvidenceReferenceRequest) {
    const row = await this.findReference(this.database, input);
    const verified =
      row && (await this.verifyRunSource(row.run, row.unit.assetId));
    if (!verified) {
      return null;
    }
    return async (tx: Transaction) => {
      if (!(await this.currentSource(tx, input.actorUserId, verified))) {
        return null;
      }
      // The reference can be revoked after preflight. Lock and recheck the
      // exact run and unit before using the preflight proof.
      const current = await this.findReference(tx, input, true);
      return current?.run.id === row.run.id && current.unit.id === row.unit.id
        ? current
        : null;
    };
  }

  async prepareReferenceVerification(input: ProjectEvidenceReferenceRequest) {
    const check = await this.prepareReference(input);
    return check ? async (tx: Transaction) => Boolean(await check(tx)) : null;
  }

  async verifyReference(input: ProjectEvidenceReferenceRequest) {
    const check = await this.prepareReferenceVerification(input);
    return check ? this.database.transaction(check) : false;
  }

  async resolveReferenceVersion(input: ProjectEvidenceReferenceRequest) {
    const check = await this.prepareReference(input);
    return check
      ? this.database.transaction(
          async (tx) => (await check(tx))?.run.versionId ?? null
        )
      : null;
  }

  async resolveReference(input: ProjectEvidenceReferenceRequest) {
    const check = await this.prepareReference(input);
    if (!check) {
      return null;
    }
    return this.database.transaction(async (tx) => {
      const row = await check(tx);
      if (!row) {
        return null;
      }
      const run = await this.loadRun(tx, row.run);
      return { run, candidate: candidateFromRow(row.unit) };
    });
  }
}
