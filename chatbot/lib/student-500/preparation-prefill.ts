import "server-only";

import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { projectDocuments } from "@/lib/project-documents/configured-runtime";
import { projectFactServices } from "@/lib/project-facts/runtime";
import type { Student500PreparationDetails } from "./preparation-details";
import {
  type PreparationPrefill,
  projectPreparationPrefill,
} from "./preparation-prefill-projector";

export type { PreparationPrefill } from "./preparation-prefill-projector";

export async function student500PreparationPrefill(
  scope: { projectId: string; actorUserId: string },
  saved: Student500PreparationDetails,
  includeProvisionalSuggestions = false
): Promise<PreparationPrefill> {
  const authority =
    await projectFoundationRepository.authorizeProjectRead(scope);
  if (authority.status !== "active") {
    return {};
  }
  const [documents, facts] = await Promise.all([
    projectDocuments?.application
      .reviewedInformation?.({
        ...scope,
        requireProjectAiConsent: true,
        includeAuthorizedProposals: true,
        includeProvisionalSuggestions,
      })
      .catch(() => []) ?? [],
    projectFactServices.facts.stableProjection(scope).catch(() => null),
  ]);
  const current = await projectFoundationRepository.authorizeProjectRead(scope);
  if (current.status !== "active" || current.revision !== authority.revision) {
    return {};
  }
  return projectPreparationPrefill(scope.actorUserId, saved, documents, facts);
}
