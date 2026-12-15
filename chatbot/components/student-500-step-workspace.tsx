"use client";

import {
  navigationCheck,
  evidenceRefreshKey,
  shouldRefreshEvidence,
} from "@/lib/student-500/navigation-status";
import { useSession } from "next-auth/react";
import { createPortal } from "react-dom";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import {
  combineEvidence,
  distinctOriginals,
} from "@/lib/student-500/automatic-evidence";
import {
  fundingPreparationLines,
  preparationSourceNotes,
  recordedTestAndCoverLines,
  student500PreparationComparison,
} from "@/lib/student-500/preparation-comparison";
import type {
  Student500PreparationDetails,
  Student500PreparationDetailsVersion,
} from "@/lib/student-500/preparation-details";
import type { PreparationPrefill } from "@/lib/student-500/preparation-prefill";
import {
  immiAccountLoginUrl,
  student500SourceChecked,
  student500StepNames,
  student500WorkspaceSources,
} from "@/lib/student-500/workspace-requirements";
import {
  isDocumentVerificationPending,
  type ProjectDocumentRow,
  parseProjectDocumentRows,
} from "@/lib/workspace/project-documents-view";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import type { Student500ApplicationSummary } from "@/lib/workspace/student-500";
import type { WorkspaceCopy } from "@/lib/workspace-copy";
import { ProjectDocumentsPanel } from "./project-documents-panel";
import {
  StepCheckResult,
  preparationFindingText,
  usePreparationCheck,
} from "./student-500-check-result";
import { Student500FundingWorkspace } from "./student-500-funding-workspace";
import {
  useStudentWorkingDraft,
  WorkingDraftStatus,
} from "./student-500-working-draft";

export type Student500FileUpload = {
  projectRevision: number;
  copy: WorkspaceCopy["projectEntry"]["documents"];
};

type FieldKey = Exclude<
  keyof Student500PreparationDetails,
  | "evidence"
  | "evidenceExclusions"
  | "useStandardFundsBasis"
  | "fundingContributions"
  | "fundingPath"
  | "fundingAnnualIncomeAud"
  | "standardFamilySharesStay"
>;
type Field = [FieldKey, string, string, ("long" | "date" | "amount")?];
type Category = NonNullable<
  Student500PreparationDetails["evidence"]
>[number]["category"];

const fields: Partial<Record<Student500WorkspaceStep, Field[]>> = {
  student500_gs: [
    [
      "background",
      "Current circumstances and ties",
      "目前情况及个人联系",
      "long",
    ],
    ["educationHistory", "Education and qualifications", "教育与学历", "long"],
    ["employmentHistory", "Employment and gaps", "工作及空档", "long"],
    ["course", "Course", "课程"],
    ["provider", "Provider", "院校"],
    [
      "studyObjective",
      "Why Australia, this course and provider?",
      "为何选择澳洲、该课程及院校？",
      "long",
    ],
    [
      "gsUnderstanding",
      "Course requirements and study arrangements",
      "课程要求及学习安排",
      "long",
    ],
    [
      "gsBenefits",
      "How will this course help you?",
      "课程将如何帮助你？",
      "long",
    ],
    [
      "gsFuture",
      "What are your plans after study?",
      "毕业后的个人计划",
      "long",
    ],
    ["gsOther", "Other relevant information", "其他相关信息", "long"],
    [
      "gsVisaExplanation",
      "Explain your visa history or change of visa",
      "说明签证经历或转签原因",
      "long",
    ],
  ],
  student500_planning: [
    ["visaHistory", "Visa history and circumstances", "签证历史及情况", "long"],
    ["travelHistory", "Travel history", "旅行经历", "long"],
  ],
  student500_identity: [
    ["currentName", "Full name as shown on passport", "护照姓名"],
    ["previousNames", "Previous names", "曾用名"],
    ["passportCountry", "Passport country", "护照签发国"],
    ["passportNumber", "Passport number", "护照号码"],
    ["passportExpiry", "Passport expiry", "护照到期日", "date"],
    ["citizenships", "Citizenships", "国籍"],
    ["contactEmail", "Contact email", "电子邮件"],
    ["contactPhone", "Contact phone", "联系电话"],
    ["contactAddress", "Contact address", "联系地址", "long"],
    ["representative", "Representative arrangements", "代理安排"],
    [
      "dependants",
      "Accompanying and non-accompanying family",
      "随行及不随行家庭成员",
      "long",
    ],
    [
      "accompanyingPartners",
      "Number of accompanying partners (0 or 1)",
      "随行伴侣人数（0 或 1）",
      "amount",
    ],
    [
      "accompanyingChildren",
      "Number of accompanying children",
      "随行子女人数",
      "amount",
    ],
  ],
  student500_education: [
    ["background", "Applicant background", "申请人背景", "long"],
    [
      "educationHistory",
      "Education and qualifications",
      "教育与学历经历",
      "long",
    ],
    [
      "employmentHistory",
      "Employment, self-employment and gaps",
      "雇佣、自雇及空档经历",
      "long",
    ],
  ],
  student500_study: [
    ["provider", "Education provider", "教育机构"],
    ["course", "Course", "课程"],
    ["courseCricos", "Course CRICOS code", "课程 CRICOS 编号"],
    ["studyObjective", "Study objective", "学习目标", "long"],
    ["courseStart", "Start date", "开课日期", "date"],
    ["courseEnd", "End date", "结束日期", "date"],
    [
      "studyEvidenceNotes",
      "Offer, CoE or alternative evidence details",
      "录取、CoE 或替代证明详情",
      "long",
    ],
  ],
  student500_english: [
    [
      "englishReportedProficiency",
      "Self-reported English proficiency",
      "自报英语水平",
    ],
    ["englishPlannedExam", "Planned English examination", "计划参加的英语考试"],
    ["englishTest", "Test type", "考试类型"],
    ["englishScore", "Overall and component scores", "总分及单项分数"],
    ["englishDate", "Test date", "考试日期", "date"],
    ["englishExemption", "Possible exemption and basis", "可能的豁免及依据"],
  ],
  student500_finance: [
    ["fundingIntentions", "Funding intentions", "拟用资金来源", "long"],
    [
      "tuitionDueAud",
      "Applicable tuition after evidenced payments (AUD)",
      "扣除有凭证付款后的适用学费（澳元）",
      "amount",
    ],
    [
      "travelAud",
      "Travel expenses for the whole party (AUD)",
      "预计旅费（澳元）",
      "amount",
    ],
    ["stayDays", "Intended stay in days", "拟停留天数", "amount"],
    [
      "schoolCostsAud",
      "Applicable total school costs (AUD)",
      "适用的学龄子女学费总额（澳元）",
      "amount",
    ],
    ["availableFunds", "Available funds", "可用资金", "amount"],
    [
      "fundsCurrency",
      "Currency code (for example AUD)",
      "币种代码（例如 AUD）",
    ],
    ["sponsor", "Sponsor and relationship", "资助人及关系"],
    [
      "fundingSource",
      "Funding sources and evidence of access",
      "资金来源及可支配证明",
      "long",
    ],
    [
      "financeExplanation",
      "Financial explanation draft",
      "资金解释草稿",
      "long",
    ],
  ],
  student500_review: [
    [
      "personalChecklistReference",
      "Personal checklist reference and date",
      "个人清单参考及日期",
    ],
    [
      "officialRequestReference",
      "Official request and due date (if received)",
      "正式补件要求及期限（如有）",
    ],
  ],
  student500_other: [
    [
      "healthCover",
      "OSHC provider, policy and cover dates or exception",
      "OSHC 保险公司、保单、日期或豁免",
    ],
    ["health", "Health preparations", "健康材料准备"],
    ["character", "Character and police checks", "品行及无犯罪证明"],
    ["healthCoverStart", "OSHC cover start", "OSHC 起始日", "date"],
    ["healthCoverEnd", "OSHC cover end", "OSHC 结束日", "date"],
  ],
};

const categories: Partial<Record<Student500WorkspaceStep, Category>> = {
  student500_planning: "background",
  student500_identity: "identity",
  student500_education: "background",
  student500_study: "study",
  student500_english: "english",
  student500_finance: "finance",
  student500_other: "other",
};
const groupedGuideFields: Record<string, readonly FieldKey[]> = {
  identity_details: ["passportCountry", "passportNumber", "passportExpiry"],
  study_details: ["provider", "course", "courseStart", "courseEnd"],
  english_details: ["englishTest", "englishScore", "englishDate"],
  finance_details: [
    "tuitionDueAud",
    "availableFunds",
    "fundsCurrency",
    "fundingSource",
  ],
};
const declarationKeys = {
  student500_study: "coeStatus",
  student500_english: "englishEvidence",
  student500_finance: "financialEvidence",
  student500_other: "oshcEvidence",
} as const;
type DeclarationValue = "unknown" | "reported_held" | "reported_not_held";

// Coalesce only concurrent reads for the same signed-in customer and exact endpoint.
// A completed result is never retained as a cache.
const pendingStepReads = new Map<string, Promise<unknown>>();
class StepReadError extends Error {
  constructor(readonly status: number) {
    super("step_read_failed");
  }
}
const stepReadEpochs = new Map<string, number>();
function stepReadEpoch(scope: string) {
  return stepReadEpochs.get(scope) ?? 0;
}
function invalidateStepReads(scope: string) {
  stepReadEpochs.set(scope, stepReadEpoch(scope) + 1);
  pendingStepReads.clear();
}
function readStepJson(
  identity: string,
  endpoint: string,
  afterPending = false
): Promise<unknown> {
  const key = JSON.stringify([identity, endpoint]);
  const pending = pendingStepReads.get(key);
  if (pending) {
    return afterPending
      ? pending.catch(() => {}).then(() => readStepJson(identity, endpoint))
      : pending;
  }
  const request = fetch(endpoint, { cache: "no-store" }).then((response) => {
    if (!response.ok) throw new StepReadError(response.status);
    return response.json();
  });
  pendingStepReads.set(key, request);
  request
    .finally(() => {
      if (pendingStepReads.get(key) === request) pendingStepReads.delete(key);
    })
    .catch(() => {});
  return request;
}

// Keep intended associations while a customer switches tasks during upload.
const pendingTaskUploads = new Map<
  string,
  Pick<ProjectDocumentRow, "assetId" | "versionId">[]
>();
function retainTaskUpload(
  key: string,
  identity: Pick<ProjectDocumentRow, "assetId" | "versionId">
) {
  pendingTaskUploads.set(
    key,
    [
      ...(pendingTaskUploads.get(key) ?? []).filter(
        (item) => item.versionId !== identity.versionId
      ),
      identity,
    ].slice(-30)
  );
  if (pendingTaskUploads.size > 30) {
    const oldest = pendingTaskUploads.keys().next().value;
    if (oldest) {
      pendingTaskUploads.delete(oldest);
    }
  }
}

// Unsaved form edits stay in this browser tab and are scoped to the signed-in customer.
const workingDrafts = new Map<
  string,
  {
    revision: number;
    details: Student500PreparationDetails;
    declaration?: DeclarationValue;
    applicationRevision?: number;
    savedDeclaration?: DeclarationValue;
  }
>();

export type Student500StepRead = {
  scope: string;
  details: {
    versions: Student500PreparationDetailsVersion[];
    applicationRevision: number;
    context: Student500ApplicationSummary["context"];
  };
};

export function Student500StepWorkspace({
  application,
  settledRead,
  contextEditor,
  basicChange,
  saveGs,
  gsLoading,
  step,
  locale,
  onDirty,
  onUnsavedGsInputs,
  onOpenFiles,
  onOpenTask,
  fileUpload,
  onSaved,
  onApplicationChanged,
}: {
  application: Student500ApplicationSummary;
  settledRead: { current: Student500StepRead | null };
  contextEditor?: ReactNode;
  saveGs?: () => Promise<boolean>;
  gsLoading?: boolean;
  basicChange?: {
    context: import("@/lib/workspace/student-500").Student500Draft;
    expectedApplicationRevision: number;
    editSequence: number | undefined;
    conflict: boolean;
    saved: (sequence: number | undefined) => void;
  };
  step: Student500WorkspaceStep;
  locale: string;
  onDirty: (dirty: boolean) => void;
  onUnsavedGsInputs?: (dirty: boolean) => void;
  onOpenFiles?: () => void;
  onOpenTask?: (step: Student500WorkspaceStep) => void;
  fileUpload?: Student500FileUpload;
  onSaved?: (save: BusinessSave) => void;
  onApplicationChanged?: () => void;
}) {
  const { data: session } = useSession();
  const draftKey = session?.user?.id
    ? JSON.stringify([
        session.user.id,
        application.projectId,
        application.applicationId,
        step,
      ])
    : null;
  const readScope = session?.user?.id
    ? JSON.stringify([
        session.user.id,
        application.projectId,
        application.applicationId,
      ])
    : null;
  const zh = locale.startsWith("zh");
  const sectionRef = useRef<HTMLElement>(null);
  const [saveHost, setSaveHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSaveHost(
      sectionRef.current
        ?.closest('[data-testid="project-task-workspace"]')
        ?.querySelector<HTMLElement>(
          '[data-testid="student500-save-action-slot"]'
        ) ?? null
    );
  }, [step]);
  useEffect(() => {
    sectionRef.current
      ?.closest<HTMLElement>('[data-testid="project-task-existing-workspace"]')
      ?.scrollTo({ top: 0 });
  }, [step]);
  const fieldPrefix = useId();
  const language = zh ? 1 : 0;
  const [versions, setVersions] = useState<
    Student500PreparationDetailsVersion[]
  >([]);
  const [draft, setDraft] = useState<Student500PreparationDetails>({});
  const draftRef = useRef(draft);
  const localEditEpoch = useRef(0);
  draftRef.current = draft;
  const [prefill, setPrefill] = useState<PreparationPrefill>({});
  const [suggestedEvidence, setSuggestedEvidence] = useState<
    NonNullable<Student500PreparationDetails["evidence"]>
  >([]);
  const [documents, setDocuments] = useState<ProjectDocumentRow[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<
    "linked" | "awaiting" | null
  >(null);
  const [loadedReadScope, setLoadedReadScope] = useState<string | null>(null);
  const [documentState, setDocumentState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [uploadRefresh, setUploadRefresh] = useState<string | null>(null);
  const processedUpload = useRef<string | null>(null);
  const suggestionRead = useRef(0);
  const latestDocuments = useRef(documents);
  useEffect(() => {
    latestDocuments.current = documents;
  }, [documents]);
  const documentReadDenied = useRef(false);
  const authenticationLost = useRef(false);
  const [checkError, setCheckError] = useState(false);
  const [gsSaveError, setGsSaveError] = useState(false);
  const [gsPartialSaved, setGsPartialSaved] = useState(false);
  const [status, setStatus] = useState<
    "loading" | "ready" | "saving" | "unavailable" | "error" | "conflict"
  >("loading");
  const [downloadError, setDownloadError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmingPrefill, setConfirmingPrefill] = useState(false);
  const saved = versions[0];
  const declarationKey = declarationKeys[step as keyof typeof declarationKeys];
  const [declaration, setDeclaration] = useState<DeclarationValue>("unknown");
  const [savedDeclaration, setSavedDeclaration] =
    useState<DeclarationValue>("unknown");
  const [applicationRevision, setApplicationRevision] = useState(
    application.revision
  );
  const declarationDirty =
    Boolean(declarationKey) && declaration !== savedDeclaration;
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(saved?.details ?? {}) ||
    declarationDirty;
  const [checkEpoch, refreshCheck] = useState(0);
  const [reload, setReload] = useState(0);
  const endpoint = `/api/projects/${application.projectId}/student-500-applications/${application.applicationId}`;
  const fileEndpoint = `/api/projects/${application.projectId}/documents`;
  const checkpoint = useStudentWorkingDraft({
    projectId: application.projectId,
    applicationId: application.applicationId,
    step,
    kind: "preparation",
    enabled:
      loadedReadScope === readScope &&
      status !== "loading" &&
      status !== "unavailable" &&
      application.status !== "archived",
    baseVersion: JSON.stringify([saved?.revision ?? 0, applicationRevision]),
    reset: () => {
      setDraft(saved?.details ?? {});
      setDeclaration(savedDeclaration);
    },
    restore: (value, base) => {
      if (!value.details || typeof value.details !== "object") return;
      localEditEpoch.current += 1;
      setDraft(value.details as Student500PreparationDetails);
      if (
        value.declaration === "unknown" ||
        value.declaration === "reported_held" ||
        value.declaration === "reported_not_held"
      )
        setDeclaration(value.declaration);
      if (base !== JSON.stringify([saved?.revision ?? 0, applicationRevision]))
        setStatus("conflict");
    },
  });
  function editDetails(
    value: Student500PreparationDetails,
    nextDeclaration = declaration
  ) {
    localEditEpoch.current += 1;
    draftRef.current = value;
    setDraft(value);
    setDeclaration(nextDeclaration);
    checkpoint.edit({ details: value, declaration: nextDeclaration });
  }
  const stepFields = (fields[step] ?? []).filter(
    ([key]) =>
      step !== "student500_gs" ||
      (key === "gsOther"
        ? draft.gsOtherStatus !== "none" || !!draft.gsOther?.trim()
        : key === "employmentHistory"
          ? draft.employmentStatus !== "no_work" ||
            !!draft.employmentHistory?.trim()
          : key === "gsVisaExplanation"
            ? draft.previousStudentVisa === "yes" ||
              (application.context.applicationPlace === "onshore" &&
                !!application.context.currentVisaSubclass &&
                application.context.currentVisaSubclass !== "500")
            : true)
  );
  const guidanceFields = new Map(
    Object.entries(groupedGuideFields).flatMap(([gap, keys]) => {
      const missing = keys.find((key) => !saved?.details[key]);
      return missing ? [[missing, `student500-gap-${gap}`] as const] : [];
    })
  );
  const adoptPrefill = Object.fromEntries(
    stepFields.flatMap(([key]) => {
      const value = prefill[key]?.value;
      return draft[key] === undefined &&
        value &&
        prefill[key]?.candidates.every(
          ({ status }) =>
            status === "supported" ||
            status === "extracted" ||
            status === "customer_reviewed" ||
            status === "confirmed_fact"
        )
        ? [[key, value]]
        : [];
    })
  );
  const source = student500WorkspaceSources[step];
  const category = categories[step];
  const selected = combineEvidence(draft, suggestedEvidence);
  const scopes = category
    ? selected.filter((entry) => entry.category === category)
    : distinctOriginals(selected);
  const archived = application.status === "archived";
  const applicantDetails = saved?.details ?? {};
  const currentCheck = usePreparationCheck(
    readScope && loadedReadScope === readScope && status !== "unavailable"
      ? endpoint
      : null,
    step,
    JSON.stringify([
      checkEpoch,
      application.revision,
      applicationRevision,
      saved?.revision,
      documentState,
      documents.map((d) => [
        d.versionId,
        d.processing?.runId,
        d.lifecycle,
        d.currentVersion,
        d.securityStatus,
        d.storageStatus,
        d.interpretationStatus,
        d.downloadAvailable,
        d.aiGrantId,
      ]),
    ])
  );
  const lastEvidence = useRef<ReturnType<typeof evidenceRefreshKey>>(null);
  useEffect(() => {
    const next = evidenceRefreshKey(
      endpoint,
      applicationRevision,
      saved?.revision ?? 0,
      currentCheck.check
    );
    if (
      !next ||
      status !== "ready" ||
      applicationRevision < application.revision
    )
      return;
    if (shouldRefreshEvidence(lastEvidence.current, next)) {
      window.dispatchEvent(
        new CustomEvent("student500-evidence-changed", { detail: endpoint })
      );
    }
    lastEvidence.current = next;
  }, [
    endpoint,
    applicationRevision,
    application.revision,
    saved?.revision,
    currentCheck.check,
    status,
  ]);
  const rawAssessment =
    currentCheck.check?.comparison ??
    student500PreparationComparison(applicantDetails, {
      ...application.context,
      ...(declarationKey ? { [declarationKey]: savedDeclaration } : {}),
    });
  const assessment = {
    ...rawAssessment,
    comparison:
      currentCheck.check?.topicStates.S12 === "checked" &&
      currentCheck.check.requirements.some(
        (r) => r.id === "funds" && r.applicability === "applicable"
      )
        ? rawAssessment.comparison
        : null,
    english:
      currentCheck.check?.topicStates.S11 === "checked" &&
      currentCheck.check.requirements.some(
        (r) => r.id === "test" && r.applicability === "applicable"
      )
        ? rawAssessment.english
        : null,
  };
  const { comparison, english } = assessment;
  const currency = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "AUD",
  });
  const review = step === "student500_review" || step === "student500_package";
  // Either the current task or the next mount receives the authorized metadata.
  // Keep the link in the working copy until the ordinary save succeeds.
  useEffect(() => {
    if (!draftKey || !category || status !== "ready" || archived) {
      return;
    }
    const intended = pendingTaskUploads.get(draftKey);
    if (!intended?.length) {
      return;
    }
    const available = intended.filter((identity) =>
      documents.some(
        (row) =>
          row.assetId === identity.assetId &&
          row.versionId === identity.versionId &&
          row.lifecycle === "active" &&
          row.downloadAvailable &&
          row.securityStatus === "clean"
      )
    );
    if (!available.length || selected.length + available.length > 30) {
      return;
    }
    const matches = (entry: {
      category: Category;
      assetId: string;
      versionId: string;
    }) =>
      entry.category === category &&
      available.some(
        (item) =>
          item.assetId === entry.assetId && item.versionId === entry.versionId
      );
    pendingTaskUploads.set(
      draftKey,
      intended.filter((item) => !available.includes(item))
    );
    const current = draftRef.current;
    editDetails({
      ...current,
      evidence: [
        ...(current.evidence ?? []).filter((entry) => !matches(entry)),
        ...available.map((item) => ({ ...item, category })),
      ],
      evidenceExclusions: (current.evidenceExclusions ?? []).filter(
        (entry) => !matches(entry)
      ),
    });
    setUploadedFile("linked");
  }, [archived, category, documents, draftKey, selected.length, status]);

  function linkFile(file: ProjectDocumentRow) {
    if (
      !category ||
      !file.downloadAvailable ||
      file.lifecycle !== "active" ||
      file.securityStatus !== "clean"
    ) {
      return false;
    }
    if (
      scopes.some(
        (entry) =>
          entry.assetId === file.assetId && entry.versionId === file.versionId
      )
    ) {
      return true;
    }
    if (selected.length >= 30) {
      return false;
    }
    const matches = (entry: {
      assetId: string;
      versionId: string;
      category: Category;
    }) =>
      entry.assetId === file.assetId &&
      entry.versionId === file.versionId &&
      entry.category === category;
    editDetails({
      ...draft,
      evidenceExclusions: (draft.evidenceExclusions ?? []).filter(
        (entry) => !matches(entry)
      ),
      evidence: [
        ...(draft.evidence ?? []).filter((entry) => !matches(entry)),
        { assetId: file.assetId, versionId: file.versionId, category },
      ],
    });
    return true;
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reload is the explicit refresh after a save conflict.
  useEffect(() => {
    // Wait for the authenticated working-copy identity before issuing private reads.
    if (!draftKey || !readScope) return;
    setDocumentState("loading");
    documentReadDenied.current = false;
    authenticationLost.current = false;
    const controller = new AbortController();
    const epoch = stepReadEpoch(readScope);
    const editsAtRead = localEditEpoch.current;
    const suggestionRequest = ++suggestionRead.current;
    function apply(result: Student500StepRead["details"]) {
      setLoadedReadScope(readScope);
      if (authenticationLost.current) {
        setStatus("unavailable");
        return;
      }
      setVersions(result.versions);
      const currentRevision = result.versions[0]?.revision ?? 0;
      const working = workingDrafts.get(draftKey ?? "");
      const changedSinceRead = localEditEpoch.current !== editsAtRead;
      if (!changedSinceRead)
        setDraft(working?.details ?? result.versions[0]?.details ?? {});
      const currentDeclaration = declarationKey
        ? result.context[declarationKey]
        : "unknown";
      setSavedDeclaration(currentDeclaration);
      if (!changedSinceRead)
        setDeclaration(working?.declaration ?? currentDeclaration);
      setApplicationRevision(result.applicationRevision);
      setStatus(
        (changedSinceRead && saved && saved.revision !== currentRevision) ||
          (working &&
            (working.revision !== currentRevision ||
              (working.declaration !== undefined &&
                working.declaration !== working.savedDeclaration &&
                working.applicationRevision !== result.applicationRevision)))
          ? "conflict"
          : "ready"
      );
    }
    const previous = settledRead.current;
    if (
      previous?.scope === readScope &&
      previous.details.applicationRevision === application.revision &&
      !reload
    ) {
      apply(previous.details);
    } else {
      setStatus("loading");
    }
    // Background revalidation remains authoritative. Cached snapshots never include
    // file metadata or document-derived suggestions, which require a current grant.
    readStepJson(readScope, `${endpoint}/preparation-details`)
      .then((data) => {
        if (controller.signal.aborted || stepReadEpoch(readScope) !== epoch)
          return;
        const result = data as Student500StepRead["details"] & {
          prefill?: PreparationPrefill;
          suggestedEvidence?: NonNullable<
            Student500PreparationDetails["evidence"]
          >;
        };
        if (authenticationLost.current) {
          return;
        }
        const { versions, context, applicationRevision } = result;
        settledRead.current = {
          scope: readScope,
          details: { versions, context, applicationRevision },
        };
        apply(result);
        if (suggestionRead.current === suggestionRequest) {
          setPrefill(documentReadDenied.current ? {} : (result.prefill ?? {}));
          setSuggestedEvidence(
            documentReadDenied.current ? [] : (result.suggestedEvidence ?? [])
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && stepReadEpoch(readScope) === epoch) {
          settledRead.current = null;
          setLoadedReadScope(readScope);
          setStatus("unavailable");
        }
      });
    readStepJson(readScope, fileEndpoint)
      .then((data) => {
        if (controller.signal.aborted || stepReadEpoch(readScope) !== epoch)
          return;
        const parsed = parseProjectDocumentRows(data, "documents");
        if (!Array.isArray(parsed)) {
          throw new Error("invalid_documents");
        }
        setDocuments(parsed);
        setDocumentState("ready");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && stepReadEpoch(readScope) === epoch) {
          setDocuments([]);
          setSuggestedEvidence([]);
          setPrefill({});
          setDocumentState("unavailable");
          if (
            error instanceof StepReadError &&
            [401, 403, 404].includes(error.status)
          ) {
            documentReadDenied.current = true;
            setPrefill({});
            if (error.status === 401) {
              authenticationLost.current = true;
              settledRead.current = null;
              setStatus("unavailable");
            }
          }
        }
      });
    return () => controller.abort();
  }, [
    endpoint,
    fileEndpoint,
    reload,
    draftKey,
    readScope,
    application.revision,
    settledRead,
  ]);

  const checkingDocuments = documents.some(
    ({ interpretationStatus }) =>
      interpretationStatus === "pending" ||
      isDocumentVerificationPending(interpretationStatus)
  );
  useEffect(() => {
    if (
      !readScope ||
      (!checkingDocuments && processedUpload.current === uploadRefresh)
    )
      return;
    const controller = new AbortController();
    const active = (epoch: number) =>
      !controller.signal.aborted && stepReadEpoch(readScope) === epoch;
    let reading = false;
    let attempts = 0;
    let detailsNeeded = processedUpload.current !== uploadRefresh;
    let timer: number | undefined;
    async function update(readDocuments: boolean) {
      if (reading || !readScope) return;
      const epoch = stepReadEpoch(readScope);
      reading = true;
      let metadataPending = readDocuments;
      try {
        let next: ProjectDocumentRow[] | undefined;
        if (readDocuments) {
          const parsed = parseProjectDocumentRows(
            await readStepJson(readScope, fileEndpoint),
            "documents"
          );
          if (!active(epoch)) return;
          if (!Array.isArray(parsed)) throw new StepReadError(502);
          next = parsed;
          metadataPending = false;
          const prior = new Map(
            latestDocuments.current.map((row) => [row.versionId, row])
          );
          detailsNeeded ||=
            next.length !== prior.size ||
            next.some((row) => {
              const before = prior.get(row.versionId);
              return (
                row.processing?.runId !== before?.processing?.runId ||
                row.storageStatus !== before?.storageStatus ||
                row.interpretationStatus !== before?.interpretationStatus ||
                row.aiGrantId !== before?.aiGrantId ||
                row.currentVersion !== before?.currentVersion ||
                row.lifecycle !== before?.lifecycle ||
                row.downloadAvailable !== before?.downloadAvailable ||
                row.securityStatus !== before?.securityStatus
              );
            });
          documentReadDenied.current = false;
        }
        if (!detailsNeeded) {
          if (next) setDocumentState("ready");
          return;
        }
        const suggestionRequest = ++suggestionRead.current;
        const result = (await readStepJson(
          readScope,
          `${endpoint}/preparation-details`,
          true
        )) as {
          prefill?: PreparationPrefill;
          suggestedEvidence?: NonNullable<
            Student500PreparationDetails["evidence"]
          >;
        };
        if (
          !active(epoch) ||
          documentReadDenied.current ||
          suggestionRead.current !== suggestionRequest
        )
          return;
        if (next) {
          setDocuments(next);
          setDocumentState("ready");
        }
        setPrefill(result.prefill ?? {});
        setSuggestedEvidence(result.suggestedEvidence ?? []);
        processedUpload.current = uploadRefresh;
        detailsNeeded = false;
      } catch (error) {
        if (active(epoch) && metadataPending) setDocumentState("unavailable");
        if (
          active(epoch) &&
          error instanceof StepReadError &&
          [401, 403, 404].includes(error.status)
        ) {
          documentReadDenied.current = true;
          setDocuments([]);
          setDocumentState("unavailable");
          setSuggestedEvidence([]);
          setPrefill({});
          if (error.status === 401) {
            authenticationLost.current = true;
            setStatus("unavailable");
          }
        }
      } finally {
        reading = false;
      }
    }
    if (detailsNeeded) void update(false);
    if (checkingDocuments) {
      timer = window.setInterval(() => {
        if (++attempts > 19) {
          window.clearInterval(timer);
          return;
        }
        void update(true);
      }, 5000);
    }
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [
    checkingDocuments,
    draftKey,
    endpoint,
    fileEndpoint,
    readScope,
    uploadRefresh,
  ]);

  useEffect(() => {
    if (!draftKey || status === "loading" || status === "unavailable") return;
    if (dirty) {
      workingDrafts.set(draftKey, {
        revision:
          status === "conflict"
            ? (workingDrafts.get(draftKey)?.revision ?? 0)
            : (saved?.revision ?? 0),
        details: draft,
        declaration,
        savedDeclaration,
        applicationRevision,
      });
    } else {
      workingDrafts.delete(draftKey);
    }
  }, [
    draftKey,
    draft,
    dirty,
    saved?.revision,
    status,
    declaration,
    savedDeclaration,
    applicationRevision,
  ]);

  useEffect(() => {
    if (!dirty) return;
    function warnOnLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnOnLeave);
    return () => window.removeEventListener("beforeunload", warnOnLeave);
  }, [dirty]);

  useEffect(() => {
    onUnsavedGsInputs?.(
      step === "student500_gs" && (dirty || status !== "ready")
    );
    return () => onUnsavedGsInputs?.(false);
  }, [dirty, status, step, onUnsavedGsInputs]);

  useEffect(() => {
    onDirty(status === "saving");
    return () => onDirty(false);
  }, [status, onDirty]);

  async function confirmProvisional() {
    if (!readScope || confirmingPrefill) return;
    setConfirmingPrefill(true);
    const epoch = stepReadEpoch(readScope);
    const section = sectionRef.current;
    const selectedStep = section?.dataset.testid;
    try {
      const result = (await readStepJson(
        readScope,
        `${endpoint}/preparation-details`,
        true
      )) as { prefill?: PreparationPrefill };
      if (
        stepReadEpoch(readScope) !== epoch ||
        !section?.isConnected ||
        section.dataset.testid !== selectedStep ||
        documentReadDenied.current
      )
        return;
      const available = result.prefill ?? {};
      setPrefill(available);
      const current = draftRef.current;
      const confirmed = stepFields.flatMap(([key]) => {
        const offered = prefill[key];
        const fresh = available[key];
        return current[key] === undefined &&
          offered?.value &&
          fresh?.value === offered.value &&
          offered.candidates.some(
            ({ status }) => status === "checking" || status === "unavailable"
          )
          ? [[key, offered.value]]
          : [];
      });
      if (confirmed.length)
        editDetails({ ...current, ...Object.fromEntries(confirmed) });
    } catch {
      if (
        section?.isConnected &&
        section.dataset.testid === selectedStep &&
        stepReadEpoch(readScope) === epoch
      )
        setPrefill({});
    } finally {
      setConfirmingPrefill(false);
    }
  }

  async function checkSaved() {
    const checked = await fetch(`${endpoint}/check?step=${step}`, {
      method: "POST",
      cache: "no-store",
    }).catch((error) => {
      window.dispatchEvent(
        new CustomEvent("student500-preparation-checked", { detail: endpoint })
      );
      throw error;
    });
    if (!checked.ok) {
      setCheckError(true);
      window.dispatchEvent(
        new CustomEvent("student500-preparation-checked", { detail: endpoint })
      );
      return null;
    }
    setCheckError(false);
    const { check } = await checked.json();
    refreshCheck((n) => n + 1);
    window.dispatchEvent(
      new CustomEvent("student500-preparation-checked", { detail: endpoint })
    );
    return check as import("@/lib/student-500/optimization-contracts").PreparationCheck;
  }
  async function save() {
    if (!dirty && !Object.keys(adoptPrefill).length && !basicChange) {
      setStatus("saving");
      try {
        if (saveGs && !(await saveGs())) {
          setGsPartialSaved(false);
          setGsSaveError(true);
          return;
        }
        setGsSaveError(false);
        await checkSaved();
      } catch {
        setCheckError(true);
      } finally {
        setStatus("ready");
      }
      return;
    }
    if (basicChange?.conflict) {
      setStatus("conflict");
      return;
    }
    const submittedSequence = checkpoint.editSequence();
    const submittedBasic = basicChange;
    if (readScope) invalidateStepReads(readScope);
    setStatus("saving");
    try {
      const response = await fetch(`${endpoint}/preparation-details`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: saved?.revision ?? 0,
          operationId: crypto.randomUUID(),
          details: draft,
          adoptPrefill,
          ...(submittedBasic
            ? {
                applicationContext: {
                  context: submittedBasic.context,
                  expectedApplicationRevision:
                    submittedBasic.expectedApplicationRevision,
                },
              }
            : {}),
          ...(declarationDirty && declarationKey
            ? {
                evidenceDeclaration: {
                  key: declarationKey,
                  value: declaration,
                  expectedApplicationRevision: applicationRevision,
                },
              }
            : {}),
        }),
      });
      if (!response.ok) {
        setStatus(response.status === 409 ? "conflict" : "error");
        return;
      }
      const result = await response.json();
      // Reject reads that began before or during this successful write.
      if (readScope) {
        invalidateStepReads(readScope);
        const { versions, context, applicationRevision } = result;
        settledRead.current = {
          scope: readScope,
          details: { versions, context, applicationRevision },
        };
      }
      const changedDuringSave = checkpoint.editSequence() !== submittedSequence;
      if (!changedDuringSave) {
        if (draftKey) workingDrafts.delete(draftKey);
        checkpoint.edit(null);
        setDraft(result.versions[0]?.details ?? {});
        if (declarationKey) setDeclaration(result.context[declarationKey]);
      }
      submittedBasic?.saved(submittedBasic.editSequence);
      setVersions(result.versions);
      setUploadedFile(null);
      setPrefill({});
      setApplicationRevision(result.applicationRevision);
      if (declarationKey) setSavedDeclaration(result.context[declarationKey]);
      if (saveGs && !(await saveGs())) {
        setGsPartialSaved(true);
        setGsSaveError(true);
        if (declarationDirty || submittedBasic) onApplicationChanged?.();
        setStatus(changedDuringSave ? "conflict" : "ready");
        return;
      }
      setGsSaveError(false);
      const check = await checkSaved().catch(() => {
        setCheckError(true);
        return null;
      });
      if (declarationDirty || submittedBasic) onApplicationChanged?.();
      setStatus(changedDuringSave ? "conflict" : "ready");
      onSaved?.({
        kind: "student500_application",
        targetId: application.applicationId,
        operation: "details",
        ...(check ? { preparationGaps: check.findings.map((f) => f.id) } : {}),
      });
    } catch {
      setStatus("error");
    }
  }

  async function downloadPackage() {
    setDownloading(true);
    setDownloadError(false);
    try {
      const response = await fetch(`${endpoint}/download-package`, {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("unavailable");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "student-500-preparation-review-required.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  }

  const issueSummary = currentCheck.check?.findings.find(
    (f) => f.step === step && f.classification === "issue"
  );
  const overviewStatus =
    navigationCheck(currentCheck.check)[step]?.status ?? "review";
  const stepStatus = {
    not_started: zh ? "尚未开始" : "Not started",
    in_progress: zh ? "进行中" : "In progress",
    correction: zh ? "需修改" : "Needs correction",
    complete: zh ? "本轮检查完成" : "Current preparation checks completed",
    review: zh ? "待核对" : "Review required",
  }[overviewStatus];

  return (
    <section
      className="space-y-3 rounded-lg border border-slate-200 bg-white p-3"
      data-testid={`student500-step-${step}`}
      ref={sectionRef}
    >
      {gsSaveError && (
        <p role="alert">
          {gsPartialSaved
            ? zh
              ? "部分资料已保存，但 GS 草稿未保存。请检查草稿并重试。"
              : "Some information was saved, but the GS draft was not. Check the draft and retry."
            : zh
              ? "GS 草稿未保存。请检查草稿并重试。"
              : "The GS draft could not be saved. Check the draft and retry."}
        </p>
      )}
      {checkError && (
        <p role="alert">
          {zh
            ? "正式资料已保存，检查暂不可用。"
            : "Saved information is available. The check could not be completed."}
        </p>
      )}
      {!archived &&
        (saveHost ? (
          createPortal(
            <Button
              disabled={
                status === "saving" ||
                gsLoading ||
                basicChange?.conflict ||
                status === "conflict" ||
                checkpoint.status === "conflict" ||
                checkpoint.status === "blocked"
              }
              onClick={save}
              size="sm"
              type="button"
            >
              {status === "saving"
                ? zh
                  ? "保存中…"
                  : "Saving…"
                : zh
                  ? "保存并检查本步骤"
                  : "Save and check this step"}
            </Button>,
            saveHost
          )
        ) : (
          <div>
            <Button
              disabled={
                status === "saving" ||
                gsLoading ||
                basicChange?.conflict ||
                status === "conflict" ||
                checkpoint.status === "conflict" ||
                checkpoint.status === "blocked"
              }
              onClick={save}
              size="sm"
              type="button"
            >
              {status === "saving"
                ? zh
                  ? "保存中…"
                  : "Saving…"
                : zh
                  ? "保存并检查本步骤"
                  : "Save and check this step"}
            </Button>
          </div>
        ))}
      <div>
        <h3 className="font-semibold text-slate-950">
          {student500StepNames[step][language]}
        </h3>
        <p className="text-xs font-medium text-slate-700">{stepStatus}</p>
        {issueSummary && (
          <p className="mt-1 text-sm text-red-900" role="status">
            {preparationFindingText(issueSummary, zh)}
          </p>
        )}
      </div>
      <WorkingDraftStatus draft={checkpoint} zh={zh} />
      <StepCheckResult
        {...currentCheck}
        onSelect={onOpenTask}
        onOpenFiles={onOpenFiles}
        step={step}
        zh={zh}
        mode="requirements"
      />
      <section
        className="rounded-md bg-blue-50 p-3 text-sm leading-relaxed text-blue-950"
        data-testid="student500-visible-requirements"
      >
        <h4 className="font-medium">
          {zh ? "准备信息" : "Preparation details"}
        </h4>
        {step === "student500_study" ? (
          <p className="mt-2">
            {savedDeclaration === "reported_held"
              ? zh
                ? "已申报持有 CoE。请核对所有课程的 CoE、课程代码和日期。"
                : "CoE reported held. Check the CoE, course code and dates for every course."
              : zh
                ? "请填写 CoE 或适用的替代证明并确认目前持有情况。"
                : "Record the CoE or applicable alternative and declare what you currently hold."}
          </p>
        ) : null}
        {step === "student500_english" && english ? (
          <p className="mt-2" data-testid="student500-english-comparison">
            {zh
              ? `按已记录日期，标准雅思参考为 ${assessment.standardIelts.toFixed(1)}；已填 ${english.score}。该考试日期${english.withinTwoYears ? "在" : "不在"}参考递交日期前两年内。请核对实际适用路径。`
              : `Recorded IELTS overall ${english.score} against the ${assessment.standardIelts.toFixed(1)} standard-route reference. The test date is ${english.withinTwoYears ? "within" : "outside"} two years before the planned application date. Check the applicable pathway.`}
          </p>
        ) : null}
        {step === "student500_other" && assessment.coverSpansCourse !== null ? (
          <p className="mt-2">
            {assessment.coverSpansCourse
              ? zh
                ? "已填保险日期涵盖课程日期；还需核对完整停留期和纳入保险的人员。"
                : "Recorded cover spans the course dates. Check the full stay and everyone included."
              : zh
                ? "已填保险日期未涵盖整个课程，请调整日期或记录适用例外。"
                : "Recorded cover does not span the full course. Update the dates or record the applicable exception."}
          </p>
        ) : null}
        {step === "student500_finance" &&
          (comparison ? (
            <p className="mt-2" data-testid="student500-funds-comparison">
              {zh
                ? `按已保存的金额，生活费 ${currency.format(comparison.living)}，合计 ${currency.format(comparison.target)}，资金差额 ${currency.format(comparison.difference)}。`
                : `From saved figures: living costs ${currency.format(comparison.living)}, total ${currency.format(comparison.target)}, funds difference ${currency.format(comparison.difference)}.`}
            </p>
          ) : (
            <p className="mt-2">
              {application.context.dependants === "one_or_more"
                ? zh
                  ? "已记录有随行家属。请分别核对每人的生活、旅费和适用的学龄子女费用。"
                  : "Accompanying family is recorded. Check living costs and travel for each person and applicable school costs."
                : zh
                  ? "目前无法进行参考金额比较。请查看下方检查中列出的具体待办事项。"
                  : "A reference comparison is not yet available. See the specific outstanding items in the check below."}
            </p>
          ))}
        {step === "student500_finance" || review ? (
          <ul
            className="mt-2 list-disc pl-5"
            data-testid="student500-recorded-funding"
          >
            {fundingPreparationLines(assessment, zh)
              .filter(
                (_, index) =>
                  !comparison || step !== "student500_finance" || index !== 1
              )
              .map((line, index) => (
                <li key={`${index}:${line}`}>{line}</li>
              ))}
          </ul>
        ) : null}
        <details className="mt-2">
          <summary className="cursor-pointer">
            {zh ? "查看官方来源" : "View official source"}
          </summary>
          <p className="mt-1">{zh ? source.zh : source.en}</p>
          <a
            className="underline"
            href={source.url}
            rel="noreferrer"
            target="_blank"
          >
            {source.role === "instrument"
              ? zh
                ? "联邦法规登记册"
                : "Federal Register of Legislation"
              : zh
                ? "澳洲内政部官方指引"
                : "Home Affairs guidance"}
          </a>
          <span className="ml-2 text-xs">
            {zh ? "初始资料核对日期" : "Baseline reviewed"}{" "}
            {student500SourceChecked}
          </span>
        </details>
      </section>
      <h4 className="font-semibold text-slate-950">
        {zh ? "申请资料" : "Application information"}
      </h4>
      {contextEditor}
      {step === "student500_english" &&
        (!draft.englishRoute || draft.englishRoute === "unknown") &&
        currentCheck.check?.positiveChecks?.some(
          (p) => p.requirementId === "test" && p.kind === "evidence_provided"
        ) &&
        !archived && (
          <div className="rounded-md bg-blue-50 p-2 text-sm">
            <p>
              {zh
                ? "已识别英语成绩单，请确认是否使用考试成绩。"
                : "Test report identified. Confirm if you will use this result."}
            </p>
            <Button
              size="sm"
              type="button"
              variant="outline"
              onClick={() => editDetails({ ...draft, englishRoute: "test" })}
            >
              {zh ? "选择考试成绩路径" : "Select test-result pathway"}
            </Button>
          </div>
        )}
      {status === "unavailable" ||
      status === "loading" ||
      loadedReadScope !== readScope ? (
        <output className="block text-sm text-slate-700">
          {status === "loading" || loadedReadScope !== readScope
            ? zh
              ? "正在读取…"
              : "Loading saved information…"
            : zh
              ? "申请准备资料暂不可用。"
              : "Saved preparation information is unavailable."}
        </output>
      ) : (
        <>
          {step === "student500_finance" ? (
            <Student500FundingWorkspace
              disabled={archived || status === "saving"}
              draft={draft}
              onChange={editDetails}
              zh={zh}
            />
          ) : null}
          {(
            [
              [
                "student500_education",
                "employmentStatus",
                "Employment history / 工作经历",
                [
                  ["has_work", "Has worked / 有工作经历"],
                  ["no_work", "No employment history / 无工作经历"],
                ],
              ],
              [
                "student500_english",
                "englishRoute",
                "English evidence pathway / 英语证明路径",
                [
                  ["test", "Test / 考试"],
                  [
                    "official_exemption",
                    "Official exemption confirmed by applicant / 已核对正式豁免",
                  ],
                ],
              ],
              [
                "student500_gs",
                "gsOtherStatus",
                "Additional information / 其他信息",
                [
                  ["none", "None / 没有"],
                  ["provided", "I have additional information / 有其他信息"],
                ],
              ],
              [
                "student500_gs",
                "previousStudentVisa",
                "Previously held a Student visa / 曾持学生签证",
                [
                  ["yes", "Yes / 是"],
                  ["no", "No / 否"],
                ],
              ],
            ] as const
          )
            .filter(
              ([target, field]) =>
                target === step ||
                (step === "student500_gs" && field === "employmentStatus")
            )
            .map(([, field, label, options]) => (
              <label className="block" key={field}>
                {zh ? label.split(" / ")[1] : label.split(" / ")[0]}
                <select
                  data-testid={`student500-field-${field}`}
                  disabled={archived}
                  onChange={(e) =>
                    editDetails({
                      ...draft,
                      ...(field !== "englishRoute"
                        ? { gsNotesConfirmed: undefined }
                        : {}),
                      [field]: e.target.value || undefined,
                    })
                  }
                  value={draft[field] ?? ""}
                >
                  <option value="">{zh ? "待确认" : "Unknown"}</option>
                  {options.map(([value, text]) => (
                    <option key={value} value={value}>
                      {zh ? text.split(" / ")[1] : text.split(" / ")[0]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {step === "student500_english" &&
            draft.englishRoute === "official_exemption" && (
              <label>
                {zh ? "豁免证明" : "Exemption evidence"}
                <select
                  disabled={archived}
                  onChange={(e) =>
                    editDetails({
                      ...draft,
                      exemptionVersion: e.target.value || undefined,
                    })
                  }
                  value={draft.exemptionVersion ?? ""}
                >
                  <option value="">
                    {zh
                      ? "选择关联的文件版本"
                      : "Select an exact linked version"}
                  </option>
                  {scopes
                    .filter((e) =>
                      documents.some(
                        (d) =>
                          d.versionId === e.versionId && d.downloadAvailable
                      )
                    )
                    .map((e) => (
                      <option key={e.versionId} value={e.versionId}>
                        {
                          documents.find((d) => d.versionId === e.versionId)
                            ?.displayName
                        }
                      </option>
                    ))}
                </select>
              </label>
            )}
          {step === "student500_gs" && (
            <p className="text-sm">
              {zh
                ? "可用中文或英文填写。请核对已填内容，保存并检查后再生成。"
                : "Use Chinese or English. Review the saved details, then save and check before generating."}
            </p>
          )}
          {stepFields
            .filter(
              ([key]) =>
                key !== "schoolCostsAud" ||
                application.context.dependants === "one_or_more"
            )
            .map(([key, en, chinese, kind]) => {
              const inputProps = {
                id: `${fieldPrefix}-${key}`,
                "data-guidance-control": guidanceFields.get(key),
                "data-testid": `student500-field-${key}`,
                className:
                  "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm",
                disabled: archived || status === "saving",
                onChange: (
                  event: React.ChangeEvent<
                    HTMLInputElement | HTMLTextAreaElement
                  >
                ) =>
                  editDetails({
                    ...draft,
                    ...(fields.student500_gs?.some(([f]) => f === key)
                      ? { gsNotesConfirmed: undefined }
                      : {}),
                    ...(key === "gsFuture" ? { gsFutureUse: undefined } : {}),
                    [key]:
                      key === "fundsCurrency"
                        ? event.target.value.toUpperCase()
                        : event.target.value,
                  }),
                value: draft[key] ?? prefill[key]?.value ?? "",
              };
              return (
                <label
                  className="block space-y-1 text-sm font-medium text-slate-800"
                  htmlFor={inputProps.id}
                  key={key}
                >
                  <span>{zh ? chinese : en}</span>
                  {kind === "long" ? (
                    <textarea {...inputProps} maxLength={2000} rows={3} />
                  ) : (
                    <input
                      {...inputProps}
                      inputMode={kind === "amount" ? "decimal" : undefined}
                      maxLength={key === "fundsCurrency" ? 3 : 240}
                      type={kind === "date" ? "date" : "text"}
                    />
                  )}
                  {prefill[key] && draft[key] === undefined ? (
                    <span
                      className="block text-xs text-slate-600"
                      data-testid={`prefill-${key}`}
                    >
                      {prefill[key].value
                        ? zh
                          ? "建议值，保存前请核对。"
                          : "Suggested value. Review before saving."
                        : zh
                          ? "资料有冲突，请核对并输入正确值。"
                          : "Sources disagree. Review and enter the correct value."}
                      {prefill[key].candidates.map(
                        ({ source, status, value }) => (
                          <span className="block" key={`${source}:${value}`}>
                            {status === "checking"
                              ? zh
                                ? "AI 建议，正在核对原文"
                                : "AI suggestion — checking source"
                              : status === "unavailable"
                                ? zh
                                  ? "AI 建议，原文核对暂不可用"
                                  : "AI suggestion — source check unavailable"
                                : status === "clarification"
                                  ? zh
                                    ? "AI 建议，需要澄清或更正"
                                    : "AI suggestion — needs clarification or correction"
                                  : status === "supported" ||
                                      status === "extracted"
                                    ? zh
                                      ? "有原文支持"
                                      : "Supported by the source"
                                    : zh
                                      ? "客户已核对"
                                      : "Customer reviewed"}{" "}
                            · {source}
                            {prefill[key]?.value ? "" : ` · ${value}`}
                          </span>
                        )
                      )}
                    </span>
                  ) : null}
                </label>
              );
            })}
          {step === "student500_english" && saved?.details.englishScore ? (
            <p className="text-sm text-slate-700">
              {zh ? "已记录成绩" : "Recorded result"}{" "}
              {saved.details.englishTest} · {saved.details.englishScore} ·{" "}
              {saved.details.englishDate ||
                (zh ? "缺考试日期" : "date missing")}
              .{" "}
              {zh
                ? "请核对适用表格和豁免。"
                : "Confirm the applicable score table and any exemption."}
            </p>
          ) : null}
          {step === "student500_finance" ? (
            <div className="space-y-2 text-sm text-slate-700">
              <label className="flex items-start gap-2">
                <input
                  checked={draft.useStandardFundsBasis ?? false}
                  disabled={archived || status === "saving"}
                  onChange={(event) =>
                    editDetails({
                      ...draft,
                      useStandardFundsBasis: event.target.checked,
                    })
                  }
                  type="checkbox"
                />
                {zh
                  ? "使用标准资金路径作比较"
                  : "Use the standard funds basis for this comparison"}
              </label>
              {application.context.dependants === "one_or_more" ? (
                <label className="flex items-start gap-2">
                  <input
                    checked={draft.standardFamilySharesStay ?? false}
                    disabled={archived || status === "saving"}
                    onChange={(event) =>
                      editDetails({
                        ...draft,
                        standardFamilySharesStay: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                  {zh
                    ? "此估算中随行家属与主申请人的停留天数相同"
                    : "For this estimate, accompanying family will stay for the same number of days"}
                </label>
              ) : null}
            </div>
          ) : null}
          {declarationKey && !archived ? (
            <label className="block text-sm font-medium text-slate-700">
              {zh
                ? "材料持有情况（由您申报）"
                : "Evidence held (your declaration)"}
              <select
                aria-label={
                  zh
                    ? "材料持有情况（由您申报）"
                    : "Evidence held (your declaration)"
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                data-testid="student500-evidence-declaration"
                disabled={status === "saving"}
                onChange={(event) =>
                  editDetails(draft, event.target.value as DeclarationValue)
                }
                value={declaration}
              >
                <option value="unknown">
                  {zh ? "尚未申报" : "Not declared"}
                </option>
                <option value="reported_held">
                  {zh ? "我已持有" : "I have this evidence"}
                </option>
                <option value="reported_not_held">
                  {zh ? "我尚未持有" : "I do not yet have this evidence"}
                </option>
              </select>
            </label>
          ) : null}
          {step === "student500_gs" && (
            <label className="block space-y-1 text-sm">
              {zh
                ? "上面的毕业计划具体说明了如何运用所学？"
                : "How does your plan above use this training?"}
              <select
                className="block w-full rounded border p-2"
                data-testid="student500-field-gsFutureUse"
                disabled={
                  archived || status === "saving" || !draft.gsFuture?.trim()
                }
                value={draft.gsFutureUse ?? ""}
                onChange={(e) =>
                  editDetails({
                    ...draft,
                    gsFutureUse: (e.target.value ||
                      undefined) as Student500PreparationDetails["gsFutureUse"],
                    gsNotesConfirmed: undefined,
                  })
                }
              >
                <option value="">
                  {zh
                    ? "还没说明，请先补充毕业计划"
                    : "Not explained yet. Complete your plan first."}
                </option>
                <option value="work">
                  {zh
                    ? "用于就业或职业发展"
                    : "Employment or career development"}
                </option>
                <option value="enterprise">
                  {zh ? "用于创业或经营" : "Starting or running a business"}
                </option>
                <option value="study">
                  {zh ? "用于深造或研究" : "Further study or research"}
                </option>
                <option value="other">
                  {zh
                    ? "计划中已说明其他具体用途"
                    : "Another use explained in my plan"}
                </option>
              </select>
            </label>
          )}
          {step === "student500_gs" && (
            <label className="flex gap-2 text-sm">
              <input
                disabled={archived || status === "saving"}
                data-testid="student500-field-gsNotesConfirmed"
                type="checkbox"
                checked={draft.gsNotesConfirmed === "confirmed"}
                onChange={(e) =>
                  editDetails({
                    ...draft,
                    gsNotesConfirmed: e.target.checked
                      ? "confirmed"
                      : undefined,
                  })
                }
              />
              {zh
                ? "我已核对上述资料，确认每项回答与问题相关，且如实反映我的情况及计划。"
                : "I have checked that each entry answers its question and reflects my circumstances and plans."}
            </label>
          )}
          {category || review || step === "student500_gs" ? (
            <details
              className="border-t border-slate-100 pt-2 text-sm"
              data-testid="student500-document-management"
            >
              <summary className="cursor-pointer font-semibold">
                {zh
                  ? "上传或管理此步骤的材料"
                  : "Upload or manage files for this step"}
              </summary>
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold">
                    {zh ? "相关原始材料" : "Relevant originals"}
                  </h4>
                  {onOpenFiles ? (
                    <Button
                      onClick={onOpenFiles}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {zh ? "项目文件" : "Project files"}
                    </Button>
                  ) : null}
                </div>
                {scopes.length === 0 ? (
                  <p className="text-slate-600">
                    {zh
                      ? "此步骤暂无关联文件。"
                      : "No files linked to this step."}
                  </p>
                ) : null}
                {documentState === "unavailable" ? (
                  <p>
                    {zh
                      ? "文件状态暂不可用。"
                      : "File access is currently unavailable."}
                  </p>
                ) : null}
                {documentState === "loading" && scopes.length ? (
                  <p role="status">
                    {zh ? "正在加载关联文件…" : "Loading linked files…"}
                  </p>
                ) : null}
                {documentState === "ready"
                  ? scopes.map((entry) => {
                      const row = documents.find(
                        (item) =>
                          item.assetId === entry.assetId &&
                          item.versionId === entry.versionId &&
                          item.lifecycle === "active"
                      );
                      const current = Boolean(row?.downloadAvailable);
                      return (
                        <div
                          className="flex flex-wrap items-center gap-2"
                          key={`${entry.category}:${entry.versionId}`}
                        >
                          {current ? (
                            <a
                              className="underline"
                              href={`${fileEndpoint}/${entry.assetId}/download?versionId=${entry.versionId}`}
                            >
                              {row?.displayName ??
                                (zh ? "下载原件" : "Download original")}
                            </a>
                          ) : (
                            <span className="text-amber-900">
                              {zh
                                ? "该文件版本已失效或暂无下载权限"
                                : "Selected version unavailable or no longer downloadable"}
                            </span>
                          )}
                          {current ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                              {zh ? "可下载" : "Ready to download"}
                            </span>
                          ) : null}
                          {!archived && (category || review) ? (
                            <Button
                              onClick={() => {
                                const removed = review
                                  ? selected.filter(
                                      (item) =>
                                        item.versionId === entry.versionId
                                    )
                                  : [entry];
                                editDetails({
                                  ...draft,
                                  evidence: (draft.evidence ?? []).filter(
                                    (item) =>
                                      !removed.some(
                                        (value) =>
                                          item.assetId === value.assetId &&
                                          item.versionId === value.versionId &&
                                          item.category === value.category
                                      )
                                  ),
                                  evidenceExclusions: [
                                    ...(draft.evidenceExclusions ?? []),
                                    ...removed.filter(
                                      (value) =>
                                        !(draft.evidenceExclusions ?? []).some(
                                          (item) =>
                                            item.assetId === value.assetId &&
                                            item.versionId ===
                                              value.versionId &&
                                            item.category === value.category
                                        )
                                    ),
                                  ],
                                });
                              }}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              {zh ? "解除关联" : "Unlink"}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })
                  : null}
                {review && (draft.evidenceExclusions ?? []).length ? (
                  <div className="space-y-1">
                    <p>{zh ? "已排除的材料" : "Excluded originals"}</p>
                    {[
                      ...new Set(
                        (draft.evidenceExclusions ?? []).map(
                          (item) => item.versionId
                        )
                      ),
                    ].map((versionId) => {
                      const row = documents.find(
                        (item) => item.versionId === versionId
                      );
                      if (!row) return null;
                      return (
                        <div
                          className="flex items-center gap-2"
                          key={versionId}
                        >
                          <span>
                            {row.displayName ?? (zh ? "原件" : "Original file")}{" "}
                            · v{row.versionNumber}
                          </span>
                          <Button
                            disabled={archived}
                            onClick={() =>
                              editDetails({
                                ...draft,
                                evidenceExclusions: (
                                  draft.evidenceExclusions ?? []
                                ).filter(
                                  (item) => item.versionId !== versionId
                                ),
                              })
                            }
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            {zh ? "重新纳入" : "Include again"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                {category && !archived && fileUpload ? (
                  <details
                    className="rounded-lg border px-3 py-2"
                    data-testid="student500-step-upload"
                    onToggle={(event) => {
                      if (event.currentTarget.open) {
                        setUploadOpen(true);
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-medium">
                      {zh ? "上传材料到此步骤" : "Upload a file for this step"}
                    </summary>
                    {uploadOpen ? (
                      <ProjectDocumentsPanel
                        copy={fileUpload.copy}
                        enabled
                        local
                        locale={locale}
                        onUploaded={(row) => {
                          setDocuments((current) => [
                            ...current.filter(
                              (item) => item.versionId !== row.versionId
                            ),
                            row,
                          ]);
                          setUploadRefresh(row.versionId);
                          if (!row.downloadAvailable) {
                            setUploadedFile("awaiting");
                          }
                        }}
                        onUploadReceipt={
                          draftKey
                            ? (identity) => retainTaskUpload(draftKey, identity)
                            : undefined
                        }
                        projectId={application.projectId}
                        projectRevision={fileUpload.projectRevision}
                        uploadOnly
                      />
                    ) : null}
                  </details>
                ) : null}
                {uploadedFile ? (
                  <output className="block">
                    {uploadedFile === "linked"
                      ? zh
                        ? "文件已上传。保存信息以保留关联。"
                        : "File uploaded. Save information to keep the link."
                      : zh
                        ? "文件已上传，可在项目文件中查看并在可用后关联。"
                        : "File uploaded. Link it from Project files once available."}
                  </output>
                ) : null}
                {category && !archived ? (
                  <select
                    aria-label={zh ? "关联现有文件" : "Link an existing file"}
                    className="w-full rounded-md border p-1.5"
                    onChange={(event) => {
                      const file = documents.find(
                        (item) => item.versionId === event.target.value
                      );
                      if (file) {
                        linkFile(file);
                      }
                    }}
                    value=""
                  >
                    <option value="">
                      {zh
                        ? "关联已通过安全检查的文件"
                        : "Link a safety-checked file"}
                    </option>
                    {documents
                      .filter(
                        (row) =>
                          row.downloadAvailable &&
                          !scopes.some(
                            (entry) => entry.versionId === row.versionId
                          )
                      )
                      .map((row) => (
                        <option key={row.versionId} value={row.versionId}>
                          {row.displayName ?? (zh ? "原件" : "Original file")} ·
                          v{row.versionNumber}
                        </option>
                      ))}
                  </select>
                ) : null}
              </div>
            </details>
          ) : null}
          {stepFields.some(
            ([key]) =>
              draft[key] === undefined &&
              prefill[key]?.value &&
              prefill[key]?.candidates.some(({ status: candidateStatus }) =>
                ["checking", "unavailable", "clarification"].includes(
                  candidateStatus
                )
              )
          ) && !archived ? (
            <Button
              disabled={confirmingPrefill}
              onClick={confirmProvisional}
              size="sm"
              type="button"
              variant="outline"
            >
              {zh
                ? "确认此步骤显示的 AI 建议"
                : "Confirm the AI suggestions shown in this step"}
            </Button>
          ) : null}
          {archived ? (
            saved ? (
              <p className="text-xs text-slate-600">
                {zh ? "已保存版本" : "Saved version"} {saved.revision}
              </p>
            ) : null
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={status === "saving"}
                onClick={() => {
                  if (draftKey) workingDrafts.delete(draftKey);
                  checkpoint.edit(null);
                  setDraft(saved?.details ?? {});
                  setDeclaration(savedDeclaration);
                  if (status === "conflict") {
                    setStatus("loading");
                    setReload((value) => value + 1);
                  } else {
                    setStatus("ready");
                  }
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {status === "conflict"
                  ? zh
                    ? "放弃修改并重新载入"
                    : "Discard edits and reload"
                  : zh
                    ? "取消修改"
                    : "Discard edits"}
              </Button>
            </div>
          )}
          {status === "conflict" || status === "error" ? (
            <p className="text-sm text-amber-900" role="alert">
              {status === "conflict"
                ? zh
                  ? "资料已在其他窗口更新。"
                  : "Saved information changed in another window."
                : zh
                  ? "保存失败。请检查日期、金额、币种和字段长度。"
                  : "Save failed. Check dates, amounts, currency code and field lengths."}
            </p>
          ) : null}
          {step === "student500_finance" &&
          versions.some((version) => version.details.financeExplanation) ? (
            <details className="text-sm">
              <summary>
                {zh ? "资金解释历史版本" : "Financial explanation history"}
              </summary>
              {versions
                .filter((version) => version.details.financeExplanation)
                .map((version) => (
                  <div className="border-t py-2" key={version.revision}>
                    <b>v{version.revision}</b>
                    <p className="whitespace-pre-wrap">
                      {version.details.financeExplanation}
                    </p>
                  </div>
                ))}
            </details>
          ) : null}
          {review ? (
            <div
              className="space-y-2 text-sm"
              data-testid="student500-review-items"
            >
              <h4 className="font-semibold">
                {zh ? "缺失或待核对" : "Missing information and review"}
              </h4>
              <ul className="list-disc pl-5">
                {recordedTestAndCoverLines(assessment, zh).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {preparationSourceNotes(
                  application.screening.humanReviewReasons,
                  zh
                ).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {assessment.declarations.map(
                  ({ title, state, step: target }) => (
                    <li key={target}>
                      <button
                        className="text-left text-blue-800 underline"
                        onClick={() => onOpenTask?.(target)}
                        type="button"
                      >
                        {title[language]} ·{" "}
                        {state === "reported_held"
                          ? zh
                            ? "已申报持有"
                            : "Reported held"
                          : state === "reported_not_held"
                            ? zh
                              ? "已申报未持有，补充材料"
                              : "Not held; prepare evidence"
                            : zh
                              ? "请确认目前持有情况"
                              : "Confirm current evidence"}
                      </button>
                    </li>
                  )
                )}
                <li>
                  {zh
                    ? "核对所有拟提交材料及草稿版本，并根据实际情况决定是否寻求专业复核。"
                    : "Check the intended evidence and current drafts, and consider professional review for unresolved circumstances."}
                </li>
              </ul>
              {step === "student500_package" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    data-testid="student500-download-package"
                    disabled={dirty || downloading}
                    onClick={downloadPackage}
                    size="sm"
                    type="button"
                  >
                    {downloading
                      ? zh
                        ? "正在下载…"
                        : "Downloading…"
                      : zh
                        ? "下载待复核资料包"
                        : "Download preparation ZIP"}
                  </Button>
                  <a
                    className="underline"
                    href={immiAccountLoginUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {zh ? "打开官方 ImmiAccount" : "Open official ImmiAccount"}
                  </a>
                  {downloadError ? (
                    <p role="alert">
                      {zh
                        ? "下载失败，请刷新后重试。"
                        : "The package could not be downloaded. Refresh and try again."}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      <StepCheckResult
        {...currentCheck}
        onSelect={onOpenTask}
        step={step}
        zh={zh}
        mode="summary"
      />
    </section>
  );
}
