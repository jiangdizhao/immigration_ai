"use client";

import {
  AlertTriangle,
  CheckCircle2,
  FileStack,
  Loader2,
  Plus,
  RefreshCw,
  School,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ReviewedProjectInformation } from "@/components/reviewed-project-information";
import { SubmissionAuthorizationSection } from "@/components/submission-authorization-section";
import { SubmissionPackageSection } from "@/components/submission-package-section";
import { projectApplicationPanelKey } from "@/lib/workspace/application-panel-key";
import {
  formatProjectDocumentSize,
  parseProjectDocumentRows,
  projectDocumentAddedLabel,
  projectDocumentTypeLabel,
} from "@/lib/workspace/project-documents-view";
import { parseProjectFactsProjection } from "@/lib/workspace/project-facts-view";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import {
  applySchoolApplicationDraftInput,
  createSchoolApplicationsController,
  type SchoolApplicationDetail,
  type SchoolApplicationDraft,
  type SchoolApplicationDraftTextKey,
  type SchoolApplicationErrorKind,
  schoolApplicationDraftText,
  schoolApplicationStatusLabelKey,
} from "@/lib/workspace/school-applications";
import { getWorkspaceCopy, type WorkspaceCopy } from "@/lib/workspace-copy";

/**
 * Phase 13 M5.1 School Application panel.
 *
 * Rendered inside the existing Project workspace. It is intentionally explicit
 * that a school application here is preparation data only: the status chips show
 * draft/preparing/package-prepared/stale and never an approval, submission,
 * Offer or CoE. Customers can manage several concurrent schools.
 */

type PanelCopy = WorkspaceCopy["schoolApplications"];

type SupportingMaterial = {
  id: string;
  kind: "fact" | "document";
  label: string;
  versionId?: string;
  versionNumber?: number;
};
type SelectedMaterial = {
  applicationId: string;
  assetId: string;
  versionId: string;
};

function SupportingMaterialPicker({
  projectId,
  detail,
  locale,
  busy,
  onAdd,
  onDocumentNames,
  materialSelection,
}: {
  projectId: string;
  detail: SchoolApplicationDetail;
  locale: string;
  busy: boolean;
  onAdd: (material: SupportingMaterial) => void;
  onDocumentNames: (names: Record<string, string>) => void;
  materialSelection?: SelectedMaterial;
}) {
  const [sources, setSources] = useState<{
    facts: SupportingMaterial[] | null;
    documents: SupportingMaterial[] | null;
  } | null>(null);
  const [materialId, setMaterialId] = useState<string | null>(null);
  const zh = locale.startsWith("zh");
  useEffect(() => {
    const controller = new AbortController();
    async function read(path: "facts" | "documents") {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/${path}`,
        { cache: "no-store", signal: controller.signal }
      );
      return response.ok ? await response.json() : null;
    }
    Promise.allSettled([read("facts"), read("documents")])
      .then(([factsResult, docsResult]) => {
        if (controller.signal.aborted) {
          return;
        }
        const facts =
          factsResult.status === "fulfilled"
            ? parseProjectFactsProjection(factsResult.value?.projection)
            : null;
        const documents =
          docsResult.status === "fulfilled"
            ? parseProjectDocumentRows(docsResult.value, "documents")
            : null;
        const factLabels = getWorkspaceCopy(zh ? "zh-CN" : "en").projectEntry
          .facts.keyLabels;
        onDocumentNames(
          Object.fromEntries(
            Array.isArray(documents)
              ? documents.flatMap((document) =>
                  document.displayName
                    ? [
                        [
                          `${document.assetId}:${document.versionNumber}`,
                          document.displayName,
                        ],
                      ]
                    : []
                )
              : []
          )
        );
        setSources({
          facts:
            facts?.authorizedForAI.map((fact) => ({
              id: fact.assertionId,
              kind: "fact",
              label:
                (factLabels[fact.key] ?? (zh ? "项目事实" : "Project fact")) +
                " · " +
                fact.value,
            })) ?? null,
          documents: Array.isArray(documents)
            ? documents
                .filter(
                  (doc, index, rows) =>
                    !rows.some(
                      (other, otherIndex) =>
                        other.assetId === doc.assetId &&
                        (other.versionNumber > doc.versionNumber ||
                          (other.versionNumber === doc.versionNumber &&
                            otherIndex < index))
                    )
                )
                .filter(
                  (doc) =>
                    doc.lifecycle === "active" &&
                    doc.storageStatus === "stored" &&
                    doc.securityStatus === "clean" &&
                    doc.processingAvailable === true
                )
                .map((doc) => ({
                  id: doc.assetId,
                  kind: "document",
                  versionId: doc.versionId,
                  versionNumber: doc.versionNumber,
                  label: [
                    doc.displayName ??
                      projectDocumentTypeLabel(doc.canonicalMime, locale),
                    formatProjectDocumentSize(doc.byteSize, locale),
                    zh
                      ? `版本 ${doc.versionNumber}`
                      : `Version ${doc.versionNumber}`,
                    doc.createdAt &&
                      projectDocumentAddedLabel(doc.createdAt, locale),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                }))
            : null,
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [locale, onDocumentNames, projectId, zh]);
  const materials = [
    ...(sources?.facts ?? []),
    ...(sources?.documents ?? []),
  ].filter(
    (material) =>
      !detail.references.some(
        (reference) =>
          !reference.revokedAt &&
          reference.kind === material.kind &&
          reference.referenceId === material.id
      )
  );
  const selectionMatches =
    materialSelection?.applicationId === detail.applicationId;
  const selected = materials.find((material) =>
    materialId !== null
      ? `${material.kind}:${material.id}` === materialId
      : selectionMatches &&
        material.kind === "document" &&
        material.id === materialSelection.assetId &&
        material.versionId === materialSelection.versionId
  );
  return (
    <div className="space-y-2" data-testid="school-material-picker">
      {sources ? null : (
        <output className="block">
          {zh
            ? "正在读取可用的项目资料…"
            : "Loading available Project materials…"}
        </output>
      )}
      {sources?.facts === null ? (
        <p>{zh ? "项目事实暂不可用。" : "Project facts are unavailable."}</p>
      ) : null}
      {sources?.documents === null ? (
        <p>{zh ? "项目文件暂不可用。" : "Project files are unavailable."}</p>
      ) : null}
      {materials.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 text-sm font-medium">
            {zh ? "选择支持材料" : "Choose supporting material"}
            <select
              className="mt-1 block w-full rounded-md border p-2"
              onChange={(event) => setMaterialId(event.target.value)}
              value={selected ? `${selected.kind}:${selected.id}` : ""}
            >
              <option value="">{zh ? "请选择" : "Choose a material"}</option>
              {materials.map((material) => (
                <option
                  key={`${material.kind}:${material.id}`}
                  value={`${material.kind}:${material.id}`}
                >
                  {material.label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="min-h-9 rounded-md bg-blue-900 px-3 font-semibold text-white disabled:opacity-50"
            disabled={!selected || busy}
            onClick={() => {
              if (selected) {
                onAdd(selected);
              }
            }}
            type="button"
          >
            {zh ? "添加到此申请" : "Add to this application"}
          </button>
        </div>
      ) : sources ? (
        <p>
          {zh
            ? "当前没有可添加的项目资料。您可以使用已记录的资料继续准备。"
            : "There are no available Project materials to add. You can continue preparing with the information already recorded."}
        </p>
      ) : null}
    </div>
  );
}

function errorMessage(
  error: SchoolApplicationErrorKind | null,
  copy: PanelCopy
): string | null {
  switch (error) {
    case null:
      return null;
    case "authentication_required":
      return copy.authenticationRequired;
    case "not_found":
      return copy.notFound;
    case "state_changed":
      return copy.stateChanged;
    case "limit_reached":
      return copy.limitReached;
    case "invalid_request":
      return copy.validationFailed;
    case "unavailable":
      return copy.unavailable;
    default:
      return copy.saveFailed;
  }
}

function packageNotice(
  application: { readonly staleReasonCodes: readonly string[] },
  copy: PanelCopy
): string {
  // An archived application can never be rebuilt, so it must not be told to
  // rebuild: the historical package is record-only.
  return application.staleReasonCodes.includes("application_archived")
    ? copy.packageArchivedNotice
    : copy.packageStaleNotice;
}

function statusLabel(detail: SchoolApplicationDetail, copy: PanelCopy): string {
  switch (schoolApplicationStatusLabelKey(detail.status)) {
    case "statusDraft":
      return copy.statusDraft;
    case "statusPreparing":
      return copy.statusPreparing;
    case "statusPackagePrepared":
      return copy.statusPackagePrepared;
    case "statusStale":
      return copy.statusStale;
    default:
      return copy.statusArchived;
  }
}

function sourceLabel(detail: SchoolApplicationDetail, copy: PanelCopy): string {
  switch (detail.sourceStatus) {
    case "synthetic_catalog_match":
      return copy.sourceSyntheticCatalog;
    case "unverified_catalog_match":
      return copy.sourceUnverifiedCatalog;
    default:
      return copy.sourceUnverifiedCustomer;
  }
}

function missingLabel(code: string, copy: PanelCopy): string | null {
  switch (code) {
    case "intake_not_selected":
      return copy.missingIntake;
    case "source_not_independently_verified":
      return copy.missingVerification;
    case "no_application_references":
      return copy.missingReferences;
    default:
      return null;
  }
}

const emptyDraft: SchoolApplicationDraft = {
  courseId: null,
  courseTitle: "",
  deliveryId: null,
  institutionId: null,
  institutionName: "",
  intakeId: null,
  intakeLabel: null,
};

function draftFrom(detail: SchoolApplicationDetail): SchoolApplicationDraft {
  return {
    courseId: detail.courseId,
    courseTitle: detail.courseTitle,
    deliveryId: detail.deliveryId,
    institutionId: detail.institutionId,
    institutionName: detail.institutionName,
    intakeId: detail.intakeId,
    intakeLabel: detail.intakeLabel,
  };
}

/**
 * Phase 13 M9-A final UX correction 1.
 *
 * The controlled inputs hold exactly what the customer typed — including a space typed
 * between words — and normalisation happens only at the submission boundary
 * (`buildSchoolApplicationCreateBody` / `normalizeSchoolApplicationDraft`). Exported so
 * the offline input-UX regression test can assert the rendered value keeps its spaces.
 */
export function SchoolApplicationDraftFields({
  copy,
  draft,
  idPrefix,
  onChange,
}: {
  copy: PanelCopy;
  draft: SchoolApplicationDraft;
  idPrefix: string;
  onChange: (next: SchoolApplicationDraft) => void;
}) {
  const fields: {
    key: SchoolApplicationDraftTextKey;
    label: string;
    required?: boolean;
  }[] = [
    { key: "institutionName", label: copy.institutionLabel, required: true },
    { key: "courseTitle", label: copy.courseLabel, required: true },
    { key: "intakeLabel", label: copy.intakeLabel },
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {fields.map((field) => (
        <label
          className="block text-sm font-medium text-slate-600"
          key={field.key}
        >
          {field.label}
          <input
            className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-[15px] text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            data-testid={`${idPrefix}-${field.key}`}
            maxLength={200}
            onChange={(event) =>
              onChange(
                applySchoolApplicationDraftInput(
                  draft,
                  field.key,
                  event.target.value
                )
              )
            }
            required={field.required}
            value={schoolApplicationDraftText(draft, field.key)}
          />
        </label>
      ))}
      <details className="sm:col-span-2">
        <summary className="cursor-pointer text-sm text-slate-600">
          {copy.optionalHint}
        </summary>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { key: "institutionId", label: copy.institutionIdLabel },
              { key: "courseId", label: copy.courseIdLabel },
              { key: "deliveryId", label: copy.deliveryIdLabel },
              { key: "intakeId", label: copy.intakeIdLabel },
            ] as const
          ).map((field) => (
            <label className="block text-sm text-slate-600" key={field.key}>
              {field.label}
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                data-testid={`${idPrefix}-${field.key}`}
                maxLength={200}
                onChange={(event) =>
                  onChange(
                    applySchoolApplicationDraftInput(
                      draft,
                      field.key,
                      event.target.value
                    )
                  )
                }
                value={schoolApplicationDraftText(draft, field.key)}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

export function SchoolApplicationsPanel({
  copy,
  projectId,
  enabled = false,
  initialTargetId = null,
  onChanged,
  onDirtyChange,
  onSelectedTargetChange,
  onSaved,
  materialSelection,
  locale = "en",
}: {
  copy: PanelCopy;
  projectId: string;
  enabled?: boolean;
  initialTargetId?: string | null;
  onChanged?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSelectedTargetChange?: (id: string | null) => boolean | undefined;
  onSaved?: (save: BusinessSave) => void;
  materialSelection?: SelectedMaterial;
  locale?: string;
}) {
  const key = `${projectId}:${enabled ? "on" : "off"}:${initialTargetId ?? "new"}`;
  return (
    <SchoolApplicationsPanelInstance
      copy={copy}
      enabled={enabled}
      initialTargetId={initialTargetId}
      key={key}
      locale={locale}
      materialSelection={materialSelection}
      onChanged={onChanged}
      onDirtyChange={onDirtyChange}
      onSaved={onSaved}
      onSelectedTargetChange={onSelectedTargetChange}
      projectId={projectId}
    />
  );
}

function SchoolApplicationsPanelInstance({
  copy,
  projectId,
  enabled,
  initialTargetId,
  onChanged,
  onDirtyChange,
  onSelectedTargetChange,
  onSaved,
  materialSelection,
  locale,
}: {
  copy: PanelCopy;
  projectId: string;
  enabled: boolean;
  initialTargetId: string | null;
  onChanged?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSelectedTargetChange?: (id: string | null) => boolean | undefined;
  onSaved?: (save: BusinessSave) => void;
  materialSelection?: SelectedMaterial;
  locale: string;
}) {
  const [controller] = useState(() => createSchoolApplicationsController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );
  const [creating, setCreating] = useState(false);
  const [createDraft, setCreateDraft] =
    useState<SchoolApplicationDraft>(emptyDraft);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] =
    useState<SchoolApplicationDraft>(emptyDraft);
  const [referenceKind, setReferenceKind] = useState<
    "fact" | "requirement" | "document"
  >("fact");
  const [referenceId, setReferenceId] = useState("");
  const [showMaterials, setShowMaterials] = useState(false);
  const [documentNames, setDocumentNames] = useState<Record<string, string>>(
    {}
  );
  const loadedProject = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || loadedProject.current === projectId) {
      return;
    }
    loadedProject.current = projectId;
    controller
      .load(projectId)
      .then((error) => {
        if (error === null && initialTargetId) {
          return controller.open(projectId, initialTargetId);
        }
        return null;
      })
      .catch(() => undefined);
  }, [controller, enabled, initialTargetId, projectId]);

  useEffect(() => {
    onDirtyChange?.(
      creating ||
        editing ||
        Boolean(referenceId.trim()) ||
        snapshot.pendingAction !== null
    );
    return () => onDirtyChange?.(false);
  }, [onDirtyChange, creating, editing, referenceId, snapshot.pendingAction]);

  const wasPending = useRef(false);
  useEffect(() => {
    if (snapshot.pendingAction !== null) {
      wasPending.current = true;
    } else if (wasPending.current) {
      wasPending.current = false;
      onChanged?.();
    }
  }, [onChanged, snapshot.pendingAction]);

  if (!enabled) {
    return null;
  }

  const detail = snapshot.detail;
  const busy = snapshot.pendingAction !== null;
  const message = errorMessage(snapshot.error, copy);

  function openApplication(applicationId: string) {
    if (onSelectedTargetChange?.(applicationId) === false) {
      return;
    }
    controller.open(projectId, applicationId).catch(() => undefined);
  }

  async function submitCreate() {
    const error = await controller.create(projectId, createDraft);
    if (error === null) {
      const saved = controller.getSnapshot().detail;
      onSelectedTargetChange?.(saved?.applicationId ?? null);
      if (saved) {
        onSaved?.({
          kind: "school_application",
          targetId: saved.applicationId,
          operation: "details",
        });
      }
      setCreating(false);
      setCreateDraft(emptyDraft);
    }
  }

  async function submitUpdate() {
    if (!detail) {
      return;
    }
    const error = await controller.update(projectId, detail, editDraft);
    if (error === null) {
      if (
        controller.getSnapshot().detail?.applicationId === detail.applicationId
      ) {
        onSaved?.({
          kind: "school_application",
          targetId: detail.applicationId,
          operation: "details",
        });
      }
      setEditing(false);
    }
  }

  return (
    <section
      aria-label={copy.title}
      className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
      data-testid="school-applications-panel"
    >
      <header className="space-y-1">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-950">
          <School aria-hidden="true" className="size-4" />
          {copy.title}
        </h3>
        <p className="text-sm leading-5 text-slate-600">{copy.subtitle}</p>
        <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-sm leading-4 text-amber-900">
          {copy.notice}
        </p>
      </header>

      {message ? (
        <p className="text-sm text-red-700" role="alert">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          className="flex items-center gap-1 rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          data-testid="school-application-create-open"
          disabled={busy}
          onClick={() => {
            onSelectedTargetChange?.(
              creating ? (detail?.applicationId ?? null) : null
            );
            setCreating((current) => !current);
          }}
          type="button"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {copy.create}
        </button>
        <button
          className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
          disabled={snapshot.loading}
          onClick={() => controller.load(projectId).catch(() => undefined)}
          type="button"
        >
          <RefreshCw aria-hidden="true" className="size-3.5" />
          {snapshot.loading ? copy.loading : copy.retry}
        </button>
        <span className="text-sm text-slate-500">{copy.threeSchoolHint}</span>
      </div>

      {creating ? (
        <div
          className="space-y-2 rounded-lg border border-blue-200 bg-white p-3"
          data-testid="school-application-create-form"
        >
          <h4 className="text-sm font-semibold text-slate-900">
            {copy.createTitle}
          </h4>
          <p className="text-sm leading-4 text-slate-600">
            {copy.createDescription}
          </p>
          <ReviewedProjectInformation
            apply={(fields) =>
              setCreateDraft((current) => {
                const next = { ...current };
                for (const { key, value } of fields) {
                  const field =
                    key === "intended_school"
                      ? "institutionName"
                      : key === "intended_course"
                        ? "courseTitle"
                        : "intakeLabel";
                  if (!next[field]?.trim()) {
                    next[field] = value;
                  }
                }
                return next;
              })
            }
            fieldKeys={[
              "intended_school",
              "intended_course",
              "intended_intake",
            ]}
            locale={locale}
            mapping={({ key, value }) => {
              const field =
                key === "intended_school"
                  ? "institutionName"
                  : key === "intended_course"
                    ? "courseTitle"
                    : "intakeLabel";
              const zh = locale.startsWith("zh");
              const label =
                field === "institutionName"
                  ? zh
                    ? "学校"
                    : "Institution"
                  : field === "courseTitle"
                    ? zh
                      ? "课程"
                      : "Course"
                    : zh
                      ? "计划入学时间"
                      : "Intended intake";
              return {
                destination: field,
                label,
                proposed: value,
                existing: createDraft[field]?.trim() || null,
              };
            }}
            projectId={projectId}
          />
          <SchoolApplicationDraftFields
            copy={copy}
            draft={createDraft}
            idPrefix="school-application-create"
            onChange={setCreateDraft}
          />
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-[#001736] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              data-testid="school-application-create-submit"
              disabled={
                busy ||
                createDraft.institutionName.trim().length === 0 ||
                createDraft.courseTitle.trim().length === 0
              }
              onClick={() => submitCreate().catch(() => undefined)}
              type="button"
            >
              {busy ? copy.creating : copy.confirm}
            </button>
            <button
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700"
              onClick={() => {
                onSelectedTargetChange?.(detail?.applicationId ?? null);
                setCreating(false);
              }}
              type="button"
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {snapshot.loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          {copy.loading}
        </p>
      ) : null}

      {!snapshot.loading && snapshot.applications.length === 0 ? (
        <p className="rounded-lg bg-white p-2.5 text-sm text-slate-600">
          {copy.empty}
        </p>
      ) : null}

      <ul className="space-y-2" data-testid="school-application-list">
        {snapshot.applications.map((application) => {
          const selected = application.applicationId === detail?.applicationId;
          return (
            <li key={application.applicationId}>
              <button
                aria-pressed={selected}
                className={`w-full rounded-xl border p-2.5 text-left transition ${
                  selected
                    ? "border-[#001736] bg-white"
                    : "border-slate-200 bg-white hover:bg-slate-100"
                }`}
                data-testid="school-application-item"
                disabled={busy || snapshot.loading || editing || creating}
                onClick={() => openApplication(application.applicationId)}
                type="button"
              >
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-sm font-semibold text-slate-950">
                    {application.institutionName} · {application.courseTitle}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    {statusLabel(application, copy)}
                  </span>
                </span>
                <span className="mt-1 block text-sm text-slate-600">
                  {application.intakeLabel ?? copy.missingIntake}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
                    <AlertTriangle aria-hidden="true" className="size-3" />
                    {sourceLabel(application, copy)}
                  </span>
                  {application.currentPackage ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-900">
                      <FileStack aria-hidden="true" className="size-3" />
                      {copy.statusPackagePrepared}
                    </span>
                  ) : (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                      {copy.noPackage}
                    </span>
                  )}
                  {application.packageStale ? (
                    <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-red-900">
                      <AlertTriangle aria-hidden="true" className="size-3" />
                      {packageNotice(application, copy)}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {snapshot.loadingDetail && !detail ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          {copy.loading}
        </p>
      ) : null}

      {detail ? (
        <SubmissionPackageSection
          key={projectApplicationPanelKey(
            "school-submission-package",
            projectId,
            detail.applicationId
          )}
          onChanged={onChanged}
          onVerified={(artifactId) =>
            onSaved?.({
              kind: "school_application",
              targetId: detail.applicationId,
              operation: "package",
              artifactId,
            })
          }
          projectId={projectId}
          targetId={detail.applicationId}
          targetKind="managed_school_application"
        />
      ) : null}

      {detail ? (
        <SubmissionAuthorizationSection
          key={projectApplicationPanelKey(
            "school-submission-authorization",
            projectId,
            detail.applicationId
          )}
          onChanged={onChanged}
          onVerified={(artifactId) =>
            onSaved?.({
              kind: "school_application",
              targetId: detail.applicationId,
              operation: "authorization",
              artifactId,
            })
          }
          projectId={projectId}
          targetId={detail.applicationId}
          targetKind="managed_school_application"
        />
      ) : null}

      {detail ? (
        <div
          className="space-y-3 rounded-lg border border-slate-300 bg-white p-3"
          data-testid="school-application-detail"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-950">
                {copy.detailTitle}
              </h4>
              <p className="text-sm text-slate-600">
                {detail.institutionName} · {detail.courseTitle}
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {statusLabel(detail, copy)}
            </span>
          </div>

          <dl className="grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.institutionLabel}
              </dt>
              <dd>{detail.institutionName}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.courseLabel}
              </dt>
              <dd>{detail.courseTitle}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.intakeLabel}
              </dt>
              <dd>
                {detail.intakeLabel ?? copy.missingIntake}
                {detail.intakeLabel || detail.intakeId ? (
                  <span className="block text-xs text-slate-500">
                    {detail.intakeId
                      ? locale.startsWith("zh")
                        ? "已关联课程目录中的入学批次"
                        : "Linked to a catalog intake"
                      : locale.startsWith("zh")
                        ? "您填写的计划时间，尚未核实"
                        : "Your intended intake, pending verification"}
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold text-slate-800">
                {copy.sourceHeading}
              </dt>
              <dd className="text-amber-900">{sourceLabel(detail, copy)}</dd>
            </div>
          </dl>

          <section aria-label={copy.missingDataHeading}>
            <h5 className="text-sm font-semibold text-slate-800">
              {copy.missingDataHeading}
            </h5>
            <ul className="mt-1 flex flex-wrap gap-1 text-[11px] text-slate-700">
              {detail.missingDataCodes
                .map((code) => missingLabel(code, copy))
                .filter((label): label is string => label !== null)
                .map((label) => (
                  <li
                    className="rounded bg-slate-100 px-1.5 py-0.5"
                    key={label}
                  >
                    {label}
                  </li>
                ))}
            </ul>
          </section>

          <section aria-label={copy.packageHeading} className="space-y-1">
            <h5 className="text-sm font-semibold text-slate-800">
              {copy.packageHeading}
            </h5>
            {detail.currentPackage ? (
              <div className="space-y-0.5 text-sm text-slate-600">
                <p className="font-semibold text-slate-800">
                  {copy.statusPackagePrepared}
                </p>
                <p className="flex items-center gap-1 text-emerald-800">
                  {detail.currentPackage.integrityVerified ? (
                    <>
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                      {copy.packageIntegrityOk}
                    </>
                  ) : (
                    <>
                      <AlertTriangle aria-hidden="true" className="size-3" />
                      {copy.packageIntegrityFailed}
                    </>
                  )}
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-600">{copy.noPackage}</p>
            )}
            {detail.packageStale ? (
              <p className="rounded bg-red-50 px-2 py-1 text-[11px] text-red-900">
                {packageNotice(detail, copy)}
              </p>
            ) : null}
            {detail.currentPackage?.usable ? (
              <p className="rounded bg-emerald-50 px-2 py-1 text-[11px] text-emerald-900">
                {copy.packageUsable}
              </p>
            ) : null}
            {detail.status === "archived" ? (
              <p className="rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-700">
                {copy.archivedNotice}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  className="rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  data-testid="school-application-build-package"
                  disabled={busy}
                  onClick={() =>
                    controller
                      .buildPackage(projectId, detail)
                      .then((error) => {
                        const saved = controller.getSnapshot().detail;
                        if (
                          error === null &&
                          saved?.applicationId === detail.applicationId &&
                          saved.currentPackage?.usable
                        ) {
                          onSaved?.({
                            kind: "school_application",
                            targetId: saved.applicationId,
                            operation: "school_preparation_package",
                            artifactId: saved.currentPackage.packageId,
                          });
                        }
                      })
                      .catch(() => undefined)
                  }
                  type="button"
                >
                  {snapshot.pendingAction === "package"
                    ? copy.buildingPackage
                    : copy.buildPackage}
                </button>
                <button
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
                  data-testid="school-application-edit-open"
                  disabled={busy}
                  onClick={() => {
                    setEditing((current) => !current);
                    setEditDraft(draftFrom(detail));
                  }}
                  type="button"
                >
                  {copy.edit}
                </button>
                <button
                  className="rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-red-800 disabled:opacity-50"
                  data-testid="school-application-archive"
                  disabled={busy}
                  onClick={() =>
                    controller.archive(projectId, detail).catch(() => undefined)
                  }
                  type="button"
                >
                  {snapshot.pendingAction === "archive"
                    ? copy.archiving
                    : copy.archive}
                </button>
              </div>
            )}
          </section>

          {editing && detail.status !== "archived" ? (
            <div
              className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2.5"
              data-testid="school-application-edit-form"
            >
              <SchoolApplicationDraftFields
                copy={copy}
                draft={editDraft}
                idPrefix="school-application-edit"
                onChange={setEditDraft}
              />
              <div className="flex gap-2">
                <button
                  className="rounded-lg bg-[#001736] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={busy}
                  onClick={() => submitUpdate().catch(() => undefined)}
                  type="button"
                >
                  {snapshot.pendingAction === "update"
                    ? copy.saving
                    : copy.save}
                </button>
                <button
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700"
                  onClick={() => setEditing(false)}
                  type="button"
                >
                  {copy.cancel}
                </button>
              </div>
            </div>
          ) : null}

          <details
            className="space-y-2 rounded-lg border border-slate-200 p-3"
            data-testid="school-supporting-materials"
            onToggle={(event) => {
              if (event.currentTarget.open) {
                setShowMaterials(true);
              }
            }}
          >
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              {copy.referencesHeading}
            </summary>
            <section aria-label={copy.referencesHeading} className="space-y-1">
              {detail.references.length === 0 ? (
                <p className="text-sm text-slate-600">{copy.referencesEmpty}</p>
              ) : (
                <ul className="space-y-1 text-sm text-slate-700">
                  {detail.references.map((reference, index) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-1 rounded bg-slate-50 px-2 py-1"
                      data-testid={`school-reference-${reference.referenceRecordId}`}
                      key={reference.referenceRecordId}
                    >
                      <span>
                        {reference.kind === "document" &&
                        reference.available &&
                        documentNames[
                          `${reference.referenceId}:${reference.referenceVersion}`
                        ]
                          ? documentNames[
                              `${reference.referenceId}:${reference.referenceVersion}`
                            ]
                          : `${
                              reference.kind === "fact"
                                ? copy.referenceKindFact
                                : reference.kind === "requirement"
                                  ? copy.referenceKindRequirement
                                  : copy.referenceKindDocument
                            } ${index + 1}`}{" "}
                        · {new Date(reference.boundAt).toLocaleString()}
                      </span>
                      <span className="flex items-center gap-1">
                        {reference.revokedAt ? (
                          <span className="text-slate-500">
                            {copy.referenceRevoked}
                          </span>
                        ) : (
                          <>
                            {reference.available ? null : (
                              <span className="text-red-800">
                                {copy.referenceUnavailable}
                              </span>
                            )}
                            {reference.available && reference.changed ? (
                              <span className="text-amber-800">
                                {copy.referenceChanged}
                              </span>
                            ) : null}
                            <button
                              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
                              disabled={busy}
                              onClick={() =>
                                controller
                                  .revokeReference(
                                    projectId,
                                    detail,
                                    reference.referenceRecordId
                                  )
                                  .then((error) => {
                                    if (error === null) {
                                      onSaved?.({
                                        kind: "school_application",
                                        targetId: detail.applicationId,
                                        operation: "evidence",
                                      });
                                    }
                                  })
                                  .catch(() => undefined)
                              }
                              type="button"
                            >
                              {snapshot.pendingAction === "reference"
                                ? copy.revokingReference
                                : copy.revokeReference}
                            </button>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {detail.status !== "archived" && showMaterials ? (
              <SupportingMaterialPicker
                busy={busy}
                detail={detail}
                key={detail.applicationId}
                locale={locale}
                materialSelection={materialSelection}
                onAdd={(material) => {
                  controller
                    .bindReference(projectId, detail, {
                      kind: material.kind,
                      referenceId: material.id,
                      expectedReferenceVersion: material.versionNumber,
                    })
                    .then((error) => {
                      const saved = controller.getSnapshot().detail;
                      if (
                        error === null &&
                        saved?.applicationId === detail.applicationId &&
                        saved.references.some(
                          (reference) =>
                            !reference.revokedAt &&
                            reference.kind === material.kind &&
                            reference.referenceId === material.id &&
                            (material.versionNumber === undefined ||
                              reference.referenceVersion ===
                                material.versionNumber)
                        )
                      ) {
                        onSaved?.({
                          kind: "school_application",
                          targetId: detail.applicationId,
                          operation: "evidence",
                        });
                      }
                    })
                    .catch(() => undefined);
                }}
                onDocumentNames={setDocumentNames}
                projectId={projectId}
              />
            ) : null}
            {detail.status === "archived" ? null : (
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer">
                  {locale.startsWith("zh")
                    ? "按已有引用标识添加"
                    : "Add by an existing reference ID"}
                </summary>
                <div className="flex flex-wrap items-end gap-2 pt-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    {copy.referenceKindLabel}
                    <select
                      className="mt-0.5 block rounded-lg border border-slate-300 px-1.5 py-1 text-sm text-slate-900"
                      onChange={(event) =>
                        setReferenceKind(
                          event.target.value as
                            | "fact"
                            | "requirement"
                            | "document"
                        )
                      }
                      value={referenceKind}
                    >
                      <option value="fact">{copy.referenceKindFact}</option>
                      <option value="requirement">
                        {copy.referenceKindRequirement}
                      </option>
                      <option value="document">
                        {copy.referenceKindDocument}
                      </option>
                    </select>
                  </label>
                  <label className="min-w-40 flex-1 text-[11px] font-medium text-slate-600">
                    {copy.referenceIdLabel}
                    <input
                      className="mt-0.5 w-full rounded-lg border border-slate-300 px-1.5 py-1 text-sm text-slate-900"
                      data-testid="school-application-reference-id"
                      onChange={(event) => setReferenceId(event.target.value)}
                      value={referenceId}
                    />
                  </label>
                  <button
                    className="rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    data-testid="school-application-bind-reference"
                    disabled={busy || referenceId.trim().length < 8}
                    onClick={() => {
                      const trimmed = referenceId.trim();
                      controller
                        .bindReference(projectId, detail, {
                          kind: referenceKind,
                          referenceId: trimmed,
                        })
                        .then((error) => {
                          if (error === null) {
                            setReferenceId("");
                          }
                        })
                        .catch(() => undefined);
                    }}
                    type="button"
                  >
                    {snapshot.pendingAction === "reference"
                      ? copy.bindingReference
                      : copy.bindReference}
                  </button>
                </div>
              </details>
            )}
          </details>
        </div>
      ) : (
        <p className="text-sm text-slate-500">{copy.selectPrompt}</p>
      )}
    </section>
  );
}
