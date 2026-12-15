"use client";

import { notifySavedStep } from "./student-500-check-result";
import {
  AlertTriangle,
  BookOpenCheck,
  ClipboardList,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useSession } from "next-auth/react";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ReviewedProjectInformation } from "@/components/reviewed-project-information";
import { Student500DeepPreparationSection } from "@/components/student-500-deep-preparation-section";
import { Student500PreparationSection } from "@/components/student-500-preparation-section";
import { SubmissionAuthorizationSection } from "@/components/submission-authorization-section";
import { SubmissionPackageSection } from "@/components/submission-package-section";
import type { ReviewedDocumentField } from "@/lib/project-documents/interpretation";
import { parseDocumentDate } from "@/lib/project-facts/extraction";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import { projectApplicationPanelKey } from "@/lib/workspace/application-panel-key";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import {
  createStudent500Controller,
  draftFromStudent500Context,
  EMPTY_STUDENT_500_DRAFT,
  type LinkableSchoolApplication,
  loadLinkableSchoolApplications,
  type Student500ApplicationDetail,
  type Student500ApplicationSummary,
  type Student500Draft,
  type Student500ErrorKind,
  type Student500RequirementView,
} from "@/lib/workspace/student-500";
import type { WorkspaceCopy } from "@/lib/workspace-copy";
import {
  type Student500FileUpload,
  type Student500StepRead,
  Student500StepWorkspace,
} from "./student-500-step-workspace";
import {
  useStudentWorkingDraft,
  WorkingDraftStatus,
} from "./student-500-working-draft";

function ageBandOnDate(birthDate: string, asOfDate: string | null) {
  const birth = parseDocumentDate(birthDate);
  const date = asOfDate && parseDocumentDate(asOfDate);
  if (!birth || !date || birth > date) {
    return null;
  }
  const age =
    Number(date.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    (date.slice(5) < birth.slice(5) ? 1 : 0);
  return age < 18 ? ("under_18" as const) : ("adult" as const);
}

type CustomerStatement = { id: string; text: string };

function reviewedStudent500Field(
  field: ReviewedDocumentField,
  draft: Student500Draft,
  zh: boolean
) {
  if (field.key === "birth_date") {
    const age = ageBandOnDate(field.value, draft.asOfDate);
    return (
      age && {
        destination: "applicantAgeBand" as const,
        label: zh ? "申请人年龄范围" : "Applicant age band",
        proposed:
          age === "adult"
            ? zh
              ? "18 岁及以上"
              : "18 or older"
            : zh
              ? "未满 18 岁"
              : "Under 18",
        value: age,
      }
    );
  }
  if (field.key === "english_test" || field.key === "english_overall") {
    return {
      destination: "englishEvidence" as const,
      label: zh ? "英语材料" : "English evidence",
      proposed: zh ? "自报持有" : "Reported held",
      value: "reported_held" as const,
    };
  }
  if (field.key === "available_funds") {
    return {
      destination: "financialEvidence" as const,
      label: zh ? "财务材料" : "Financial evidence",
      proposed: zh ? "自报持有" : "Reported held",
      value: "reported_held" as const,
    };
  }
  return null;
}

function Student500ReviewedInformation({
  projectId,
  locale,
  draft,
  onChange,
  statements,
}: {
  projectId: string;
  locale: string;
  draft: Student500Draft;
  onChange: Dispatch<SetStateAction<Student500Draft>>;
  statements?: readonly CustomerStatement[];
}) {
  const zh = locale.startsWith("zh");
  const statusLabel = (value: string) =>
    ({
      adult: zh ? "18 岁及以上" : "18 or older",
      under_18: zh ? "未满 18 岁" : "Under 18",
      reported_held: zh ? "自报持有" : "Reported held",
      reported_not_held: zh ? "自报尚未持有" : "Reported not held",
    })[value] ?? value;
  return (
    <ReviewedProjectInformation
      apply={(fields) =>
        onChange((current) => {
          const updated = { ...current };
          for (const field of fields) {
            const match = reviewedStudent500Field(field, updated, zh);
            if (match && updated[match.destination] === "unknown") {
              Object.assign(updated, { [match.destination]: match.value });
            }
          }
          return updated;
        })
      }
      fieldKeys={[
        "applicant_name",
        "birth_date",
        "education_institution",
        "qualification",
        "academic_average",
        "english_overall",
        "english_test",
        "english_listening",
        "english_reading",
        "english_writing",
        "english_speaking",
        "available_funds",
        "sponsor_relationship",
        "funds_source",
        "tuition_budget",
        "residence",
      ]}
      locale={locale}
      mapping={(field) => {
        const match = reviewedStudent500Field(field, draft, zh);
        return match
          ? {
              ...match,
              existing:
                draft[match.destination] === "unknown"
                  ? null
                  : statusLabel(draft[match.destination]),
            }
          : null;
      }}
      projectId={projectId}
      statements={statements}
    />
  );
}

/**
 * Phase 13 M6.1 Student 500 application preparation panel.
 *
 * Rendered in the Project main area. Everything it shows comes from the server:
 * the persisted applicant context, the preliminary requirement assessments with
 * their source-verification state, the missing information, and exactly one
 * suggested next step. It never computes eligibility, verification, progress or
 * approval, and an archived record is read-only.
 */

type PanelCopy = WorkspaceCopy["student500"];

function errorMessage(
  error: Student500ErrorKind | null,
  copy: PanelCopy
): string | null {
  switch (error) {
    case null:
      return null;
    case "authentication_required":
      return copy.errorAuthenticationRequired;
    case "not_found":
      return copy.errorNotFound;
    case "state_changed":
      return copy.errorStateChanged;
    case "limit_reached":
      return copy.errorLimit;
    case "invalid_request":
      return copy.errorInvalid;
    case "unavailable":
      return copy.errorUnavailable;
    default:
      return copy.errorRequestFailed;
  }
}

function lookup(
  map: Record<string, string>,
  key: string | null,
  fallback: string
): string {
  if (!key) {
    return fallback;
  }
  return map[key] ?? key;
}

function SelectField({
  label,
  testId,
  value,
  options,
  onChange,
}: {
  label: string;
  testId: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-medium text-slate-600">
      {label}
      <select
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[15px] text-slate-900"
        data-testid={testId}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const student500WorkingForms = new Map<
  string,
  {
    creating: boolean;
    createDraft: Student500Draft;
    editing: boolean;
    editDraft: Student500Draft;
    editApplicationId: string | null;
    editRevision: number | null;
    editStep: Student500WorkspaceStep | undefined;
  }
>();

const scopedCircumstanceDrafts = new Map<
  string,
  { draft: Student500Draft; revision: number }
>();
function scopedCircumstanceKey(
  owner: string | null,
  applicationId: string | null,
  step: Student500WorkspaceStep | undefined
) {
  return owner && applicationId && step
    ? JSON.stringify([owner, applicationId, step])
    : null;
}

export function Student500Panel({
  copy,
  projectId,
  enabled = false,
  initialTargetId = null,
  onChanged,
  onDirtyChange,
  onSelectedTargetChange,
  onSaved,
  customerStatements,
  workflowStep,
  onOpenFiles,
  onOpenTask,
  fileUpload,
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
  customerStatements?: readonly CustomerStatement[];
  workflowStep?: Student500WorkspaceStep;
  onOpenFiles?: () => void;
  onOpenTask?: (step: Student500WorkspaceStep, applicationId: string) => void;
  fileUpload?: Student500FileUpload;
  locale?: string;
}) {
  const key = `${projectId}:${enabled ? "on" : "off"}:${initialTargetId ?? "new"}`;
  return (
    <Student500PanelInstance
      copy={copy}
      customerStatements={customerStatements}
      enabled={enabled}
      fileUpload={fileUpload}
      initialTargetId={initialTargetId}
      key={key}
      locale={locale}
      onChanged={onChanged}
      onDirtyChange={onDirtyChange}
      onOpenFiles={onOpenFiles}
      onOpenTask={onOpenTask}
      onSaved={onSaved}
      onSelectedTargetChange={onSelectedTargetChange}
      projectId={projectId}
      workflowStep={workflowStep}
    />
  );
}

export type Student500LinkState = "idle" | "loading" | "loaded" | "error";

/**
 * Authorized School Application selector.
 *
 * The options come from the existing M5.1 Project-scoped list endpoint, which only
 * returns the caller's own applications in this Project, so the customer can only
 * pick a record they are already authorized to see. There is deliberately no
 * free-text id field: the server re-authorizes the chosen id on save as well.
 */
export function SchoolApplicationLinkField({
  copy,
  draft,
  idPrefix,
  links,
  linkState,
  onChange,
  onLoadLinks,
}: {
  copy: PanelCopy;
  draft: Student500Draft;
  idPrefix: string;
  links: readonly LinkableSchoolApplication[];
  linkState: Student500LinkState;
  onChange: (draft: Student500Draft) => void;
  onLoadLinks: () => void;
}) {
  const visible =
    draft.entryRoute === "school_application_in_progress" ||
    draft.schoolApplicationId !== null;
  if (!visible) {
    return null;
  }
  const options = new Set(links.map((link) => link.schoolApplicationId));
  // A previously saved link that is no longer in the authorized list must stay
  // visible (and removable) instead of silently disappearing or being rewritten.
  const staleSelection =
    draft.schoolApplicationId !== null &&
    !options.has(draft.schoolApplicationId);

  return (
    <div
      className="space-y-1 rounded-lg border border-slate-200 p-2 sm:col-span-2"
      data-testid={`${idPrefix}-school-application-field`}
    >
      <label className="block text-sm font-medium text-slate-600">
        {copy.schoolApplicationLabel}
        <select
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[15px] text-slate-900 disabled:bg-slate-100"
          data-testid={`${idPrefix}-school-application`}
          disabled={linkState === "loading" || links.length === 0}
          onChange={(event) =>
            onChange({
              ...draft,
              schoolApplicationId: event.target.value || null,
            })
          }
          value={draft.schoolApplicationId ?? ""}
        >
          <option value="">{copy.linkNoneOption}</option>
          {links.map((link) => (
            <option
              key={link.schoolApplicationId}
              value={link.schoolApplicationId}
            >
              {`${link.institutionName} · ${link.courseTitle}`}
            </option>
          ))}
          {staleSelection ? (
            <option value={draft.schoolApplicationId as string}>
              {copy.linkedSchoolUnavailable}
            </option>
          ) : null}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-semibold text-slate-700 disabled:opacity-50"
          data-testid={`${idPrefix}-school-application-load`}
          disabled={linkState === "loading"}
          onClick={onLoadLinks}
          type="button"
        >
          {linkState === "loading" ? copy.linkLoading : copy.linkLoad}
        </button>
        <span className="text-[11px] leading-4 text-slate-500">
          {copy.schoolApplicationHint}
        </span>
      </div>
      {linkState === "error" ? (
        <p className="text-[11px] text-red-700" role="alert">
          {copy.linkError}
        </p>
      ) : null}
      {linkState === "loaded" && links.length === 0 ? (
        <p className="text-[11px] text-amber-900">{copy.linkEmpty}</p>
      ) : null}
      {draft.entryRoute === "school_application_in_progress" &&
      draft.schoolApplicationId === null ? (
        <p className="text-[11px] text-amber-900">{copy.linkRequired}</p>
      ) : null}
    </div>
  );
}

/**
 * Phase 13 M9-A final UX correction 2 — the create/edit context form.
 *
 * The authorized `SchoolApplicationLinkField` is mounted here (it previously existed but
 * was never rendered, so the customer could not select an M5.1 application). Exported so
 * the offline regression test can prove the selector is present, Project-scoped and
 * truthfully degraded without a browser.
 */
export function Student500DraftForm({
  copy,
  draft,
  idPrefix,
  linkState,
  links,
  onChange,
  onLoadLinks,
  scope = "all",
}: {
  scope?: "all" | "entry" | "planning" | "identity";
  copy: PanelCopy;
  draft: Student500Draft;
  idPrefix: string;
  linkState: Student500LinkState;
  links: readonly LinkableSchoolApplication[];
  onLoadLinks: () => void;
  onChange: (draft: Student500Draft) => void;
}) {
  function toggleFlag(flag: string) {
    const exists = draft.historyFlags.some((entry) => entry.flag === flag);
    onChange({
      ...draft,
      historyFlags: exists
        ? draft.historyFlags.filter((entry) => entry.flag !== flag)
        : [...draft.historyFlags, { flag, reportedOn: null }],
    });
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {scope === "all" || scope === "entry" ? (
        <>
          <SelectField
            label={copy.entryRouteLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                entryRoute:
                  value === ""
                    ? null
                    : (value as Student500Draft["entryRoute"]),
              })
            }
            options={{ "": copy.optionalHint, ...copy.entryRoute }}
            testId={`${idPrefix}-entry-route`}
            value={draft.entryRoute ?? ""}
          />
          {/*
        Phase 13 M9-A final UX correction 2 — the authorized M5.1 School Application
        selector, mounted in both the create and edit form. It only appears for the
        in-progress study route (or when a link is already saved), offers only records
        this actor may already see in this Project, and the server re-authorizes the
        chosen id on save. No second association store, and no Offer/CoE claim.
      */}
          <SchoolApplicationLinkField
            copy={copy}
            draft={draft}
            idPrefix={idPrefix}
            linkState={linkState}
            links={links}
            onChange={onChange}
            onLoadLinks={onLoadLinks}
          />
        </>
      ) : null}
      {scope === "all" || scope === "planning" ? (
        <SelectField
          label={copy.applicationPlaceLabel}
          onChange={(value) =>
            onChange({
              ...draft,
              applicationPlace: value as Student500Draft["applicationPlace"],
            })
          }
          options={copy.applicationPlace}
          testId={`${idPrefix}-application-place`}
          value={draft.applicationPlace}
        />
      ) : null}
      {scope === "all" ? (
        <SelectField
          label={copy.coeStatusLabel}
          onChange={(value) =>
            onChange({
              ...draft,
              coeStatus: value as Student500Draft["coeStatus"],
            })
          }
          options={copy.coeStatus}
          testId={`${idPrefix}-coe-status`}
          value={draft.coeStatus}
        />
      ) : null}
      {scope === "all" || scope === "identity" ? (
        <>
          <SelectField
            label={copy.ageBandLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                applicantAgeBand: value as Student500Draft["applicantAgeBand"],
              })
            }
            options={copy.ageBand}
            testId={`${idPrefix}-age-band`}
            value={draft.applicantAgeBand}
          />
          <SelectField
            label={copy.dependantsLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                dependants: value as Student500Draft["dependants"],
              })
            }
            options={copy.dependants}
            testId={`${idPrefix}-dependants`}
            value={draft.dependants}
          />
        </>
      ) : null}
      {scope === "all" ? (
        <>
          <SelectField
            label={copy.englishLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                englishEvidence: value as Student500Draft["englishEvidence"],
              })
            }
            options={copy.evidenceStatus}
            testId={`${idPrefix}-english`}
            value={draft.englishEvidence}
          />
          <SelectField
            label={copy.financialLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                financialEvidence:
                  value as Student500Draft["financialEvidence"],
              })
            }
            options={copy.evidenceStatus}
            testId={`${idPrefix}-financial`}
            value={draft.financialEvidence}
          />
          <SelectField
            label={copy.oshcLabel}
            onChange={(value) =>
              onChange({
                ...draft,
                oshcEvidence: value as Student500Draft["oshcEvidence"],
              })
            }
            options={copy.evidenceStatus}
            testId={`${idPrefix}-oshc`}
            value={draft.oshcEvidence}
          />
        </>
      ) : null}
      {scope === "all" || scope === "planning" ? (
        <>
          <label className="block text-sm font-medium text-slate-600">
            {copy.asOfDateLabel}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-[15px] text-slate-900"
              data-testid={`${idPrefix}-as-of-date`}
              onChange={(event) =>
                onChange({ ...draft, asOfDate: event.target.value || null })
              }
              type="date"
              value={draft.asOfDate ?? ""}
            />
            <span className="mt-1 block text-sm text-slate-500">
              {copy.asOfDateHint}
            </span>
          </label>
          <label className="block text-sm font-medium text-slate-600">
            {copy.currentVisaLabel}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-[15px] text-slate-900"
              data-testid={`${idPrefix}-current-visa`}
              maxLength={128}
              onChange={(event) =>
                onChange({
                  ...draft,
                  currentVisaSubclass: event.target.value || null,
                })
              }
              value={draft.currentVisaSubclass ?? ""}
            />
            <span className="mt-1 block text-sm text-slate-500">
              {copy.currentVisaHint}
            </span>
          </label>
          <div className="space-y-1 rounded-lg border border-slate-200 p-2 sm:col-span-2">
            <SelectField
              label={copy.historyDeclarationLabel}
              onChange={(value) =>
                onChange({
                  ...draft,
                  historyDeclaration:
                    value as Student500Draft["historyDeclaration"],
                  historyFlags:
                    value === "declared_some" ? draft.historyFlags : [],
                })
              }
              options={copy.historyDeclaration}
              testId={`${idPrefix}-history-declaration`}
              value={draft.historyDeclaration}
            />
            {draft.historyDeclaration === "declared_some" ? (
              <fieldset className="mt-1">
                <legend className="text-sm font-medium text-slate-600">
                  {copy.historyFlagsLabel}
                </legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {Object.entries(copy.historyFlag).map(([flag, label]) => (
                    <label
                      className="flex items-center gap-1 text-sm text-slate-700"
                      key={flag}
                    >
                      <input
                        checked={draft.historyFlags.some(
                          (entry) => entry.flag === flag
                        )}
                        data-testid={`${idPrefix}-history-flag-${flag}`}
                        onChange={() => toggleFlag(flag)}
                        type="checkbox"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

function RequirementRow({
  copy,
  requirement,
}: {
  copy: PanelCopy;
  requirement: Student500RequirementView;
}) {
  return (
    <li
      className="rounded-lg border border-slate-200 bg-white p-2"
      data-testid={`student500-requirement-${requirement.requirementKey}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-sm font-semibold text-slate-900">
          {lookup(
            copy.requirementLabels,
            requirement.requirementKey,
            requirement.requirementKey
          )}
        </span>
        <span className="flex flex-wrap gap-1 text-[11px]">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
            {lookup(
              copy.requirementStatus,
              requirement.status,
              requirement.status
            )}
          </span>
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
            {lookup(
              copy.sourceVerification,
              requirement.sourceVerification,
              requirement.sourceVerification
            )}
          </span>
          {requirement.evidencePreparation === "not_applicable" ? null : (
            <span className="rounded bg-slate-50 px-1.5 py-0.5 text-slate-600">
              {lookup(
                copy.evidencePreparation,
                requirement.evidencePreparation,
                requirement.evidencePreparation
              )}
            </span>
          )}
          {requirement.humanReviewRequired ? (
            <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-red-900">
              <AlertTriangle aria-hidden="true" className="size-3" />
              {copy.humanReviewHeading}
            </span>
          ) : null}
        </span>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px] leading-4 text-slate-600">
        {requirement.sources.map((source) => (
          <li key={source.sourceId}>
            <span className="font-medium text-slate-700">
              {lookup(
                copy.sourceAuthority,
                source.authorityClass,
                source.authorityClass
              )}
            </span>
            {" · "}
            {source.instrumentTitle}
            {" — "}
            {source.provisionLocator}
            {source.officialUrl ? (
              <>
                {" · "}
                <a
                  className="text-blue-800 underline"
                  href={source.officialUrl}
                  rel="noreferrer noopener"
                  target="_blank"
                >
                  {copy.sourceOpen}
                </a>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-slate-500">
        {copy.sourcePendingNotice}
      </p>
    </li>
  );
}

function ScreeningView({
  copy,
  detail,
  locale,
}: {
  copy: PanelCopy;
  detail: Student500ApplicationDetail;
  locale: string;
}) {
  const screening = detail.screening;
  const zh = locale.startsWith("zh");
  const unavailableLabel = zh ? "暂无详细说明" : "Details unavailable";
  const inputOrder = [
    "study_evidence_route",
    "linked_school_application",
    "application_place",
    "applicant_age_band",
    "as_of_date",
    "current_visa_subclass",
    "immigration_history",
    "financial_evidence",
    "english_evidence",
    "oshc_evidence",
    "dependants",
  ];
  const missingInput = [...screening.missingFactCodes].sort(
    (left, right) => inputOrder.indexOf(left) - inputOrder.indexOf(right)
  );
  return (
    <section className="space-y-2" data-testid="student500-screening">
      <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-700">
        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-900">
          {lookup(
            copy.preparationState,
            screening.preparationState,
            screening.preparationState
          )}
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5">
          {copy.countApplicable}: {screening.counts.applicable}
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5">
          {copy.countConditional}: {screening.counts.conditional}
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5">
          {copy.countNotApplicable}: {screening.counts.notApplicable}
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5">
          {copy.countUnknown}: {screening.counts.unknown}
        </span>
      </div>

      <details
        className="space-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        data-testid="student500-legal-source-status"
      >
        <summary className="cursor-pointer font-semibold">
          {copy.legalSourceHeading}
        </summary>
        <p data-testid="student500-next-action">
          {copy.nextActionHeading}:{" "}
          {lookup(copy.nextAction, screening.nextAction, unavailableLabel)}
        </p>
        <p data-testid="student500-legal-source-as-of">
          {copy.legalSourceAsOfLabel}: {screening.asOfDate ?? "—"}
        </p>
        {screening.legalSourceTransitionNote ? (
          <p className="text-amber-800">
            {screening.legalSourceTransitionNote}
          </p>
        ) : null}
        <div
          className="space-y-1 border-t border-slate-100 pt-1"
          data-testid="student500-official-checklist"
        >
          <h6 className="text-[11px] font-semibold text-slate-800">
            {copy.checklistHeading}
          </h6>
          <p>{copy.checklistNote}</p>
          <p>
            {screening.officialChecklist.missingToolInputs
              .map((input) => copy.missing[input] ?? unavailableLabel)
              .join(" · ")}
          </p>
          <a
            className="text-[11px] font-semibold text-blue-800 underline"
            href={screening.officialChecklist.toolUrl}
            rel="noreferrer noopener"
            target="_blank"
          >
            {copy.checklistOpen}
          </a>
        </div>
      </details>

      <section
        aria-label={copy.missingHeading}
        data-testid="student500-missing"
      >
        <h5 className="text-sm font-semibold text-slate-800">
          {copy.missingHeading}
        </h5>
        <ul className="mt-1 flex flex-wrap gap-1 text-[11px] text-slate-700">
          {screening.missingFactCodes.length === 0 ? (
            <li className="rounded bg-slate-100 px-1.5 py-0.5">
              {copy.preparationState.screening_complete_pending_review}
            </li>
          ) : (
            missingInput.map((code) => (
              <li className="rounded bg-slate-100 px-1.5 py-0.5" key={code}>
                {copy.missing[code] ?? unavailableLabel}
              </li>
            ))
          )}
        </ul>
      </section>

      <section
        aria-label={copy.humanReviewHeading}
        data-testid="student500-review"
      >
        <h5 className="text-sm font-semibold text-slate-800">
          {copy.humanReviewHeading}
        </h5>
        <ul className="mt-1 flex flex-wrap gap-1 text-[11px] text-amber-900">
          {screening.humanReviewReasons.map((reason) => (
            <li className="rounded bg-amber-50 px-1.5 py-0.5" key={reason}>
              {lookup(copy.humanReview, reason, reason)}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={copy.linkedSchoolHeading}>
        <h5 className="text-sm font-semibold text-slate-800">
          {copy.linkedSchoolHeading}
        </h5>
        {screening.studyEvidence.linkedSchoolApplication ? (
          <p className="mt-1 text-[11px] text-slate-600">
            {screening.studyEvidence.linkedSchoolApplication.available
              ? copy.linkedSchoolStatus(
                  screening.studyEvidence.linkedSchoolApplication.status
                )
              : copy.linkedSchoolUnavailable}
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-slate-500">{copy.optionalHint}</p>
        )}
      </section>

      <details>
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">
          {copy.requirementsHeading}
        </summary>
        <ul className="mt-1 space-y-1" data-testid="student500-requirements">
          {screening.requirements.map((requirement) => (
            <RequirementRow
              copy={copy}
              key={requirement.requirementKey}
              requirement={requirement}
            />
          ))}
        </ul>
      </details>

      <section aria-label={copy.disclosuresHeading}>
        <h5 className="text-sm font-semibold text-slate-800">
          {copy.disclosuresHeading}
        </h5>
        <ul className="mt-1 space-y-0.5 text-[11px] leading-4 text-amber-900">
          {screening.disclosures.map((code) => (
            <li key={code}>{lookup(copy.disclosure, code, code)}</li>
          ))}
        </ul>
      </section>
    </section>
  );
}

function Student500PanelInstance({
  copy,
  customerStatements,
  projectId,
  enabled,
  initialTargetId,
  onChanged,
  onDirtyChange,
  onSelectedTargetChange,
  onSaved,
  locale,
  workflowStep,
  onOpenFiles,
  onOpenTask,
  fileUpload,
}: {
  copy: PanelCopy;
  customerStatements?: readonly CustomerStatement[];
  projectId: string;
  enabled: boolean;
  initialTargetId: string | null;
  onChanged?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSelectedTargetChange?: (id: string | null) => boolean | undefined;
  onSaved?: (save: BusinessSave) => void;
  locale: string;
  workflowStep?: Student500WorkspaceStep;
  onOpenFiles?: () => void;
  onOpenTask?: (step: Student500WorkspaceStep, applicationId: string) => void;
  fileUpload?: Student500FileUpload;
}) {
  const { data: session } = useSession();
  const gsStepSave = useRef<(() => Promise<boolean>) | null>(null);
  const [gsSaveReady, setGsSaveReady] = useState(false);
  const registerGsStepSave = useCallback(
    (save: (() => Promise<boolean>) | null) => {
      gsStepSave.current = save;
      setGsSaveReady(Boolean(save));
    },
    []
  );
  const workingKey = session?.user?.id
    ? JSON.stringify([session.user.id, projectId])
    : null;
  const working = workingKey
    ? student500WorkingForms.get(workingKey)
    : undefined;
  const [controller] = useState(() => createStudent500Controller());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );
  const [creating, setCreating] = useState(working?.creating ?? false);
  const [createDraft, setCreateDraft] = useState<Student500Draft>(
    working?.createDraft ?? EMPTY_STUDENT_500_DRAFT
  );
  const [editing, setEditing] = useState(working?.editing ?? false);
  const editIdentity = useRef({
    applicationId: working?.editApplicationId ?? null,
    revision: working?.editRevision ?? null,
  });
  const editForm = useRef<HTMLDivElement>(null);
  const settledStepRead = useRef<Student500StepRead | null>(null);
  const [editStep, setEditStep] = useState(working?.editStep);
  const [editFocus, setEditFocus] = useState<"circumstances" | "financial">(
    "circumstances"
  );
  const [preparationDirty, setPreparationDirty] = useState(false);
  const [unsavedGsInputs, setUnsavedGsInputs] = useState(false);
  const [detailsDirty, setDetailsDirty] = useState(false);
  const [editDraft, setEditDraft] = useState<Student500Draft>(
    working?.editDraft ?? EMPTY_STUDENT_500_DRAFT
  );
  /**
   * Authorized School Application options, loaded on demand from the existing M5.1
   * Project-scoped list so the select can only offer records this actor may
   * already see in this Project.
   */
  const [links, setLinks] = useState<LinkableSchoolApplication[]>([]);
  const [linkState, setLinkState] = useState<Student500LinkState>("idle");
  const loadedProject = useRef<string | null>(null);
  const loadingLinks = useRef(false);

  useEffect(() => {
    if (editing && editForm.current) {
      const target =
        editFocus === "financial"
          ? (editForm.current.querySelector<HTMLElement>(
              '[data-testid="student500-edit-financial"]'
            ) ?? editForm.current)
          : editForm.current;
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    }
  }, [editing, editFocus]);

  useEffect(() => {
    if (!enabled || loadedProject.current === projectId) {
      return;
    }
    loadedProject.current = projectId;
    controller
      .load(projectId)
      .then((error) => {
        const fallback = workflowStep
          ? controller
              .getSnapshot()
              .applications.find((entry) => entry.status !== "archived")
              ?.applicationId
          : null;
        const selected = initialTargetId ?? fallback;
        if (error === null && selected) {
          return controller.open(projectId, selected);
        }
        return null;
      })
      .catch(() => undefined);
  }, [controller, enabled, initialTargetId, projectId, workflowStep]);

  useEffect(() => {
    if (!workingKey) return;
    if (creating || editing) {
      student500WorkingForms.set(workingKey, {
        creating,
        createDraft,
        editing,
        editDraft,
        editApplicationId: editIdentity.current.applicationId,
        editRevision: editIdentity.current.revision,
        editStep,
      });
    } else {
      student500WorkingForms.delete(workingKey);
    }
  }, [workingKey, creating, createDraft, editing, editDraft, editStep]);

  useEffect(() => {
    if (!editing || editIdentity.current.revision === null) {
      return;
    }
    const key = scopedCircumstanceKey(
      workingKey,
      editIdentity.current.applicationId,
      editStep
    );
    if (!key) {
      return;
    }
    scopedCircumstanceDrafts.set(key, {
      draft: editDraft,
      revision: editIdentity.current.revision,
    });
    if (scopedCircumstanceDrafts.size > 30) {
      const oldest = scopedCircumstanceDrafts.keys().next().value;
      if (oldest) {
        scopedCircumstanceDrafts.delete(oldest);
      }
    }
  }, [workingKey, editing, editStep, editDraft]);

  function closeCircumstances() {
    const key = scopedCircumstanceKey(
      workingKey,
      editIdentity.current.applicationId,
      editStep
    );
    if (key) {
      scopedCircumstanceDrafts.delete(key);
    }
    setEditing(false);
  }

  useEffect(() => {
    const createChanged =
      creating &&
      JSON.stringify(createDraft) !== JSON.stringify(EMPTY_STUDENT_500_DRAFT);
    const editChanged =
      editing &&
      snapshot.detail?.applicationId === editIdentity.current.applicationId &&
      JSON.stringify(editDraft) !==
        JSON.stringify(draftFromStudent500Context(snapshot.detail.context));
    if (!createChanged && !editChanged) return;
    function warnOnLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnOnLeave);
    return () => window.removeEventListener("beforeunload", warnOnLeave);
  }, [creating, createDraft, editing, editDraft, snapshot.detail]);

  useEffect(() => {
    onDirtyChange?.(
      preparationDirty || detailsDirty || snapshot.pendingAction !== null
    );
    return () => onDirtyChange?.(false);
  }, [onDirtyChange, preparationDirty, detailsDirty, snapshot.pendingAction]);

  const [savedCircumstances, setSavedCircumstances] = useState<{
    applicationId: string;
    revision: number;
  } | null>(null);

  function loadLinks() {
    if (loadingLinks.current) {
      return;
    }
    loadingLinks.current = true;
    setLinkState("loading");
    loadLinkableSchoolApplications({ projectId })
      .then((result) => {
        if (result.ok) {
          setLinks(result.applications);
          setLinkState("loaded");
        } else {
          setLinks([]);
          setLinkState("error");
        }
      })
      .catch(() => {
        setLinks([]);
        setLinkState("error");
      })
      .finally(() => {
        loadingLinks.current = false;
      });
  }

  /**
   * Selecting the in-progress route is the moment the customer needs the
   * authorized School Application list, so the options are fetched then rather
   * than on every render.
   */
  function applyDraft(
    next: Student500Draft,
    apply: (draft: Student500Draft) => void
  ) {
    apply(next);
    if (
      next.entryRoute === "school_application_in_progress" &&
      linkState === "idle"
    ) {
      loadLinks();
    }
  }

  const basicDraft = useStudentWorkingDraft({
    projectId,
    applicationId: creating
      ? "new"
      : editing
        ? snapshot.detail?.applicationId
        : null,
    step: workflowStep ?? "student500_planning",
    kind: "basic",
    baseVersion: String(editing ? (editIdentity.current.revision ?? 0) : 0),
    enabled: enabled && (creating || (editing && editStep === workflowStep)),
    reset: () => {
      if (creating) setCreateDraft(EMPTY_STUDENT_500_DRAFT);
      else if (snapshot.detail)
        setEditDraft(draftFromStudent500Context(snapshot.detail.context));
    },
    restore: (value, base) => {
      if (
        !value.draft ||
        typeof value.draft !== "object" ||
        !Array.isArray((value.draft as Student500Draft).historyFlags)
      )
        return;
      if (creating) setCreateDraft(value.draft as Student500Draft);
      else {
        editIdentity.current.revision = Number(base);
        setEditDraft(value.draft as Student500Draft);
      }
    },
  });
  if (!enabled) {
    return null;
  }

  const detail = snapshot.detail;
  const busy = snapshot.pendingAction !== null;
  const message = errorMessage(snapshot.error, copy);
  const archived = detail?.status === "archived";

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
        if (onSaved) {
          onSaved({
            kind: "student500_application",
            targetId: saved.applicationId,
            operation: "details",
          });
        } else {
          onChanged?.();
        }
      }
      if (saved)
        notifySavedStep(
          projectId,
          saved.applicationId,
          workflowStep ?? "student500_planning"
        );
      basicDraft.edit(null);
      setCreating(false);
      setCreateDraft(EMPTY_STUDENT_500_DRAFT);
    }
  }

  async function submitUpdate() {
    if (
      !detail ||
      detail.applicationId !== editIdentity.current.applicationId ||
      detail.revision !== editIdentity.current.revision
    ) {
      return;
    }
    const error = await controller.update(projectId, detail, editDraft);
    if (error === null) {
      const saved = controller.getSnapshot().detail;
      if (saved?.applicationId === detail.applicationId) {
        setSavedCircumstances({
          applicationId: saved.applicationId,
          revision: saved.revision,
        });
        if (onSaved) {
          onSaved({
            kind: "student500_application",
            targetId: saved.applicationId,
            operation: "details",
          });
        } else {
          onChanged?.();
        }
      }
      notifySavedStep(
        projectId,
        detail.applicationId,
        workflowStep ?? "student500_planning"
      );
      basicDraft.edit(null);
      closeCircumstances();
    }
  }

  function beginEdit(
    current: Student500ApplicationSummary,
    focus: "circumstances" | "financial" = "circumstances"
  ) {
    const key = scopedCircumstanceKey(
      workingKey,
      current.applicationId,
      workflowStep
    );
    const cached = key ? scopedCircumstanceDrafts.get(key) : undefined;
    const editingThisStep =
      editing &&
      editStep === workflowStep &&
      editIdentity.current.applicationId === current.applicationId;
    const draft = editingThisStep
      ? editDraft
      : (cached?.draft ?? draftFromStudent500Context(current.context));
    if (!editingThisStep) {
      editIdentity.current = {
        applicationId: current.applicationId,
        revision: cached?.revision ?? current.revision,
      };
    }
    setEditDraft(draft);
    setEditFocus(focus);
    setEditStep(workflowStep);
    setEditing(true);
    /**
     * Correction 2: restoring a saved link must not present it as "unavailable" just
     * because the authorized option list has not been fetched yet in this session, so
     * the list is loaded when the edit form opens with a link (or the in-progress route).
     */
    if (
      (draft.schoolApplicationId !== null ||
        draft.entryRoute === "school_application_in_progress") &&
      linkState === "idle"
    ) {
      loadLinks();
    }
  }

  const contextEditor =
    editing &&
    editStep === workflowStep &&
    detail &&
    detail.applicationId === editIdentity.current.applicationId ? (
      <div
        className="space-y-2 rounded-lg border border-blue-200 bg-white p-3"
        data-testid="student500-edit-form"
        ref={editForm}
        tabIndex={-1}
      >
        <h4 className="text-sm font-semibold text-slate-900">
          {workflowStep
            ? locale.startsWith("zh")
              ? "申请情况"
              : "Application circumstances"
            : copy.edit}
        </h4>
        <WorkingDraftStatus draft={basicDraft} zh={locale.startsWith("zh")} />
        <Student500DraftForm
          copy={copy}
          draft={editDraft}
          idPrefix="student500-edit"
          linkState={linkState}
          links={links}
          onChange={(next) => {
            applyDraft(next, setEditDraft);
            basicDraft.edit({ draft: next });
          }}
          onLoadLinks={loadLinks}
          scope={
            workflowStep === "student500_identity"
              ? "identity"
              : workflowStep === "student500_planning"
                ? "planning"
                : workflowStep === "student500_study"
                  ? "entry"
                  : "all"
          }
        />
        {workflowStep ? null : (
          <Student500ReviewedInformation
            draft={editDraft}
            locale={locale}
            onChange={(next) => {
              setEditDraft((current) => {
                const updated =
                  typeof next === "function" ? next(current) : next;
                basicDraft.edit({ draft: updated });
                return updated;
              });
            }}
            projectId={projectId}
            statements={customerStatements}
          />
        )}
        {detail.revision !== editIdentity.current.revision ? (
          <p className="text-sm text-amber-900" role="alert">
            {locale.startsWith("zh")
              ? "已保存的资料已更改。请保留当前文字并核对最新版本。"
              : "Saved information changed. Keep your current text while you review the latest version."}
          </p>
        ) : null}
        <div className="flex gap-2">
          {!workflowStep && (
            <button
              className="rounded-lg bg-[#001736] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              data-testid="student500-edit-submit"
              disabled={
                busy ||
                detail.revision !== editIdentity.current.revision ||
                basicDraft.status === "conflict" ||
                basicDraft.status === "blocked"
              }
              onClick={() => submitUpdate().catch(() => undefined)}
              type="button"
            >
              {busy
                ? copy.saving
                : locale.startsWith("zh")
                  ? "保存并检查本步骤"
                  : "Save and check this step"}
            </button>
          )}
          <button
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700"
            onClick={closeCircumstances}
            type="button"
          >
            {copy.cancel}
          </button>
        </div>
      </div>
    ) : null;

  return (
    <section
      aria-label={copy.title}
      className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
      data-testid="student500-panel"
    >
      {workflowStep ? null : (
        <header className="space-y-1">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-950">
            <BookOpenCheck aria-hidden="true" className="size-4" />
            {copy.title}
          </h3>
          <p className="text-sm leading-5 text-slate-600">{copy.subtitle}</p>
          <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-sm leading-4 text-amber-900">
            {copy.notice}
          </p>
          <p className="rounded-lg bg-slate-100 px-2 py-1.5 text-sm leading-4 text-slate-700">
            {copy.sourceNotice}
          </p>
        </header>
      )}

      {message ? (
        <p className="text-sm text-red-700" role="alert">
          {message}
        </p>
      ) : null}

      {!workflowStep || creating ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="flex items-center gap-1 rounded-lg bg-[#001736] px-2.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            data-testid="student500-create-open"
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
            {snapshot.loading ? copy.loading : copy.refresh}
          </button>
        </div>
      ) : null}

      {creating ? (
        <div
          className="space-y-2 rounded-lg border border-blue-200 bg-white p-3"
          data-testid="student500-create-form"
        >
          <h4 className="text-sm font-semibold text-slate-900">
            {copy.createTitle}
          </h4>
          <p className="text-sm leading-4 text-slate-600">
            {copy.createDescription}
          </p>
          <WorkingDraftStatus draft={basicDraft} zh={locale.startsWith("zh")} />
          <Student500DraftForm
            copy={copy}
            draft={createDraft}
            idPrefix="student500-create"
            linkState={linkState}
            links={links}
            onChange={(next) => {
              applyDraft(next, setCreateDraft);
              basicDraft.edit({ draft: next });
            }}
            onLoadLinks={loadLinks}
            scope="entry"
          />
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-[#001736] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              data-testid="student500-create-submit"
              disabled={busy}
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

      {!editing &&
      savedCircumstances &&
      savedCircumstances.applicationId === detail?.applicationId &&
      savedCircumstances.revision === detail.revision ? (
        <output
          className="rounded bg-blue-50 p-2 text-sm text-blue-900"
          data-testid="student500-circumstances-saved"
        >
          {locale.startsWith("zh")
            ? "签证情况已保存。请查看更新后的准备状态。"
            : "Visa circumstances saved. Check the updated preparation status."}
        </output>
      ) : null}

      {workflowStep ? null : contextEditor}

      {snapshot.loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          {copy.loading}
        </p>
      ) : null}

      {snapshot.applications.length === 0 && !snapshot.loading ? (
        <p className="text-sm text-slate-600" data-testid="student500-empty">
          {copy.empty}
        </p>
      ) : null}

      {snapshot.applications.length > 0 && !workflowStep ? (
        <ul className="space-y-1" data-testid="student500-list">
          {snapshot.applications.map((application) => (
            <li key={application.applicationId}>
              <button
                className={
                  application.applicationId === snapshot.selectedApplicationId
                    ? "w-full rounded-lg border border-blue-700 bg-white p-2 text-left"
                    : "w-full rounded-lg border border-slate-200 bg-white p-2 text-left hover:border-blue-300"
                }
                data-testid={`student500-application-${application.applicationId}`}
                disabled={
                  busy ||
                  snapshot.loading ||
                  editing ||
                  creating ||
                  preparationDirty ||
                  detailsDirty
                }
                onClick={() => openApplication(application.applicationId)}
                type="button"
              >
                <span className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    {lookup(
                      copy.entryRoute,
                      application.context.entryRoute,
                      copy.optionalHint
                    )}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    {lookup(
                      copy.applicationPlace,
                      application.context.applicationPlace,
                      application.context.applicationPlace
                    )}
                  </span>
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-900">
                    {lookup(
                      copy.preparationState,
                      application.screening.preparationState,
                      application.screening.preparationState
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {snapshot.loadingDetail && !detail ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          {copy.loading}
        </p>
      ) : null}

      {detail && workflowStep ? (
        <Student500StepWorkspace
          application={detail}
          contextEditor={
            !archived &&
            [
              "student500_planning",
              "student500_identity",
              "student500_study",
            ].includes(workflowStep)
              ? (contextEditor ?? (
                  <button
                    className="text-sm text-blue-800 underline"
                    data-testid="student500-edit-open"
                    onClick={() => beginEdit(detail)}
                    type="button"
                  >
                    {workflowStep === "student500_identity"
                      ? locale.startsWith("zh")
                        ? "编辑年龄与随行情况"
                        : "Edit age and accompanying family"
                      : workflowStep === "student500_study"
                        ? locale.startsWith("zh")
                          ? "编辑学习证明路径"
                          : "Edit study evidence route"
                        : locale.startsWith("zh")
                          ? "编辑签证申请情况"
                          : "Edit visa circumstances"}
                  </button>
                ))
              : undefined
          }
          gsLoading={workflowStep === "student500_gs" && !gsSaveReady}
          saveGs={
            workflowStep === "student500_gs"
              ? () =>
                  gsStepSave.current
                    ? gsStepSave.current()
                    : Promise.resolve(false)
              : undefined
          }
          basicChange={
            editing &&
            editStep === workflowStep &&
            detail.applicationId === editIdentity.current.applicationId
              ? {
                  context: editDraft,
                  expectedApplicationRevision:
                    editIdentity.current.revision ?? 0,
                  editSequence: basicDraft.editSequence(),
                  conflict:
                    detail.revision !== editIdentity.current.revision ||
                    basicDraft.status === "conflict" ||
                    basicDraft.status === "blocked",
                  saved: (sequence) => {
                    if (basicDraft.editSequence() === sequence) {
                      basicDraft.edit(null);
                      closeCircumstances();
                    }
                  },
                }
              : undefined
          }
          fileUpload={fileUpload}
          key={`${detail.applicationId}:${workflowStep}`}
          locale={locale}
          onApplicationChanged={() => {
            controller
              .open(projectId, detail.applicationId)
              .catch(() => undefined);
            onChanged?.();
          }}
          onDirty={setDetailsDirty}
          onUnsavedGsInputs={setUnsavedGsInputs}
          onOpenFiles={onOpenFiles}
          onOpenTask={
            onOpenTask
              ? (step) => onOpenTask(step, detail.applicationId)
              : undefined
          }
          onSaved={onSaved}
          settledRead={settledStepRead}
          step={workflowStep}
        />
      ) : null}

      {detail &&
      detail.applicationId === snapshot.selectedApplicationId &&
      (!workflowStep ||
        workflowStep === "student500_gs" ||
        workflowStep === "student500_review") ? (
        <Student500PreparationSection
          detailsDirty={detailsDirty || unsavedGsInputs}
          applicationId={detail.applicationId}
          applicationRevision={detail.revision}
          compact={Boolean(workflowStep)}
          copy={copy}
          key={projectApplicationPanelKey(
            "student-500-preparation",
            projectId,
            detail.applicationId
          )}
          locale={locale}
          onChanged={onChanged}
          onDirtyChange={setPreparationDirty}
          registerStepSave={
            workflowStep === "student500_gs" ? registerGsStepSave : undefined
          }
          onSaved={onSaved}
          projectId={projectId}
        />
      ) : null}

      {detail && !workflowStep ? (
        <Student500DeepPreparationSection
          applicationId={detail.applicationId}
          key={projectApplicationPanelKey(
            "student-500-deep-preparation",
            projectId,
            detail.applicationId
          )}
          onChanged={onChanged}
          projectId={projectId}
        />
      ) : null}

      {detail && !workflowStep ? (
        <SubmissionPackageSection
          key={projectApplicationPanelKey(
            "student-500-submission-package",
            projectId,
            detail.applicationId
          )}
          onChanged={onChanged}
          onVerified={(artifactId) =>
            onSaved?.({
              kind: "student500_application",
              targetId: detail.applicationId,
              operation: "package",
              artifactId,
            })
          }
          projectId={projectId}
          targetId={detail.applicationId}
          targetKind="student_500_visa_application"
        />
      ) : null}

      {detail && !workflowStep ? (
        <SubmissionAuthorizationSection
          key={projectApplicationPanelKey(
            "student-500-submission-authorization",
            projectId,
            detail.applicationId
          )}
          onChanged={onChanged}
          onVerified={(artifactId) =>
            onSaved?.({
              kind: "student500_application",
              targetId: detail.applicationId,
              operation: "authorization",
              artifactId,
            })
          }
          projectId={projectId}
          targetId={detail.applicationId}
          targetKind="student_500_visa_application"
        />
      ) : null}

      {detail && !workflowStep ? (
        <div
          className="space-y-3 rounded-lg border border-slate-300 bg-white p-3"
          data-testid="student500-detail"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <ClipboardList aria-hidden="true" className="size-3.5" />
                {copy.detailTitle}
              </h4>
              <p className="text-sm text-slate-600">
                {lookup(
                  copy.entryRoute,
                  detail.context.entryRoute,
                  copy.optionalHint
                )}
                {" · "}
                {lookup(
                  copy.applicationPlace,
                  detail.context.applicationPlace,
                  detail.context.applicationPlace
                )}
              </p>
            </div>
          </div>

          {archived ? (
            <p className="rounded-lg bg-slate-100 px-2 py-1.5 text-sm text-slate-700">
              {copy.archivedNotice}
            </p>
          ) : null}

          <dl className="grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.coeStatusLabel}
              </dt>
              <dd>
                {lookup(
                  copy.coeStatus,
                  detail.context.coeStatus,
                  detail.context.coeStatus
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.asOfDateLabel}
              </dt>
              <dd>{detail.context.asOfDate ?? copy.optionalHint}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.historyDeclarationLabel}
              </dt>
              <dd>
                {lookup(
                  copy.historyDeclaration,
                  detail.context.historyDeclaration,
                  detail.context.historyDeclaration
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.dependantsLabel}
              </dt>
              <dd>
                {lookup(
                  copy.dependants,
                  detail.context.dependants,
                  detail.context.dependants
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.englishLabel}
              </dt>
              <dd>
                {lookup(
                  copy.evidenceStatus,
                  detail.context.englishEvidence,
                  detail.context.englishEvidence
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">
                {copy.financialLabel}
              </dt>
              <dd>
                {lookup(
                  copy.evidenceStatus,
                  detail.context.financialEvidence,
                  detail.context.financialEvidence
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-800">{copy.oshcLabel}</dt>
              <dd>
                {lookup(
                  copy.evidenceStatus,
                  detail.context.oshcEvidence,
                  detail.context.oshcEvidence
                )}
              </dd>
            </div>
          </dl>

          <ScreeningView copy={copy} detail={detail} locale={locale} />

          <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-sm leading-4 text-amber-900">
            {copy.submissionNotice}
          </p>

          {archived ? null : (
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
                data-testid="student500-edit-open"
                disabled={busy}
                onClick={() => beginEdit(detail)}
                type="button"
              >
                {copy.edit}
              </button>
              <button
                className="rounded-lg border border-blue-500 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-950 disabled:opacity-50"
                data-testid="student500-financial-open"
                disabled={busy}
                onClick={() => beginEdit(detail, "financial")}
                type="button"
              >
                {locale.startsWith("zh")
                  ? "编辑资金准备情况"
                  : "Edit financial preparation"}
              </button>
              <button
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
                data-testid="student500-archive"
                disabled={busy}
                onClick={() =>
                  controller
                    .archive(projectId, detail)
                    .then((error) => {
                      if (error === null) {
                        onChanged?.();
                      }
                    })
                    .catch(() => undefined)
                }
                type="button"
              >
                {busy ? copy.archiving : copy.archive}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
