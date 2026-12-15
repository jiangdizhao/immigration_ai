"use client";
import { useUploadSession, uploadChoiceScope } from "./project-upload-session";

import { FileLock2, FileText, FileUp } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  MATTER_DOCUMENT_FORMATS,
  MAX_JSON_DOCUMENT_BYTES,
  MAX_MATTER_DOCUMENT_BYTES,
  MAX_TEXT_DOCUMENT_BYTES,
} from "@/lib/matter-documents/formats";
import {
  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
  PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
  PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION,
} from "@/lib/project-documents/types";
import {
  type ProjectDocumentRow as DocumentRow,
  formatProjectDocumentSize,
  isDocumentVerificationPending,
  parseProjectDocumentExtraction,
  parseProjectDocumentRows,
  projectDocumentAddedLabel,
  projectDocumentTypeLabel,
} from "@/lib/workspace/project-documents-view";
import type { ProjectFactsView } from "@/lib/workspace/project-facts-view";
import {
  documentFactsDestination,
  type GuidanceDestination,
  type MaterialProgress,
} from "@/lib/workspace/project-guidance";
import { ProjectDocumentContent } from "./project-document-content";
import { ProjectDocumentInterpretation } from "./project-document-interpretation";

type ProjectDocumentPanelCopy = {
  title: string;
  unavailable: string;
  ownOnly: string;
  scannerGate: string;
  loading: string;
  empty: string;
  loadFailed: string;
  upload: string;
  importing: string;
  sourceChatId: string;
  sourceDocumentId: string;
  consent: string;
  import: string;
  download: string;
  withdraw: string;
  pendingScan: string;
  stored: string;
  clean: string;
  rejected: string;
  failed: string;
  uploading: string;
  storagePending: string;
  storageStored: string;
  cleanupPending: string;
  securityPending: string;
  securityFailed: string;
};

type ExtractionReceipt = NonNullable<
  ReturnType<typeof parseProjectDocumentExtraction>
>;
type ProcessingError = { versionId: string; action: "scan" | "extract" };

const extractionLabels = {
  not_started: ["Extraction not started", "尚未提取"],
  in_progress: ["Extracting information…", "正在提取信息…"],
  complete: ["Extraction complete", "提取完成"],
  partial: ["Partial extraction", "部分内容已提取"],
  unsupported: [
    "This format does not support text extraction",
    "此文件格式不支持文字提取",
  ],
  failed: ["Extraction failed", "提取失败"],
} as const;

const interpretationLabels = {
  not_started: ["Interpretation awaits processing", "等待解读"],
  not_authorized: [
    "AI interpretation has not been authorized",
    "尚未授权 AI 解读",
  ],
  unavailable: [
    "AI interpretation is unavailable. Extracted text can still be reviewed.",
    "AI 解读暂不可用，仍可查看提取的文字。",
  ],
  pending: ["Interpretation in progress", "正在解读"],
  ready: ["AI interpretation ready for review", "AI 解读结果可核对"],
  failed: [
    "AI interpretation failed. Open the review panel to retry.",
    "AI 解读失败。可打开核对面板重试。",
  ],
  verification_required: [
    "Source check required for automatic suggestions",
    "自动建议需要先核对原文",
  ],
  verification_queued: ["Source check queued", "原文核对已排队"],
  verification_pending: [
    "Checking suggested information against the source…",
    "正在对照原文核对建议…",
  ],
  verified: ["Source check completed", "原文核对已完成"],
  verification_incomplete: [
    "Source check incomplete. Unchecked fields need review.",
    "原文核对不完整，待核对字段需要人工检查。",
  ],
  verification_interrupted: [
    "Source check interrupted. You can restart it in the review panel.",
    "原文核对已中断，可在核对面板重新开始。",
  ],
  verification_unavailable: [
    "Source check unavailable. You can still review the document.",
    "暂无法核对原文，您仍可查看文件。",
  ],
} as const;

const LOCAL_UPLOAD_FORMATS = MATTER_DOCUMENT_FORMATS.filter(({ id }) =>
  ["pdf", "docx", "jpeg", "png"].includes(id)
);

function uploadFileIssue(
  file: File,
  extensions: readonly string[],
  zh: boolean
) {
  if (file.size === 0) {
    return zh
      ? "文件为空，请选择其他文件。"
      : "The file is empty. Select another file.";
  }
  const name = file.name.trim().toLowerCase();
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  if (!extensions.includes(extension)) {
    return zh
      ? "不支持此格式，请选择所列格式的文件。"
      : "Select a file in one of the supported formats.";
  }
  let maxBytes = MAX_MATTER_DOCUMENT_BYTES;
  if (extension === ".json") {
    maxBytes = MAX_JSON_DOCUMENT_BYTES;
  } else if ([".txt", ".md", ".csv"].includes(extension)) {
    maxBytes = MAX_TEXT_DOCUMENT_BYTES;
  }
  if (file.size > maxBytes) {
    const limit = formatProjectDocumentSize(maxBytes, zh ? "zh-CN" : "en");
    return zh
      ? `文件过大，请选择不超过 ${limit} 的文件。`
      : `Select a file no larger than ${limit}.`;
  }
  return null;
}

function filePreparationPhase(
  row: DocumentRow,
  status: NonNullable<DocumentRow["processing"]>["status"] | undefined,
  hasReview: boolean
): MaterialProgress["phase"] {
  if (
    row.lifecycle !== "active" ||
    row.storageStatus !== "stored" ||
    (row.processingAvailable === false &&
      (row.securityStatus === "clean" || row.securityStatus === "pending"))
  ) {
    return "permission";
  }
  if (row.securityStatus !== "clean") {
    return row.securityStatus;
  }
  if (status === "complete" || status === "partial") {
    return hasReview ? "review" : status;
  }
  switch (status) {
    case "in_progress":
      return "extracting";
    case "unsupported":
      return status;
    case "failed":
      return "extraction_failed";
    default:
      return "clean";
  }
}

export function createProjectDocumentRequestGeneration() {
  let generation = 0;
  return {
    begin() {
      generation += 1;
      return generation;
    },
    isCurrent(candidate: number) {
      return generation === candidate;
    },
    invalidate() {
      generation += 1;
    },
  };
}

type DocumentsPanelProps = {
  copy: ProjectDocumentPanelCopy;
  projectId: string;
  projectRevision: number;
  enabled?: boolean;
  local?: boolean;
  locale?: string;
  factsAvailable?: boolean;
  documentFacts?: ProjectFactsView | null;
  factLabels?: Readonly<Record<string, string>>;
  onFactsRefresh?: () => void;
  onNavigate?: (destination: GuidanceDestination) => void;
  returnToOrigin?: GuidanceDestination;
  onMaterialProgress?: (progress: MaterialProgress | null) => void;
  onChanged?: () => void;
  uploadOnly?: boolean;
  onUploaded?: (row: DocumentRow) => void;
  onUploadReceipt?: (
    identity: Pick<DocumentRow, "assetId" | "versionId">
  ) => void;
  library?: {
    detailTarget: HTMLElement | null;
    detailVersionId: string | null;
    render: (data: {
      rows: DocumentRow[];
      loading: boolean;
      failed: boolean;
      upload: ReactNode;
      refresh: () => void;
      loadMore: (() => void) | null;
    }) => ReactNode;
  };
};

export function ProjectDocumentsPanel(props: DocumentsPanelProps) {
  const enabled = props.enabled ?? false;
  const key = JSON.stringify([props.projectId, enabled, props.local]);
  return <ActorDocumentsPanel key={key} {...props} enabled={enabled} />;
}

function ActorDocumentsPanel(props: DocumentsPanelProps) {
  const { actor } = useUploadSession(props.projectId);
  return <ProjectDocumentsPanelInstance key={actor} {...props} />;
}

function ProjectDocumentsPanelInstance({
  copy,
  projectId,
  projectRevision,
  enabled = false,
  local = false,
  locale = "en",
  factsAvailable = false,
  documentFacts = null,
  factLabels = {},
  onFactsRefresh,
  onNavigate,
  returnToOrigin,
  onMaterialProgress,
  onChanged,
  uploadOnly = false,
  onUploaded,
  onUploadReceipt,
  library,
}: DocumentsPanelProps) {
  const zh = locale.startsWith("zh");
  const [progress, setProgress] = useState<MaterialProgress | null>(null);
  const [noticeLoaded, setNoticeLoaded] = useState(false);

  const [notice, setNotice] = useState<{
    version: string;
    en: string;
    zh: string;
  }>();
  const { actor, store, choice } = useUploadSession(projectId);
  const scope = uploadChoiceScope(
    actor,
    projectId,
    notice?.version ?? "local-synthetic-files-v1"
  );
  const remembered = scope && choice?.notice === scope ? choice : null;
  const [accepted, setAccepted] = useState(false);
  const [ai, setAi] = useState(false);
  const [override, setOverride] = useState<boolean | null>(null);
  const localConsent = !!remembered || accepted;
  const projectAiConsent = remembered ? (override ?? remembered.ai) : ai;
  const clearBatch = useCallback(() => {
    store.update(null);
    setAccepted(false);
    setAi(false);
    setOverride(null);
  }, [store]);
  const loadedNotice = useRef<string | undefined>(undefined);
  const uploadOperation = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [viewedRunIds, setViewedRunIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  const recordViewedContent = useCallback((runId: string) => {
    setViewedRunIds((current) =>
      current.has(runId) ? current : new Set([...current, runId])
    );
  }, []);
  const [receipts, setReceipts] = useState<Record<string, ExtractionReceipt>>(
    {}
  );
  const [processingError, setProcessingError] =
    useState<ProcessingError | null>(null);
  const [revision, setRevision] = useState(projectRevision);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingGrant, setPendingGrant] = useState<{
    document: DocumentRow;
    purpose: "ai_context" | "download";
  } | null>(null);
  const [error, setError] = useState(false);
  const [recoveryVersion, setRecoveryVersion] = useState<string | null>(null);
  const [managedVersion, setManagedVersion] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploadRejected, setUploadRejected] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectButton = useRef<HTMLButtonElement>(null);
  const fileHelpId = useId();
  const uploadStatusId = useId();
  const [sourceChatId, setSourceChatId] = useState("");
  const [sourceDocumentId, setSourceDocumentId] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const requestGeneration = useRef(createProjectDocumentRequestGeneration());

  const selected = progress?.versionId
    ? documents.find(
        (row) =>
          row.assetId === progress.assetId &&
          row.versionId === progress.versionId
      )
    : documents.length === 1
      ? documents[0]
      : undefined;
  const selectionReceipt =
    selected?.processingAvailable === true
      ? receipts[selected.versionId]
      : undefined;
  const selectedResult = selectionReceipt?.evidence ?? selected?.processing;
  const selectedStatus = selectedResult?.status;
  const selectedHasReview =
    factsAvailable &&
    !!selected &&
    !!documentFacts?.actionableCandidates.some(
      (row) => row.sourceDocumentVersionId === selected.versionId
    );
  const phase =
    progress?.phase === "uploading" ||
    (busy &&
      (progress?.phase === "scanning" || progress?.phase === "extracting"))
      ? progress.phase
      : selected
        ? filePreparationPhase(selected, selectedStatus, selectedHasReview)
        : progress?.versionId && !loading
          ? "permission"
          : documents.length > 1
            ? "choose"
            : null;
  const selectedAsset = selected?.assetId ?? progress?.assetId;
  const selectedVersion = selected?.versionId ?? progress?.versionId;
  const inspectContent =
    selected?.processingAvailable === true &&
    !busy &&
    !!selectedResult?.runId &&
    (selectedStatus === "complete" || selectedStatus === "partial") &&
    selectedResult.candidateCount > 0 &&
    !viewedRunIds.has(selectedResult.runId);
  useEffect(() => {
    onMaterialProgress?.(
      phase
        ? {
            phase,
            assetId: selectedAsset,
            versionId: selectedVersion,
            inspectContent,
          }
        : null
    );
  }, [
    inspectContent,
    onMaterialProgress,
    phase,
    selectedAsset,
    selectedVersion,
  ]);

  const extensions = (
    local ? LOCAL_UPLOAD_FORMATS : MATTER_DOCUMENT_FORMATS
  ).flatMap(({ extensions: supported }) => supported);
  const formatList = extensions
    .map((extension) => extension.slice(1).toUpperCase())
    .join(", ");
  const maxUploadSize = formatProjectDocumentSize(
    MAX_MATTER_DOCUMENT_BYTES,
    locale
  );
  const validationIssue = file && uploadFileIssue(file, extensions, zh);
  const chooseFile = zh ? "选择文件" : "Select file";
  let uploadStatus = validationIssue ?? "";
  if (busy) {
    uploadStatus = zh
      ? "正在处理，请稍候。"
      : "An operation is in progress. Please wait.";
  } else if (!file) {
    uploadStatus = zh ? "请先选择文件。" : "Select a file to continue.";
  } else if (uploadRejected) {
    uploadStatus = zh
      ? "文件未通过上传检查，请重新选择。"
      : "The file did not pass upload validation. Select a file again.";
  } else if (!validationIssue && local && !noticeLoaded) {
    uploadStatus = zh ? "正在等待上传须知。" : "Waiting for the upload notice.";
  } else if (!validationIssue && local && !localConsent) {
    uploadStatus = zh
      ? "请先勾选同意选项。"
      : "Confirm your consent to enable upload.";
  }

  function selectFile(nextFile: File | null) {
    uploadOperation.current = null;
    setFile(nextFile);
    setUploadRejected(false);
    if (local) {
      setProgress(null);
    }
  }

  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/documents`;
  const paginated = Boolean(library);
  const refresh = useCallback(
    async (quiet = false, offset = 0) => {
      if (!enabled) {
        return;
      }
      const requestId = requestGeneration.current.begin();
      if (!quiet) {
        setLoading(true);
        setError(false);
      }
      let permissionLost = false;
      try {
        const search = new URLSearchParams();
        if (paginated) search.set("offset", String(offset));
        if (local && offset === 0) search.set("uploadRevision", "1");
        const response = await fetch(
          search.size ? `${endpoint}?${search}` : endpoint,
          { cache: "no-store" }
        );
        permissionLost = [401, 403, 404].includes(response.status);
        if (!response.ok) {
          throw new Error("request_failed");
        }
        const body = await response.json();
        const rows = parseProjectDocumentRows(body, "documents");
        if (!Array.isArray(rows)) {
          throw new Error("invalid_documents");
        }
        if (requestGeneration.current.isCurrent(requestId)) {
          if (Number.isSafeInteger(body.uploadProjectRevision)) {
            setRevision((current) =>
              Math.max(current, body.uploadProjectRevision)
            );
          }
          const nextNotice = body.uploadNotice;
          if (
            nextNotice &&
            typeof nextNotice.version === "string" &&
            typeof nextNotice.en === "string" &&
            typeof nextNotice.zh === "string"
          ) {
            setNotice(nextNotice);
          } else {
            setNotice(undefined);
          }
          const version = nextNotice?.version ?? "local-synthetic-files-v1";
          if (loadedNotice.current && loadedNotice.current !== version)
            clearBatch();
          loadedNotice.current = version;
          setNoticeLoaded(true);
          setNextOffset(
            Number.isSafeInteger(body.nextOffset) && body.nextOffset > offset
              ? body.nextOffset
              : null
          );
          setDocuments((current) =>
            offset === 0
              ? rows
              : [
                  ...new Map(
                    [...current, ...rows].map((row) => [row.versionId, row])
                  ).values(),
                ]
          );
          setReceipts((current) =>
            Object.fromEntries(
              rows.flatMap((row) => {
                const receipt = current[row.versionId];
                return receipt &&
                  row.processing?.runId === receipt.evidence.runId
                  ? [[row.versionId, receipt] as const]
                  : [];
              })
            )
          );
          return rows;
        }
      } catch {
        if (
          (!quiet || permissionLost) &&
          requestGeneration.current.isCurrent(requestId)
        ) {
          if (permissionLost) clearBatch();
          if (permissionLost || offset === 0) {
            setNoticeLoaded(false);
            setNextOffset(null);
            setDocuments([]);
            setReceipts({});
          }
          setError(true);
        }
      } finally {
        if (requestGeneration.current.isCurrent(requestId)) {
          setLoading(false);
        }
      }
    },
    [enabled, endpoint, local, paginated, clearBatch]
  );

  useEffect(() => {
    setRevision((current) => Math.max(current, projectRevision));
    refresh().catch(() => setError(true));
    return () => requestGeneration.current.invalidate();
  }, [projectRevision, refresh, clearBatch]);

  async function uploadDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !file ||
      !enabled ||
      uploadStatus ||
      (remembered && store.read() !== remembered)
    ) {
      return;
    }
    setBusy(true);
    setError(false);
    const operationId = uploadOperation.current ?? crypto.randomUUID();
    uploadOperation.current = operationId;
    if (local) {
      setProgress({ phase: "uploading" });
    }
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          "x-operation-id": operationId,
          ...(local
            ? {
                "x-project-document-download-consent":
                  PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
              }
            : {}),
          ...(local && projectAiConsent
            ? {
                "x-project-document-ai-consent":
                  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
              }
            : {}),
          ...(notice
            ? { "x-project-document-consent": notice.version }
            : local
              ? {
                  "x-project-document-local-consent":
                    "local-synthetic-files-v1",
                }
              : {}),
          "x-expected-project-revision": String(revision),
          "x-original-filename": encodeURIComponent(file.name),
        },
        body: file,
      });
      if (!response.ok) {
        if ([401, 403, 404, 409].includes(response.status)) {
          clearBatch();
          await refresh();
        }
        if ([400, 413, 415].includes(response.status)) {
          if (mounted.current) {
            setUploadRejected(true);
            if (local) {
              setProgress(null);
              onChanged?.();
            }
          }
          return;
        }
        throw new Error("upload_failed");
      }
      const body = (await response.json()) as {
        automaticProcessing?: { recoveryRequired: boolean };
        document?: {
          projectRevision?: number;
          assetId?: string;
          versionId?: string;
          securityStatus?: DocumentRow["securityStatus"];
          storageStatus?: DocumentRow["storageStatus"];
        };
      };
      const receipt = body.document;
      if (
        receipt?.assetId &&
        receipt.versionId &&
        receipt.storageStatus === "stored"
      ) {
        onUploadReceipt?.({
          assetId: receipt.assetId,
          versionId: receipt.versionId,
        });
      }
      if (!mounted.current) {
        return;
      }
      if (local) {
        if (
          typeof receipt?.assetId !== "string" ||
          typeof receipt.versionId !== "string" ||
          receipt.storageStatus !== "stored" ||
          !receipt.securityStatus
        ) {
          throw new Error("upload_unverified");
        }
        if (body.automaticProcessing?.recoveryRequired) {
          setRecoveryVersion(receipt.versionId);
        }
        setProgress({
          phase: receipt.securityStatus,
          assetId: receipt.assetId,
          versionId: receipt.versionId,
        });
      }
      if (typeof receipt?.projectRevision === "number") {
        setRevision(receipt.projectRevision);
      }
      uploadOperation.current = null;
      setFile(null);
      setOverride(null);
      setAccepted(false);
      setAi(false);
      const rows = await refresh();
      if (mounted.current) {
        const uploaded = rows?.find(
          (row) =>
            row.assetId === receipt?.assetId &&
            row.versionId === receipt?.versionId
        );
        if (uploaded) {
          onUploaded?.(uploaded);
        }
        onChanged?.();
      }
    } catch {
      setError(true);
      if (local) {
        setProgress(null);
        onChanged?.();
      }
    } finally {
      setBusy(false);
    }
  }

  const processDocument = useCallback(
    async (document: DocumentRow, action: "scan" | "extract") => {
      if (!local || busy || document.processingAvailable !== true) {
        return;
      }
      const identity = {
        assetId: document.assetId,
        versionId: document.versionId,
      };
      setBusy(true);
      setError(false);
      setProcessingError(null);
      setProgress({
        ...identity,
        phase: action === "scan" ? "scanning" : "extracting",
      });
      try {
        const response = await fetch(
          `${endpoint}/${encodeURIComponent(document.assetId)}/evidence`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              versionId: document.versionId,
              action: "process",
              expectedProjectRevision: revision,
              operationId: crypto.randomUUID(),
            }),
          }
        );
        if (!response.ok) {
          throw new Error("processing_unavailable");
        }
        const body = await response.json();
        if (!mounted.current) {
          return;
        }
        {
          const scan = body.scan;
          if (
            !scan ||
            !["pending", "clean", "rejected", "failed"].includes(
              scan.securityStatus
            ) ||
            typeof scan.projectRevision !== "number"
          ) {
            throw new Error("scan_unverified");
          }
          setRevision(scan.projectRevision);
          setDocuments((rows) =>
            rows.map((row) =>
              row.versionId === document.versionId &&
              row.assetId === document.assetId
                ? { ...row, securityStatus: scan.securityStatus }
                : row
            )
          );
          setProgress({ ...identity, phase: scan.securityStatus });
        }
        const receipt = parseProjectDocumentExtraction(body);
        if (receipt) {
          setReceipts((current) => ({
            ...current,
            [document.versionId]: receipt,
          }));
        }
        setRecoveryVersion((current) =>
          current === document.versionId ? null : current
        );
        onFactsRefresh?.();
        await refresh();
      } catch {
        if (mounted.current) {
          setProcessingError({ versionId: document.versionId, action });
          setProgress({ ...identity, phase: document.securityStatus });
          await refresh();
        }
      } finally {
        if (mounted.current) {
          setBusy(false);
          onChanged?.();
        }
      }
    },
    [busy, endpoint, local, onChanged, onFactsRefresh, refresh, revision]
  );

  const waitingForVerification = documents.some(({ interpretationStatus }) =>
    isDocumentVerificationPending(interpretationStatus)
  );
  useEffect(() => {
    if (!enabled || !waitingForVerification) {
      return;
    }
    let checks = 0;
    const timer = window.setInterval(() => {
      refresh(true).catch(() => undefined);
      if (++checks >= 20) {
        window.clearInterval(timer);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [enabled, refresh, waitingForVerification]);

  const automaticRecoveries = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || !local || loading || busy) {
      return;
    }
    const incomplete = documents.find(
      (document) =>
        document.lifecycle === "active" &&
        document.storageStatus === "stored" &&
        document.processingAvailable &&
        !automaticRecoveries.current.has(document.versionId) &&
        (document.securityStatus === "pending" ||
          (document.securityStatus === "clean" &&
            (document.processing?.status === "not_started" ||
              document.interpretationStatus === "not_started")))
    );
    if (!incomplete) {
      return;
    }
    const attemptKey = `project-document-recovery:${projectId}:${incomplete.versionId}`;
    automaticRecoveries.current.add(incomplete.versionId);
    try {
      if (window.sessionStorage.getItem(attemptKey)) {
        return;
      }
      window.sessionStorage.setItem(attemptKey, "attempted");
    } catch {
      // The mounted attempt set still bounds recovery if storage is blocked.
    }
    processDocument(
      incomplete,
      incomplete.securityStatus === "pending" ? "scan" : "extract"
    ).catch(() => undefined);
  }, [enabled, local, loading, busy, documents, processDocument, projectId]);

  const grantAttempts = useRef(new Map<string, string>());

  async function authorizeDocument(
    document: DocumentRow,
    purpose: "ai_context" | "download"
  ) {
    const ai = purpose === "ai_context";
    const attemptKey = `${document.versionId}:${purpose}`;
    const operationId =
      grantAttempts.current.get(attemptKey) ?? crypto.randomUUID();
    grantAttempts.current.set(attemptKey, operationId);
    setBusy(true);
    setError(false);
    try {
      const current = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}`
      );
      if (!current.ok) {
        throw new Error("project_unavailable");
      }
      const { project } = await current.json();
      const response = await fetch(
        `${endpoint}/${encodeURIComponent(document.assetId)}/authorize`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            versionId: document.versionId,
            operationId,
            purpose,
            acceptedNotice: ai
              ? PROJECT_DOCUMENT_AI_NOTICE_VERSION
              : PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
            expectedProjectRevision: project.revision,
          }),
        }
      );
      if (response.status < 500) {
        grantAttempts.current.delete(attemptKey);
      }
      if (!response.ok) {
        throw new Error("grant_failed");
      }
      await refresh();
      onChanged?.();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function revokeAiUse(grantId: string) {
    clearBatch();
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/document-grants/${encodeURIComponent(grantId)}/revoke`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operationId: crypto.randomUUID(),
            expectedProjectRevision: revision,
          }),
        }
      );
      if (!response.ok) {
        throw new Error("revoke_failed");
      }
      await refresh();
      onChanged?.();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function importDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || !consentAccepted || busy) {
      return;
    }
    setBusy(true);
    setError(false);
    try {
      const consentResponse = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/document-imports/consent`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            sourceChatId,
            sourceDocumentId,
            accepted: true,
            noticeVersion: PROJECT_DOCUMENT_IMPORT_NOTICE_VERSION,
          }),
        }
      );
      if (!consentResponse.ok) {
        throw new Error("consent_failed");
      }
      const consent = (await consentResponse.json()) as {
        acknowledgement?: string;
      };
      if (!consent.acknowledgement) {
        throw new Error("consent_failed");
      }
      const importResponse = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/document-imports`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operationId: crypto.randomUUID(),
            expectedProjectRevision: revision,
            sourceChatId,
            sourceDocumentId,
            consentAcknowledgement: consent.acknowledgement,
          }),
        }
      );
      if (!importResponse.ok) {
        throw new Error("import_failed");
      }
      const body = (await importResponse.json()) as {
        document?: { projectRevision?: number };
      };
      if (typeof body.document?.projectRevision === "number") {
        setRevision(body.document.projectRevision);
      }
      setConsentAccepted(false);
      await refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function withdrawDocument(assetId: string) {
    if (!enabled || busy) {
      return;
    }
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `${endpoint}/${encodeURIComponent(assetId)}/withdraw`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operationId: crypto.randomUUID(),
            expectedProjectRevision: revision,
          }),
        }
      );
      if (!response.ok) {
        throw new Error("withdraw_failed");
      }
      const body = (await response.json()) as {
        document?: {
          assetId?: string;
          lifecycle?: string;
          projectRevision?: number;
        };
      };
      if (
        body.document?.assetId !== assetId ||
        body.document.lifecycle !== "withdrawn" ||
        typeof body.document.projectRevision !== "number"
      ) {
        throw new Error("withdraw_unverified");
      }
      setRevision(body.document.projectRevision);
      onChanged?.();
      onFactsRefresh?.();
      await refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  function storageLabel(document: DocumentRow) {
    switch (document.storageStatus) {
      case "pending":
        return copy.storagePending;
      case "stored":
        return zh ? "已私密保存" : "Stored privately";
      case "cleanup_pending":
        return copy.cleanupPending;
      case "failed":
        return copy.failed;
      default:
        return copy.failed;
    }
  }

  function securityLabel(document: DocumentRow) {
    switch (document.securityStatus) {
      case "pending":
        return zh ? "等待安全检查" : "Waiting for safety check";
      case "clean":
        return zh ? "已通过安全检查" : "Passed safety check";
      case "rejected":
        return copy.rejected;
      case "failed":
        return copy.securityFailed;
      default:
        return copy.securityFailed;
    }
  }

  const uploadForm = (
    <form
      className="space-y-3 border-t border-slate-100 pt-3"
      onSubmit={(event) => {
        uploadDocument(event);
      }}
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            aria-describedby={fileHelpId}
            className="border-blue-600 bg-blue-50 font-semibold text-blue-900 hover:bg-blue-100 hover:text-blue-950"
            data-testid="project-document-upload"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            ref={selectButton}
            type="button"
            variant="outline"
          >
            <FileUp aria-hidden="true" />
            {file ? (zh ? "更换文件" : "Replace file") : chooseFile}
          </Button>
          {file ? (
            <Button
              disabled={busy}
              onClick={() => {
                selectFile(null);
                selectButton.current?.focus();
              }}
              type="button"
              variant="ghost"
            >
              {zh ? "移除文件" : "Remove file"}
            </Button>
          ) : null}
          <input
            accept={extensions.join(",")}
            disabled={busy}
            hidden
            onChange={(event) => {
              const input = event.currentTarget;
              const nextFile = input.files?.[0];
              if (nextFile) {
                selectFile(nextFile);
              }
              input.value = "";
            }}
            ref={fileInput}
            type="file"
          />
        </div>
        <p className="text-sm text-slate-600" id={fileHelpId}>
          {zh
            ? `支持 ${formatList}。每个文件最大 ${maxUploadSize}。`
            : `Supported formats: ${formatList}. Up to ${maxUploadSize} per file.`}
          {local
            ? null
            : zh
              ? ` TXT、MD、CSV 最大 ${formatProjectDocumentSize(MAX_TEXT_DOCUMENT_BYTES, locale)}，JSON 最大 ${formatProjectDocumentSize(MAX_JSON_DOCUMENT_BYTES, locale)}。`
              : ` TXT, MD and CSV are limited to ${formatProjectDocumentSize(MAX_TEXT_DOCUMENT_BYTES, locale)}. JSON is limited to ${formatProjectDocumentSize(MAX_JSON_DOCUMENT_BYTES, locale)}.`}
        </p>
        <div aria-live="polite">
          {file ? (
            <p className="flex flex-wrap gap-x-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-800">
              <span className="break-all font-medium">{file.name}</span>
              <span className="shrink-0 text-slate-600">
                {formatProjectDocumentSize(file.size, locale)}
              </span>
            </p>
          ) : null}
        </div>
      </div>
      {local &&
        noticeLoaded &&
        (remembered ? (
          <div className="space-y-1 text-sm">
            <label className="flex gap-2">
              <input
                type="checkbox"
                disabled={busy}
                checked={projectAiConsent}
                onChange={(e) => setOverride(e.target.checked)}
              />
              {zh ? "此文件允许 AI 使用" : "Allow AI for this file"}
            </label>
            <button
              type="button"
              disabled={busy}
              className="text-xs underline"
              onClick={clearBatch}
            >
              {zh ? "更改本项目上传授权" : "Change Project upload permissions"}
            </button>
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={accepted}
                disabled={busy}
                onChange={(e) => {
                  setAccepted(e.target.checked);
                  if (!e.target.checked) setAi(false);
                }}
              />
              {notice
                ? zh
                  ? notice.zh
                  : notice.en
                : zh
                  ? "我同意本项目私密保存及处理模拟测试文件。"
                  : "I agree to private storage and processing of synthetic test files in this Project."}
            </label>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={ai}
                disabled={busy}
                onChange={(e) => setAi(e.target.checked)}
              />
              {zh
                ? "可选：允许 AI 解读、核对文件并在本项目对话中使用相关内容。可随时撤销。"
                : "Optional. Allow AI to interpret, check and use relevant content in this Project’s chats. You can revoke access."}
            </label>
            {scope && (
              <button
                type="button"
                disabled={!accepted || busy}
                className="text-xs underline"
                onClick={() => {
                  store.update({ notice: scope, ai });
                  setAccepted(false);
                  setAi(false);
                  setOverride(null);
                }}
              >
                {zh
                  ? "本次打开项目期间沿用这些选项"
                  : "Use these choices while this Project stays open"}
              </button>
            )}
          </div>
        ))}
      <button
        aria-describedby={uploadStatus ? uploadStatusId : undefined}
        className="rounded-lg bg-[#001736] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
        disabled={Boolean(uploadStatus)}
        type="submit"
      >
        {copy.upload}
      </button>
      <p
        aria-live="polite"
        className={
          validationIssue || uploadRejected
            ? "text-sm text-red-700"
            : "text-sm text-slate-600"
        }
        id={uploadStatusId}
      >
        {uploadStatus}
      </p>
    </form>
  );
  const documentCards = uploadOnly ? null : (
    <ul className="space-y-3" data-testid="project-document-card-list">
      {(library
        ? documents.filter(
            (entry) => entry.versionId === library.detailVersionId
          )
        : documents
      ).map((document) => {
        const eligible =
          document.lifecycle === "active" &&
          document.processingAvailable === true;
        const safe = eligible && document.securityStatus === "clean";
        const isCurrent = selectedVersion === document.versionId;
        const receipt = safe ? receipts[document.versionId] : undefined;
        const result = safe
          ? (receipt?.evidence ?? document.processing)
          : undefined;
        const extracting =
          isCurrent && busy && progress?.phase === "extracting";
        const scanning = isCurrent && busy && progress?.phase === "scanning";
        const status = extracting ? "in_progress" : result?.status;
        const finished = status === "complete" || status === "partial";
        const readableRun =
          finished && result && result.candidateCount > 0 ? result.runId : null;
        const contentOpen = !!readableRun && openRunId === readableRun;
        const candidates =
          safe && finished
            ? documentFacts?.actionableCandidates.filter(
                (row) => row.sourceDocumentVersionId === document.versionId
              )
            : undefined;
        const recognized =
          documentFacts &&
          [...documentFacts.candidates, ...documentFacts.authorizedForAI].some(
            (row) => row.sourceDocumentVersionId === document.versionId
          );
        const proposal = finished ? receipt?.proposedFacts : undefined;
        const reviewCount = candidates?.length ?? 0;
        const review = factsAvailable && reviewCount > 0;
        const mayContinue = safe && status !== "in_progress";
        const errorForFile =
          processingError?.versionId === document.versionId
            ? processingError.action
            : null;
        const identity = {
          assetId: document.assetId,
          versionId: document.versionId,
        };
        return (
          <li
            className="space-y-3 rounded-lg border border-slate-200 p-3"
            data-testid={`project-document-card-${document.versionId}`}
            key={document.versionId}
          >
            <p className="text-sm font-semibold">
              {document.displayName ??
                projectDocumentTypeLabel(document.canonicalMime, locale)}
            </p>
            <p className="text-xs text-slate-700">
              {formatProjectDocumentSize(document.byteSize, locale)} ·{" "}
              {zh
                ? `版本 ${document.versionNumber}`
                : `Version ${document.versionNumber}`}
              {document.createdAt
                ? ` · ${projectDocumentAddedLabel(document.createdAt, locale)}`
                : null}
            </p>
            <dl className="grid gap-2 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="font-semibold">{zh ? "文件保存" : "Storage"}</dt>
                <dd>
                  {document.lifecycle !== "active"
                    ? zh
                      ? "已撤回或不可用"
                      : "Withdrawn or unavailable"
                    : storageLabel(document)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  {zh ? "安全检查" : "Safety check"}
                </dt>
                <dd>
                  {scanning
                    ? zh
                      ? "正在检查…"
                      : "Checking…"
                    : local && document.securityStatus === "clean" && !safe
                      ? zh
                        ? "当前结果不可用"
                        : "Current result unavailable"
                      : securityLabel(document)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  {zh ? "信息提取" : "Extraction"}
                </dt>
                <dd>
                  {status
                    ? extractionLabels[status][zh ? 1 : 0]
                    : safe
                      ? extractionLabels.not_started[zh ? 1 : 0]
                      : zh
                        ? "暂不可提取"
                        : "Not available yet"}
                </dd>
              </div>
            </dl>
            <div
              aria-live="polite"
              className="space-y-2 text-sm text-slate-700"
            >
              {errorForFile && eligible ? (
                <p className="text-red-700">
                  {errorForFile === "extract"
                    ? zh
                      ? "未能确认本次提取结果。请查看当前状态，必要时重试。"
                      : "The extraction result could not be confirmed. Check the current status before trying again."
                    : zh
                      ? "未能确认本次安全检查结果。"
                      : "The safety-check result could not be confirmed."}
                </p>
              ) : null}
              {finished && result ? (
                <p>
                  {result.candidateCount === 0
                    ? zh
                      ? "未找到可读取的文字。"
                      : "No readable text was found."
                    : zh
                      ? `从原文件提取了 ${result.candidateCount} 段可供核对的内容。`
                      : `${result.candidateCount} text ${result.candidateCount === 1 ? "section was" : "sections were"} extracted from the original file.`}
                  {status === "partial"
                    ? zh
                      ? " 请核对原文件以检查缺失内容。"
                      : " Check the original for missing information."
                    : null}
                </p>
              ) : null}
              {proposal && !proposal.skipped ? (
                <p>
                  {proposal.recognition === "no_supported_fields"
                    ? zh
                      ? "未识别出支持的结构化字段。您仍可查看提取的原文。"
                      : "No supported structured fields were recognized. You can still read the extracted text."
                    : proposal.recognition === "already_recorded"
                      ? zh
                        ? "识别出的信息已记录在项目中。"
                        : "The recognized information is already recorded in the Project."
                      : zh
                        ? `本次保存了 ${proposal.proposedCount} 条待确认信息。`
                        : `This extraction saved ${proposal.proposedCount} ${proposal.proposedCount === 1 ? "item" : "items"} for review.`}
                  {proposal.failedCount > 0
                    ? zh
                      ? ` 有 ${proposal.failedCount} 条信息未能保存。`
                      : ` ${proposal.failedCount} ${proposal.failedCount === 1 ? "item could" : "items could"} not be saved.`
                    : null}
                </p>
              ) : finished && receipt ? (
                <p>
                  {proposal?.skipped
                    ? zh
                      ? "本次未生成待确认信息。"
                      : "The step that prepares information for review was skipped."
                    : zh
                      ? "本次未能确认结构化信息是否保存。"
                      : "Saving structured information could not be confirmed for this extraction."}
                </p>
              ) : null}
              {review ? (
                <div className="rounded-md border border-blue-200 bg-blue-50 p-3">
                  <p className="font-semibold text-blue-950">
                    {zh
                      ? `${reviewCount} 条信息待确认`
                      : `${reviewCount} ${reviewCount === 1 ? "item awaits" : "items await"} your review`}
                  </p>
                  {candidates?.length ? (
                    <dl className="mt-2 space-y-1">
                      {candidates.slice(0, 3).map((row) => (
                        <div
                          className="flex flex-wrap gap-x-2"
                          key={row.assertionId}
                        >
                          <dt className="font-medium">
                            {factLabels[row.key] ??
                              (zh ? "提取的信息" : "Extracted detail")}
                          </dt>
                          <dd className="min-w-0 break-words">{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {onNavigate ? (
                    <Button
                      className="mt-3 bg-blue-900 text-white hover:bg-blue-800"
                      disabled={busy || loading}
                      onClick={() => {
                        setProgress({ ...identity, phase: "review" });
                        onNavigate(
                          documentFactsDestination(document.versionId)
                        );
                      }}
                      type="button"
                    >
                      <FileText aria-hidden="true" />
                      {zh
                        ? "查看并确认提取的信息"
                        : "Review extracted information"}
                    </Button>
                  ) : null}
                </div>
              ) : finished &&
                (documentFacts || result?.candidateCount === 0) ? (
                <p>
                  {recognized
                    ? zh
                      ? "此文件目前没有待确认的信息。"
                      : "This file has no information awaiting review."
                    : zh
                      ? "此文件暂无可供确认的结构化信息。"
                      : "No structured information is available to review for this file."}
                </p>
              ) : null}
              {mayContinue &&
              (finished || status === "unsupported" || status === "failed") ? (
                <p>
                  {zh
                    ? "如果申请支持，您仍可添加原文件作为支持材料。"
                    : "You can still attach the original file where your application supports it."}
                </p>
              ) : null}
            </div>
            {local &&
            document.processingAvailable === false &&
            (document.securityStatus === "pending" ||
              document.securityStatus === "clean") ? (
              <p className="text-sm text-amber-900">
                {zh
                  ? "此版本暂无处理权限或可用的安全检查结果。"
                  : "Processing permission or a current safety result is unavailable for this version."}
              </p>
            ) : null}
            {document.interpretationStatus && readableRun ? (
              <p
                className="mt-2 text-xs text-slate-700"
                data-testid="project-document-interpretation-status"
              >
                {
                  interpretationLabels[document.interpretationStatus][
                    zh ? 1 : 0
                  ]
                }
              </p>
            ) : null}
            {recoveryVersion === document.versionId && !readableRun ? (
              <p className="mt-2 text-xs text-amber-800">
                {zh
                  ? "原件已保存。文件处理尚未完成。"
                  : "Original stored. File processing still needs to finish."}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              {readableRun ? (
                <Button
                  aria-expanded={contentOpen}
                  className="border-blue-700 text-blue-900"
                  data-testid={`project-document-view-content-${document.versionId}`}
                  disabled={loading || busy}
                  onClick={() => {
                    setProgress({ ...identity, phase: "complete" });
                    setOpenRunId(contentOpen ? null : readableRun);
                  }}
                  type="button"
                  variant="outline"
                >
                  <FileText aria-hidden="true" />
                  {contentOpen
                    ? zh
                      ? "收起提取内容"
                      : "Hide extracted content"
                    : zh
                      ? "查看提取内容"
                      : "View extracted content"}
                </Button>
              ) : null}
              {(!local || document.downloadAvailable) &&
              document.lifecycle === "active" &&
              document.storageStatus === "stored" &&
              document.securityStatus === "clean" ? (
                <a
                  className="text-xs font-semibold text-blue-800 underline"
                  href={`${endpoint}/${encodeURIComponent(document.assetId)}/download?versionId=${encodeURIComponent(document.versionId)}`}
                >
                  {copy.download}
                </a>
              ) : null}
              {document.grantControlsAvailable && !document.aiGrantId ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    setPendingGrant({ document, purpose: "ai_context" })
                  }
                  type="button"
                  variant="outline"
                >
                  {zh ? "允许 AI 使用此文件" : "Allow AI use of this file"}
                </Button>
              ) : null}
              {document.grantControlsAvailable &&
              !document.downloadAvailable ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    setPendingGrant({ document, purpose: "download" })
                  }
                  type="button"
                  variant="outline"
                >
                  {zh ? "允许下载此文件" : "Allow download of this file"}
                </Button>
              ) : null}
              {document.aiGrantId ? (
                <Button
                  disabled={busy}
                  onClick={() => {
                    if (document.aiGrantId) {
                      revokeAiUse(document.aiGrantId);
                    }
                  }}
                  type="button"
                  variant="outline"
                >
                  {zh ? "停止对此文件使用 AI" : "Stop AI use of this file"}
                </Button>
              ) : null}
              {local &&
              document.lifecycle === "active" &&
              document.processingAvailable === true ? (
                <>
                  {document.securityStatus === "pending" ? (
                    <button
                      className="rounded-md bg-blue-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      data-testid={`project-document-scan-${document.versionId}`}
                      disabled={busy}
                      onClick={() =>
                        processDocument(document, "scan").catch(() => undefined)
                      }
                      type="button"
                    >
                      {zh ? "继续处理文件" : "Resume file processing"}
                    </button>
                  ) : null}
                  {document.securityStatus === "clean" &&
                  (!status || status === "not_started") ? (
                    <button
                      className="rounded-md bg-blue-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      data-testid={`project-document-extract-${document.versionId}`}
                      disabled={busy}
                      onClick={() =>
                        processDocument(document, "extract").catch(
                          () => undefined
                        )
                      }
                      type="button"
                    >
                      {zh ? "继续提取资料" : "Resume extraction"}
                    </button>
                  ) : null}
                  {document.securityStatus === "clean" ||
                  document.securityStatus === "pending" ? (
                    <button
                      aria-pressed={isCurrent}
                      className="rounded-md border px-3 py-2 text-sm"
                      disabled={busy}
                      onClick={() =>
                        setProgress({
                          ...identity,
                          phase: document.securityStatus,
                        })
                      }
                      type="button"
                    >
                      {zh ? "选择此文件" : "Select this file"}
                    </button>
                  ) : null}
                </>
              ) : null}
              {returnToOrigin && onNavigate && mayContinue ? (
                <Button
                  disabled={busy || loading}
                  onClick={() =>
                    onNavigate({
                      ...returnToOrigin,
                      materialReturn: true,
                      materialDocument: identity,
                    })
                  }
                  type="button"
                  variant="outline"
                >
                  {zh ? "返回申请材料" : "Return to application materials"}
                </Button>
              ) : null}
              {document.lifecycle === "active" ? (
                <button
                  className="text-xs font-semibold text-red-700 underline disabled:opacity-50"
                  disabled={busy}
                  onClick={() => {
                    withdrawDocument(document.assetId);
                  }}
                  type="button"
                >
                  {copy.withdraw}
                </button>
              ) : null}
            </div>
            {contentOpen && readableRun ? (
              <ProjectDocumentContent
                endpoint={`${endpoint}/${encodeURIComponent(document.assetId)}/evidence`}
                key={`${document.versionId}:${readableRun}:${projectRevision}`}
                locale={locale}
                onViewed={recordViewedContent}
                runId={readableRun}
                versionId={document.versionId}
              />
            ) : null}
            {readableRun ? (
              <ProjectDocumentInterpretation
                endpoint={`${endpoint}/${encodeURIComponent(document.assetId)}/interpretation`}
                key={`${document.versionId}:${readableRun}:${notice?.version ?? "local"}`}
                locale={locale}
                noticeVersion={notice?.version}
                onOpenText={() => setOpenRunId(readableRun)}
                onUpdated={() => {
                  refresh().catch(() => undefined);
                }}
                runId={readableRun}
                stage={document.interpretationStatus}
                versionId={document.versionId}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      aria-label={copy.title}
      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
      data-testid="project-documents-panel"
    >
      {library || uploadOnly ? null : (
        <>
          <h4 className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <FileLock2
              aria-hidden="true"
              className="size-4 shrink-0 text-slate-500"
            />
            {copy.title}
          </h4>
          <p className="text-[11px] leading-4 text-slate-600">{copy.ownOnly}</p>
        </>
      )}
      {enabled ? (
        <div className="space-y-3">
          <p className="text-[11px] leading-4 text-amber-800">
            {local
              ? zh
                ? "仅限测试，请勿上传真实个人资料。"
                : "Use synthetic test files only."
              : library || uploadOnly
                ? null
                : copy.scannerGate}
          </p>
          {loading ? (
            <p className="text-xs text-slate-500">{copy.loading}</p>
          ) : null}
          {error ? (
            <p className="text-xs text-red-700" role="alert">
              {copy.loadFailed}
            </p>
          ) : null}
          {!library &&
          !uploadOnly &&
          !loading &&
          !error &&
          documents.length === 0 ? (
            <p className="text-xs text-slate-500">{copy.empty}</p>
          ) : null}
          {library ? (
            library.render({
              rows: documents,
              loading,
              failed: error,
              upload: uploadForm,
              loadMore:
                nextOffset !== null
                  ? () => {
                      refresh(false, nextOffset).catch(() => undefined);
                    }
                  : null,
              refresh: () => {
                refresh().catch(() => undefined);
              },
            })
          ) : uploadOnly ? (
            uploadForm
          ) : (
            <>
              {documentCards}
              {uploadForm}
            </>
          )}
          {library?.detailTarget && library.detailVersionId
            ? createPortal(
                <details
                  className="mt-4 rounded-lg border border-slate-200 p-3"
                  key={library.detailVersionId}
                  onToggle={(event) =>
                    setManagedVersion(
                      event.currentTarget.open ? library.detailVersionId : null
                    )
                  }
                >
                  <summary className="cursor-pointer font-medium">
                    {zh ? "管理此文件" : "Manage this file"}
                  </summary>
                  {managedVersion === library.detailVersionId
                    ? documentCards
                    : null}
                </details>,
                library.detailTarget
              )
            : null}
          {local || uploadOnly ? null : (
            <form
              className="space-y-2 border-t border-slate-100 pt-3"
              onSubmit={(event) => {
                importDocument(event);
              }}
            >
              <p className="text-xs font-medium text-slate-700">
                {copy.importing}
              </p>
              <input
                aria-label={copy.sourceChatId}
                className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                disabled={busy}
                onChange={(event) => setSourceChatId(event.target.value)}
                placeholder={copy.sourceChatId}
                value={sourceChatId}
              />
              <input
                aria-label={copy.sourceDocumentId}
                className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                disabled={busy}
                onChange={(event) => setSourceDocumentId(event.target.value)}
                placeholder={copy.sourceDocumentId}
                value={sourceDocumentId}
              />
              <label className="flex items-start gap-2 text-[11px] leading-4 text-slate-600">
                <input
                  checked={consentAccepted}
                  disabled={busy}
                  onChange={(event) => setConsentAccepted(event.target.checked)}
                  type="checkbox"
                />
                <span>{copy.consent}</span>
              </label>
              <button
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
                disabled={
                  busy || !consentAccepted || !sourceChatId || !sourceDocumentId
                }
                type="submit"
              >
                {busy ? copy.uploading : copy.import}
              </button>
            </form>
          )}
        </div>
      ) : (
        <>
          <p className="text-[11px] leading-4 text-slate-600">
            {copy.unavailable}
          </p>
          <p className="text-[11px] leading-4 text-amber-800">
            {copy.scannerGate}
          </p>
        </>
      )}
      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setPendingGrant(null);
          }
        }}
        open={pendingGrant !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingGrant?.document.displayName ??
                (zh ? "项目文件" : "Project file")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingGrant?.purpose === "ai_context"
                ? zh
                  ? "允许 AI 解读此文件版本、对照原文核对提取结果，并在此项目的对话中使用相关内容？您可以撤销授权。"
                  : "Allow AI to interpret this file version, check extracted suggestions against the source, and use relevant excerpts in this Project’s conversations? You can revoke this permission."
                : zh
                  ? "允许下载此文件版本并将其加入申请资料包？"
                  : "Allow this file version to be downloaded and included in your application package?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{zh ? "取消" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingGrant) {
                  authorizeDocument(
                    pendingGrant.document,
                    pendingGrant.purpose
                  );
                }
              }}
            >
              {zh ? "授权" : "Allow"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
