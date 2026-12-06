"use client";

import { GraduationCap, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { interpretationFieldLabels } from "@/lib/project-documents/interpretation";
import type { SiteLocale } from "@/lib/site-locale";
import { presentAdmissionsDraft } from "@/lib/workspace/admissions-draft-presentation";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import {
  createSchoolAdmissionsController,
  type SchoolAdmissionsCase,
  type SchoolAdmissionsErrorKind,
} from "@/lib/workspace/school-admissions";
import type { WorkspaceCopy } from "@/lib/workspace-copy";

/**
 * Phase 13 M5.2 School Admissions workflow panel.
 *
 * Rendered inside the existing Project workspace. Every state shown is a
 * preparation/observation state: no admission decision, no verified Offer/CoE, no
 * Student 500 eligibility and no institutional submission is ever displayed.
 */

type PanelCopy = WorkspaceCopy["schoolAdmissions"];

function errorMessage(
  error: SchoolAdmissionsErrorKind | null,
  copy: PanelCopy
): string | null {
  switch (error) {
    case null:
      return null;
    case "authentication_required":
    case "not_found":
      return copy.errorNotFound;
    case "state_changed":
      return copy.errorStateChanged;
    case "authority_unavailable":
      return copy.errorAuthority;
    case "unavailable":
      return copy.errorUnavailable;
    case "invalid_request":
      return copy.errorInvalid;
    default:
      return copy.actionFailed;
  }
}

function label(
  dictionary: Record<string, string>,
  key: string | null | undefined
): string {
  if (!key) {
    return "";
  }
  return dictionary[key] ?? key;
}

function statusTone(status: string): string {
  if (status === "satisfied") {
    return "bg-emerald-50 text-emerald-800";
  }
  if (status === "missing") {
    return "bg-red-50 text-red-800";
  }
  if (status === "conflicting") {
    return "bg-amber-50 text-amber-900";
  }
  if (status === "unverified") {
    return "bg-sky-50 text-sky-900";
  }
  return "bg-slate-100 text-slate-700";
}

export function SchoolAdmissionsWorkflowPanel({
  copy,
  projectId,
  enabled = false,
  initialTargetId = null,
  onChanged,
  onDirtyChange,
  onSaved,
  onSelectedTargetChange,
  linkedSchoolToPrepare,
  locale = "en",
}: {
  copy: PanelCopy;
  projectId: string;
  enabled?: boolean;
  initialTargetId?: string | null;
  onChanged?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (save: BusinessSave) => void;
  onSelectedTargetChange?: (id: string | null) => boolean | undefined;
  linkedSchoolToPrepare?: string;
  /** Site locale; the stored M5.2 draft body stays English and is presented per locale. */
  locale?: SiteLocale;
}) {
  return (
    <SchoolAdmissionsWorkflowPanelInstance
      copy={copy}
      enabled={enabled}
      initialTargetId={initialTargetId}
      key={`${projectId}:${enabled ? "on" : "off"}:${locale}:${initialTargetId ?? "new"}:${linkedSchoolToPrepare ?? ""}`}
      linkedSchoolToPrepare={linkedSchoolToPrepare}
      locale={locale}
      onChanged={onChanged}
      onDirtyChange={onDirtyChange}
      onSaved={onSaved}
      onSelectedTargetChange={onSelectedTargetChange}
      projectId={projectId}
    />
  );
}

function SchoolAdmissionsWorkflowPanelInstance({
  copy,
  projectId,
  enabled,
  initialTargetId,
  onChanged,
  onDirtyChange,
  onSaved,
  onSelectedTargetChange,
  linkedSchoolToPrepare,
  locale,
}: {
  copy: PanelCopy;
  projectId: string;
  enabled: boolean;
  initialTargetId: string | null;
  onChanged?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (save: BusinessSave) => void;
  onSelectedTargetChange?: (id: string | null) => boolean | undefined;
  linkedSchoolToPrepare?: string;
  locale: SiteLocale;
}) {
  const [controller] = useState(() => createSchoolAdmissionsController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );
  const [creating, setCreating] = useState(Boolean(linkedSchoolToPrepare));
  const [originKind, setOriginKind] = useState("school_application");
  const [selectedApplicationId, setSelectedApplicationId] = useState(
    linkedSchoolToPrepare ?? ""
  );
  const [institutionName, setInstitutionName] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [intakeLabel, setIntakeLabel] = useState("");
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [externalAction, setExternalAction] = useState(
    "school_portal_submission"
  );
  const [exceptionText, setExceptionText] = useState("");
  const [draftEdits, setDraftEdits] = useState<Record<string, string> | null>(
    null
  );
  const [draftBase, setDraftBase] = useState<SchoolAdmissionsCase | null>(null);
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
        draftEdits !== null ||
        Boolean(exceptionText.trim()) ||
        snapshot.pendingAction !== null
    );
    return () => onDirtyChange?.(false);
  }, [
    onDirtyChange,
    creating,
    draftEdits,
    exceptionText,
    snapshot.pendingAction,
  ]);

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
  const selectableApplications = snapshot.applications.filter(
    (entry) => !(entry.archived || entry.hasCase)
  );

  function reportSuccess(caseId: string, operation: BusinessSave["operation"]) {
    const detail = controller.getSnapshot().detail;
    if (detail?.caseId === caseId) {
      onSaved?.({ kind: "school_admission_case", targetId: caseId, operation });
    }
  }

  async function submitCreate() {
    const standalone = originKind !== "school_application";
    const error = await controller.create(projectId, {
      applicationId: standalone ? null : selectedApplicationId,
      courseTitle: standalone ? courseTitle : null,
      institutionName: standalone ? institutionName : null,
      intakeLabel: standalone ? intakeLabel : null,
      originKind,
    });
    if (error === null) {
      const saved = controller.getSnapshot().detail;
      if (saved) {
        onSelectedTargetChange?.(saved.caseId);
        reportSuccess(saved.caseId, "details");
      }
      setCreating(false);
      setSelectedApplicationId("");
      setInstitutionName("");
      setCourseTitle("");
      setIntakeLabel("");
    }
  }

  function renderOutcome(
    outcome: NonNullable<SchoolAdmissionsCase["offer"]>,
    actions: readonly string[]
  ) {
    return (
      <div
        className="rounded-lg border border-slate-200 bg-white p-2 text-sm"
        data-testid={`admissions-outcome-${outcome.kind}`}
        key={outcome.outcomeId}
      >
        <p className="font-semibold text-slate-900">
          {outcome.kind === "offer" ? copy.offerHeading : copy.coeHeading} ·{" "}
          {label(
            outcome.kind === "offer" ? copy.offerState : copy.coeState,
            outcome.state
          )}
        </p>
        <p className="text-sm text-slate-600">
          {outcome.provenance}
          {outcome.independentlyVerified ? " · verified" : ""}
          {outcome.evidenceAttached ? " · evidence attached" : ""}
        </p>
        {outcome.kind === "offer" ? (
          <p className="text-sm text-slate-600">
            {label(copy.expiryState, outcome.expiryState)}
            {outcome.expiresOn ? ` · ${outcome.expiresOn}` : ""}
          </p>
        ) : null}
        {actions.length > 0 && !outcome.superseded && detail ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {actions.map((action) => (
              <button
                className="rounded-md bg-slate-900 px-2 py-1 text-sm font-semibold text-white disabled:opacity-50"
                data-testid={`admissions-transition-${outcome.kind}-${action}`}
                disabled={busy}
                key={action}
                onClick={() =>
                  controller
                    .transitionOutcome(projectId, detail, outcome, action)
                    .catch(() => undefined)
                }
                type="button"
              >
                {label(copy.offerAction, action)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <section
      aria-label={copy.title}
      className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
      data-testid="school-admissions-panel"
    >
      <header className="space-y-1">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-950">
          <GraduationCap aria-hidden="true" className="size-4" />
          {copy.title}
        </h3>
        <p className="text-sm leading-5 text-slate-600">{copy.subtitle}</p>
        <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-sm leading-4 text-amber-900">
          {copy.notice}
        </p>
      </header>

      {message ? (
        <div className="space-y-1">
          <p className="text-sm text-red-700" role="alert">
            {message}
          </p>
          {detail && snapshot.error === "state_changed" ? (
            <button
              className="rounded border border-blue-500 px-3 py-1.5 text-sm font-semibold text-blue-900"
              disabled={busy}
              onClick={() =>
                controller.open(projectId, detail.caseId).catch(() => undefined)
              }
              type="button"
            >
              {locale.startsWith("zh")
                ? "重新加载此入学记录"
                : "Reload this Admissions case"}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          className="rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          data-testid="admissions-create-open"
          disabled={busy}
          onClick={() => {
            onSelectedTargetChange?.(
              creating ? (detail?.caseId ?? null) : null
            );
            setCreating(!creating);
          }}
          type="button"
        >
          {copy.createTitle}
        </button>
        <button
          className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
          disabled={busy}
          onClick={() => controller.load(projectId).catch(() => undefined)}
          type="button"
        >
          <RefreshCw aria-hidden="true" className="size-3" />
          {copy.refresh}
        </button>
        {busy ? (
          <Loader2
            aria-hidden="true"
            className="size-3 animate-spin text-slate-500"
          />
        ) : null}
      </div>

      {creating ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
          <p className="text-sm font-semibold text-slate-900">
            {copy.createTitle}
          </p>
          <p className="text-sm leading-4 text-slate-600">
            {copy.createDescription}
          </p>
          <label className="block text-sm font-medium text-slate-700">
            {copy.originLabel}
            <select
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
              data-testid="admissions-origin"
              onChange={(event) => setOriginKind(event.target.value)}
              value={originKind}
            >
              {Object.keys(copy.origin).map((key) => (
                <option key={key} value={key}>
                  {copy.origin[key]}
                </option>
              ))}
            </select>
          </label>
          {originKind === "school_application" ? (
            <div className="space-y-1">
              <label className="block text-sm font-medium text-slate-700">
                {copy.selectApplicationLabel}
                <select
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  data-testid="admissions-application"
                  onChange={(event) =>
                    setSelectedApplicationId(event.target.value)
                  }
                  value={selectedApplicationId}
                >
                  <option value="">
                    {selectableApplications.length === 0
                      ? copy.noSelectableApplications
                      : copy.selectApplicationPlaceholder}
                  </option>
                  {selectableApplications.map((entry) => (
                    <option
                      key={entry.applicationId}
                      value={entry.applicationId}
                    >
                      {entry.institutionName} · {entry.courseTitle}
                      {entry.intakeLabel ? ` · ${entry.intakeLabel}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-sm text-slate-600">
                {copy.createFromApplication}
              </p>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                data-testid="admissions-institution"
                onChange={(event) => setInstitutionName(event.target.value)}
                placeholder={copy.institutionLabel}
                value={institutionName}
              />
              <input
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                data-testid="admissions-course"
                onChange={(event) => setCourseTitle(event.target.value)}
                placeholder={copy.courseLabel}
                value={courseTitle}
              />
              <input
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                onChange={(event) => setIntakeLabel(event.target.value)}
                placeholder={copy.intakeLabel}
                value={intakeLabel}
              />
            </div>
          )}
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              data-testid="admissions-create-submit"
              disabled={busy}
              onClick={() => submitCreate().catch(() => undefined)}
              type="button"
            >
              {copy.createTitle}
            </button>
            <button
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-slate-700"
              onClick={() => {
                onSelectedTargetChange?.(detail?.caseId ?? null);
                setCreating(false);
              }}
              type="button"
            >
              ✕
            </button>
          </div>
        </div>
      ) : null}

      {snapshot.loading ? (
        <p className="text-sm text-slate-500">{copy.loading}</p>
      ) : null}

      {snapshot.loading || snapshot.cases.length > 0 ? null : (
        <p className="rounded-lg bg-white p-2 text-sm text-slate-500">
          {copy.empty}
        </p>
      )}

      <div className="space-y-1">
        {snapshot.cases.map((entry) => (
          <button
            className={`w-full rounded-lg border px-2 py-1.5 text-left text-sm ${
              detail?.caseId === entry.caseId
                ? "border-slate-900 bg-white"
                : "border-slate-200 bg-white/60"
            }`}
            data-testid="admissions-case"
            disabled={
              busy ||
              snapshot.loading ||
              creating ||
              Boolean(exceptionText.trim())
            }
            key={entry.caseId}
            onClick={() => {
              if (onSelectedTargetChange?.(entry.caseId) === false) {
                return;
              }
              controller.open(projectId, entry.caseId).catch(() => undefined);
            }}
            type="button"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">
                {entry.institutionName}
                {entry.courseTitle ? ` · ${entry.courseTitle}` : ""}
              </span>
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                {label(copy.serviceMode, entry.serviceMode)}
              </span>
            </span>
            <span className="mt-0.5 block text-sm text-slate-600">
              {label(copy.origin, entry.originKind)} ·{" "}
              {label(copy.offerState, entry.journey.offerState)} ·{" "}
              {label(copy.coeState, entry.journey.coeState)}
            </span>
          </button>
        ))}
      </div>

      {detail ? (
        <div className="space-y-2" data-testid="admissions-detail">
          <div className="rounded-lg bg-white p-2 text-sm">
            <p className="font-semibold text-slate-900">
              {detail.institutionName}
              {detail.courseTitle ? ` · ${detail.courseTitle}` : ""}
            </p>
            <p className="text-sm text-slate-600">
              {label(copy.origin, detail.originKind)} ·{" "}
              {detail.intakeLabel ?? "—"}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              {(["self_service", "managed_service"] as const).map((mode) => (
                <button
                  className={`rounded-md px-2 py-1 text-sm font-semibold ${
                    detail.serviceMode === mode
                      ? "bg-slate-900 text-white"
                      : "border border-slate-300 bg-white text-slate-700"
                  } disabled:opacity-50`}
                  data-testid={`admissions-mode-${mode}`}
                  disabled={busy || detail.serviceMode === mode}
                  key={mode}
                  onClick={() =>
                    controller
                      .setServiceMode(projectId, detail, mode)
                      .then((error) => {
                        if (error === null) {
                          reportSuccess(detail.caseId, "details");
                        }
                      })
                      .catch(() => undefined)
                  }
                  type="button"
                >
                  {label(copy.serviceMode, mode)}
                </button>
              ))}
            </div>
            <p className="mt-1 text-sm leading-4 text-slate-600">
              {detail.serviceMode === "managed_service"
                ? copy.managedNotice
                : copy.selfNotice}
            </p>
          </div>

          <details
            className="rounded-lg bg-white p-3"
            data-testid="admissions-requirements"
          >
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">
              {copy.checklistHeading}
            </summary>
            <ul className="mt-1 space-y-1">
              {[...detail.requirements]
                .sort((first, second) => {
                  const order = [
                    "missing",
                    "conflicting",
                    "unverified",
                    "unknown",
                    "satisfied",
                    "not_applicable",
                  ];
                  return (
                    order.indexOf(first.status) - order.indexOf(second.status)
                  );
                })
                .map((requirement) => (
                  <li
                    className="flex items-center justify-between gap-2 text-sm"
                    key={requirement.code}
                  >
                    <span className="text-slate-700">
                      {copy.requirement[requirement.code] ??
                        copy.draftUnknownRequirement}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 ${statusTone(requirement.status)}`}
                    >
                      {copy.requirementStatus[requirement.status] ??
                        copy.requirementStatus.unknown}
                    </span>
                  </li>
                ))}
            </ul>
          </details>

          <div
            className="rounded-lg bg-white p-2"
            data-testid="admissions-draft"
          >
            {detail.preparation && draftEdits === null ? (
              <button
                className="mb-2 rounded-md border border-blue-700 px-3 py-2 text-sm font-semibold text-blue-900"
                data-testid="admissions-edit-open"
                disabled={busy || detail.preparation.stale}
                onClick={() => {
                  setDraftBase(detail);
                  setDraftEdits(
                    Object.fromEntries(
                      detail.preparation?.sections.map((section) => [
                        section.code,
                        section.text,
                      ]) ?? []
                    )
                  );
                }}
                type="button"
              >
                {locale.startsWith("zh")
                  ? "编辑准备草稿"
                  : "Edit preparation draft"}
              </button>
            ) : null}
            {draftEdits && detail.preparation ? (
              <section
                className="space-y-3 rounded-lg border border-blue-200 p-3"
                data-testid="admissions-edit-form"
              >
                <p className="text-sm">
                  {locale.startsWith("zh")
                    ? "请填写您所知道的情况。手动填写的信息由您提供，尚未经过独立核实。保存会创建新版本。"
                    : "Enter what you know. Your entries are customer-reported and have not been independently verified. Saving creates a new version."}
                </p>
                {detail.preparation.sections.map((section) => (
                  <label
                    className="block text-sm font-semibold"
                    key={section.code}
                  >
                    {(
                      {
                        application_summary: locale.startsWith("zh")
                          ? "申请摘要"
                          : "Application summary",
                        academic_background: locale.startsWith("zh")
                          ? "学术背景"
                          : "Academic background",
                        english_proficiency: locale.startsWith("zh")
                          ? "英语水平"
                          : "English proficiency",
                        financial_capacity: locale.startsWith("zh")
                          ? "资金准备"
                          : "Financial preparation",
                        study_purpose: locale.startsWith("zh")
                          ? "学习目的"
                          : "Study purpose",
                        provider_requirements: locale.startsWith("zh")
                          ? "院校要求（待核实）"
                          : "Institution requirements (unverified)",
                        next_steps: locale.startsWith("zh")
                          ? "待准备材料"
                          : "Outstanding materials",
                      } as Record<string, string>
                    )[section.code] ?? section.code}
                    <textarea
                      className="mt-1 block min-h-20 w-full rounded-md border border-slate-300 p-2 font-normal"
                      data-testid={`admissions-edit-${section.code}`}
                      maxLength={600}
                      onChange={(event) =>
                        setDraftEdits({
                          ...draftEdits,
                          [section.code]: event.target.value,
                        })
                      }
                      value={draftEdits[section.code] ?? ""}
                    />
                  </label>
                ))}
                <div className="flex gap-2">
                  <button
                    className="rounded bg-blue-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    data-testid="admissions-edit-save"
                    disabled={
                      busy ||
                      !draftBase?.preparation?.sections.some(
                        (section) => draftEdits[section.code] !== section.text
                      )
                    }
                    onClick={async () => {
                      const edits =
                        draftBase?.preparation?.sections
                          .filter(
                            (section) =>
                              draftEdits[section.code] !== section.text
                          )
                          .map((section) => ({
                            code: section.code,
                            text: draftEdits[section.code] ?? "",
                          })) ?? [];
                      const error = await controller.savePreparationEdits(
                        projectId,
                        draftBase ?? detail,
                        edits
                      );
                      if (error === null) {
                        setDraftEdits(null);
                        setDraftBase(null);
                        reportSuccess(detail.caseId, "preparation");
                      }
                    }}
                    type="button"
                  >
                    {locale.startsWith("zh")
                      ? "保存为新版本"
                      : "Save as new version"}
                  </button>
                  <button
                    className="rounded border px-3 py-2 text-sm"
                    disabled={busy}
                    onClick={() => {
                      setDraftEdits(null);
                      setDraftBase(null);
                    }}
                    type="button"
                  >
                    {locale.startsWith("zh") ? "取消编辑" : "Cancel editing"}
                  </button>
                </div>
              </section>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                {copy.draftHeading}
              </p>
              <div className="flex gap-1">
                <button
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
                  data-testid="admissions-prepare"
                  disabled={busy || draftEdits !== null}
                  onClick={() =>
                    controller
                      .prepare(projectId, detail)
                      .then((error) => {
                        if (error === null) {
                          reportSuccess(detail.caseId, "preparation");
                        }
                      })
                      .catch(() => undefined)
                  }
                  type="button"
                >
                  {detail.preparationStale
                    ? locale.startsWith("zh")
                      ? "重新生成草稿"
                      : "Regenerate draft"
                    : copy.draftHeading}
                </button>
                <button
                  className="rounded-md bg-slate-900 px-2 py-1 text-sm font-semibold text-white disabled:opacity-50"
                  data-testid="admissions-confirm"
                  disabled={
                    busy ||
                    draftEdits !== null ||
                    !detail.preparation ||
                    detail.preparation.stale ||
                    detail.preparation.confirmedAt !== null
                  }
                  onClick={() =>
                    controller
                      .confirmPreparation(projectId, detail)
                      .then((error) => {
                        if (error === null) {
                          reportSuccess(detail.caseId, "preparation");
                        }
                      })
                      .catch(() => undefined)
                  }
                  type="button"
                >
                  {copy.confirmDraft}
                </button>
              </div>
            </div>
            {detail.preparation ? (
              <output className="block text-sm text-slate-700">
                {locale.startsWith("zh")
                  ? `当前第 ${detail.preparation.version} 版`
                  : `Current version ${detail.preparation.version}`}
              </output>
            ) : null}
            {snapshot.pendingAction === "prepare" ? (
              <output className="block">
                {locale.startsWith("zh")
                  ? "正在根据当前资料生成草稿…"
                  : "Preparing a draft from current information…"}
              </output>
            ) : null}
            <p className="mt-1 text-sm leading-4 text-amber-900">
              {detail.preparationStale
                ? copy.staleNotice
                : detail.preparation?.confirmedAt
                  ? copy.confirmedNotice
                  : copy.provisionalNotice}
            </p>
            {detail.reviewedInformation?.length ? (
              <details className="mt-2 rounded border border-blue-200 bg-blue-50 p-2">
                <summary className="cursor-pointer text-sm font-semibold">
                  {locale.startsWith("zh")
                    ? "已核对的学历与英语资料"
                    : "Reviewed education and English information"}
                </summary>
                <p className="text-sm">
                  {locale.startsWith("zh")
                    ? "以下是关联学校申请的当前支持材料中您已核对的资料。院校尚未核实这些内容。"
                    : "These are the details you reviewed from current supporting materials on the linked School Application. They have not been verified by the institution."}
                </p>
                <ul className="mt-1 space-y-1 text-sm">
                  {detail.reviewedInformation.map(
                    ({ key, value, document }) => (
                      <li
                        key={`${document.versionId}:${document.ordinal}:${key}:${value}`}
                      >
                        <strong>
                          {
                            interpretationFieldLabels[key][
                              locale.startsWith("zh") ? 1 : 0
                            ]
                          }
                        </strong>{" "}
                        · {value}
                        {document.displayName ? (
                          <span className="block text-xs text-slate-600">
                            {document.displayName}
                          </span>
                        ) : null}
                      </li>
                    )
                  )}
                </ul>
              </details>
            ) : null}
            {detail.preparation ? (
              <details className="mt-2 space-y-1">
                <summary className="cursor-pointer font-semibold">
                  {locale.startsWith("zh")
                    ? "查看草稿正文与尚缺资料"
                    : "Read the draft and outstanding information"}
                </summary>
                {(() => {
                  /**
                   * Correction 3: the stored M5.2 body is immutable English. Chinese
                   * locale renders an equivalent deterministic-template view; assisted
                   * or unknown prose is shown as stored and explicitly marked. The
                   * stored English text stays reachable for every section.
                   */
                  const view = presentAdmissionsDraft({
                    assistKind: detail.preparation.assistKind,
                    copy: {
                      assistedNotice: copy.draftAssistedNotice,
                      outstandingEmpty: copy.draftOutstandingEmpty,
                      outstandingHeading: copy.draftOutstandingHeading,
                      requirement: copy.requirement,
                      requirementStatus: copy.requirementStatus,
                      section: copy.section,
                      sectionOther: copy.draftSectionOther,
                      storedOriginalLabel: copy.draftStoredOriginalLabel,
                      template: copy.draftTemplate,
                      unknownRequirement: copy.draftUnknownRequirement,
                      viewNotice: copy.draftViewNotice,
                    },
                    courseTitle: detail.courseTitle,
                    institutionName: detail.institutionName,
                    intakeLabel: detail.intakeLabel,
                    locale: locale === "zh-CN" ? "zh-CN" : "en",
                    requirements: detail.requirements,
                    sections: detail.preparation.sections,
                  });
                  return (
                    <>
                      {view.notice ? (
                        <p className="rounded bg-slate-50 px-2 py-1 text-[11px] leading-4 text-slate-600">
                          {view.notice}
                        </p>
                      ) : null}
                      {view.sections.map((section) => (
                        <div key={section.code}>
                          <p className="text-sm font-semibold text-slate-800">
                            {section.heading}
                          </p>
                          <p className="text-sm leading-4 text-slate-600">
                            {section.body}
                          </p>
                          {section.code === "next_steps" &&
                          view.outstanding.length > 0 ? (
                            <ul
                              className="mt-0.5 space-y-0.5"
                              data-testid="admissions-draft-outstanding"
                            >
                              {view.outstanding.map((item) => (
                                <li
                                  className="text-sm leading-4 text-slate-700"
                                  data-testid={`admissions-draft-outstanding-${item.code}`}
                                  key={item.code}
                                  title={item.unknown ? item.code : undefined}
                                >
                                  · {item.label}
                                  {item.statusLabel
                                    ? ` · ${item.statusLabel}`
                                    : null}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {section.code === "next_steps" &&
                          view.outstanding.length === 0 ? (
                            <p className="text-sm text-slate-600">
                              {view.outstandingEmpty}
                            </p>
                          ) : null}
                          {section.bodyDiffersFromStored ? (
                            <details className="mt-0.5">
                              <summary className="cursor-pointer text-[11px] font-semibold text-slate-500">
                                {view.storedOriginalLabel}
                              </summary>
                              <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                                {section.storedText}
                              </p>
                            </details>
                          ) : null}
                        </div>
                      ))}
                    </>
                  );
                })()}
              </details>
            ) : null}
          </div>
        </div>
      ) : null}

      {detail ? (
        <div className="space-y-2">
          <div className="rounded-lg bg-white p-2">
            <p className="text-sm font-semibold text-slate-900">
              {copy.offerHeading}
            </p>
            {detail.offer ? (
              renderOutcome(detail.offer, [
                "start_review",
                "accept",
                "decline",
                "defer",
                "expire",
              ])
            ) : (
              <p className="text-sm text-slate-600">
                {label(copy.offerState, detail.journey.offerState)}
              </p>
            )}
            <button
              className="mt-1 rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
              data-testid="admissions-record-offer"
              disabled={busy}
              onClick={() =>
                controller
                  .recordOffer(projectId, detail)
                  .then((error) => {
                    if (error === null) {
                      reportSuccess(detail.caseId, "evidence");
                    }
                  })
                  .catch(() => undefined)
              }
              type="button"
            >
              {copy.recordOffer}
            </button>
            {snapshot.documents.length > 0 ? (
              <button
                className="mt-1 ml-1 rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
                data-testid="admissions-record-offer-document"
                disabled={busy || selectedDocumentId.length === 0}
                onClick={() =>
                  controller
                    .recordOffer(projectId, detail, {
                      evidenceReferenceId: selectedDocumentId,
                    })
                    .catch(() => undefined)
                }
                type="button"
              >
                {copy.recordWithDocument}
              </button>
            ) : null}
          </div>

          <div className="rounded-lg bg-white p-2">
            <p className="text-sm font-semibold text-slate-900">
              {copy.coeHeading}
            </p>
            {detail.coe ? (
              renderOutcome(detail.coe, [])
            ) : (
              <p className="text-sm text-slate-600">
                {label(copy.coeState, detail.journey.coeState)}
              </p>
            )}
            <p className="mt-1 text-sm leading-4 text-slate-600">
              {copy.evidenceNotice}
            </p>
            {snapshot.documents.length > 0 ? (
              <label className="mt-1 block text-sm font-medium text-slate-700">
                {copy.selectDocumentLabel}
                <select
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  data-testid="admissions-document"
                  onChange={(event) =>
                    setSelectedDocumentId(event.target.value)
                  }
                  value={selectedDocumentId}
                >
                  <option value="">{copy.selectDocumentPlaceholder}</option>
                  {snapshot.documents.map((entry, index) => (
                    <option key={entry.referenceId} value={entry.referenceId}>
                      {entry.label ??
                        (locale.startsWith("zh")
                          ? `早期文件 ${index + 1} · 版本 ${entry.version}`
                          : `Earlier document ${index + 1} · Version ${entry.version}`)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="mt-1 text-sm text-slate-500">
                {snapshot.documentsUnavailable
                  ? copy.documentsUnavailable
                  : copy.documentsEmpty}
              </p>
            )}
            <button
              className="mt-1 rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
              data-testid="admissions-record-coe"
              disabled={busy}
              onClick={() =>
                controller
                  .recordCoe(projectId, detail)
                  .then((error) => {
                    if (error === null) {
                      reportSuccess(detail.caseId, "evidence");
                    }
                  })
                  .catch(() => undefined)
              }
              type="button"
            >
              {copy.recordCoe}
            </button>
            {snapshot.documents.length > 0 ? (
              <button
                className="mt-1 ml-1 rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
                data-testid="admissions-record-coe-document"
                disabled={busy || selectedDocumentId.length === 0}
                onClick={() =>
                  controller
                    .recordCoe(projectId, detail, {
                      evidenceReferenceId: selectedDocumentId,
                    })
                    .catch(() => undefined)
                }
                type="button"
              >
                {copy.recordWithDocument}
              </button>
            ) : null}
          </div>

          {detail.serviceMode === "self_service" ? (
            <div className="rounded-lg bg-white p-2">
              <p className="text-sm font-semibold text-slate-900">
                {copy.externalActionHeading}
              </p>
              <p className="mt-1 text-sm leading-4 text-slate-600">
                {copy.externalActionNotice}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <select
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                  data-testid="admissions-external-action-kind"
                  onChange={(event) => setExternalAction(event.target.value)}
                  value={externalAction}
                >
                  {Object.keys(copy.externalAction).map((key) => (
                    <option key={key} value={key}>
                      {copy.externalAction[key]}
                    </option>
                  ))}
                </select>
                <button
                  className="rounded-md bg-slate-900 px-2 py-1 text-sm font-semibold text-white disabled:opacity-50"
                  data-testid="admissions-external-action"
                  disabled={busy}
                  onClick={() =>
                    controller
                      .recordExternalAction(projectId, detail, externalAction)
                      .catch(() => undefined)
                  }
                  type="button"
                >
                  {copy.recordExternalAction}
                </button>
              </div>
              <ul className="mt-1 space-y-0.5">
                {detail.externalActions.map((action) => (
                  <li className="text-sm text-slate-600" key={action.actionId}>
                    {label(copy.externalAction, action.actionKind)} ·{" "}
                    {action.performedOn}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="rounded-lg bg-white p-2">
            <p className="text-sm font-semibold text-slate-900">
              {copy.exceptionHeading}
            </p>
            <p className="mt-1 text-sm leading-4 text-slate-600">
              {copy.exceptionNotice}
            </p>
            {detail.exception ? (
              <p
                className="text-sm text-slate-700"
                data-testid="admissions-exception-state"
              >
                {detail.exception.state}
                {detail.exception.authorityReference
                  ? ` · ${detail.exception.authorityReference}`
                  : ""}
              </p>
            ) : null}
            <div className="mt-1 flex flex-col gap-1 sm:flex-row">
              <input
                className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm"
                data-testid="admissions-exception-input"
                onChange={(event) => setExceptionText(event.target.value)}
                placeholder={copy.claimException}
                value={exceptionText}
              />
              <button
                className="rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
                data-testid="admissions-claim-exception"
                disabled={busy || exceptionText.trim().length === 0}
                onClick={() => {
                  controller
                    .claimException(projectId, detail, exceptionText)
                    .then((error) => {
                      if (error === null) {
                        setExceptionText("");
                      }
                    })
                    .catch(() => undefined);
                }}
                type="button"
              >
                {copy.claimException}
              </button>
            </div>
          </div>

          {detail.serviceMode === "managed_service" ? (
            <div className="rounded-lg bg-white p-2">
              <p className="text-sm font-semibold text-slate-900">
                {copy.readinessHeading}
              </p>
              <p
                className="text-sm text-slate-700"
                data-testid="admissions-readiness"
              >
                {label(copy.readinessStatus, detail.managedReadiness.status)}
              </p>
              <p className="mt-1 text-sm leading-4 text-slate-600">
                {copy.submissionNotice}
              </p>
              <button
                className="mt-1 rounded-md bg-slate-900 px-2 py-1 text-sm font-semibold text-white disabled:opacity-50"
                data-testid="admissions-evaluate-readiness"
                disabled={busy}
                onClick={() =>
                  controller
                    .evaluateReadiness(projectId, detail)
                    .catch(() => undefined)
                }
                type="button"
              >
                {copy.evaluateReadiness}
              </button>
            </div>
          ) : null}

          <details className="rounded-lg bg-white p-2">
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">
              {locale.startsWith("zh")
                ? "其他入学准备事项"
                : "Other Admissions preparation items"}
            </summary>
            <ul className="mt-1 list-disc pl-4">
              {detail.nextStepCodes.map((step) =>
                copy.nextStep[step] ? (
                  <li className="text-sm text-slate-700" key={step}>
                    {copy.nextStep[step]}
                  </li>
                ) : null
              )}
            </ul>
          </details>

          <div className="rounded-lg bg-slate-900/5 p-2">
            <p className="text-sm font-semibold text-slate-900">
              {copy.disclosuresHeading}
            </p>
            <ul className="mt-1 space-y-0.5">
              {detail.disclosures.map((code) => (
                <li className="text-sm text-slate-700" key={code}>
                  {label(copy.disclosure, code)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}
