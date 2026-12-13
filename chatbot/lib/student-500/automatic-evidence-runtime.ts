import "server-only";
import { projectDocuments } from "@/lib/project-documents/configured-runtime";
import type { Student500PreparationDetails } from "./preparation-details";
import { evidenceCategories } from "./automatic-evidence";

export async function automaticEvidence(scope: {
  actorUserId: string;
  projectId: string;
}) {
  const app = projectDocuments?.application;
  if (!app?.interpretation) return [];
  const documents = await app.listMetadata({ ...scope, limit: 100 });
  const result: NonNullable<Student500PreparationDetails["evidence"]> = [];
  for (const document of documents) {
    if (
      document.lifecycle !== "active" ||
      document.securityStatus !== "clean" ||
      document.storageStatus !== "stored" ||
      !document.processing?.runId
    )
      continue;
    const interpretation = await app
      .interpretation({
        ...scope,
        assetId: document.assetId,
        versionId: document.versionId,
        runId: document.processing.runId,
        interpret: false,
        requireProjectAiConsent: true,
      })
      .catch(() => null);
    if (interpretation?.status !== "ready" || !interpretation.proposal)
      continue;
    for (const category of evidenceCategories(interpretation.proposal)) {
      result.push({
        assetId: document.assetId,
        versionId: document.versionId,
        category,
      });
    }
  }
  return result;
}
