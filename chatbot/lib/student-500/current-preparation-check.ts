import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { gsQuestions, gsWordCount } from "./preparation/gs-questions";
import "server-only";
import { sql } from "drizzle-orm";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  isProjectDocumentActorAllowed,
  projectDocumentCatalogReadiness,
  projectDocuments,
} from "@/lib/project-documents/configured-runtime";
import { combineEvidence, matchingRequirements } from "./automatic-evidence";
import { automaticEvidence } from "./automatic-evidence-runtime";
import { scopeDocumentVersions } from "./document-version-scope";
import type { PreparationCheck } from "./optimization-contracts";
import { student500PreparationDetailsForOwner } from "./postgres-repository";
import { student500PreparationService } from "./preparation/runtime";
import { buildPreparationCheck } from "./preparation-check";
import { currentPublicRules } from "./public-rules";

type Scope = {
  actorUserId: string;
  projectId: string;
  applicationId: string;
  /** Optional server-derived exact versions for a narrower provider projection. */
  allowedDocumentVersionIds?: readonly string[];
};
export async function currentPreparationCheck(scope: Scope) {
  const project = await projectFoundationRepository.authorizeProjectRead(scope);
  const saved = await student500PreparationDetailsForOwner(scope);
  if (!saved) {
    throw new Error("preparation_unavailable");
  }
  const version = saved.versions[0];
  const details = version?.details ?? {};
  const documentsAllowed =
    isProjectDocumentActorAllowed(scope.actorUserId) &&
    (await projectDocumentCatalogReadiness()) === "available";
  const [rules, automatic, metadata, preparation, documentFields] =
    await Promise.all([
      currentPublicRules(saved.context.asOfDate),
      documentsAllowed ? automaticEvidence(scope) : [],
      documentsAllowed
        ? (projectDocuments?.application.listMetadata({
            ...scope,
            limit: 100,
          }) ?? [])
        : [],
      student500PreparationService.get(scope).catch(() => null),
      documentsAllowed
        ? (projectDocuments?.application
            .reviewedInformation?.({
              ...scope,
              requireProjectAiConsent: true,
              includeAuthorizedProposals: true,
              includeProvisionalSuggestions: true,
            })
            .catch(() => []) ?? [])
        : [],
    ]);
  const bound = scopeDocumentVersions(
    combineEvidence(details, automatic),
    scope.allowedDocumentVersionIds,
    (entry) => entry.versionId
  );
  const evidence = await Promise.all(
    bound.map(async (e) => {
      const m = metadata.find(
        (v) =>
          v.assetId === e.assetId &&
          v.versionId === e.versionId &&
          v.lifecycle === "active"
      );
      const fields = documentFields.filter(
        (field) =>
          field.document.versionId === e.versionId &&
          field.suggestionStatus === "supported"
      );
      const interpretation =
        m?.aiGrantId && m.processing?.runId
          ? await projectDocuments?.application
              .interpretation?.({
                ...scope,
                assetId: e.assetId,
                versionId: e.versionId,
                runId: m.processing.runId,
                interpret: false,
                requireProjectAiConsent: true,
              })
              .catch(() => null)
          : null;
      const requirementIds = matchingRequirements(
        interpretation?.status === "ready"
          ? interpretation.proposal
          : undefined,
        fields
      );
      return {
        ...e,
        requirementIds,
        displayName: m?.displayName ?? null,
        uploadState:
          m?.securityStatus === "pending"
            ? "scanning"
            : (m?.storageStatus ?? "unavailable"),
        verificationState: m?.aiGrantId
          ? (m.interpretationStatus ?? "unchecked")
          : "no_ai_authorization",
        runId: m?.processing?.runId ?? null,
        authorization:
          m?.downloadAvailable &&
          m.securityStatus === "clean" &&
          m.storageStatus === "stored"
            ? `available:${m.interpretationStatus ?? "unchecked"}:${m.aiGrantId ?? "no-ai-grant"}`
            : "unavailable",
      };
    })
  );
  const gs = preparation?.latestDraft;
  const check = buildPreparationCheck(
    {
      context: saved.context,
      applicationRevision: saved.applicationRevision,
      detailsRevision: version?.revision ?? 0,
      details,
      evidence,
      documentCatalogAvailable: documentsAllowed,
      documentFields: scopeDocumentVersions(
        documentFields.filter((f) => f.suggestionStatus === "supported"),
        scope.allowedDocumentVersionIds,
        (f) => f.document.versionId
      ),
      rules,
      gsWords:
        gs && !gs.stale && !gs.redactedSectionCount
          ? gsQuestions.map((q) =>
              gsWordCount(
                gs.sections
                  .filter(
                    (s) =>
                      (q.sections as readonly string[]).includes(
                        s.sectionKey
                      ) && s.source === "customer_text"
                  )
                  .map((s) => s.text)
                  .join(" ")
              )
            )
          : null,
      gsVersion: gs?.draftId ?? null,
      gsReviewed: !!gs && !gs.stale && !gs.redactedSectionCount,
    },
    new Date().toISOString()
  );
  const current = await student500PreparationDetailsForOwner(scope);
  if (
    (await projectFoundationRepository.authorizeProjectRead(scope)).revision !==
      project.revision ||
    (await currentPublicRules(saved.context.asOfDate)).version !==
      rules.version ||
    !current ||
    current.applicationRevision !== saved.applicationRevision ||
    current.versions[0]?.revision !== version?.revision
  ) {
    throw new Error("check_inputs_changed");
  }
  const db = getLazyDatabase();
  const readStamp = () =>
    db.execute<{ checkedAt: string }>(
      sql`select "checkedAt"::text from "Student500CheckStamp" where "applicationId"=${scope.applicationId} and identity=${check.identity}`
    );
  let [stamp] = await readStamp();
  if (!stamp) {
    await getLazyDatabase().execute<{ checkedAt: string }>(sql`
    insert into "Student500CheckStamp" ("applicationId",identity) values (${scope.applicationId},${check.identity})
    on conflict do nothing
  `);
    [stamp] = await readStamp();
  }
  return { ...check, checkedAt: stamp.checkedAt, wordLimit: rules.wordLimit };
}

export async function receiveIssue(
  scope: Scope,
  check: PreparationCheck,
  step: string
) {
  for (const issue of check.findings.filter(
    (f) => f.step === step && f.classification === "issue"
  )) {
    const rows =
      await getLazyDatabase().execute(sql`insert into "Student500IssueReceipt"
    ("applicationId","projectId","actorUserId",fingerprint) values (${scope.applicationId},${scope.projectId},${scope.actorUserId},${issue.fingerprint})
    on conflict do nothing returning fingerprint`);
    if (rows.length) {
      return issue;
    }
  }
  return null;
}
