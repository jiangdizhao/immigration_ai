import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fromBufferPromise } from "yauzl";
import { student500Download } from "@/lib/submission-packages/student500-download";
import { promisify } from "node:util";
import { STUDENT_500_WORKSPACE_STEPS } from "@/lib/projects/stage-keys";
import fixtures from "../../tests/fixtures/political-gate-fixtures.json";
import { EMPTY_STUDENT_500_CONTEXT } from "./contracts";
import { gsDocx, gsPdf } from "./preparation/gs-document";
import { officialGsResponseText } from "./preparation/gs-questions";
import { buildPreparationCheck, requirementBundle } from "./preparation-check";
import { materials } from "./requirement-materials";
import { baselineParameters } from "./requirement-parameters";
import { draftChannel } from "./working-draft-channel";

const base: Parameters<typeof buildPreparationCheck>[0] = {
  applicationRevision: 1,
  detailsRevision: 1,
  context: EMPTY_STUDENT_500_CONTEXT,
  details: {},
  evidence: [],
  rules: {
    version: "reviewed",
    state: "schedule_disabled",
    wordLimit: 150,
    checkedThrough: "2026-12-14",
    topics: {},
    parameters: baselineParameters,
  },
  gsVersion: null,
  gsReviewed: false,
};
const check = (input: Partial<typeof base> = {}) =>
  buildPreparationCheck({ ...base, ...input }, "2026-12-14");
test("V05 all ten steps contain traceable conditional requirements", () => {
  assert.deepEqual(
    new Set(requirementBundle.requirements.map((r) => r.step)),
    new Set(STUDENT_500_WORKSPACE_STEPS)
  );
  assert.equal(
    Object.keys(materials).length,
    requirementBundle.requirements.length
  );
  for (const r of requirementBundle.requirements) {
    assert.ok(materials[r.id]);
    assert.ok(
      r.sources.every((id) =>
        requirementBundle.sources[id]?.url.startsWith("https://")
      )
    );
  }
  assert.equal(
    check().requirements.find((r) => r.id === "employment_support")
      ?.applicability,
    "unknown"
  );
  assert.equal(
    check({ details: { employmentStatus: "no_work" } }).requirements.find(
      (r) => r.id === "employment_support"
    )?.applicability,
    "not_applicable"
  );
});

test("V04/V05 exemption changes only with a matching available exact supporting version", () => {
  const details = {
    englishRoute: "official_exemption",
    englishExemption: "Recorded official confirmation",
    exemptionVersion: crypto.randomUUID(),
  } as const;
  const evidence = [
    {
      assetId: crypto.randomUUID(),
      versionId: details.exemptionVersion,
      category: "english",
      authorization: "available:checked",
    },
  ];
  const testRoute = (e: typeof evidence) =>
    check({ details, evidence: e }).requirements.find((r) => r.id === "test")
      ?.applicability;
  assert.equal(testRoute(evidence), "not_applicable");
  assert.equal(
    testRoute([{ ...evidence[0], authorization: "unavailable" }]),
    "unknown"
  );
  assert.equal(
    testRoute([{ ...evidence[0], versionId: crypto.randomUUID() }]),
    "unknown"
  );
});
test("V06/V07 saved issues use relevant-input fingerprints; missing information alone raises no issue", () => {
  assert.equal(
    check().findings.filter((f) => f.classification === "issue").length,
    0
  );
  const details = { courseStart: "2028-04-01", courseEnd: "2027-04-01" };
  const a = check({ details }),
    b = check({ details: { ...details, background: "unrelated" } });
  assert.notEqual(a.identity, b.identity);
  assert.equal(
    a.findings.find((f) => f.id === "course_dates")?.fingerprint,
    b.findings.find((f) => f.id === "course_dates")?.fingerprint
  );
  assert.ok(
    !check({ details: { ...details, courseEnd: "2029-04-01" } }).findings.some(
      (f) => f.id === "course_dates"
    )
  );
});
test("V08/V11/V12 applied parameters control numeric comparisons and selected GS word limits", () => {
  const rules = {
    ...base.rules,
    wordLimit: 100,
    parameters: {
      ...baselineParameters,
      gsWordLimit: 100,
      studentAnnualAud: 32_000,
    },
  };
  const c = check({
    rules,
    context: { ...base.context, asOfDate: "2026-12-14", dependants: "none" },
    details: {
      previousStudentVisa: "yes",
      fundsCurrency: "AUD",
      tuitionDueAud: "0",
      travelAud: "0",
      stayDays: "365",
      availableFunds: "30000",
      useStandardFundsBasis: true,
    },
    gsWords: [1, 100, 101, 1, 0],
    gsReviewed: true,
  });
  assert.equal(c.comparison.comparison?.living, 32_000);
  assert.deepEqual(
    c.findings.filter((f) => f.id.startsWith("gs_")).map((f) => f.id),
    ["gs_limit_2", "gs_answer_4"]
  );
  assert.ok(c.findings.some((f) => f.id === "personal_checklist"));
});
test("V01–V03 serialized draft writes keep newer input, operation replay and conflict choices", async () => {
  let stored: any = null;
  let count = 0,
    fail = false;
  let release: (() => void) | undefined;
  const transport: typeof fetch = async (_url, init) => {
    if (init?.method !== "PUT") {
      return Response.json({ draft: stored });
    }
    const body = JSON.parse(String(init.body));
    if (count++ === 0) {
      await new Promise<void>((r) => {
        release = r;
      });
    }
    if (fail) {
      fail = false;
      throw new Error("offline");
    }
    if (body.expectedRevision !== (stored?.revision ?? 0)) {
      return Response.json({}, { status: 409 });
    }
    stored = { ...body, revision: body.expectedRevision + 1 };
    return Response.json({ draft: stored });
  };
  const a = draftChannel("actor", "/draft", transport);
  await a.flush();
  a.edit({ text: "first" }, "1");
  const saving = a.flush();
  a.edit({ text: "second" }, "1");
  release!();
  await saving;
  assert.deepEqual(stored.content, { text: "second" });
  assert.equal(a.status, "saved");
  fail = true;
  a.edit({ text: "offline" }, "1");
  await a.flush();
  assert.equal(a.status, "failed");
  assert.equal(a.local?.content?.text, "offline");
  await a.flush();
  assert.equal(a.status, "saved");
  const b = draftChannel("actor", "/draft", transport);
  await b.flush();
  assert.deepEqual(b.remote?.content, { text: "offline" });
  a.edit({ text: "from A" }, "1");
  await a.flush();
  b.edit({ text: "from B" }, "1");
  await b.flush();
  assert.equal(b.status, "conflict");
  assert.deepEqual(b.remote?.content, { text: "from A" });
  assert.deepEqual(b.local?.content, { text: "from B" });
  b.keepLocal();
  await b.flush();
  assert.deepEqual(stored.content, { text: "from B" });
});
test("V01 blocked chat text never reaches draft transport", async () => {
  let calls = 0;
  const d = draftChannel("actor", "/draft", async () => {
    calls++;
    return Response.json({ draft: null });
  });
  d.edit(
    { text: fixtures.cases.find((f) => f.decision === "block")!.text },
    "1"
  );
  await d.flush();
  assert.equal(calls, 0);
  assert.equal(d.status, "blocked");
});
test("V11 real DOCX and PDF preserve selected wording and the additional question", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gs-output-test-"));
  try {
    const wording = "I studied software engineering. 王明 & Co.";
    const text = officialGsResponseText(
      [
        {
          sectionKey: "applicant_background",
          heading: "",
          source: "customer_text",
          text: wording,
        },
      ],
      {},
      false,
      150,
      true
    );
    const docx = await gsDocx(text),
      pdf = await gsPdf(docx);
    await writeFile(join(dir, "draft.docx"), docx);
    await writeFile(join(dir, "draft.pdf"), pdf);
    const { stdout } = await promisify(execFile)("unzip", [
      "-p",
      join(dir, "draft.docx"),
      "word/document.xml",
    ]);
    assert.ok(stdout.includes("王明 &amp; Co."));
    await promisify(execFile)("pdftotext", [
      join(dir, "draft.pdf"),
      join(dir, "out.txt"),
    ]);
    const actual = await readFile(join(dir, "out.txt"), "utf8");
    assert.match(actual, /I studied software engineering/);
    assert.match(actual, /Additional visa history/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("V11/V12 ZIP contains the same check, saved GS version and readable formats", async () => {
  const current = check();
  const text = "Synthetic saved answer.";
  const draftId = crypto.randomUUID();
  const result = await student500Download({
    check: { ...current, wordLimit: 150 },
    details: {},
    applicationRevision: 1,
    detailsRevision: 1,
    context: {},
    unresolved: [],
    getMetadata: async () => null,
    readFile: async () => null,
    stillCurrent: async () => true,
    draft: {
      draftId,
      version: 1,
      origin: "customer_edit",
      label: "preliminary_structured_draft",
      redactedSectionCount: 0,
      sections: [
        {
          sectionKey: "applicant_background",
          heading: "Background",
          source: "customer_text",
          text,
          factReferenceIds: [],
          missingInformation: [],
        },
      ],
      contentSha256: "",
      sourceFactReferenceIds: [],
      supersedesDraftId: null,
      createdAt: "2026-12-14T00:00:00Z",
      stale: false,
      staleReasons: [],
    },
  });
  assert.ok(result);
  const chunks: Buffer[] = [];
  for await (const c of result as AsyncIterable<Buffer>) {
    chunks.push(c);
  }
  const zip = await fromBufferPromise(Buffer.concat(chunks));
  const files = new Map<string, Buffer>();
  for await (const entry of zip.eachEntry()) {
    const data: Buffer[] = [];
    for await (const chunk of await zip.openReadStreamPromise(entry)) {
      data.push(chunk);
    }
    files.set(entry.fileName, Buffer.concat(data));
  }
  zip.close();
  assert.equal(
    JSON.parse(files.get("Preparation_Check.json")!.toString()).identity,
    current.identity
  );
  const output = "05_Genuine_Student/Response_working_draft";
  assert.ok(
    files
      .get(output + ".txt")!
      .toString()
      .includes(text)
  );
  assert.ok(
    files
      .get(output + ".pdf")!
      .subarray(0, 5)
      .equals(Buffer.from("%PDF-"))
  );
  const docx = await fromBufferPromise(files.get(output + ".docx")!);
  let wording = "";
  for await (const entry of docx.eachEntry()) {
    if (entry.fileName === "word/document.xml") {
      for await (const chunk of await docx.openReadStreamPromise(entry)) {
        wording += chunk.toString();
      }
    }
  }
  docx.close();
  assert.ok(wording.includes(text));
  assert.ok(
    files
      .get("Preparation_Checklist.txt")!
      .toString()
      .includes("individual official checklist")
  );
});

test("category alone requires review and supported exact-version date conflict is reported", () => {
  const versionId = crypto.randomUUID();
  const evidence = [
    {
      assetId: crypto.randomUUID(),
      versionId,
      category: "study",
      authorization: "available:ready:grant",
    },
  ];
  const fields = [
    {
      key: "course_start" as const,
      value: "2027-04-01",
      document: {
        assetId: evidence[0].assetId,
        versionId,
        versionNumber: 1,
        runId: crypto.randomUUID(),
        displayName: null,
        ordinal: 1,
      },
      corrected: false,
      suggestionStatus: "supported" as const,
    },
  ];
  const result = check({
    details: { courseStart: "2027-05-01" },
    evidence,
    documentFields: fields,
  });
  assert.equal(
    result.findings.find((f) => f.id === "document_course")?.classification,
    "review"
  );
  assert.equal(
    result.requirements.find((r) => r.id === "course")?.evidenceState,
    "linked"
  );
  assert.ok(
    !result.positiveChecks.some(
      (p) => p.requirementId === "course" && p.versionId === versionId
    )
  );
  assert.equal(
    check().findings.find((f) => f.id === "document_course")?.classification,
    "missing"
  );
  const matched = check({
    details: { courseStart: "2027-05-01" },
    evidence: [{ ...evidence[0], requirementIds: ["course"] }],
    documentFields: fields,
  });
  assert.ok(
    matched.findings.some((f) =>
      f.id.startsWith("document_conflict_courseStart")
    )
  );
  assert.ok(!matched.findings.some((f) => f.id === "document_course"));
  assert.ok(
    result.findings.some((f) =>
      f.id.startsWith("document_conflict_courseStart")
    )
  );
  const revoked = check({
    details: { courseStart: "2027-05-01" },
    evidence: [{ ...evidence[0], authorization: "unavailable" }],
    documentFields: fields,
  });
  assert.ok(
    !revoked.findings.some((f) =>
      f.id.startsWith("document_conflict_courseStart")
    )
  );
});

test("verified document types match only the relevant requirement and exact supported fields", async () => {
  const { matchingRequirements } = await import("./automatic-evidence");
  const assetId = crypto.randomUUID(),
    versionId = crypto.randomUUID();
  const field = (key: any, value = "sample", status = "supported") => ({
    key,
    value,
    document: {
      assetId,
      versionId,
      versionNumber: 1,
      runId: crypto.randomUUID(),
      displayName: null,
      ordinal: 1,
    },
    corrected: false,
    suggestionStatus: status as "supported",
  });
  const proposal = (
    documentType: any,
    subject: "applicant" | "sponsor_about_applicant" = "applicant"
  ) => ({
    documentType,
    subject,
    fields: [],
    uncertainFields: [],
    truncated: false,
  });
  assert.deepEqual(
    matchingRequirements(proposal("passport"), [field("passport_number")]),
    ["identity"]
  );
  assert.deepEqual(
    matchingRequirements(proposal("coe_record"), [field("coe_reference")]),
    ["course"]
  );
  assert.deepEqual(
    matchingRequirements(proposal("coe_record"), [field("coe_course")]),
    []
  );
  assert.deepEqual(
    matchingRequirements(proposal("english_result"), [
      field("english_overall"),
    ]),
    ["test"]
  );
  assert.deepEqual(
    matchingRequirements(
      proposal("funding_declaration", "sponsor_about_applicant"),
      [field("available_funds"), field("sponsor_relationship", "parent")]
    ),
    ["funds", "family"]
  );
  assert.deepEqual(
    matchingRequirements(proposal("funding_declaration"), [
      field("sponsor_relationship", "friend"),
    ]),
    []
  );
  assert.deepEqual(
    matchingRequirements(proposal("family_relationship_record"), [
      field("family_relationship", "parent"),
    ]),
    ["family"]
  );
  assert.deepEqual(
    matchingRequirements(proposal("oshc"), [field("oshc_policy")]),
    ["cover"]
  );
  assert.deepEqual(
    matchingRequirements(proposal("study_plan"), [field("coe_reference")]),
    []
  );
  assert.deepEqual(
    matchingRequirements(proposal("passport"), [
      field("passport_number", "sample", "checking"),
    ]),
    []
  );
});
