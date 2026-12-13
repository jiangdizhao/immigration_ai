import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fromBufferPromise } from "yauzl";
import { student500Download } from "@/lib/submission-packages/student500-download";
import { combineEvidence } from "./automatic-evidence";

test("automatic package candidates honor exclusions, current versions and download authorization", async () => {
  const selections = [
    "include",
    "excluded",
    "withdrawn",
    "superseded",
    "unauthorized",
  ].map((id) => ({
    assetId: id,
    versionId: id,
    category: "background" as const,
  }));
  const details = {
    evidence: [],
    evidenceExclusions: [selections[1]],
    dependants: "None accompanying; synthetic note",
  };
  const bytes = Buffer.from("%PDF-1.4 synthetic document");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const reads: string[] = [];
  const result = await student500Download({
    details: { ...details, evidence: combineEvidence(details, selections) },
    applicationRevision: 1,
    detailsRevision: 1,
    context: { dependants: "none" },
    draft: null,
    unresolved: [
      "english_details",
      "official_checklist_unavailable",
      "schedule1_valid_application: verify applicable official requirements.",
    ],
    async getMetadata(id) {
      return {
        assetId: id,
        versionId: id === "superseded" ? "new-version" : id,
        lifecycle: id === "withdrawn" ? "withdrawn" : "active",
        storageStatus: "stored",
        securityStatus: "clean",
        canonicalMime: "application/pdf",
        byteSize: bytes.length,
        versionNumber: 1,
        originKind: "direct_upload",
      };
    },
    async readFile(id) {
      reads.push(id);
      return id === "unauthorized"
        ? null
        : {
            filename: "synthetic.pdf",
            canonicalMime: "application/pdf",
            bytes,
            expectedSha256: hash,
            expectedByteSize: bytes.length,
            storageStatus: "stored",
            securityStatus: "clean",
            exactVersionCleanAuthorized: true,
          };
    },
    async stillCurrent() {
      return true;
    },
  });
  assert.ok(result);
  const chunks: Buffer[] = [];
  for await (const chunk of result as AsyncIterable<Buffer>) chunks.push(chunk);
  const archive = await fromBufferPromise(Buffer.concat(chunks));
  let checklist = "";
  let summary = "";
  for await (const entry of archive.eachEntry()) {
    if (
      !["Preparation_Checklist.txt", "Application_Summary.json"].includes(
        entry.fileName
      )
    )
      continue;
    const stream = await archive.openReadStreamPromise(entry);
    for await (const chunk of stream) {
      if (entry.fileName === "Preparation_Checklist.txt")
        checklist += chunk.toString();
      else summary += chunk.toString();
    }
  }
  archive.close();
  const applicant = JSON.parse(summary).applicantReported;
  assert.equal(applicant.dependants, "none");
  assert.equal(
    applicant.dependantsDetails,
    "None accompanying; synthetic note"
  );
  assert.match(checklist, /Add English test details or a possible exemption/);
  assert.match(checklist, /current official document checklist/);
  assert.match(
    checklist,
    /Schedule 1 valid application: verify applicable official requirements/
  );
  assert.doesNotMatch(
    checklist,
    /english_details|official_checklist_unavailable|schedule1_valid_application/
  );
  assert.deepEqual(reads, ["include", "unauthorized"]);
});
