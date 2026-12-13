import { after } from "next/server";
import "server-only";

import { auth } from "@/app/(auth)/auth";
import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { projectFoundationSchemaAvailable } from "@/lib/db/project-foundation-schema-availability";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import { projectFactServices } from "@/lib/project-facts/runtime";
import { checkIpRateLimit } from "@/lib/ratelimit";
import {
  isProjectDocumentActorAllowed,
  projectDocumentCatalogReadiness,
  projectDocumentPublicOrigin,
  projectDocumentReadiness,
  projectDocuments,
  projectDocumentUploadNotice,
  verifyProjectDocumentScan,
} from "./configured-runtime";
import { createEvidenceRunCompletedHook } from "./facts-integration";
import { createProjectDocumentHandlers } from "./http";
import { LOCAL_DOCUMENT_NOTICE } from "./local-security";
import { PostgresProjectDocumentEvidencePersistence } from "./postgres-evidence-persistence";

const factSourcePersistence =
  projectDocuments?.persistence ??
  new PostgresProjectDocumentEvidencePersistence(
    getLazyDatabase(),
    verifyProjectDocumentScan
  );

/**
 * Reachable processing completion: after a successful extraction the completed run becomes
 * **proposed** Project Facts, never a confirmation or an AI authorization.
 */
const onEvidenceRunCompleted = createEvidenceRunCompletedHook({
  persistence: factSourcePersistence,
  async existingFacts({ actorUserId, projectId }) {
    const projection = await projectFactServices.facts.stableProjection({
      actorUserId,
      projectId,
    });
    const visible = [
      ...projection.unresolvedCandidates,
      ...projection.authorizedForAI,
    ];
    return visible.map((row) => ({
      assertionId: row.id,
      key: row.key,
      value: row.value,
      state: row.state,
    }));
  },
  proposeExtracted: projectFactServices.review.proposeExtracted,
});

export const projectDocumentHandlers = createProjectDocumentHandlers({
  afterDocumentResponse: after,
  async authenticate() {
    const session = await auth();
    if (!session?.user?.id) {
      return null;
    }
    return { userId: session.user.id, type: session.user.type };
  },
  isRegisteredCustomer: projectFoundationRepository.isRegisteredCustomer,
  schemaAvailable: projectFoundationSchemaAvailable,
  featureEnabled: () =>
    process.env.PHASE13_PROJECT_DOCUMENTS_ENABLED?.trim().toLowerCase() ===
    "true",
  catalogReadiness: async () =>
    (await projectDocumentCatalogReadiness()) === "available",
  trustedLiveReadiness: async () =>
    (await projectDocumentReadiness()) === "available",
  application: projectDocuments?.application ?? null,
  allowUser: isProjectDocumentActorAllowed,
  uploadNotice: projectDocumentUploadNotice,
  publicOrigin: projectDocumentPublicOrigin,
  localNoticeVersion:
    projectDocuments && !projectDocumentUploadNotice
      ? LOCAL_DOCUMENT_NOTICE
      : undefined,
  onEvidenceRunCompleted,
  async onInterpretationReviewed(input) {
    const decision = await projectFoundationRepository.authorizeProjectAccess({
      ...input,
      intent: "project_write",
    });
    return onEvidenceRunCompleted({
      ...input,
      expectedProjectRevision: decision.revision,
    });
  },
  async rateLimit({ actorUserId, projectId, action }) {
    try {
      await checkIpRateLimit(actorUserId, {
        maxRequests: action === "download" || action === "upload" ? 10 : 30,
        ttlSeconds: 60 * 60,
        keyPrefix: `phase13-project-documents-${action}-${projectId}`,
      });
      return true;
    } catch {
      return false;
    }
  },
});
