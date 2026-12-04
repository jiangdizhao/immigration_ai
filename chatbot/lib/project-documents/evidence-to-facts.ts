import {
  cleanName,
  type ExistingFactForExtraction,
  extractProjectFactCandidates,
  type ProjectFactCandidateDraft,
  type ProjectFactExtractionConflict,
  type ProjectFactExtractionResult,
  parseDocumentDate,
} from "@/lib/project-facts/extraction";
import type { FactActorContext } from "@/lib/project-facts/review";
import type {
  ProjectDocumentEvidencePersistence,
  ProjectEvidenceRun,
} from "./evidence";
import { issueRunEvidenceReferences } from "./evidence";
import type { DocumentInterpretation } from "./interpretation";

/**
 * Phase 14-B bridge from verified Project Document evidence to **proposed** Project Facts.
 *
 * This is the single composition point used by the Project Document pipeline after a run
 * has completed. It re-uses the run's already-issued opaque evidence references, so a
 * proposed fact can never cite a reference that the evidence service did not issue for
 * this exact run. Nothing here confirms, publishes or grants anything.
 */

export type ProposeFactsFromEvidenceInput = {
  actor: FactActorContext;
  operationId: string;
  run: ProjectEvidenceRun;
  /** Batch limit for one document; keeps a single upload's proposal set reviewable. */
  maxDrafts?: number;
  interpretation?: DocumentInterpretation;
};

export type ProposeFactsFromEvidenceResult = {
  extraction: ProjectFactExtractionResult;
  proposedDrafts: ProjectFactCandidateDraft[];
  proposedCount: number;
  failedCount: number;
  excludedDrafts: number;
  conflictKeys: string[];
  /** True when the run itself was not complete/partial, so nothing could be proposed. */
  skippedBecauseRunIncomplete: boolean;
};

export function createProjectFactEvidenceProposalService(input: {
  persistence: Pick<
    ProjectDocumentEvidencePersistence,
    "issueReference" | "issueReferences"
  >;
  review: {
    proposeExtracted: (input: {
      actor: FactActorContext;
      operationId: string;
      extraction: ProjectFactExtractionResult;
      excludedKeys?: readonly string[];
    }) => Promise<{
      proposed: unknown[];
      failures: readonly unknown[];
      conflictKeys: string[];
    }>;
  };
  existingFacts: (input: {
    actorUserId: string;
    projectId: string;
  }) => Promise<readonly ExistingFactForExtraction[]>;
}) {
  return {
    async proposeFromEvidenceRun(
      request: ProposeFactsFromEvidenceInput
    ): Promise<ProposeFactsFromEvidenceResult> {
      const emptyExtraction: ProjectFactExtractionResult = {
        extractionVersion: "skipped",
        drafts: [],
        conflicts: [],
        duplicatesSkipped: 0,
        unitsWithoutFields: 0,
        documentKinds: [],
      };
      if (
        request.run.status !== "complete" &&
        request.run.status !== "partial"
      ) {
        return {
          extraction: emptyExtraction,
          proposedDrafts: [],
          proposedCount: 0,
          failedCount: 0,
          excludedDrafts: 0,
          conflictKeys: [],
          skippedBecauseRunIncomplete: true,
        };
      }
      const fields =
        request.interpretation?.subject === "applicant" ||
        request.interpretation?.subject === "sponsor_about_applicant"
          ? request.interpretation.fields.filter(
              (field) =>
                field.key === "applicant_name" || field.key === "birth_date"
            )
          : [];
      if (request.interpretation && !fields.length) {
        return {
          extraction: emptyExtraction,
          proposedDrafts: [],
          proposedCount: 0,
          failedCount: 0,
          excludedDrafts: 0,
          conflictKeys: [],
          skippedBecauseRunIncomplete: false,
        };
      }
      const units = request.interpretation
        ? request.run.candidates.filter((unit) =>
            fields.some((field) =>
              field.sources.some((source) => source.ordinal === unit.ordinal)
            )
          )
        : request.run.candidates;
      // References must come from the evidence service for this exact run.
      const refs = await issueRunEvidenceReferences(input.persistence, {
        actorUserId: request.actor.actorUserId,
        projectId: request.actor.projectId,
        run: { ...request.run, candidates: units },
      });
      const refsByOrdinal = new Map(
        units.map((entry, index) => [entry.ordinal, refs[index]])
      );
      const existing = await input.existingFacts({
        actorUserId: request.actor.actorUserId,
        projectId: request.actor.projectId,
      });
      const extraction = request.interpretation
        ? {
            ...emptyExtraction,
            extractionVersion: "source_linked_interpretation.v1",
          }
        : extractProjectFactCandidates({
            candidates: request.run.candidates,
            refsByOrdinal,
            existingFacts: existing,
          });
      for (const field of fields) {
        const name = field.key === "applicant_name";
        const value = name
          ? cleanName(field.value)
          : parseDocumentDate(field.value);
        const key = name ? "applicant.full_name" : "applicant.date_of_birth";
        const supportingUnit = units.find((unit) =>
          field.sources.some(
            (source) =>
              source.ordinal === unit.ordinal &&
              source.quote
                .normalize("NFKC")
                .toLowerCase()
                .replace(/\s+/gu, " ")
                .includes(
                  field.value
                    .normalize("NFKC")
                    .toLowerCase()
                    .replace(/\s+/gu, " ")
                )
          )
        );
        const sourceEvidenceRef =
          supportingUnit && refsByOrdinal.get(supportingUnit.ordinal);
        if (!value || !supportingUnit || !sourceEvidenceRef) {
          continue;
        }
        const sameKey = existing.filter(
          (fact) =>
            fact.key === key && !["rejected", "superseded"].includes(fact.state)
        );
        const equal = (candidate: unknown) =>
          typeof candidate === "string" &&
          candidate.normalize("NFKC").trim().toLowerCase() ===
            value.normalize("NFKC").toLowerCase();
        if (
          sameKey.some((entry) => equal(entry.value)) ||
          extraction.drafts.some(
            (entry) => entry.key === key && equal(entry.value)
          )
        ) {
          extraction.duplicatesSkipped += 1;
          continue;
        }
        extraction.drafts.push({
          key,
          value,
          valueType: name ? "string" : "date",
          originKind: "document_extracted",
          sourceEvidenceRef,
          observedAt: null,
          effectiveFrom: null,
          effectiveTo: null,
          supersedesAssertionId: null,
          documentKind: "unknown",
          evidenceOrdinal: supportingUnit.ordinal,
          evidenceLocatorKind: supportingUnit.locator.kind,
          matchKind: "source_linked_interpretation",
          conflictsWithExisting: sameKey.length > 0,
        });
      }
      const limit = request.maxDrafts ?? extraction.drafts.length;
      const drafts = extraction.drafts.slice(0, limit);
      const bounded: ProjectFactExtractionResult = {
        ...extraction,
        drafts,
      };
      const result = await input.review.proposeExtracted({
        actor: request.actor,
        operationId: request.operationId,
        extraction: bounded,
      });
      return {
        extraction: {
          ...bounded,
          conflicts: extraction.conflicts as ProjectFactExtractionConflict[],
        },
        proposedDrafts: drafts,
        proposedCount: result.proposed.length,
        failedCount: result.failures.length,
        excludedDrafts: extraction.drafts.length - drafts.length,
        conflictKeys: result.conflictKeys,
        skippedBecauseRunIncomplete: false,
      };
    },
  };
}
