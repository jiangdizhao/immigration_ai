import assert from "node:assert/strict";
import test from "node:test";
import { validateStudent500SourceSnapshot } from "./student500-source-snapshot";

test("exact historical sources must all remain authorized", async () => {
  const snapshot = {
    version: 1 as const,
    projectEvidence: [
      {
        assetId: "asset",
        grantId: "grant",
        interpretationRevision: "revision",
        versionId: "v1",
        runId: "run",
      },
    ],
    attachments: [],
    projectFacts: [
      {
        assertionId: "fact",
        assertionVersion: 1,
        grantId: "g",
        publicationId: "p",
      },
    ],
  };
  const verifyEvidence = (ref: { versionId: string }) =>
    Promise.resolve(ref.versionId === "v1");
  const verifyFact = (fact: { assertionVersion: number }) =>
    Promise.resolve(fact.assertionVersion === 1);
  assert.equal(
    await validateStudent500SourceSnapshot({
      verifyAttachment: () => false,
      snapshot,
      verifyEvidence,
      verifyFact,
    }),
    true
  );
  assert.equal(
    await validateStudent500SourceSnapshot({
      verifyAttachment: () => false,
      snapshot,
      verifyEvidence: () => Promise.resolve(false),
      verifyFact,
    }),
    false
  );
  assert.equal(
    await validateStudent500SourceSnapshot({
      verifyAttachment: () => false,
      snapshot,
      verifyEvidence,
      verifyFact: () => Promise.resolve(false),
    }),
    false
  );
  assert.equal(
    await validateStudent500SourceSnapshot({
      verifyAttachment: () => false,
      snapshot: {
        ...snapshot,
        projectEvidence: new Array(33).fill(snapshot.projectEvidence[0]),
      },
      verifyEvidence,
      verifyFact,
    }),
    false
  );
});
