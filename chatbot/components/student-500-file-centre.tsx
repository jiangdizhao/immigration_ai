"use client";

import { FileText, FolderOpen, RefreshCw } from "lucide-react";
import { useSession } from "next-auth/react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  STUDENT_500_WORKSPACE_STEPS,
  type Student500WorkspaceStep,
} from "@/lib/projects/stage-keys";
import { combineEvidence } from "@/lib/student-500/automatic-evidence";
import { officialGsResponseText } from "@/lib/student-500/preparation/gs-questions";
import type { Student500PreparationDetailsVersion } from "@/lib/student-500/preparation-details";
import { student500StepNames } from "@/lib/student-500/workspace-requirements";
import type { ProjectArtifactsSummary } from "@/lib/workspace/project-artifacts";
import {
  formatProjectDocumentSize,
  isDocumentVerificationPending,
  type ProjectDocumentRow,
  projectDocumentDownloadUrl,
  projectDocumentTypeLabel,
} from "@/lib/workspace/project-documents-view";
import { readStudent500DraftVersion } from "@/lib/workspace/student-500-preparation";
import type { WorkspaceCopy } from "@/lib/workspace-copy";
import { ProjectDocumentsPanel } from "./project-documents-panel";
import { ProjectOriginalPreview } from "./project-original-preview";

const categorySteps = {
  background: "student500_education",
  identity: "student500_identity",
  study: "student500_study",
  english: "student500_english",
  finance: "student500_finance",
  other: "student500_other",
} as const;

type ApplicationFiles = {
  applicationId: string;
  versions: Student500PreparationDetailsVersion[];
  suggestedEvidence?: Student500PreparationDetailsVersion["details"]["evidence"];
};

type FileArtifact = {
  kind: "gs" | "finance";
  id: string;
  applicationId: string;
  version: number | null;
  stale?: boolean;
  text?: string;
};

type FileSelection =
  | { kind: "original"; assetId: string; versionId: string }
  | { kind: "artifact"; id: string };

type Association = { applicationId: string; step: Student500WorkspaceStep };

function fileStatus(row: ProjectDocumentRow, zh: boolean) {
  if (row.lifecycle !== "active") {
    return zh ? "已撤回" : "Withdrawn";
  }
  if (row.currentVersion === false) {
    return zh ? "历史版本" : "Historical version";
  }
  if (
    row.securityStatus === "pending" ||
    row.processing?.status === "in_progress"
  ) {
    return zh ? "处理中" : "Processing";
  }
  if (row.securityStatus !== "clean" || row.storageStatus !== "stored") {
    return zh ? "无法使用" : "Unavailable";
  }
  if (isDocumentVerificationPending(row.interpretationStatus)) {
    return zh ? "正在核对提取信息" : "Checking extracted information";
  }
  return zh ? "已通过安全检查" : "Safety check passed";
}

function artifactLabel(artifact: FileArtifact, zh: boolean) {
  return artifact.kind === "gs"
    ? zh
      ? "GS 回答草稿"
      : "Genuine Student draft"
    : zh
      ? "资金说明草稿"
      : "Financial explanation draft";
}

function SavedText({
  artifact,
  projectId,
  zh,
}: {
  artifact: FileArtifact;
  projectId: string;
  zh: boolean;
}) {
  const [text, setText] = useState<string | null>(artifact.text ?? null);
  const [loading, setLoading] = useState(artifact.kind === "gs");
  useEffect(() => {
    if (artifact.kind !== "gs") {
      return;
    }
    const controller = new AbortController();
    readStudent500DraftVersion({
      projectId,
      applicationId: artifact.applicationId,
      draftId: artifact.id,
      signal: controller.signal,
    })
      .then((sections) => {
        if (!controller.signal.aborted) {
          setText(
            sections ? officialGsResponseText(sections, undefined, zh) : null
          );
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [artifact.kind, artifact.id, artifact.applicationId, projectId, zh]);
  return (
    <div
      className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-6"
      data-testid="project-file-saved-text"
    >
      {text ||
        (loading
          ? zh
            ? "正在读取草稿…"
            : "Loading draft…"
          : zh
            ? "此版本暂不可查看。"
            : "This version is unavailable.")}
    </div>
  );
}

export function Student500FileCentre(props: {
  projectId: string;
  projectRevision: number;
  applications: readonly string[];
  artifacts: ProjectArtifactsSummary | null;
  enabled: boolean;
  locale: string;
  copy: WorkspaceCopy["projectEntry"]["documents"];
  onChanged: () => void;
  onReturn: () => void;
  onOpenTask: (step: Student500WorkspaceStep, applicationId: string) => void;
}) {
  const { data: session, status } = useSession();
  if (status !== "authenticated" || !session?.user?.id) {
    return null;
  }
  return (
    <Student500FileCentreInstance
      key={`${session.user.id}:${props.projectId}`}
      {...props}
    />
  );
}

function Student500FileCentreInstance({
  projectId,
  projectRevision,
  applications,
  artifacts,
  enabled,
  locale,
  copy,
  onChanged,
  onReturn,
  onOpenTask,
}: Parameters<typeof Student500FileCentre>[0]) {
  const zh = locale.startsWith("zh");
  const language = zh ? 1 : 0;
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [step, setStep] = useState("");
  const [selection, setSelection] = useState<FileSelection | null>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [managementTarget, setManagementTarget] =
    useState<HTMLDivElement | null>(null);
  const [files, setFiles] = useState<ApplicationFiles[]>([]);
  const [fileInfoFailed, setFileInfoFailed] = useState(false);
  const [denied, setDenied] = useState<string | null>(null);
  const [selectionAttempt, setSelectionAttempt] = useState(0);
  const [withdrawnRows, setWithdrawnRows] = useState(false);
  const applicationKey = applications.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: a Project revision invalidates associations and saved details.
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const ids = applicationKey ? applicationKey.split(",") : [];
      const results = await Promise.allSettled(
        ids.map(async (applicationId): Promise<ApplicationFiles> => {
          const result = await fetch(
            `/api/projects/${encodeURIComponent(projectId)}/student-500-applications/${encodeURIComponent(applicationId)}/preparation-details`,
            { cache: "no-store", signal: controller.signal }
          );
          if (!result.ok) {
            throw new Error("saved_information_unavailable");
          }
          const { versions, suggestedEvidence } = await result.json();
          return { applicationId, versions, suggestedEvidence };
        })
      );
      if (!controller.signal.aborted) {
        setFiles(
          results.flatMap((result) =>
            result.status === "fulfilled" ? [result.value] : []
          )
        );
        setFileInfoFailed(
          results.some((result) => result.status === "rejected")
        );
      }
    }
    load().catch(() => undefined);
    return () => controller.abort();
  }, [applicationKey, projectId, projectRevision]);

  const links = new Map<string, Association[]>();
  const artifactsById = new Map<string, FileArtifact>();
  for (const reference of artifacts?.references ?? []) {
    if (
      reference.kind === "student500_gs_draft" &&
      reference.targetId &&
      applications.includes(reference.targetId)
    ) {
      artifactsById.set(reference.referenceId, {
        kind: "gs",
        id: reference.referenceId,
        applicationId: reference.targetId,
        version: reference.version,
        stale: reference.stale,
      });
    }
  }
  for (const { applicationId, versions, suggestedEvidence } of files) {
    for (const item of combineEvidence(
      versions[0]?.details ?? {},
      suggestedEvidence ?? []
    )) {
      const identity = `${item.assetId}:${item.versionId}`;
      const list = links.get(identity) ?? [];
      list.push({ applicationId, step: categorySteps[item.category] });
      links.set(identity, list);
    }
    for (const version of versions) {
      if (version.details.financeExplanation) {
        const id = `finance:${applicationId}:${version.revision}`;
        artifactsById.set(id, {
          kind: "finance",
          id,
          applicationId,
          version: version.revision,
          text: version.details.financeExplanation,
        });
      }
    }
  }
  const savedArtifacts = [...artifactsById.values()];
  const currentArtifacts = savedArtifacts.filter((item) => {
    if (item.kind === "finance") {
      return (
        files.find(({ applicationId }) => applicationId === item.applicationId)
          ?.versions[0]?.revision === item.version
      );
    }
    return !savedArtifacts.some(
      (other) =>
        other.kind === item.kind &&
        other.applicationId === item.applicationId &&
        (other.version ?? 0) > (item.version ?? 0)
    );
  });
  const selectedArtifact =
    selection?.kind === "artifact"
      ? artifactsById.get(selection.id)
      : undefined;
  const selectedDocument =
    selection?.kind === "original" ? selection : undefined;
  const markDenied = useCallback(() => {
    if (selectedDocument) {
      setDenied(`${selectedDocument.assetId}:${selectedDocument.versionId}`);
    }
  }, [selectedDocument]);

  const search = (label: string) =>
    label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  function openOriginal(row: ProjectDocumentRow) {
    setSelection({
      kind: "original",
      assetId: row.assetId,
      versionId: row.versionId,
    });
    setSelectionAttempt((value) => value + 1);
    setDenied(null);
  }

  function taskLinks(associations: Association[]) {
    return (
      <div className="flex flex-wrap gap-2">
        {associations.map(({ applicationId, step }) => (
          <button
            className="rounded-md border border-blue-200 px-2 py-1 text-sm text-blue-900 hover:bg-blue-50"
            key={`${applicationId}:${step}`}
            onClick={() => onOpenTask(step, applicationId)}
            type="button"
          >
            {student500StepNames[step][language]} →
          </button>
        ))}
      </div>
    );
  }

  function renderLibrary({
    rows,
    loading,
    failed,
    upload,
    refresh,
    loadMore,
  }: {
    rows: ProjectDocumentRow[];
    loading: boolean;
    failed: boolean;
    upload: ReactNode;
    refresh: () => void;
    loadMore: (() => void) | null;
  }) {
    const byAsset = new Map<string, ProjectDocumentRow>();
    for (const row of rows) {
      const previous = byAsset.get(row.assetId);
      if (!previous || row.versionNumber > previous.versionNumber) {
        byAsset.set(row.assetId, row);
      }
    }
    const originals = [...byAsset.values()].filter(
      (row) => row.lifecycle === "active" && row.currentVersion === true
    );
    const originalRows = withdrawnRows ? [...byAsset.values()] : originals;
    const name = (row: ProjectDocumentRow) =>
      row.displayName ?? projectDocumentTypeLabel(row.canonicalMime, locale);
    const filtered = originalRows.filter(
      (row) =>
        kind !== "artifacts" &&
        search(name(row)) &&
        (!step ||
          links
            .get(`${row.assetId}:${row.versionId}`)
            ?.some((link) => link.step === step))
    );
    const shownArtifacts = currentArtifacts.filter(
      (artifact) =>
        kind !== "originals" &&
        search(artifactLabel(artifact, zh)) &&
        (!step ||
          step ===
            (artifact.kind === "gs" ? "student500_gs" : "student500_finance"))
    );
    const row = rows.find(
      (item) =>
        item.assetId === selectedDocument?.assetId &&
        item.versionId === selectedDocument.versionId
    );
    const rowKey = row ? `${row.assetId}:${row.versionId}` : null;
    const versions =
      row &&
      rows
        .filter((item) => item.assetId === row.assetId)
        .sort((a, b) => b.versionNumber - a.versionNumber);

    return (
      <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">
              {zh ? "项目文件" : "Project files"}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {zh
                ? `${originals.length} 份原件 · ${currentArtifacts.length} 份准备材料`
                : `${originals.length} originals · ${currentArtifacts.length} saved artifacts`}
            </p>
          </div>
          <div className="flex gap-2">
            {enabled ? (
              <button
                aria-label={zh ? "刷新文件" : "Refresh files"}
                className="rounded-lg border p-2"
                onClick={refresh}
                type="button"
              >
                <RefreshCw aria-hidden="true" className="size-4" />
              </button>
            ) : null}
            <button
              className="rounded-lg border px-3 py-2 text-sm"
              onClick={onReturn}
              type="button"
            >
              {zh ? "返回申请" : "Return to application"}
            </button>
          </div>
        </div>
        {enabled ? (
          <details className="rounded-lg border border-blue-200 bg-blue-50/40 px-3 py-2">
            <summary className="cursor-pointer font-medium text-blue-950">
              {zh ? "上传文件" : "Upload a file"}
            </summary>
            {upload}
          </details>
        ) : (
          <p className="text-sm text-slate-600">
            {zh ? "上传暂不可用。" : "Uploads are unavailable."}
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <input
            aria-label={zh ? "搜索文件名" : "Search file names"}
            className="min-w-0 rounded-lg border px-3 py-2 text-sm"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={zh ? "搜索文件名" : "Search file names"}
            value={query}
          />
          <select
            aria-label={zh ? "文件类型" : "File type"}
            className="rounded-lg border px-2 py-2 text-sm"
            onChange={(event) => setKind(event.target.value)}
            value={kind}
          >
            <option value="all">{zh ? "全部文件" : "All files"}</option>
            <option value="originals">
              {zh ? "原始材料" : "Original materials"}
            </option>
            <option value="artifacts">
              {zh ? "准备材料" : "Preparation artifacts"}
            </option>
          </select>
          <select
            aria-label={zh ? "申请步骤" : "Application step"}
            className="min-w-0 max-w-48 rounded-lg border px-2 py-2 text-sm"
            onChange={(event) => setStep(event.target.value)}
            value={step}
          >
            <option value="">{zh ? "所有步骤" : "All steps"}</option>
            {STUDENT_500_WORKSPACE_STEPS.filter(
              (item) =>
                item !== "student500_review" && item !== "student500_package"
            ).map((item) => (
              <option key={item} value={item}>
                {student500StepNames[item][language]}
              </option>
            ))}
          </select>
        </div>
        {loading || failed || fileInfoFailed || artifacts?.truncated ? (
          <output className="block space-y-1 text-sm text-slate-700">
            {loading ? (
              <span className="block">
                {zh ? "正在读取文件…" : "Loading files…"}
              </span>
            ) : null}
            {failed ? (
              <span className="block">
                {zh ? "无法读取原始文件。" : "Could not load originals."}
              </span>
            ) : null}
            {fileInfoFailed ? (
              <span className="block">
                {zh
                  ? "部分关联和草稿暂不可用。"
                  : "Some associations and drafts are unavailable."}
              </span>
            ) : null}
            {artifacts?.truncated ? (
              <span className="block">
                {zh
                  ? "仅显示近期保存的材料。"
                  : "Showing recent saved artifacts."}
              </span>
            ) : null}
          </output>
        ) : null}
        <ul
          className="divide-y overflow-hidden rounded-lg border"
          data-testid="project-file-centre-list"
        >
          {filtered.map((item) => {
            const associations =
              links.get(`${item.assetId}:${item.versionId}`) ?? [];
            return (
              <li key={item.assetId}>
                <button
                  aria-pressed={row?.assetId === item.assetId}
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left hover:bg-blue-50 aria-pressed:bg-blue-50"
                  onClick={() => openOriginal(item)}
                  type="button"
                >
                  <FileText
                    aria-hidden="true"
                    className="size-4 text-blue-800"
                  />
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold">
                      {name(item)}
                    </span>
                    <span className="block text-xs text-slate-600">
                      {[
                        ...new Set(
                          associations.map(
                            (link) => student500StepNames[link.step][language]
                          )
                        ),
                      ].join(" · ") || (zh ? "未关联步骤" : "No linked step")}
                    </span>
                  </span>
                  <span className="text-right text-xs text-slate-700">
                    v{item.versionNumber}
                    <br />
                    {fileStatus(item, zh)}
                  </span>
                </button>
              </li>
            );
          })}
          {shownArtifacts.map((artifact) => (
            <li key={artifact.id}>
              <button
                aria-pressed={selectedArtifact?.id === artifact.id}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left hover:bg-blue-50 aria-pressed:bg-blue-50"
                onClick={() =>
                  setSelection({ kind: "artifact", id: artifact.id })
                }
                type="button"
              >
                <FileText aria-hidden="true" className="size-4 text-teal-800" />
                <span className="text-sm font-semibold">
                  {artifactLabel(artifact, zh)}
                </span>
                <span className="text-right text-xs text-slate-700">
                  {artifact.version ? `v${artifact.version} · ` : ""}
                  {artifact.stale
                    ? zh
                      ? "待更新"
                      : "Needs update"
                    : zh
                      ? "已保存"
                      : "Saved"}
                </span>
              </button>
            </li>
          ))}
          {!loading && filtered.length + shownArtifacts.length === 0 ? (
            <li className="p-5 text-sm text-slate-600">
              {zh ? "没有符合条件的文件。" : "No matching files."}
            </li>
          ) : null}
        </ul>
        {loadMore ? (
          <div className="space-y-2 text-sm">
            <p>
              {zh
                ? "搜索和筛选适用于已加载的文件。"
                : "Search and filters cover the files loaded so far."}
            </p>
            <button
              className="rounded-lg border px-3 py-2"
              disabled={loading}
              onClick={loadMore}
              type="button"
            >
              {zh ? "加载更多文件" : "Load more files"}
            </button>
          </div>
        ) : null}
        {rows.some(
          (item) => item.lifecycle !== "active" || item.currentVersion === false
        ) ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              checked={withdrawnRows}
              onChange={(event) => setWithdrawnRows(event.target.checked)}
              type="checkbox"
            />
            {zh ? "显示非当前文件" : "Show non-current files"}
          </label>
        ) : null}
        {target
          ? createPortal(
              <div className="space-y-4" key={projectId}>
                {row && rowKey ? (
                  <>
                    <div className="space-y-2">
                      <h2 className="break-words text-lg font-semibold">
                        {name(row)}
                      </h2>
                      <p className="text-sm text-slate-600">
                        {zh ? "原始材料" : "Original"} · v{row.versionNumber} ·{" "}
                        {formatProjectDocumentSize(row.byteSize, locale)} ·{" "}
                        {fileStatus(row, zh)}
                      </p>
                      {row.downloadAvailable && denied !== rowKey ? (
                        <a
                          className="inline-block text-sm font-medium text-blue-800 underline"
                          href={projectDocumentDownloadUrl({
                            projectId,
                            assetId: row.assetId,
                            versionId: row.versionId,
                          })}
                        >
                          {zh ? "下载原件" : "Download original"}
                        </a>
                      ) : null}
                    </div>
                    {taskLinks(links.get(rowKey) ?? [])}
                    {versions && versions.length > 1 ? (
                      <label className="block text-sm">
                        {zh ? "文件版本" : "File version"}
                        <select
                          className="ml-2 rounded border p-1"
                          onChange={(event) => {
                            const picked = versions.find(
                              (item) => item.versionId === event.target.value
                            );
                            if (picked) {
                              openOriginal(picked);
                            }
                          }}
                          value={row.versionId}
                        >
                          {versions.map((item) => (
                            <option key={item.versionId} value={item.versionId}>
                              v{item.versionNumber}
                              {item.currentVersion &&
                              item.lifecycle === "active"
                                ? zh
                                  ? "（当前）"
                                  : " (current)"
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <div ref={setManagementTarget} />
                    <ProjectOriginalPreview
                      key={`${rowKey}:${selectionAttempt}:${denied === rowKey}`}
                      locale={locale}
                      onAccessDenied={markDenied}
                      projectId={projectId}
                      row={
                        denied === rowKey
                          ? { ...row, downloadAvailable: false }
                          : row
                      }
                    />
                  </>
                ) : selectedArtifact ? (
                  <>
                    <h2 className="text-lg font-semibold">
                      {artifactLabel(selectedArtifact, zh)}
                    </h2>
                    <p className="text-sm text-slate-600">
                      {zh ? "已保存草稿" : "Saved draft"} · v
                      {selectedArtifact.version ?? "—"}
                    </p>
                    {selectedArtifact.stale ? (
                      <p className="text-sm text-amber-900">
                        {zh
                          ? "申请信息已更新，请核对草稿。"
                          : "Application information changed. Review this draft."}
                      </p>
                    ) : null}
                    {selectedArtifact.kind === "gs" && (
                      <div className="flex gap-3 text-sm">
                        {["docx", "pdf"].map((format) => (
                          <a
                            className="underline"
                            href={`/api/projects/${projectId}/student-500-applications/${selectedArtifact.applicationId}/preparation/drafts/${selectedArtifact.id}?format=${format}`}
                            key={format}
                          >
                            {" "}
                            {format.toUpperCase()} · v{selectedArtifact.version}
                          </a>
                        ))}
                      </div>
                    )}
                    <SavedText
                      artifact={selectedArtifact}
                      key={selectedArtifact.id}
                      projectId={projectId}
                      zh={zh}
                    />
                    {taskLinks([
                      {
                        applicationId: selectedArtifact.applicationId,
                        step:
                          selectedArtifact.kind === "gs"
                            ? "student500_gs"
                            : "student500_finance",
                      },
                    ])}
                    {savedArtifacts.some(
                      (item) =>
                        item.applicationId === selectedArtifact.applicationId &&
                        item.kind === selectedArtifact.kind &&
                        item.id !== selectedArtifact.id
                    ) ? (
                      <label className="block text-sm">
                        {zh ? "草稿版本" : "Draft version"}
                        <select
                          className="ml-2 rounded border p-1"
                          onChange={(event) =>
                            setSelection({
                              kind: "artifact",
                              id: event.target.value,
                            })
                          }
                          value={selectedArtifact.id}
                        >
                          {savedArtifacts
                            .filter(
                              (item) =>
                                item.applicationId ===
                                  selectedArtifact.applicationId &&
                                item.kind === selectedArtifact.kind
                            )
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                v{item.version ?? "—"}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : null}
                  </>
                ) : (
                  <div className="rounded-xl bg-slate-50 p-5 text-sm text-slate-700">
                    <FolderOpen
                      aria-hidden="true"
                      className="mb-2 size-5 text-blue-800"
                    />
                    {selection
                      ? zh
                        ? "此版本暂不可查看。"
                        : "This version is unavailable."
                      : zh
                        ? "选择左侧文件查看预览。"
                        : "Select a file to preview it."}
                  </div>
                )}
              </div>,
              target
            )
          : null}
      </>
    );
  }

  return (
    <section
      className="order-1 grid min-h-0 overflow-y-auto xl:col-span-3 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.86fr)] xl:overflow-hidden"
      data-testid="project-file-centre"
    >
      <div className="min-w-0 space-y-3 p-4 xl:overflow-y-auto">
        {enabled ? (
          <ProjectDocumentsPanel
            copy={copy}
            enabled
            library={{
              detailTarget: managementTarget,
              detailVersionId:
                selectedDocument &&
                denied !==
                  `${selectedDocument.assetId}:${selectedDocument.versionId}`
                  ? selectedDocument.versionId
                  : null,
              render: renderLibrary,
            }}
            local
            locale={locale}
            onChanged={onChanged}
            projectId={projectId}
            projectRevision={projectRevision}
          />
        ) : (
          renderLibrary({
            rows: [],
            loading: false,
            failed: false,
            upload: null,
            loadMore: null,
            refresh: () => undefined,
          })
        )}
      </div>
      <aside
        aria-label={zh ? "文件预览" : "File preview"}
        className="min-w-0 space-y-3 border-slate-200 bg-slate-50/60 p-4 xl:overflow-y-auto xl:border-l"
        data-testid="project-file-centre-preview"
      >
        <div ref={setTarget} />
      </aside>
    </section>
  );
}
