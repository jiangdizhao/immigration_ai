import "server-only";

import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  projectDocumentAsset,
  projectDocumentProcessingRun,
} from "@/lib/db/schema";
import type { ProjectDocumentInterpretationState } from "@/lib/workspace/project-documents-view";
import {
  type AuthenticatedScanVerifier,
  createProjectDocumentEvidenceService,
  ProjectEvidenceError,
} from "./evidence";
import {
  ProjectDocumentApplicationError,
  type ProjectDocumentCustomerApplication,
} from "./http";
import {
  type ReviewedDocumentField,
  validateInterpretation,
} from "./interpretation";
import { interpretSelectedDocument } from "./interpretation-provider";
import {
  applyDocumentVerdicts,
  type DocumentVerificationView,
  reviewedInterpretationFields,
  verificationInput,
  verifierResponse,
} from "./semantic-verification";
import { verifyDocumentCandidates } from "./semantic-verification-provider";
import {
  createLocalProjectDocumentStore,
  LOCAL_DOCUMENT_NOTICE,
  LOCAL_SCAN_PROVIDER,
  localScanToken,
  matchesLocalScanToken,
  privateDocumentDirectory,
  scanLocalDocument,
} from "./local-security";
import type { ExactProjectDocumentObjectStore } from "./ports";
import { createPostgresProjectDocumentApplication } from "./postgres-application";
import { PostgresProjectDocumentEvidencePersistence } from "./postgres-evidence-persistence";
import {
  type GrantConsentExpectation,
  PostgresProjectDocumentRepository,
  ProjectDocumentPersistenceError,
  type ScanAttestationExpectation,
  type StorageResultExpectation,
  type VerifiedSyntheticGrantConsent,
} from "./postgres-repository";
import {
  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
  PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
} from "./types";

export const LOCAL_DOCUMENT_DATABASE = "immigration_ai_phase15_product_test";
export const LOCAL_DOCUMENT_SOCKET =
  "/home/rico/.local/state/immigration-ai/phase15-m1-socket";
const localRole = "phase15_m1_runner";
const localPort = "55432";

type Readiness =
  | "disabled"
  | "configuration_unavailable"
  | "database_unavailable"
  | "schema_unavailable"
  | "storage_unavailable"
  | "scanner_unavailable"
  | "available";

const readinessRuntime = globalThis as typeof globalThis & {
  immigrationLocalDocumentsReadiness?: {
    config: {
      root: string;
      executable: string;
      definitions: string;
      proofKey: string;
    };
    check: Promise<Readiness>;
    checkedAt: number;
    ttl: number;
  };
};

export function localProjectDocumentConfig(env: NodeJS.ProcessEnv) {
  const root = env.PHASE15_PROJECT_DOCUMENTS_LOCAL_ROOT;
  const executable = env.PHASE15_PROJECT_DOCUMENTS_LOCAL_SCANNER;
  const definitions = env.PHASE15_PROJECT_DOCUMENTS_LOCAL_DEFINITIONS;
  const proofKey = env.PHASE15_PROJECT_DOCUMENTS_LOCAL_PROOF_KEY;
  const url = env.POSTGRES_URL?.trim();
  if (
    env.NODE_ENV !== "development" ||
    env.PHASE15_PROJECT_DOCUMENTS_LOCAL !== "synthetic" ||
    env.PHASE13_PROJECT_DOCUMENTS_ENABLED !== "true" ||
    env.PHASE15_PROJECT_DOCUMENTS_LOCAL_DATABASE !== LOCAL_DOCUMENT_DATABASE ||
    env.PGHOST !== LOCAL_DOCUMENT_SOCKET ||
    env.PGPORT !== localPort ||
    (env.PGUSERNAME ?? env.PGUSER) !== localRole ||
    (url !== `postgresql:///${LOCAL_DOCUMENT_DATABASE}` &&
      url !== `postgres:///${LOCAL_DOCUMENT_DATABASE}`) ||
    env.AWS_EXECUTION_ENV ||
    env.ECS_CONTAINER_METADATA_URI_V4 ||
    env.VERCEL ||
    !root ||
    !executable ||
    !definitions ||
    ![root, executable, definitions].every(
      (path) => isAbsolute(path) && resolve(path) === path
    ) ||
    basename(executable) !== "clamscan" ||
    !proofKey ||
    !/^[a-f0-9]{64}$/u.test(proofKey)
  ) {
    return null;
  }
  return { root, executable, definitions, proofKey };
}

export type RuntimeBackend = {
  allowUser?: (userId: string) => boolean;
  store: ExactProjectDocumentObjectStore;
  readiness: () => Promise<Readiness>;
  catalogReadiness?: () => Promise<Readiness>;
  scan: (bytes: Uint8Array) => Promise<"clean" | "rejected" | "failed">;
  providerCode: string;
  noticeVersion: string;
  scanToken: (identity: Parameters<typeof localScanToken>[1]) => string;
  matchesScanToken: (
    identity: Parameters<typeof localScanToken>[1],
    token: string | null
  ) => boolean;
};

function createLocalBackend(
  config: NonNullable<ReturnType<typeof localProjectDocumentConfig>>
): RuntimeBackend {
  const database = getLazyDatabase();
  const repoRoot =
    basename(process.cwd()) === "chatbot"
      ? dirname(process.cwd())
      : process.cwd();
  const directory = () => privateDocumentDirectory(config.root, repoRoot);
  const store = createLocalProjectDocumentStore(directory);

  async function catalogReadiness(): Promise<Readiness> {
    try {
      const [identity] = await database.execute<{
        name: string;
        role: string;
        port: string;
        local: boolean;
      }>(sql`
        select current_database() as name, current_user as role, current_setting('port') as port,
          inet_server_addr() is null as local
      `);
      if (
        identity?.name !== LOCAL_DOCUMENT_DATABASE ||
        identity.role !== localRole ||
        identity.port !== localPort ||
        !identity.local
      ) {
        return "database_unavailable";
      }
    } catch {
      return "database_unavailable";
    }
    try {
      const [schema] = await database.execute<{ ready: boolean }>(sql`
        select
          (select (count(*) = 60 and max(created_at) = 1796263200000)
              or (count(*) = 61 and max(created_at) = 1796356800000
                and to_regclass('public."ProjectDocumentDisplayName"') is not null
                and to_regclass('public."ProjectDocumentInterpretation"') is not null)
              or (count(*) = 62 and max(created_at) = 1796947200000
                and bool_or(created_at = 1796947200000 and hash = '7071dea5051b186de076aa3a203a0520382809de22fc8b8af8b5284f2ca4c67f')
                and to_regclass('public."ProjectDocumentDisplayName"') is not null
                and to_regclass('public."ProjectDocumentInterpretation"') is not null
                and to_regclass('public."Student500PreparationDetails"') is not null)
              or (((count(*) = 63 and max(created_at) = 1797206400000)
                or (count(*) = 64 and max(created_at) = 1797206401000)
                or (count(*) = 65 and max(created_at) = 1797292800000
                  and bool_or(created_at = 1797292800000 and hash = '5064948e51e26a9958c18772f79d358a19ca5b910087be3ee990974daff7f49f')
                  and to_regclass('public."Student500CheckStamp"') is not null
                  and to_regclass('public."ProjectConversationStage"') is not null))
                and bool_or(created_at = 1796947200000 and hash = '7071dea5051b186de076aa3a203a0520382809de22fc8b8af8b5284f2ca4c67f')
                and bool_or(created_at = 1797206400000 and hash = 'd32d7975bc34c542469cf8f3fb9e255f2d75f5e4ae554ca3e625187dc1f855db')
                and (count(*) = 63 or bool_or(created_at = 1797206401000 and hash = 'abecad67c392626b94154c87433618ba6e5611fc1790a1ab4dbdd9f2aaa6ac52'))
                and to_regclass('public."ProjectDocumentInterpretation"') is not null
                and to_regclass('public."Student500PreparationDetails"') is not null
                and to_regclass('public."Student500WorkingDraft"') is not null)
            from drizzle.__drizzle_migrations)
          and to_regclass('public."ProjectDocumentAsset"') is not null
          and to_regclass('public."ProjectDocumentVersion"') is not null
          and to_regclass('public."ProjectDocumentGrant"') is not null
          and to_regclass('public."ProjectDocumentIntent"') is not null
          and to_regclass('public."ProjectDocumentProcessingRun"') is not null
          and to_regclass('public."ProjectDocumentEvidenceUnit"') is not null
          and to_regclass('public."ProjectEvidenceRef"') is not null as ready
      `);
      if (!schema?.ready) {
        return "schema_unavailable";
      }
    } catch {
      return "schema_unavailable";
    }
    try {
      await directory();
      await access(
        config.root,
        constants.R_OK | constants.W_OK | constants.X_OK
      );
    } catch {
      return "storage_unavailable";
    }
    return "available";
  }

  async function checkReadiness(): Promise<Readiness> {
    const catalog = await catalogReadiness();
    if (catalog !== "available") {
      return catalog;
    }
    try {
      await access(config.executable, constants.X_OK);
      await access(config.definitions, constants.R_OK | constants.X_OK);
      const executable = await stat(config.executable);
      if (
        !executable.isFile() ||
        executable.uid !== 0 ||
        (executable.mode & 0o022) !== 0
      ) {
        return "scanner_unavailable";
      }
      return (await scanLocalDocument({
        ...config,
        directory: await directory(),
        bytes: Buffer.from("Project document scanner readiness\n"),
      })) === "clean"
        ? "available"
        : "scanner_unavailable";
    } catch {
      return "scanner_unavailable";
    }
  }

  const localReadiness = () => {
    const cached = readinessRuntime.immigrationLocalDocumentsReadiness;
    if (
      cached &&
      cached.config.root === config.root &&
      cached.config.executable === config.executable &&
      cached.config.definitions === config.definitions &&
      cached.config.proofKey === config.proofKey &&
      Date.now() - cached.checkedAt < cached.ttl
    ) {
      return cached.check;
    }
    // All route bundles share the same preflight for this exact private configuration.
    // Keep a single in-flight check and retry failed readiness after a short pause.
    const check = checkReadiness().then((result) => {
      const current = readinessRuntime.immigrationLocalDocumentsReadiness;
      if (current?.check === check) {
        current.checkedAt = Date.now();
        current.ttl = result === "available" ? 30_000 : 3000;
      }
      return result;
    });
    readinessRuntime.immigrationLocalDocumentsReadiness = {
      config,
      check,
      checkedAt: Date.now(),
      ttl: 45_000,
    };
    return check;
  };

  return {
    store,
    readiness: localReadiness,
    catalogReadiness,
    scan: async (bytes) =>
      scanLocalDocument({ ...config, bytes, directory: await directory() }),
    providerCode: LOCAL_SCAN_PROVIDER,
    noticeVersion: LOCAL_DOCUMENT_NOTICE,
    scanToken: (identity) => localScanToken(config.proofKey, identity),
    matchesScanToken: (identity, token) =>
      matchesLocalScanToken(config.proofKey, identity, token),
  };
}

function interpretationState(
  result:
    | { status: string; verification?: DocumentVerificationView }
    | null
    | undefined
): ProjectDocumentInterpretationState {
  switch (result?.status) {
    case "ready":
      switch (result.verification?.status) {
        case "required":
          return "verification_required";
        case "queued":
          return "verification_queued";
        case "pending":
          return "verification_pending";
        case "completed":
          return "verified";
        case "incomplete":
          return "verification_incomplete";
        case "interrupted":
          return "verification_interrupted";
        case "unavailable":
          return "verification_unavailable";
        default:
          return "ready";
      }
    case "failed":
    case "pending":
    case "not_started":
      return result.status;
    default:
      return "unavailable";
  }
}

export function createProjectDocumentRuntime(backend: RuntimeBackend) {
  const database = getLazyDatabase();
  const {
    readiness,
    catalogReadiness = readiness,
    store,
    allowUser = () => true,
  } = backend;

  // Capabilities created by this closure travel only to the repository. HTTP
  // requests cannot supply a storage result, scan verdict or grant proof.
  const storageProofs = new WeakMap<object, StorageResultExpectation>();
  const scanProofs = new WeakMap<object, ScanAttestationExpectation>();
  const consentProofs = new WeakMap<object, VerifiedSyntheticGrantConsent>();
  const from = <T>(proofs: WeakMap<object, T>, input: unknown): T | null =>
    input && typeof input === "object" ? (proofs.get(input) ?? null) : null;
  function issue<T>(proofs: WeakMap<object, T>, value: T) {
    const proof = Object.freeze({});
    proofs.set(proof, value);
    return proof;
  }

  const repository = new PostgresProjectDocumentRepository({
    database,
    privatePreparationAvailable,
    trustedPorts: {
      verifyImportConsent: () => Promise.resolve(null),
      verifyStorageResult: (proof) =>
        Promise.resolve(from(storageProofs, proof)),
      verifyScanAttestation: (proof) =>
        Promise.resolve(from(scanProofs, proof)),
      verifyGrantConsent(proof, expected) {
        const consent = from(consentProofs, proof);
        return Promise.resolve(
          consent &&
            Object.entries(expected).every(
              ([key, value]) =>
                consent[key as keyof GrantConsentExpectation] === value
            )
            ? consent
            : null
        );
      },
    },
  });

  async function privatePreparationAvailable() {
    if ((await catalogReadiness()) !== "available") {
      return false;
    }
    const [schema] = await database.execute<{ available: boolean }>(sql`
      select to_regclass('public."ProjectDocumentDisplayName"') is not null
        and to_regclass('public."ProjectDocumentInterpretation"') is not null as available
    `);
    return schema?.available === true;
  }

  const verifyScan: AuthenticatedScanVerifier = async ({ source }) => {
    if (
      // A completed scan is authenticated by its exact stored proof. New scans
      // and byte-export operations still have their own live readiness gate.
      (await catalogReadiness()) !== "available" ||
      source.lifecycle !== "active" ||
      source.securityStatus !== "clean" ||
      source.storageStatus !== "stored" ||
      !source.objectVersionId
    ) {
      return null;
    }
    const [run] = await database
      .select({
        token: projectDocumentProcessingRun.providerEventId,
      })
      .from(projectDocumentProcessingRun)
      .where(
        and(
          eq(projectDocumentProcessingRun.projectId, source.projectId),
          eq(projectDocumentProcessingRun.versionId, source.versionId),
          eq(projectDocumentProcessingRun.generation, source.generation),
          eq(projectDocumentProcessingRun.operationKind, "scan"),
          eq(
            projectDocumentProcessingRun.servicePrincipalCode,
            "project_document_scan_worker"
          ),
          eq(projectDocumentProcessingRun.providerCode, backend.providerCode),
          eq(projectDocumentProcessingRun.objectSha256, source.sha256),
          eq(projectDocumentProcessingRun.status, "completed"),
          eq(projectDocumentProcessingRun.verdict, "clean")
        )
      )
      .limit(1);
    if (
      !backend.matchesScanToken(
        {
          ...source,
          storageObjectVersionId: source.objectVersionId,
          result: "clean",
        },
        run?.token ?? null
      )
    ) {
      return null;
    }
    return {
      authenticated: true,
      verdict: "clean",
      projectId: source.projectId,
      versionId: source.versionId,
      generation: source.generation,
      objectVersionId: source.objectVersionId,
      sha256: source.sha256,
    };
  };
  const persistence = new PostgresProjectDocumentEvidencePersistence(
    database,
    verifyScan,
    allowUser
  );
  const evidence = createProjectDocumentEvidenceService({
    persistence,
    verifyAuthenticatedScan: verifyScan,
    reader: {
      async readExactVersion({ storageKey, ...version }) {
        return (await store.readVersion({ key: storageKey, ...version })).bytes;
      },
    },
  });

  async function currentRevision(actorUserId: string, projectId: string) {
    return (
      await projectFoundationRepository.getProjectForActor({
        actorUserId,
        projectId,
      })
    ).revision;
  }

  const activeScans = new Set<string>();
  const scanDocument: NonNullable<
    ProjectDocumentCustomerApplication["scanDocument"]
  > = async (input) => {
    if ((await readiness()) !== "available") {
      throw new ProjectDocumentApplicationError("unavailable");
    }
    if (!(await persistence.canExtract(input))) {
      throw new ProjectDocumentApplicationError("grant_required");
    }
    const source = await persistence.findSource(input);
    if (
      !source ||
      source.lifecycle !== "active" ||
      source.storageStatus !== "stored" ||
      !source.objectVersionId
    ) {
      throw new ProjectDocumentApplicationError("unavailable");
    }
    if (source.securityStatus !== "pending") {
      if (
        source.securityStatus === "clean" &&
        !(await verifyScan({ source }))
      ) {
        throw new ProjectDocumentApplicationError("scan_unverified");
      }
      return {
        securityStatus: source.securityStatus,
        projectRevision: await currentRevision(
          input.actorUserId,
          input.projectId
        ),
      };
    }
    if (activeScans.has(input.versionId) || activeScans.size >= 2) {
      throw new ProjectDocumentApplicationError("state_conflict");
    }
    activeScans.add(input.versionId);
    try {
      const { bytes } = await store.readVersion({
        key: source.storageKey,
        objectVersionId: source.objectVersionId,
        expectedByteSize: source.byteSize,
        expectedSha256: source.sha256,
      });
      const result = await backend.scan(bytes);
      if (!(await persistence.canExtract(input))) {
        throw new ProjectDocumentApplicationError("grant_required");
      }
      const identity = {
        projectId: source.projectId,
        versionId: source.versionId,
        generation: source.generation,
        storageKey: source.storageKey,
        storageObjectVersionId: source.objectVersionId,
        sha256: source.sha256,
        byteSize: source.byteSize,
        result,
      };
      const finalized = await repository.finalizeScan(
        issue(scanProofs, {
          ...identity,
          providerCode: backend.providerCode,
          providerEventId: backend.scanToken(identity),
          occurredAt: new Date().toISOString(),
        })
      );
      return {
        securityStatus: finalized.securityStatus,
        projectRevision: finalized.projectRevision,
      };
    } finally {
      activeScans.delete(input.versionId);
    }
  };

  const application = createPostgresProjectDocumentApplication({
    repository,
    objectStore: store,
    scanDocument,
    issueVerifiedStorageResult: (value) =>
      Promise.resolve(issue(storageProofs, value)),
    async extractEvidence(input) {
      const run = await evidence.extract(input).catch((cause) => {
        if (
          cause instanceof ProjectEvidenceError &&
          cause.code === "revision_conflict"
        ) {
          throw new ProjectDocumentApplicationError("revision_conflict");
        }
        throw cause;
      });
      return {
        runId: run.id,
        status: run.status,
        candidateCount: run.candidates.length,
        generation: run.generation,
        projectRevision: await currentRevision(
          input.actorUserId,
          input.projectId
        ),
      };
    },
    async trustedScanReadiness(input) {
      const source = await persistence.findSource(input);
      return Boolean(
        source &&
          source.sha256 === input.sha256 &&
          source.objectVersionId === input.storageObjectVersionId &&
          (await verifyScan({ source }))
      );
    },
    async completeStoredUpload({ request, receipt }) {
      if (!request.localConsent) {
        throw new ProjectDocumentApplicationError("consent_unverified");
      }
      const [asset] = await database
        .select({ createdAt: projectDocumentAsset.createdAt })
        .from(projectDocumentAsset)
        .where(
          and(
            eq(projectDocumentAsset.id, receipt.assetId),
            eq(projectDocumentAsset.projectId, request.projectId),
            eq(projectDocumentAsset.createdByUserId, request.actorUserId)
          )
        )
        .limit(1);
      if (!asset) {
        throw new ProjectDocumentApplicationError("project_forbidden");
      }
      let revision = await currentRevision(
        request.actorUserId,
        request.projectId
      );
      const choices = [
        { purpose: "metadata_read", notice: backend.noticeVersion },
        { purpose: "extract", notice: backend.noticeVersion },
        ...(request.projectAiConsent
          ? [
              {
                purpose: "ai_context" as const,
                notice: PROJECT_DOCUMENT_AI_NOTICE_VERSION,
              },
            ]
          : []),
        ...(request.ownerDownloadConsent
          ? [
              {
                purpose: "download",
                notice: PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
              },
            ]
          : []),
      ];
      for (const { purpose, notice } of choices) {
        const consent = {
          accepted: true as const,
          purpose: purpose as VerifiedSyntheticGrantConsent["purpose"],
          actorUserId: request.actorUserId,
          projectId: request.projectId,
          assetId: receipt.assetId,
          versionId: receipt.versionId,
          acceptedAt: asset.createdAt.toISOString(),
          noticeVersion: notice,
        };
        const granted = await repository.createCreatorGrant({
          ...consent,
          acknowledgement: issue(consentProofs, consent),
          operationId:
            notice === backend.noticeVersion
              ? `local-grant:${receipt.assetId}:${purpose}`
              : `${notice}:${receipt.versionId}`,
          expectedProjectRevision: revision,
          ...(purpose === "ai_context"
            ? { enableAiContext: true as const }
            : {}),
        });
        if (granted.revokedAt && notice === backend.noticeVersion) {
          throw new ProjectDocumentApplicationError("grant_required");
        }
        revision = granted.replayed
          ? await currentRevision(request.actorUserId, request.projectId)
          : granted.projectRevision;
      }
      return { ...receipt, projectRevision: revision };
    },
  });
  const readableApplication: ProjectDocumentCustomerApplication = {
    ...application,
    async authorizeExistingVersion(input) {
      const source = await persistence.existingGrantSource(input);
      if (!source) {
        throw new ProjectDocumentApplicationError("project_forbidden");
      }
      const noticeVersion =
        input.purpose === "ai_context"
          ? PROJECT_DOCUMENT_AI_NOTICE_VERSION
          : PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION;
      const consent: VerifiedSyntheticGrantConsent = {
        accepted: true,
        actorUserId: input.actorUserId,
        projectId: input.projectId,
        assetId: input.assetId,
        versionId: input.versionId,
        purpose: input.purpose,
        acceptedAt: new Date().toISOString(),
        noticeVersion,
      };
      try {
        return await repository.createCreatorGrant({
          ...consent,
          operationId: `${noticeVersion}:${input.versionId}:${input.operationId}`,
          expectedProjectRevision: input.expectedProjectRevision,
          acknowledgement: issue(consentProofs, consent),
          existingCleanVersion: source,
          ...(input.purpose === "ai_context"
            ? { enableAiContext: true as const }
            : {}),
        });
      } catch (error) {
        if (error instanceof ProjectDocumentPersistenceError) {
          const { code } = error;
          if (
            code === "project_forbidden" ||
            code === "project_closed" ||
            code === "revision_conflict" ||
            code === "state_conflict" ||
            code === "idempotency_conflict" ||
            code === "consent_unverified"
          ) {
            throw new ProjectDocumentApplicationError(code);
          }
        }
        throw error;
      }
    },
    async processDocument(input) {
      const scan = await scanDocument(input);
      if (scan.securityStatus !== "clean" || !application.extractEvidence) {
        return scan;
      }
      const extraction = await application.extractEvidence({
        ...input,
        operationId: `auto-extract:${input.versionId}`,
        expectedProjectRevision: scan.projectRevision,
      });
      let interpretationStatus: ProjectDocumentInterpretationState | undefined;
      if (extraction.candidateCount > 0) {
        if (await persistence.canUseProjectAi(input)) {
          const result = await readableApplication
            .interpretation?.({
              ...input,
              runId: extraction.runId,
              interpret: true,
              requireProjectAiConsent: true,
            })
            .catch(() => ({ status: "failed" }));
          interpretationStatus = interpretationState(result);
        } else {
          interpretationStatus = "not_authorized";
        }
      }
      return {
        securityStatus: scan.securityStatus,
        projectRevision: extraction.projectRevision,
        extraction,
        interpretationStatus,
      };
    },
    readExtractedContent: persistence.readExtractedContent.bind(persistence),
    async reviewedInformation(input) {
      if (
        !allowUser(input.actorUserId) ||
        !(await privatePreparationAvailable())
      ) {
        return [];
      }
      const targets = await database.execute<{
        versionId: string;
        runId: string;
      }>(sql`
        select "versionId", "runId" from (
          select i."versionId", i."runId", i."requestedAt",
            row_number() over (partition by i.proposal::jsonb->>'documentType'
              order by i."requestedAt" desc, i."versionId") as kind_position
          from "ProjectDocumentInterpretation" i
          where i."projectId" = ${input.projectId} and i."actorUserId" = ${input.actorUserId}
            and i."status" = 'ready' and (${input.includeAuthorizedProposals === true || input.includeProvisionalSuggestions === true} or (i."reviewRevision" > 0 and jsonb_array_length(i."review") > 0))
            and (${!(input.includeAuthorizedProposals || input.includeProvisionalSuggestions)} or exists (
              select 1 from "ProjectDocumentGrant" g
              where g."projectId" = i."projectId" and g."versionId" = i."versionId"
                and g."granteeKind" = 'user' and g."granteeUserId" = i."actorUserId"
                and g.purpose = 'ai_context' and g."revokedAt" is null
            ))
        ) candidates
        order by case when ${Boolean(input.includeAuthorizedProposals || input.includeProvisionalSuggestions)} then kind_position else 0 end,
          "requestedAt" desc, "versionId" limit 8
      `);
      const documents = targets.length
        ? await repository.listGrantedMetadata(input)
        : [];
      const fields: ReviewedDocumentField[] = [];
      for (const target of targets) {
        const document = documents.find(
          (entry) => entry.versionId === target.versionId
        );
        if (!document) {
          continue;
        }
        const result = await persistence.readInterpretation({
          ...input,
          ...target,
          assetId: document.assetId,
          requireCurrentVersion: true,
          requireProjectAiConsent:
            input.includeAuthorizedProposals ||
            input.includeProvisionalSuggestions ||
            input.requireProjectAiConsent,
        });
        if (result?.status !== "ready") {
          continue;
        }
        for (const { ordinal, ...field } of reviewedInterpretationFields(
          result.proposal,
          result.review,
          result.verification,
          input.includeAuthorizedProposals === true ||
            input.includeProvisionalSuggestions === true,
          input.includeProvisionalSuggestions === true
        )) {
          fields.push({
            ...field,
            document: {
              ...target,
              assetId: document.assetId,
              versionNumber: document.versionNumber,
              displayName: document.displayName ?? null,
              ordinal,
            },
          });
        }
      }
      return fields;
    },
    async interpretation(input) {
      if (
        !allowUser(input.actorUserId) ||
        !(await privatePreparationAvailable())
      ) {
        return { status: "unavailable" };
      }
      if (input.review) {
        return persistence.reviewInterpretation({ ...input, ...input.review });
      }
      if (input.verificationAction) {
        const reserved = await persistence.reserveVerification({
          ...input,
          recoveryToken:
            input.verificationAction === "recover"
              ? input.verificationRecoveryToken
              : undefined,
        });
        if (reserved) {
          const { proposal, sections, pending } = reserved;
          const response = process.env.OPENAI_API_KEY?.trim()
            ? await verifyDocumentCandidates(
                verificationInput(proposal, sections)
              )
            : { failure: "provider_unavailable" as const };
          const parsed = verifierResponse.safeParse(response.output);
          const binding = {
            version: pending.version,
            grantId: pending.grantId,
            candidateDigest: pending.candidateDigest,
          };
          await persistence.finishVerification({
            ...input,
            pending,
            result: parsed.success
              ? {
                  ...binding,
                  sectionsDigest: pending.sectionsDigest,
                  state: "resolved",
                  ...applyDocumentVerdicts(proposal, sections, parsed.data),
                }
              : {
                  ...binding,
                  state: "unavailable",
                  attemptId: pending.attemptId,
                  failure: response.failure ?? "malformed_response",
                },
          });
        }
        return persistence.readInterpretation({
          ...input,
          requireProjectAiConsent: true,
        });
      }
      if (!input.interpret) {
        return persistence.readInterpretation(input);
      }
      if (!process.env.OPENAI_API_KEY?.trim()) {
        return { status: "unavailable" };
      }
      const reservation = await persistence.reserveInterpretation(input);
      if (!reservation) {
        return null;
      }
      if (reservation.status === "existing") {
        return persistence.readInterpretation(input);
      }
      if (reservation.status === "no_text") {
        return reservation;
      }
      let proposal: Awaited<ReturnType<typeof validateInterpretation>> | null =
        null;
      try {
        const result = await interpretSelectedDocument(reservation.sections);
        proposal = validateInterpretation(
          result,
          reservation.sections,
          reservation.truncated
        );
      } catch {
        // Provider diagnostics can contain source data. Keep only the typed outcome.
      }
      const stored = await persistence.completeInterpretation({
        ...input,
        attemptId: reservation.attemptId,
        proposal,
      });
      return stored ? persistence.readInterpretation(input) : null;
    },
    uploadProjectRevision: ({ actorUserId, projectId }) =>
      currentRevision(actorUserId, projectId),
    async listMetadata(input) {
      const rows = await application.listMetadata(input);
      const safeRows: typeof rows = [];
      for (const row of rows.slice(0, input.limit)) {
        const target = {
          actorUserId: input.actorUserId,
          projectId: input.projectId,
          assetId: row.assetId,
          versionId: row.versionId,
        };
        const processing =
          row.lifecycle === "active" &&
          row.storageStatus === "stored" &&
          row.securityStatus === "clean"
            ? await persistence.readProcessingSummary(target)
            : null;
        const processingAvailable =
          row.lifecycle === "active" &&
          row.storageStatus === "stored" &&
          (processing !== null ||
            (row.securityStatus === "pending" &&
              (await persistence.canExtract(target))));
        const aiGrantId =
          row.lifecycle === "active"
            ? await persistence.aiGrantId(target)
            : null;
        let interpretationStatus:
          | ProjectDocumentInterpretationState
          | undefined;
        if (processing?.runId && processing.candidateCount > 0) {
          if (aiGrantId) {
            const existing = await persistence.readInterpretation({
              ...target,
              runId: processing.runId,
              requireProjectAiConsent: true,
            });
            interpretationStatus = existing
              ? interpretationState(existing)
              : process.env.OPENAI_API_KEY?.trim()
                ? "not_started"
                : "unavailable";
          } else {
            interpretationStatus = "not_authorized";
          }
        }
        safeRows.push({
          ...row,
          processingAvailable,
          grantControlsAvailable: Boolean(
            row.securityStatus === "clean" &&
              (await persistence.existingGrantSource(target))
          ),
          aiGrantId: aiGrantId ?? undefined,
          interpretationStatus,
          ...(row.securityStatus === "clean"
            ? {
                downloadAvailable: await repository
                  .authorizeExactVersionRead({ ...target, purpose: "download" })
                  .then(
                    () => true,
                    () => false
                  ),
              }
            : {}),
          ...(processing ? { processing } : {}),
        });
      }
      return safeRows;
    },
  };
  return {
    application: readableApplication,
    persistence,
    listGrantedMetadata: (
      input: Parameters<typeof repository.listGrantedMetadata>[0]
    ) =>
      allowUser(input.actorUserId)
        ? repository.listGrantedMetadata(input)
        : Promise.resolve([]),
    privatePreparationAvailable,
    catalogReadiness,
    readiness,
    verifyScan,
  };
}

const config = localProjectDocumentConfig(process.env);
export const localProjectDocuments = config
  ? createProjectDocumentRuntime(createLocalBackend(config))
  : null;
