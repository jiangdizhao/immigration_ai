// biome-ignore-all lint/suspicious/useAwait: Methods implement the async persistence port and return Drizzle transaction promises.
import "server-only";

import { createHash, randomUUID } from "node:crypto";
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
import type { AuthorizedProjectDocumentEvidence } from "@/lib/projects/project-context";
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
  projectEvidenceParserVersion,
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
  restrictClippedInterpretation,
  validateInterpretation,
} from "./interpretation";
import {
  type DocumentVerificationView,
  type StoredDocumentVerification,
  storedDocumentVerification,
} from "./semantic-verification";
import { SEMANTIC_VERIFICATION_VERSION } from "./semantic-verification-contract";
import {
  MAX_PROJECT_DOCUMENT_CONTENT_PAGES,
  MAX_PROJECT_EVIDENCE_CANDIDATES,
  MAX_PROJECT_EVIDENCE_EXCERPT_CHARS,
  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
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
  requireCurrentVersion?: boolean;
  requireProjectAiConsent?: boolean;
};

const VERIFICATION_LEASE_MS = 90_000;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function storedProposal(raw: unknown, attemptId: string) {
  if (!raw || typeof raw !== "object") {
    throw new TypeError("invalid_document_interpretation");
  }
  const { semanticVerification, ...fields } = raw as Record<string, unknown>;
  const proposal = documentInterpretationSchema.parse(fields);
  const candidateDigest = digest([attemptId, proposal]);
  const verification =
    storedDocumentVerification.safeParse(semanticVerification).data;
  return {
    proposal,
    candidateDigest,
    verification:
      verification?.candidateDigest === candidateDigest &&
      (verification.state !== "resolved" ||
        verification.outcomes.length === proposal.fields.length)
        ? verification
        : undefined,
  };
}

function publicVerification(
  verification: StoredDocumentVerification | undefined,
  grantId: string | null
): DocumentVerificationView {
  if (!grantId) {
    return { status: "not_authorized" };
  }
  if (verification?.grantId !== grantId) {
    return { status: "required", recoveryToken: "required" };
  }
  if (verification.state === "pending") {
    return Date.now() - verification.requestedAt >= VERIFICATION_LEASE_MS
      ? { status: "interrupted", recoveryToken: verification.attemptId }
      : { status: "pending" };
  }
  if (verification.state === "resolved") {
    return {
      status: verification.incomplete ? "incomplete" : "completed",
      outcomes: verification.outcomes,
      additions: verification.additions,
    };
  }
  if (verification.state === "unavailable") {
    return {
      status: "unavailable",
      failure: verification.failure,
      recoveryToken: verification.attemptId,
    };
  }
  return { status: "queued" };
}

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
    extractionMethod:
      (row.provenance as ProjectEvidenceCandidate["provenance"]).source ===
      "vision_fallback"
        ? "vision_fallback"
        : "native",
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

  private async projectAiGrant(
    tx: Transaction,
    input: DocumentTarget & { actorUserId: string }
  ) {
    const [row] = await tx.execute<{ id: string }>(sql`
      select g.id from "ProjectDocumentGrant" g
      join "ProjectOperation" o on o."resultId" = g.id
        and o."actorUserId" = ${input.actorUserId}
        and o."operationType" = 'project_document_grant_create'
        and o."resultKind" = 'document_grant'
        and (o."operationId" = ${`${PROJECT_DOCUMENT_AI_NOTICE_VERSION}:${input.versionId}`}
          or starts_with(o."operationId", ${`${PROJECT_DOCUMENT_AI_NOTICE_VERSION}:${input.versionId}:`}))
      where g."projectId" = ${input.projectId} and g."assetId" = ${input.assetId}
        and g."versionId" = ${input.versionId} and g."granteeKind" = 'user'
        and g."granteeUserId" = ${input.actorUserId} and g."purpose" = 'ai_context'
        and g."revokedAt" is null
    `);
    return row?.id ?? null;
  }

  private async isLatestVersion(tx: Transaction, source: DocumentTarget) {
    const [newer] = await tx.execute(sql`
      select 1 from "ProjectDocumentVersion" original
      join "ProjectDocumentVersion" later on later."assetId" = original."assetId" and later."projectId" = original."projectId"
        and later."versionNumber" > original."versionNumber"
      where original."projectId" = ${source.projectId} and original."assetId" = ${source.assetId}
        and original."versionId" = ${source.versionId} limit 1
    `);
    return !newer;
  }

  async existingGrantSource(input: DocumentTarget & { actorUserId: string }) {
    const source = await this.verifySource(input);
    if (!source) {
      return null;
    }
    return this.database.transaction(async (tx) =>
      (await this.currentSource(tx, input.actorUserId, source)) &&
      (await this.isLatestVersion(tx, source))
        ? source
        : null
    );
  }

  async canUseProjectAi(input: DocumentTarget & { actorUserId: string }) {
    const source = await this.verifySource(input);
    if (!source) {
      return false;
    }
    return this.database.transaction(async (tx) =>
      Boolean(
        (await this.currentSource(tx, input.actorUserId, source)) &&
          (await this.isLatestVersion(tx, source)) &&
          (await this.projectAiGrant(tx, input))
      )
    );
  }

  async aiGrantId(input: DocumentTarget & { actorUserId: string }) {
    return this.database.transaction(async (tx) =>
      (await this.authorized(tx, input)) ? this.projectAiGrant(tx, input) : null
    );
  }

  async findProjectAiExcerpts(input: {
    actorUserId: string;
    projectId: string;
    terms: string[];
    allowedVersionIds?: string[];
  }) {
    if (input.allowedVersionIds && input.allowedVersionIds.length === 0) {
      return [];
    }
    // Rank only the actor's opted-in records. Raw text leaves persistence only
    // after revalidating the selected version, scan, extraction run and grant.
    const matches = await this.database.execute<{
      assetId: string;
      versionId: string;
      runId: string;
      unitId: string;
      generation: number;
    }>(sql`
      select v."assetId", v."versionId", r.id as "runId", e.id as "unitId", r.generation
      from "ProjectDocumentVersion" v
      join "ProjectDocumentAsset" a on a.id = v."assetId" and a."projectId" = v."projectId" and a.lifecycle = 'active'
      join "ProjectDocumentGrant" g on g."versionId" = v."versionId" and g."projectId" = v."projectId"
        and g."granteeKind" = 'user' and g."granteeUserId" = ${input.actorUserId}
        and g.purpose = 'ai_context' and g."revokedAt" is null
      join "ProjectOperation" o on o."resultId" = g.id and o."resultKind" = 'document_grant'
        and o."actorUserId" = ${input.actorUserId} and o."operationType" = 'project_document_grant_create'
        and (o."operationId" = ${`${PROJECT_DOCUMENT_AI_NOTICE_VERSION}:`} || v."versionId"::text
          or starts_with(o."operationId", ${`${PROJECT_DOCUMENT_AI_NOTICE_VERSION}:`} || v."versionId"::text || ':'))
      join lateral (
        select id, generation, verdict, status from "ProjectDocumentProcessingRun"
        where "projectId" = v."projectId" and "versionId" = v."versionId" and generation = v."processingGeneration"
          and "objectSha256" = v.sha256 and "operationKind" = 'extract'
          and "providerCode" in ('native_with_ocr_v2', 'native_pdf_docx_text_v1')
        order by ("providerCode" = 'native_with_ocr_v2') desc limit 1
      ) r on r.status = 'completed' and r.verdict in ('complete', 'partial')
      join "ProjectDocumentEvidenceUnit" e on e."projectId" = v."projectId" and e."processingRunId" = r.id
        and e."versionId" = v."versionId" and e.generation = r.generation
      left join "ProjectDocumentDisplayName" dn on dn."versionId" = v."versionId" and dn."projectId" = v."projectId"
      where ${
        input.allowedVersionIds
          ? sql`v."versionId" in (${sql.join(
              input.allowedVersionIds.map((id) => sql`${id}::uuid`),
              sql`, `
            )})`
          : sql`true`
      }
        and v."projectId" = ${input.projectId} and v."storageStatus" = 'stored' and v."securityStatus" = 'clean'
        and not exists (select 1 from "ProjectDocumentVersion" later where later."assetId" = v."assetId"
          and later."projectId" = v."projectId" and later."versionNumber" > v."versionNumber")
      order by (select count(*) from jsonb_array_elements_text(${JSON.stringify(input.terms)}::jsonb) as term(value)
        where position(term.value in lower(concat_ws(' ', e.excerpt, dn."displayName"))) > 0) desc,
        -- Interleave unit positions on lexical ties so a long document can
        -- contribute beyond the opening pages within the same candidate bound.
        mod(e.ordinal - 1, 4), v."createdAt" desc, e.ordinal asc, e.id
      limit 12
    `);
    const excerpts: AuthorizedProjectDocumentEvidence[] = [];
    const versions = [...new Set(matches.map((match) => match.versionId))];
    for (const version of versions) {
      const candidates = matches.filter((match) => match.versionId === version);
      const target = { ...input, ...candidates[0] };
      const source = await this.verifySource(target);
      if (!source) {
        continue;
      }
      const rows = await this.database.transaction(async (tx) => {
        if (
          !(await this.currentSource(tx, input.actorUserId, source)) ||
          !(await this.projectAiGrant(tx, target))
        ) {
          return [];
        }
        const run = await this.currentExtraction(source, tx);
        if (
          !(await this.isLatestVersion(tx, source)) ||
          run?.id !== target.runId ||
          !["complete", "partial"].includes(extractionStatus(run))
        ) {
          return [];
        }
        return tx
          .select()
          .from(projectDocumentEvidenceUnit)
          .where(
            and(
              runEvidenceUnits(source, target.runId),
              inArray(
                projectDocumentEvidenceUnit.id,
                candidates.map(({ unitId }) => unitId)
              )
            )
          );
      });
      for (const row of rows) {
        excerpts.push({
          evidenceRef: `project-excerpt:${row.id}`,
          versionId: row.versionId,
          runId: row.processingRunId,
          mimeType: source.canonicalMime,
          locator: {
            ...(row.locator as ProjectEvidenceCandidate["locator"]),
            ordinal: row.ordinal,
          },
          excerpt: row.excerpt.slice(0, MAX_PROJECT_EVIDENCE_EXCERPT_CHARS),
          contentUntrusted: true as const,
        });
      }
    }
    const order = new Map(
      matches.map(({ unitId }, index) => [`project-excerpt:${unitId}`, index])
    );
    return excerpts.sort(
      (left, right) =>
        (order.get(left.evidenceRef) ?? 0) - (order.get(right.evidenceRef) ?? 0)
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

  private async currentExtraction(
    source: VerifiedEvidenceSource,
    tx: Transaction
  ) {
    const parserVersion = projectEvidenceParserVersion(source.canonicalMime);
    const identity = { ...source, sourceSha256: source.sha256 };
    const current = await this.findExtractionRun(
      { ...identity, parserVersion },
      tx
    );
    return (
      current ??
      (parserVersion === PROJECT_EVIDENCE_PARSER_VERSION
        ? null
        : await this.findExtractionRun(
            { ...identity, parserVersion: PROJECT_EVIDENCE_PARSER_VERSION },
            tx
          ))
    );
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
      const run = await this.currentExtraction(verified, tx);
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
      const run = await this.currentExtraction(verified, tx);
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
      if (
        ((input.requireCurrentVersion || input.requireProjectAiConsent) &&
          !(await this.isLatestVersion(tx, verified))) ||
        (input.requireProjectAiConsent &&
          !(await this.projectAiGrant(tx, input)))
      ) {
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
      const run = await this.currentExtraction(verified, tx);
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

  /** Exact current extraction, authenticated scan and consent, including the
   * identity of the authorization rather than just a granted boolean. */
  conversationSource(input: InterpretationTarget) {
    return this.withOwnedExtraction(
      { ...input, requireProjectAiConsent: true },
      async (tx) => {
        const grantId = await this.projectAiGrant(tx, input);
        if (!grantId) {
          return null;
        }
        const [record] = await tx.execute<{
          attemptId: string;
          reviewRevision: number;
          status: string;
          verification: unknown;
        }>(sql`
          select "attemptId", "reviewRevision", status,
            proposal::jsonb -> 'semanticVerification' as verification
          from "ProjectDocumentInterpretation"
          where "projectId" = ${input.projectId} and "actorUserId" = ${input.actorUserId}
            and "versionId" = ${input.versionId} and "runId" = ${input.runId}
        `);
        return { grantId, interpretationRevision: digest(record ?? null) };
      }
    );
  }

  readInterpretation(input: InterpretationTarget) {
    return this.withOwnedExtraction(input, async (tx) => {
      const [row] = await tx.execute<{
        status: string;
        proposal: unknown;
        review: unknown;
        reviewRevision: number;
        attemptId: string;
        clipped: { ordinal: number; excerpt: string }[] | null;
      }>(sql`
        select i."status", i."proposal", i."review", i."reviewRevision", i."attemptId",
          (select jsonb_agg(jsonb_build_object('ordinal', e.ordinal, 'excerpt', e.excerpt))
           from "ProjectDocumentEvidenceUnit" e
           join "ProjectDocumentProcessingRun" r on r.id = e."processingRunId"
           where e."processingRunId" = i."runId" and e."versionId" = i."versionId"
             and e."projectId" = i."projectId" and r.verdict = 'partial'
             and char_length(e.excerpt) = ${MAX_PROJECT_EVIDENCE_EXCERPT_CHARS}
             and not (e.locator::jsonb ? 'textEnd')) as clipped
        from "ProjectDocumentInterpretation" i
        where i."projectId" = ${input.projectId} and i."versionId" = ${input.versionId}
          and i."runId" = ${input.runId} and i."actorUserId" = ${input.actorUserId}
      `);
      if (row?.status === "ready") {
        const parsed = storedProposal(row.proposal, row.attemptId);
        const grantId = (await this.isLatestVersion(tx, input))
          ? await this.projectAiGrant(tx, input)
          : null;
        return {
          status: "ready" as const,
          proposal: row.clipped?.length
            ? restrictClippedInterpretation(parsed.proposal, row.clipped)
            : parsed.proposal,
          verification: publicVerification(parsed.verification, grantId),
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
        attemptId: string;
      }>(sql`
        select "proposal", "reviewRevision", "attemptId" from "ProjectDocumentInterpretation"
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId} and "status" = 'ready'
      `);
      if (!row) {
        return { status: "unavailable" as const };
      }
      if (row.reviewRevision !== input.revision) {
        return { status: "conflict" as const };
      }
      const { proposal, verification } = storedProposal(
        row.proposal,
        row.attemptId
      );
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
            verification: publicVerification(
              verification,
              (await this.isLatestVersion(tx, input))
                ? await this.projectAiGrant(tx, input)
                : null
            ),
            review: input.entries,
            reviewRevision: saved.reviewRevision,
          }
        : { status: "conflict" as const };
    });
  }

  private async interpretationSections(
    tx: Transaction,
    verified: VerifiedEvidenceSource,
    runId: string
  ) {
    const rows = await tx
      .select({
        ordinal: projectDocumentEvidenceUnit.ordinal,
        excerpt: projectDocumentEvidenceUnit.excerpt,
      })
      .from(projectDocumentEvidenceUnit)
      .where(runEvidenceUnits(verified, runId))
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
    return { sections, truncated: sections.length < rows.length };
  }

  reserveInterpretation(input: InterpretationTarget) {
    return this.withOwnedExtraction(input, async (tx, verified) => {
      const attemptId = randomUUID();
      const { sections, truncated } = await this.interpretationSections(
        tx,
        verified,
        input.runId
      );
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
            truncated,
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
      const grantId =
        input.proposal && (await this.isLatestVersion(tx, input))
          ? await this.projectAiGrant(tx, input)
          : null;
      const semanticVerification =
        grantId && input.proposal
          ? {
              version: SEMANTIC_VERIFICATION_VERSION,
              state: "queued",
              grantId,
              candidateDigest: digest([input.attemptId, input.proposal]),
            }
          : undefined;
      const proposal = input.proposal
        ? { ...input.proposal, semanticVerification }
        : null;
      const proposed = proposal ? JSON.stringify(proposal) : null;
      const original = input.proposal ? JSON.stringify(input.proposal) : null;
      const [row] = await tx.execute<{ status: string }>(sql`
        update "ProjectDocumentInterpretation"
        set "status" = ${proposal ? "ready" : "failed"}, "proposal" = case
          when octet_length(${proposed}::jsonb::text) <= 64000 then ${proposed}::jsonb
          else ${original}::jsonb end
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId}
          and "attemptId" = ${input.attemptId} and "status" = 'pending'
        returning "status"
      `);
      return Boolean(row);
    });
  }

  reserveVerification(
    input: InterpretationTarget & { recoveryToken?: string }
  ) {
    return this.withOwnedExtraction(
      { ...input, requireProjectAiConsent: true },
      async (tx, verified) => {
        const grantId = await this.projectAiGrant(tx, input);
        const [row] = await tx.execute<{
          proposal: unknown;
          attemptId: string;
        }>(sql`
        select "proposal", "attemptId" from "ProjectDocumentInterpretation"
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId} and "status" = 'ready'
        for update
      `);
        if (!row || !grantId) {
          return null;
        }
        const parsed = storedProposal(row.proposal, row.attemptId);
        const view = publicVerification(parsed.verification, grantId);
        if (
          view.status !== "queued" &&
          !(
            input.recoveryToken !== undefined &&
            view.recoveryToken === input.recoveryToken
          )
        ) {
          return null;
        }
        const { sections, truncated } = await this.interpretationSections(
          tx,
          verified,
          input.runId
        );
        if (!sections.length) {
          return null;
        }
        const { truncated: _originalTruncated, ...fields } = parsed.proposal;
        const checked = validateInterpretation(fields, sections, truncated);
        if (digest([row.attemptId, checked]) !== parsed.candidateDigest) {
          // Historical content that fails current structural checks remains available for manual review.
          return null;
        }
        const pending = {
          version: SEMANTIC_VERIFICATION_VERSION,
          state: "pending",
          grantId,
          candidateDigest: parsed.candidateDigest,
          attemptId: randomUUID(),
          requestedAt: Date.now(),
          sectionsDigest: digest(sections),
        } as const;
        const next = JSON.stringify(pending);
        const [saved] = await tx.execute(sql`
        update "ProjectDocumentInterpretation"
        set "proposal" = jsonb_set("proposal", '{semanticVerification}', ${next}::jsonb, true)
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId}
          and octet_length(jsonb_set("proposal", '{semanticVerification}', ${next}::jsonb, true)::text) <= 64000
        returning "attemptId"
      `);
        return saved ? { pending, sections, proposal: parsed.proposal } : null;
      }
    );
  }

  finishVerification(
    input: InterpretationTarget & {
      pending: Extract<StoredDocumentVerification, { state: "pending" }>;
      result: Extract<
        StoredDocumentVerification,
        { state: "resolved" | "unavailable" }
      >;
    }
  ) {
    return this.withOwnedExtraction(
      { ...input, requireProjectAiConsent: true },
      async (tx) => {
        if ((await this.projectAiGrant(tx, input)) !== input.pending.grantId) {
          return false;
        }
        const result = JSON.stringify(input.result);
        // If the bounded proposal JSON is already near its limit, keep claim outcomes.
        const compact = JSON.stringify(
          input.result.state === "resolved"
            ? { ...input.result, additions: [] }
            : input.result
        );
        const [saved] = await tx.execute(sql`
        update "ProjectDocumentInterpretation"
        set "proposal" = case
          when octet_length(jsonb_set("proposal", '{semanticVerification}', ${result}::jsonb)::text) <= 65536
          then jsonb_set("proposal", '{semanticVerification}', ${result}::jsonb)
          else jsonb_set("proposal", '{semanticVerification}', ${compact}::jsonb)
        end
        where "projectId" = ${input.projectId} and "versionId" = ${input.versionId}
          and "runId" = ${input.runId} and "actorUserId" = ${input.actorUserId} and "status" = 'ready'
          and "proposal" -> 'semanticVerification' = ${JSON.stringify(input.pending)}::jsonb
        returning "attemptId"
      `);
        return Boolean(saved);
      }
    );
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
