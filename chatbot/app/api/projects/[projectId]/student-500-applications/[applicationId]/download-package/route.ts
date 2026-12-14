import { projectFoundationRepository } from "@/lib/db/project-foundation";
import {
  projectDocumentReadiness,
  projectDocuments,
} from "@/lib/project-documents/configured-runtime";
import { checkIpRateLimit } from "@/lib/ratelimit";
import { combineEvidence } from "@/lib/student-500/automatic-evidence";
import { automaticEvidence } from "@/lib/student-500/automatic-evidence-runtime";
import { currentPreparationCheck } from "@/lib/student-500/current-preparation-check";
import { student500PreparationDetailsForOwner } from "@/lib/student-500/postgres-repository";
import { student500PreparationService } from "@/lib/student-500/preparation/runtime";
import {
  preparationFailure,
  preparationResponse,
  preparationScope,
} from "@/lib/student-500/preparation-details-http";
import { student500Service } from "@/lib/student-500/runtime";
import { student500Download } from "@/lib/submission-packages/student500-download";

type RouteContext = {
  params: Promise<{ projectId: string; applicationId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return preparationResponse({ status: "not_found" }, 404);
  }
  const scope = await preparationScope(await context.params);
  if (scope instanceof Response) {
    return scope;
  }
  try {
    await checkIpRateLimit(scope.actorUserId, {
      maxRequests: 12,
      ttlSeconds: 3600,
      keyPrefix: "student500-package-download",
    });
  } catch {
    return preparationResponse({ status: "retry_later" }, 429);
  }
  try {
    const authority = () =>
      projectFoundationRepository.authorizeProjectRead(scope);
    const project = await authority();
    const saved = await student500PreparationDetailsForOwner(scope);
    if (!saved) {
      return preparationResponse({ status: "unavailable" }, 503);
    }
    const current = saved.versions[0];
    const preparation = await student500PreparationService
      .get(scope)
      .catch(() => null);
    const screening = await student500Service.getScreening(scope);
    const documents =
      (await projectDocumentReadiness()) === "available"
        ? projectDocuments?.application
        : null;
    const check = await currentPreparationCheck(scope);
    if (
      check.applicationRevision !== saved.applicationRevision ||
      check.detailsRevision !== (current?.revision ?? 0)
    )
      return preparationResponse({ status: "changed" }, 409);
    const zip = await student500Download({
      check,
      context: saved.context,
      details: {
        ...(current?.details ?? {}),
        evidence: combineEvidence(
          current?.details ?? {},
          await automaticEvidence(scope)
        ),
      },
      detailsRevision: current?.revision ?? 0,
      applicationRevision: saved.applicationRevision,
      draft: preparation?.latestDraft ?? null,
      sourceReasons: screening.humanReviewReasons,
      unresolved: [
        ...screening.missingFactCodes.filter(
          (code) =>
            ![
              "coe_status",
              "english_evidence",
              "financial_evidence",
              "oshc_evidence",
            ].includes(code)
        ),
        ...screening.humanReviewReasons.filter(
          (reason) =>
            ![
              "as_of_date_outside_declared_coverage",
              "legal_source_not_verified",
              "official_checklist_unavailable",
            ].includes(reason)
        ),
        ...(preparation
          ? []
          : ["Genuine Student draft and evidence reconciliation unavailable."]),
      ],
      getMetadata: (assetId) =>
        documents?.getMetadata({ ...scope, assetId }) ?? Promise.resolve(null),
      readFile: (assetId, versionId) =>
        documents?.download({ ...scope, assetId, versionId }) ??
        Promise.resolve(null),
      async stillCurrent() {
        if ((await currentPreparationCheck(scope)).identity !== check.identity)
          return false;
        const fresh = await student500PreparationDetailsForOwner(scope);
        if (
          !fresh ||
          fresh.versions[0]?.revision !== current?.revision ||
          fresh.applicationRevision !== saved.applicationRevision
        ) {
          return false;
        }
        if (preparation?.latestDraft) {
          const verified = await student500PreparationService.get(scope);
          if (
            verified.latestDraft?.draftId !== preparation.latestDraft.draftId ||
            verified.latestDraft.stale !== preparation.latestDraft.stale ||
            verified.latestDraft.redactedSectionCount !==
              preparation.latestDraft.redactedSectionCount
          ) {
            return false;
          }
        }
        return (await authority()).revision === project.revision;
      },
    });
    if (!zip) {
      return preparationResponse({ status: "changed" }, 409);
    }
    return new Response(zip as ReadableStream<Uint8Array>, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/zip",
        "Content-Disposition":
          "attachment; filename=student-500-preparation-review-required.zip",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return preparationFailure(error);
  }
}
