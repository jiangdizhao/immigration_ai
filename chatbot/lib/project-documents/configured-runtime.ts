import "server-only";

import { createAwsDocumentBackend } from "./aws-runtime-backend";
import type { AuthenticatedScanVerifier } from "./evidence";
import {
  createProjectDocumentRuntime,
  localProjectDocuments,
} from "./local-runtime";

const aws = createAwsDocumentBackend(process.env);
export const projectDocuments = aws
  ? createProjectDocumentRuntime(aws)
  : localProjectDocuments;

export const projectDocumentPublicOrigin =
  aws?.publicOrigin ??
  (localProjectDocuments
    ? process.env.AUTH_URL || process.env.NEXTAUTH_URL
    : undefined);

export const projectDocumentUploadNotice = aws
  ? { version: aws.noticeVersion, en: aws.noticeEn, zh: aws.noticeZh }
  : undefined;

export function isProjectDocumentActorAllowed(actorUserId: string) {
  return aws?.allowUser(actorUserId) ?? true;
}

export function projectDocumentReadiness() {
  if (process.env.PHASE13_PROJECT_DOCUMENTS_ENABLED !== "true") {
    return Promise.resolve("disabled" as const);
  }
  return (
    projectDocuments?.readiness() ??
    Promise.resolve("configuration_unavailable" as const)
  );
}

/** Availability of the authorized document catalogue, independent of live scanning. */
export function projectDocumentCatalogReadiness() {
  if (process.env.PHASE13_PROJECT_DOCUMENTS_ENABLED !== "true") {
    return Promise.resolve("disabled" as const);
  }
  return (
    projectDocuments?.catalogReadiness() ??
    Promise.resolve("configuration_unavailable" as const)
  );
}

export const verifyProjectDocumentScan: AuthenticatedScanVerifier = (input) =>
  projectDocuments?.verifyScan(input) ?? Promise.resolve(null);

export async function authorizeSupportingProjectDocument(input: {
  actorUserId: string;
  projectId: string;
  assetId: string;
  versionId: string;
}) {
  if (
    !projectDocuments ||
    !(await projectDocuments.persistence.canExtract(input))
  ) {
    return false;
  }
  const source = await projectDocuments.persistence.findSource(input);
  return Boolean(source && (await projectDocuments.verifyScan({ source })));
}

export async function authorizeProjectDocumentFact(input: {
  actorUserId: string;
  projectId: string;
  evidenceRef: string;
}) {
  return (await projectDocuments?.persistence.verifyReference(input)) ?? false;
}
