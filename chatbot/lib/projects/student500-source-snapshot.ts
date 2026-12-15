/** A bounded snapshot of exact source references, never source text. Callers
 * must first establish coverage of every input channel; incomplete snapshots
 * must not be issued as reusable. */
export type Student500SourceSnapshot = {
  version: 1;
  projectEvidence: Array<{
    assetId: string;
    grantId: string;
    interpretationRevision: string;
    versionId: string;
    runId: string;
  }>;
  projectFacts: Array<{
    assertionId: string;
    assertionVersion: number;
    grantId: string;
    publicationId: string;
  }>;
  attachments: Array<{ chatId: string; documentId: string; runId: string }>;
};

export async function validateStudent500SourceSnapshot(input: {
  snapshot: Student500SourceSnapshot;
  verifyEvidence: (
    ref: Student500SourceSnapshot["projectEvidence"][number]
  ) => Promise<boolean>;
  verifyAttachment: (
    entry: Student500SourceSnapshot["attachments"][number]
  ) => boolean;
  verifyFact: (
    fact: Student500SourceSnapshot["projectFacts"][number]
  ) => Promise<boolean>;
}): Promise<boolean> {
  const { snapshot } = input;
  if (
    !snapshot ||
    snapshot.version !== 1 ||
    !Array.isArray(snapshot.attachments) ||
    snapshot.attachments.length > 8 ||
    !snapshot.attachments.every(
      (item) => item && input.verifyAttachment(item)
    ) ||
    !Array.isArray(snapshot.projectEvidence) ||
    !Array.isArray(snapshot.projectFacts) ||
    snapshot.projectEvidence.length > 32 ||
    snapshot.projectFacts.length > 20
  ) {
    return false;
  }
  for (const ref of snapshot.projectEvidence) {
    if (
      !ref ||
      ![ref.assetId, ref.grantId, ref.interpretationRevision].every(
        (id) => typeof id === "string" && id.length > 0
      ) ||
      typeof ref.versionId !== "string" ||
      !ref.versionId ||
      typeof ref.runId !== "string" ||
      !ref.runId ||
      !(await input.verifyEvidence(ref).catch(() => false))
    ) {
      return false;
    }
  }
  for (const fact of snapshot.projectFacts) {
    if (
      !fact ||
      typeof fact.assertionId !== "string" ||
      !fact.assertionId ||
      !fact.grantId ||
      !fact.publicationId ||
      !Number.isSafeInteger(fact.assertionVersion) ||
      fact.assertionVersion < 1 ||
      !(await input.verifyFact(fact).catch(() => false))
    ) {
      return false;
    }
  }
  return true;
}
