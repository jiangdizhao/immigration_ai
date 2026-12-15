import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import type {
  ProjectDocumentDownload,
  ProjectDocumentPublicMetadata,
} from "@/lib/project-documents/http";
import {
  EMPTY_STUDENT_500_CONTEXT,
  type Student500Context,
} from "@/lib/student-500/contracts";
import type { PreparationCheck } from "@/lib/student-500/optimization-contracts";
import { gsDocx, gsPdf } from "@/lib/student-500/preparation/gs-document";
import { officialGsResponseText } from "@/lib/student-500/preparation/gs-questions";
import type { DraftVersionView } from "@/lib/student-500/preparation/service";
import {
  evidenceDeclarationLine,
  fundingPreparationLines,
  preparationSourceNotes,
  recordedRequirementLines,
  student500PreparationComparison,
} from "@/lib/student-500/preparation-comparison";
import {
  preparationDetailGaps,
  type Student500PreparationDetails,
} from "@/lib/student-500/preparation-details";

const directories = {
  background: "01_Identity_and_Background",
  identity: "01_Identity_and_Background",
  study: "02_Study_Evidence",
  english: "03_English_Evidence",
  finance: "04_Financial_Evidence",
  other: "06_Other_Evidence",
};
const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "image/jpeg": "jpg",
  "image/png": "png",
};
const maximumAttachmentBytes = 5_000_000;
const maximumPackageBytes = 40_000_000;
export const immiAccountLoginUrl = "https://online.immi.gov.au/lusc/login";
export const immiAccountAttachmentsUrl =
  "https://immi.homeaffairs.gov.au/help-support/applying-online-or-on-paper/online/attach-documents-to-your-application";

const checklistLabels: Record<string, string> = {
  identity_details:
    "Record the passport issuing country, number and expiry date.",
  education_history: "Add qualifications and study dates.",
  employment_history: "Record employment, self-employment and gaps.",
  funding_clarification:
    "Clarify each funding provider, source, account holder and access to funds.",
  finance_income_evidence:
    "Record the qualifying relative and their reported personal annual income.",
  applicant_background: "Add the applicant background.",
  study_objective: "Describe the study objective.",
  study_details: "Add the education provider, course and dates.",
  course_date_conflict:
    "Check the course dates; the end date is before the start date.",
  english_details: "Add English test details or a possible exemption.",
  finance_details: "Add tuition, funds, currency and funding sources.",
  health_cover: "Add health cover details or a possible exception.",
  legal_source_not_verified:
    "Check current official requirements; the legal source was not independently verified.",
  official_checklist_unavailable:
    "Check the current official document checklist; it was not available here.",
  study_evidence_not_independently_verified:
    "Check the study evidence; it was not independently verified.",
};

function checklistText(value: string): string {
  if (checklistLabels[value]) return checklistLabels[value];
  const match = /^([a-z][a-z0-9_]*)(:.*)?$/.exec(value);
  if (!match) return value;
  const label = match[1]
    .replace(/^schedule1_/, "schedule 1 ")
    .replaceAll("_", " ");
  return `${label[0].toUpperCase()}${label.slice(1)}${match[2] ?? ": add or check this information."}`;
}

export async function student500Download(input: {
  check?: PreparationCheck & { wordLimit: number };
  details: Student500PreparationDetails;
  applicationRevision: number;
  detailsRevision: number;
  context: Partial<Student500Context>;
  sourceReasons?: readonly string[];
  draft: DraftVersionView | null;
  unresolved: readonly string[];
  getMetadata(assetId: string): Promise<ProjectDocumentPublicMetadata | null>;
  readFile(
    assetId: string,
    versionId: string
  ): Promise<ProjectDocumentDownload | null>;
  stillCurrent(): Promise<boolean>;
}) {
  const entries: {
    path: string;
    bytes: Buffer;
    version?: string;
    kind: string;
  }[] = [];
  const reported = { ...EMPTY_STUDENT_500_CONTEXT, ...input.context };
  const comparison =
    input.check?.comparison ??
    student500PreparationComparison(input.details, reported);
  const fundingLines = fundingPreparationLines(comparison);
  const recorded = recordedRequirementLines(comparison);
  const sourceNotes = preparationSourceNotes(input.sourceReasons ?? []);
  const outstanding = new Set([
    ...(input.check?.requirements
      .filter((r) => r.question)
      .map((r) => r.question![0]) ?? []),
    ...(input.check
      ? input.check.findings.map(
          (f) => `${f.classification}: ${f.basis} ${f.action}`
        )
      : preparationDetailGaps(input.details)),
    ...comparison.declarations
      .filter(({ state }) => state !== "reported_held")
      .map((entry) => evidenceDeclarationLine(entry)),
    ...input.unresolved,
  ]);
  let total = 0;
  const evidence = input.details.evidence ?? [];
  const seen = new Set<string>();
  for (const [index, selection] of evidence.entries()) {
    const label = `Selected material ${index + 1} (${selection.category})`;
    if (seen.has(selection.versionId)) {
      continue;
    }
    seen.add(selection.versionId);
    let metadata: ProjectDocumentPublicMetadata | null;
    try {
      metadata = await input.getMetadata(selection.assetId);
    } catch {
      metadata = null;
    }
    if (
      !metadata ||
      metadata.versionId !== selection.versionId ||
      metadata.lifecycle !== "active" ||
      metadata.securityStatus !== "clean" ||
      metadata.storageStatus !== "stored"
    ) {
      outstanding.add(
        `${label}: current authorized clean version unavailable.`
      );
      continue;
    }
    const extension = extensions[metadata.canonicalMime];
    if (
      !extension ||
      metadata.byteSize > maximumAttachmentBytes ||
      total + metadata.byteSize > maximumPackageBytes
    ) {
      outstanding.add(
        `${label}: file type, attachment size or package size needs attention.`
      );
      continue;
    }
    let file: ProjectDocumentDownload | null;
    try {
      file = await input.readFile(selection.assetId, selection.versionId);
    } catch {
      file = null;
    }
    if (
      !file?.exactVersionCleanAuthorized ||
      file.canonicalMime !== metadata.canonicalMime ||
      file.bytes.byteLength !== metadata.byteSize ||
      file.bytes.byteLength !== file.expectedByteSize ||
      createHash("sha256").update(file.bytes).digest("hex") !==
        file.expectedSha256
    ) {
      outstanding.add(`${label}: original could not be verified for download.`);
      continue;
    }
    const bytes = Buffer.from(file.bytes);
    if (
      extension === "pdf" &&
      /\/Encrypt\s*(?:\d|<)/.test(bytes.toString("latin1"))
    ) {
      outstanding.add(
        `${label}: secured PDF detected. Prepare an accessible copy.`
      );
      continue;
    }
    const name =
      (metadata.displayName ?? "document")
        .normalize("NFKC")
        .replace(/\.[^.]*$/, "")
        .replace(/[^\p{L}\p{N}_ -]/gu, "_")
        .trim()
        .slice(0, 80) || "document";
    total += bytes.length;
    entries.push({
      path: `${directories[selection.category]}/${String(index + 1).padStart(2, "0")}_${name}.${extension}`,
      bytes,
      version: selection.versionId,
      kind: "selected original",
    });
  }
  if (!entries.length) {
    outstanding.add(
      "Select and check the supporting originals needed for this application."
    );
  }
  const incomplete =
    outstanding.size > 0 ||
    sourceNotes.length > 0 ||
    !input.draft ||
    input.draft.stale ||
    input.draft.redactedSectionCount > 0 ||
    !input.draft.sections.some((section) => section.text.trim());
  if (
    input.draft &&
    !input.draft.stale &&
    !input.draft.redactedSectionCount &&
    input.draft.sections.some((section) => section.text.trim())
  ) {
    const text = officialGsResponseText(
      input.draft.sections,
      reported,
      false,
      input.check?.wordLimit ?? 150,
      input.details.previousStudentVisa === "yes"
    );
    const docx = await gsDocx(text);
    const pdf = await gsPdf(docx);
    for (const [extension, bytes] of [
      ["txt", Buffer.from(text + "\n")],
      ["docx", docx],
      ["pdf", pdf],
    ] as const) {
      entries.push({
        path: `05_Genuine_Student/Response_working_draft.${extension}`,
        bytes,
        version: input.draft.draftId,
        kind: "working draft for manual form entry",
      });
    }
    outstanding.add(
      `Review current Genuine Student wording and check the applicable questions and ${input.check?.wordLimit ?? 150}-word English response limits.`
    );
  } else {
    outstanding.add("Prepare or refresh the Genuine Student responses.");
  }
  if (
    input.details.financeExplanation ||
    comparison.reportedTotal ||
    comparison.contributions.length
  ) {
    entries.push({
      path: "04_Financial_Evidence/Financial_explanation_draft.txt",
      bytes: Buffer.from(
        [
          "Financial preparation",
          ...fundingLines,
          ...(input.details.financeExplanation
            ? [
                "",
                "Applicant’s saved explanation",
                input.details.financeExplanation,
              ]
            : []),
          "",
          "Selected financial originals included:",
          ...entries
            .filter((entry) => entry.path.startsWith("04_Financial_Evidence/"))
            .map((entry) => entry.path.split("/").at(-1)),
        ].join("\n")
      ),
      version: String(input.detailsRevision),
      kind: "customer-saved working draft",
    });
  }
  if (!(await input.stillCurrent())) {
    return null;
  }
  const {
    evidence: _evidence,
    evidenceExclusions: _evidenceExclusions,
    dependants: dependantsDetails,
    ...details
  } = input.details;
  entries.push({
    path: "Application_Summary.json",
    bytes: Buffer.from(
      JSON.stringify(
        {
          applicationRevision: input.applicationRevision,
          detailsRevision: input.detailsRevision,
          applicantReported: {
            ...input.context,
            ...details,
            ...(dependantsDetails ? { dependantsDetails } : {}),
          },
        },
        null,
        2
      )
    ),
    kind: "private preparation reference",
  });
  const studyPlan = [
    input.details.provider,
    input.details.course,
    input.details.courseStart,
    input.details.courseEnd,
  ]
    .filter(Boolean)
    .join(" · ");
  entries.push({
    path: "Application_Summary.txt",
    bytes: Buffer.from(
      [
        "Student 500 preparation summary",
        `Saved application revision ${input.applicationRevision} · preparation revision ${input.detailsRevision}`,
        ...(studyPlan ? ["", `Recorded study plan: ${studyPlan}`] : []),
        ...(input.details.educationHistory
          ? [`Saved education history: ${input.details.educationHistory}`]
          : []),
        ...(input.details.employmentHistory
          ? [`Saved employment history: ${input.details.employmentHistory}`]
          : []),
        "",
        "Recorded evidence and comparisons",
        ...recorded,
        ...fundingLines,
        "",
        "Outstanding preparation",
        ...Array.from(outstanding, checklistText),
        ...(sourceNotes.length
          ? ["", "Official source checks", ...sourceNotes]
          : []),
        "",
        `Manual entry and supporting files: ${immiAccountLoginUrl}`,
      ].join("\n")
    ),
    kind: "human-readable preparation reference",
  });
  entries.push({
    path: "Preparation_Checklist.txt",
    kind: "preparation actions and source checks",
    bytes: Buffer.from(
      [
        incomplete
          ? "Student 500 preparation package | Incomplete"
          : "Student 500 preparation package | Review required",
        "Extract this ZIP locally. Open ImmiAccount to confirm the form and attach individual applicable materials.",
        immiAccountLoginUrl,
        immiAccountAttachmentsUrl,
        "",
        "Recorded evidence and comparisons",
        ...recorded,
        ...fundingLines.slice(0, 2),
        "",
        "Outstanding preparation",
        ...Array.from(outstanding, (gap) => `- ${checklistText(gap)}`),
        ...(sourceNotes.length
          ? ["", "Official source checks", ...sourceNotes]
          : []),
      ].join("\n")
    ),
  });
  if (input.check)
    entries.push({
      path: "Preparation_Check.json",
      kind: "versioned preparation check",
      bytes: Buffer.from(JSON.stringify(input.check, null, 2)),
    });
  const manifest = entries.map(({ path, bytes, version, kind }) => ({
    path,
    kind,
    version,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }));
  const archive = new ZipFile();
  for (const { bytes, path } of entries) {
    archive.addBuffer(bytes, path);
  }
  archive.addBuffer(
    Buffer.from(
      JSON.stringify(
        {
          status: incomplete
            ? "incomplete_preparation"
            : "preparation_review_required",
          files: manifest,
        },
        null,
        2
      )
    ),
    "Document_Manifest.json"
  );
  archive.end();
  return Readable.toWeb(Readable.from(archive.outputStream));
}
