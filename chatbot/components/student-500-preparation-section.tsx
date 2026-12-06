"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Student500ReviewedDraft } from "@/components/student-500-reviewed-draft";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import {
  createStudent500PreparationController,
  type LinkableStudyEvidence,
  loadLinkableStudyEvidence,
  type PreparationDraftVersion,
  type PreparationErrorKind,
  type PreparationSection,
  type PreparationSnapshot,
  type PreparationView,
  readStudent500DraftVersion,
  resolveSchoolKindIntent,
  schoolContextRequestFromRecord,
} from "@/lib/workspace/student-500-preparation";
import { getWorkspaceCopy, type WorkspaceCopy } from "@/lib/workspace-copy";

type PanelCopy = WorkspaceCopy["student500"];

export type EvidenceState = "idle" | "loading" | "loaded" | "error";

export type PreparationHandlers = {
  readonly selectFact: (factAssertionId: string, factVersion: number) => void;
  readonly unselectFact: (factReferenceId: string) => void;
  readonly setSchoolContext: (kind: string) => void;
  readonly createDraft: () => void;
  readonly saveDraft: (
    baseDraftId: string,
    edits: readonly { readonly sectionKey: string; readonly text: string }[]
  ) => Promise<boolean> | undefined;
  readonly refreshDraft?: () => void;
  readonly createSnapshot: () => void;
};

function errorText(
  copy: PanelCopy,
  error: PreparationErrorKind | null
): string | null {
  if (!error) {
    return null;
  }
  switch (error) {
    case "unavailable":
    case "not_found":
      return copy.prepUnavailable;
    case "unauthorized":
      return copy.errorAuthenticationRequired;
    case "state_changed":
      return copy.errorStateChanged;
    case "invalid":
      return copy.errorInvalid;
    default:
      return copy.errorRequestFailed;
  }
}

function chipClass(tone: "ok" | "warn" | "info"): string {
  if (tone === "ok") {
    return "rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800";
  }
  if (tone === "warn") {
    return "rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900";
  }
  return "rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700";
}

function coverageTone(coverage: string): "ok" | "warn" | "info" {
  if (coverage === "covered_by_authorized_fact") {
    return "ok";
  }
  if (coverage.startsWith("blocked") || coverage === "missing_evidence") {
    return "warn";
  }
  return "info";
}

/** School / Offer / CoE context for this application (read-only provenance). */
export function PreparationStudyEvidence({
  copy,
  evidence,
  evidenceState,
  unavailableKinds = [],
  pendingKind = null,
  proposedRecord,
  saving = false,
  onSaveRecord,
  locale = "en",
  view,
  onSelectKind,
  onSelectRecord,
}: {
  copy: PanelCopy;
  view: PreparationView;
  evidence: readonly LinkableStudyEvidence[];
  evidenceState: EvidenceState;
  unavailableKinds?: readonly LinkableStudyEvidence["kind"][];
  /** Locally chosen kind awaiting an authorized record (first-use selection). */
  pendingKind?: string | null;
  proposedRecord?: LinkableStudyEvidence | null;
  saving?: boolean;
  onSaveRecord?: () => void;
  locale?: string;
  onSelectKind: (kind: string) => void;
  onSelectRecord: (record: LinkableStudyEvidence | null) => void;
}) {
  const context = view.schoolContext;
  const kind = pendingKind ?? context?.kind ?? "none";
  const zh = locale.startsWith("zh");
  const savedId =
    context?.kind === "school_application"
      ? context.schoolApplicationId
      : context?.admissionCaseId;
  const savedRecord = evidence.find(
    (entry) => entry.kind === context?.kind && entry.id === savedId
  );
  const options = evidence.filter((entry) => entry.kind === kind);
  return (
    <div
      className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
      data-testid="prep-study-evidence"
    >
      <h4 className="text-xs font-semibold text-slate-900">
        {copy.prepSchoolHeading}
      </h4>
      <p
        className="text-[11px] text-slate-600"
        data-testid="prep-school-summary"
      >
        {context && context.kind !== "none"
          ? [
              zh ? "已保存" : "Saved association",
              copy.prepSchoolKind[context.kind],
              savedRecord?.label,
            ]
              .filter(Boolean)
              .join(" · ")
          : copy.prepSchoolNone}
      </p>
      {context?.admissionOutcomeKind ? (
        <p className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
          <span>
            {context.admissionOutcomeKind === "coe" ? "CoE" : "Offer"} ·{" "}
            {context.admissionOutcomeIndependentlyVerified
              ? zh
                ? "已独立核实"
                : "Independently verified"
              : zh
                ? "已记录，待核实"
                : "Recorded, pending verification"}
          </span>
          {context.admissionOutcomeIndependentlyVerified ? null : (
            <span className={chipClass("warn")}>
              {copy.prepGap.independent_verification_unavailable}
            </span>
          )}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {[
          "none",
          "school_application",
          "admission_case",
          "customer_reported_coe",
        ].map((option) => (
          <button
            className={`min-h-10 rounded-lg border-2 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-700 ${kind === option ? "border-[#001736] bg-[#001736] text-white" : "border-blue-200 bg-white text-blue-950 hover:bg-blue-50"}`}
            data-testid={`prep-school-kind-${option}`}
            disabled={saving}
            key={option}
            onClick={() => onSelectKind(option)}
            type="button"
          >
            {copy.prepSchoolKind[option] ?? option}
          </button>
        ))}
      </div>
      {kind === "school_application" || kind === "admission_case" ? (
        <div className="space-y-1" data-testid="prep-school-record">
          <select
            aria-label={copy.prepSchoolSelectRecord}
            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 disabled:bg-slate-100"
            data-testid="prep-school-record-select"
            disabled={options.length === 0 || saving}
            onChange={(event) => {
              const match = options.find(
                (entry) => entry.id === event.target.value
              );
              onSelectRecord(match ?? null);
            }}
            value={
              proposedRecord?.kind === kind &&
              options.some((entry) => entry.id === proposedRecord.id)
                ? proposedRecord.id
                : context?.kind === kind &&
                    options.some((entry) => entry.id === savedId)
                  ? (savedId ?? "")
                  : ""
            }
          >
            <option value="">{copy.prepSchoolSelectRecord}</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {[option.label, option.detail].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
          {proposedRecord?.kind === kind ? (
            <div className="space-y-1">
              <output className="block text-xs">
                {saving
                  ? zh
                    ? "正在保存关联…"
                    : "Saving association…"
                  : zh
                    ? "已选择，尚未保存关联。"
                    : "Selected. Save to link this record."}
              </output>
              <button
                className="min-h-9 rounded-lg bg-blue-900 px-3 text-sm font-semibold text-white disabled:opacity-50"
                data-testid="prep-save-study-association"
                disabled={
                  saving ||
                  !options.some((entry) => entry.id === proposedRecord.id)
                }
                onClick={onSaveRecord}
                type="button"
              >
                {zh ? "保存就学记录关联" : "Save study association"}
              </button>
            </div>
          ) : null}
          <p className="text-xs text-slate-700">
            {zh
              ? "关联现有记录可用于准备资料。学校申请本身不能证明已有 Offer 或 CoE。"
              : "Link a record for preparation. A School Application does not establish an Offer or CoE."}
          </p>
          {evidenceState === "loading" ? (
            <p className="text-[10px] text-slate-500">{copy.prepLoading}</p>
          ) : null}
          {evidenceState === "error" || unavailableKinds.includes(kind) ? (
            <p className="text-[10px] text-red-700" role="alert">
              {copy.prepSchoolUnavailable}
            </p>
          ) : null}
          {evidenceState === "loaded" &&
          !unavailableKinds.includes(kind) &&
          options.length === 0 ? (
            <p className="text-[10px] text-amber-900">{copy.prepSchoolEmpty}</p>
          ) : null}
        </div>
      ) : null}
      {context && !context.current ? (
        <p
          className="text-[10px] text-amber-900"
          data-testid="prep-school-stale"
        >
          {copy.prepSchoolNoLongerCurrent}
        </p>
      ) : null}
    </div>
  );
}

/** Authorized fact selection: a selection never becomes a verification. */
export function PreparationFacts({
  copy,
  handlers,
  view,
  factLabels = {},
}: {
  copy: PanelCopy;
  handlers: PreparationHandlers;
  view: PreparationView;
  factLabels?: Readonly<Record<string, string>>;
}) {
  return (
    <div
      className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
      data-testid="prep-facts"
    >
      <h4 className="text-xs font-semibold text-slate-900">
        {copy.prepFactsHeading}
      </h4>
      {view.factsAvailable ? null : (
        <p
          className="text-[11px] text-amber-900"
          data-testid="prep-facts-unavailable"
        >
          {copy.prepFactsUnavailable}
        </p>
      )}
      {view.selectedFacts.length === 0 ? (
        <p className="text-[11px] text-slate-600">{copy.prepFactsEmpty}</p>
      ) : (
        <ul className="space-y-1" data-testid="prep-selected-facts">
          {view.selectedFacts.map((fact, index) => (
            <li
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1"
              key={fact.factReferenceId}
            >
              <span className="text-[11px] text-slate-800">
                {factLabels[fact.factKey] ??
                  `${copy.prepFactsHeading} ${index + 1}`}
              </span>
              <span className="flex items-center gap-1">
                <span className={chipClass(coverageTone(fact.currentState))}>
                  {copy.prepCoverage[fact.currentState] ??
                    copy.prepFactsUnavailable}
                </span>
                {fact.aiUseAuthorized ? null : (
                  <span className={chipClass("warn")}>
                    {copy.prepFactsAiGrantMissing}
                  </span>
                )}
                {fact.customerConfirmed ? null : (
                  <span className={chipClass("warn")}>
                    {copy.prepFactsUnconfirmed}
                  </span>
                )}
                <button
                  className="rounded-lg border border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                  data-testid={`prep-unselect-${fact.factReferenceId}`}
                  onClick={() => handlers.unselectFact(fact.factReferenceId)}
                  type="button"
                >
                  {copy.prepFactsRemove}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <details className="rounded-lg border border-slate-200 p-2">
        <summary className="cursor-pointer text-[11px] font-semibold text-slate-700">
          {copy.prepFactsSelect}
        </summary>
        {view.availableFacts.some((fact) => fact.selectable) ? null : (
          <p className="mt-2 text-sm text-slate-700">
            {copy.prepFactsNoAvailable}
          </p>
        )}
        <ul className="mt-2 space-y-1" data-testid="prep-available-facts">
          {view.availableFacts
            .filter((fact) => fact.selectable)
            .slice(0, 12)
            .map((fact) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2"
                key={fact.factAssertionId}
              >
                <span className="text-[11px] text-slate-800">
                  {factLabels[fact.key] ?? copy.prepFactsHeading} ·{" "}
                  {fact.valueDisplay}
                </span>
                <button
                  className="rounded-lg border border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                  data-testid={`prep-select-${fact.factAssertionId}`}
                  onClick={() =>
                    handlers.selectFact(fact.factAssertionId, fact.version)
                  }
                  type="button"
                >
                  {copy.prepFactsSelect}
                </button>
              </li>
            ))}
        </ul>
      </details>
    </div>
  );
}

/** Requirement coverage and gaps: no single "complete" boolean exists. */
export function PreparationRequirements({
  copy,
  view,
}: {
  copy: PanelCopy;
  view: PreparationView;
}) {
  return (
    <details className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        {copy.prepGapsHeading}
      </summary>
      {view.conflictsVisible ? (
        <p
          className="text-[11px] text-amber-900"
          data-testid="prep-conflict-notice"
        >
          {copy.prepConflictVisible}
        </p>
      ) : null}
      <p className="text-xs text-amber-900">{copy.prepReviewRequired}</p>
      {view.requirements.length === 0 ? (
        <p className="text-[11px] text-slate-600">{copy.prepGapsEmpty}</p>
      ) : (
        <ul className="space-y-1" data-testid="prep-requirements">
          {view.requirements.map((requirement) => (
            <li
              className="rounded-lg bg-slate-50 px-2 py-1"
              key={requirement.requirementKey}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-800">
                  {copy.requirementLabels[requirement.requirementKey] ??
                    requirement.requirementKey}
                </span>
                <span className={chipClass(coverageTone(requirement.coverage))}>
                  {copy.prepCoverage[requirement.coverage] ??
                    requirement.coverage}
                </span>
              </div>
              {requirement.gaps.length > 0 ? (
                <p className="mt-1 text-[10px] text-slate-600">
                  {requirement.gaps
                    .map((gap) => copy.prepGap[gap] ?? copy.prepGapsHeading)
                    .join(" · ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function changedPreparationSections(
  sections: readonly { sectionKey: string; text: string; source?: string }[],
  edits: Readonly<Record<string, string>>
) {
  return sections.flatMap((section) => {
    const edit = edits[section.sectionKey];
    const original = section.source === "missing" ? "" : section.text;
    return edit !== undefined &&
      edit.replace(/\r\n/gu, "\n").trim() !==
        original.replace(/\r\n/gu, "\n").trim()
      ? [{ sectionKey: section.sectionKey, text: edit }]
      : [];
  });
}

export function hasUnsavedPreparationEdits(
  sections: readonly { sectionKey: string; text: string; source?: string }[],
  edits: Readonly<Record<string, string>>
): boolean {
  return changedPreparationSections(sections, edits).length > 0;
}

const gsSectionChinese: Readonly<Record<string, string>> = {
  applicant_background: "申请人背景",
  course_and_reasons: "课程与选择原因",
  understanding_of_study: "对拟读课程的了解",
  study_employment_history: "学习与工作经历",
  future_plans: "未来计划",
};

/** Editable provisional GS draft with immutable version history. */
export function PreparationDraft({
  copy,
  handlers,
  view,
  onDirtyChange,
  saveError,
  pending = false,
  locale = "en",
}: {
  copy: PanelCopy;
  handlers: PreparationHandlers;
  view: PreparationView;
  onDirtyChange?: (dirty: boolean) => void;
  saveError?: PreparationErrorKind | null;
  pending?: boolean;
  locale?: string;
}) {
  const latest = view.drafts.at(-1) ?? null;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [baseDraftId, setBaseDraftId] = useState<string | null>(null);

  const [historyId, setHistoryId] = useState<string | null>(null);
  const [history, setHistory] = useState<PreparationSection[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const historyRead = useRef<AbortController | null>(null);
  const readOnly = view.applicationStatus === "archived";
  const zh = locale.startsWith("zh");
  const pinnedBase = view.drafts.find((draft) => draft.draftId === baseDraftId);
  const missingBase =
    baseDraftId !== null && !pinnedBase && Object.keys(edits).length > 0;
  const dirty =
    missingBase ||
    hasUnsavedPreparationEdits((pinnedBase ?? latest)?.sections ?? [], edits);
  const base = dirty ? (pinnedBase ?? latest) : latest;
  const newerVersion =
    dirty && baseDraftId !== null && baseDraftId !== latest?.draftId;
  useLayoutEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useLayoutEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) {
      return;
    }
    function warnOnLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnOnLeave);
    return () => window.removeEventListener("beforeunload", warnOnLeave);
  }, [dirty]);
  useEffect(() => () => historyRead.current?.abort(), []);

  function setEditedSection(sectionKey: string, text: string) {
    if (!base) {
      return;
    }
    setBaseDraftId(dirty ? (baseDraftId ?? base.draftId) : base.draftId);
    setEdits((current) => {
      const updated = { ...current, [sectionKey]: text };
      if (missingBase) {
        return updated;
      }
      return Object.fromEntries(
        changedPreparationSections(base.sections, updated).map((edit) => [
          edit.sectionKey,
          edit.text,
        ])
      );
    });
  }

  async function openHistory(draftId: string) {
    historyRead.current?.abort();
    const request = new AbortController();
    historyRead.current = request;
    setHistoryId(draftId);
    setHistory(null);
    setHistoryFailed(false);
    const sections = await readStudent500DraftVersion({
      projectId: view.projectId,
      applicationId: view.applicationId,
      draftId,
      signal: request.signal,
    }).catch(() => null);
    if (request.signal.aborted) {
      return;
    }
    if (!sections) {
      setHistoryFailed(true);
      return;
    }
    setHistory(sections);
  }

  async function save() {
    if (
      !base ||
      newerVersion ||
      readOnly ||
      pending ||
      (!dirty && !base.stale)
    ) {
      return;
    }
    const saved = await handlers.saveDraft(
      base.draftId,
      changedPreparationSections(base.sections, edits)
    );
    if (saved === true) {
      setEdits({});
      setBaseDraftId(null);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <h4 className="text-xs font-semibold text-slate-900">
        {copy.prepDraftHeading}
      </h4>
      {base ? (
        <div className="space-y-2" data-testid="prep-draft-editor">
          <p className="text-[11px] font-semibold text-slate-800">
            {zh ? "GS 编辑器" : "GS editor"} · {zh ? "版本" : "Version"}{" "}
            {base.version} ·{" "}
            {new Date(base.createdAt).toLocaleDateString(locale)}
          </p>
          {base.stale ? (
            <p
              className="text-[11px] text-amber-900"
              data-testid="prep-draft-stale"
            >
              {`${copy.prepDraftStale}: ${base.staleReasons
                .map(
                  (reason) =>
                    copy.prepStaleReason[reason] ?? copy.prepDraftStale
                )
                .join(", ")}`}
            </p>
          ) : null}
          {locale.startsWith("zh") ? (
            <p className="text-sm text-slate-700">
              这是用于核对学习背景、选课原因和未来计划的初稿。下方保留草稿原文。请只填写您能说明的事实，并在内容准确时保存新版本。
            </p>
          ) : null}
          {base.stale || readOnly || newerVersion ? null : (
            <Student500ReviewedDraft
              applicationId={view.applicationId}
              apply={(sectionKey, text) => {
                setBaseDraftId(base.draftId);
                setEdits((current) => ({ ...current, [sectionKey]: text }));
              }}
              draftId={base.draftId}
              headings={
                locale.startsWith("zh")
                  ? gsSectionChinese
                  : Object.fromEntries(
                      base.sections.map((section) => [
                        section.sectionKey,
                        section.heading,
                      ])
                    )
              }
              key={base.draftId}
              locale={locale}
              projectId={view.projectId}
            />
          )}
          {base.sections.map((section) => (
            <label className="block" key={section.sectionKey}>
              <span className="text-[10px] font-semibold text-slate-600">
                {locale.startsWith("zh")
                  ? (gsSectionChinese[section.sectionKey] ?? "草稿部分")
                  : section.heading}
              </span>
              <textarea
                className="mt-1 h-24 w-full rounded-lg border border-slate-300 px-2 py-1 text-[11px] text-slate-900"
                data-testid={`prep-draft-section-${section.sectionKey}`}
                disabled={pending}
                onChange={(event) => {
                  setEditedSection(section.sectionKey, event.target.value);
                }}
                readOnly={readOnly}
                value={
                  edits[section.sectionKey] ??
                  (section.source === "missing" ? "" : section.text)
                }
              />
              {section.source === "missing" ? (
                <span className="text-[10px] text-amber-900">
                  {copy.prepDraftPlaceholder}
                </span>
              ) : null}
            </label>
          ))}
          <p className="text-[10px] text-slate-500">{copy.prepDraftEditHint}</p>
          {newerVersion || (dirty && saveError === "state_changed") ? (
            <div
              aria-live="polite"
              className="rounded-lg bg-amber-50 p-2 text-xs text-amber-950"
            >
              <p>
                {zh
                  ? "已有较新版本或草稿状态已变化。您的编辑仍在此处。"
                  : "The draft state changed. Your unsaved edits are still here."}
              </p>
              {newerVersion && latest ? (
                <>
                  <details>
                    <summary className="cursor-pointer font-semibold">
                      {zh
                        ? "核对最新保存的文字"
                        : "Review the latest saved wording"}
                    </summary>
                    {latest.sections
                      .filter((section) => section.source !== "missing")
                      .map((section) => (
                        <p
                          className="mt-2 whitespace-pre-wrap"
                          key={section.sectionKey}
                        >
                          {section.text}
                        </p>
                      ))}
                  </details>
                  <button
                    className="min-h-8 underline"
                    onClick={() => {
                      setEdits(
                        Object.fromEntries(
                          changedPreparationSections(
                            latest.sections,
                            edits
                          ).map((edit) => [edit.sectionKey, edit.text])
                        )
                      );
                      setBaseDraftId(latest.draftId);
                    }}
                    type="button"
                  >
                    {zh
                      ? "使用最新版本并保留我的编辑"
                      : "Use the latest version and keep my edits"}
                  </button>
                </>
              ) : (
                <button
                  className="min-h-8 underline"
                  onClick={handlers.refreshDraft}
                  type="button"
                >
                  {zh ? "读取最新版本" : "Load the latest version"}
                </button>
              )}
            </div>
          ) : null}
          <button
            className="rounded-lg bg-[#001736] px-3 py-1.5 text-xs font-semibold text-white"
            data-testid="prep-draft-save"
            disabled={
              pending || readOnly || newerVersion || (!dirty && !base.stale)
            }
            onClick={save}
            type="button"
          >
            {base.stale && !dirty
              ? locale.startsWith("zh")
                ? "已核对，保存为新版本"
                : "Mark reviewed and save a new version"
              : copy.prepDraftSave}
          </button>
          {dirty ? (
            <button
              className="ml-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              disabled={pending}
              onClick={() => {
                historyRead.current?.abort();
                setEdits({});
                setBaseDraftId(null);
              }}
              type="button"
            >
              {zh ? "放弃未保存的修改" : "Discard unsaved changes"}
            </button>
          ) : null}
        </div>
      ) : (
        <p className="text-[11px] text-slate-600">{copy.prepDraftEmpty}</p>
      )}
      {latest ? null : (
        <button
          className="rounded-lg border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-700"
          data-testid="prep-draft-create"
          disabled={readOnly || pending || dirty}
          onClick={() => handlers.createDraft()}
          type="button"
        >
          {zh ? "创建手动编辑的 GS 草稿" : "Create a GS draft to edit"}
        </button>
      )}
      <DraftHistory
        copy={copy}
        drafts={view.drafts}
        locale={locale}
        onOpen={(id) => openHistory(id)}
      />
      {historyId ? (
        <section
          className="space-y-2 rounded-lg border border-slate-300 bg-slate-50 p-3"
          data-testid="prep-historical-draft"
        >
          <h5 className="text-sm font-semibold">
            {zh ? "历史版本（只读）" : "Historical version (read only)"} ·{" "}
            {view.drafts.find((draft) => draft.draftId === historyId)?.version}
          </h5>
          {historyFailed ? <p role="alert">{copy.errorRequestFailed}</p> : null}
          {!history && !historyFailed ? <p>{copy.prepLoading}</p> : null}
          {history
            ?.filter((section) => section.source !== "missing")
            .map((section) => (
              <div className="space-y-1 text-xs" key={section.sectionKey}>
                <strong>
                  {zh
                    ? (gsSectionChinese[section.sectionKey] ?? section.heading)
                    : section.heading}
                </strong>
                <p className="whitespace-pre-wrap">{section.text}</p>
                {readOnly ||
                newerVersion ||
                !section.text ||
                !base?.sections.some(
                  (entry) => entry.sectionKey === section.sectionKey
                ) ? null : (
                  <button
                    className="min-h-8 font-semibold text-blue-900 underline"
                    disabled={pending}
                    onClick={() =>
                      setEditedSection(section.sectionKey, section.text)
                    }
                    type="button"
                  >
                    {zh
                      ? "将此段文字复制到当前编辑器"
                      : "Copy this wording to the current editor"}
                  </button>
                )}
              </div>
            ))}
          {history?.every((section) => section.source === "missing") ? (
            <p className="text-xs">
              {zh
                ? "此版本没有当前可显示的文字。"
                : "No wording from this version is currently available to display."}
            </p>
          ) : null}
          <button
            className="min-h-8 text-xs underline"
            onClick={() => {
              historyRead.current?.abort();
              setHistoryId(null);
              setHistory(null);
            }}
            type="button"
          >
            {zh ? "关闭历史版本" : "Close historical version"}
          </button>
        </section>
      ) : null}
    </div>
  );
}

export function DraftHistory({
  copy,
  drafts,
  onOpen,
  locale = "en",
}: {
  copy: PanelCopy;
  drafts: readonly PreparationDraftVersion[];
  onOpen?: (draftId: string) => void;
  locale?: string;
}) {
  if (drafts.length === 0) {
    return null;
  }
  return (
    <ul className="space-y-1" data-testid="prep-draft-history">
      {drafts.map((draft) => (
        <li
          className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600"
          data-testid={`prep-artifact-${draft.draftId}`}
          key={draft.draftId}
        >
          <span>
            {locale.startsWith("zh") ? "版本" : "Version"} {draft.version} ·{" "}
            {new Date(draft.createdAt).toLocaleDateString(locale)}
          </span>
          {onOpen ? (
            <button
              className="min-h-9 text-xs font-semibold text-blue-900 underline"
              onClick={() => onOpen(draft.draftId)}
              type="button"
            >
              {locale.startsWith("zh")
                ? "查看已保存版本"
                : "View saved version"}
            </button>
          ) : null}
          {draft.stale ? (
            <span className={chipClass("warn")}>{copy.prepDraftStale}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Versioned preparation summary with selective invalidation markers. */
export function PreparationSnapshots({
  copy,
  handlers,
  view,
}: {
  copy: PanelCopy;
  handlers: PreparationHandlers;
  view: PreparationView;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <h4 className="text-xs font-semibold text-slate-900">
        {copy.prepSnapshotHeading}
      </h4>
      {view.snapshots.length === 0 ? (
        <p className="text-[11px] text-slate-600">{copy.prepSnapshotEmpty}</p>
      ) : (
        <ul className="space-y-1" data-testid="prep-snapshot-history">
          {view.snapshots.map((snapshot) => (
            <li
              className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600"
              data-testid={`prep-artifact-${snapshot.snapshotId}`}
              key={snapshot.snapshotId}
            >
              <span>
                {copy.prepSnapshotHeading} ·{" "}
                {new Date(snapshot.createdAt).toLocaleDateString()}
              </span>
              {snapshot.stale ? (
                <span className={chipClass("warn")}>
                  {`${copy.prepSnapshotStale}: ${snapshot.staleReasons
                    .map(
                      (reason) =>
                        copy.prepStaleReason[reason] ?? copy.prepDraftStale
                    )
                    .join(", ")}`}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <button
        className="rounded-lg border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-700"
        data-testid="prep-snapshot-create"
        onClick={() => handlers.createSnapshot()}
        type="button"
      >
        {copy.prepSnapshotCreate}
      </button>
    </div>
  );
}

/** Next actions, counts and the mandatory disclosures. */
export function PreparationOverview({
  copy,
  view,
}: {
  copy: PanelCopy;
  view: PreparationView;
}) {
  return (
    <details className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        {copy.prepGapsHeading}
      </summary>
      <ul
        className="list-inside list-disc text-[11px] text-slate-700"
        data-testid="prep-next-actions"
      >
        {view.nextActions.map((action) => (
          <li key={action}>
            {copy.prepAction[action] ?? copy.prepGapsHeading}
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-slate-600" data-testid="prep-counts">
        {`${copy.prepCoverage.covered_by_authorized_fact}: ${view.counts.covered} · ${copy.prepCoverage.missing_evidence}: ${view.counts.missing} · ${copy.prepCoverage.blocked_fact_conflicting}: ${view.counts.blocked}`}
      </p>
      <p className="text-[10px] text-slate-500">{copy.prepNotice}</p>
      <p className="text-[10px] text-slate-500">{copy.submissionNotice}</p>
    </details>
  );
}

/** Pure, SSR-testable composition of the whole preparation section. */
export function Student500PreparationView({
  copy,
  evidence = [],
  evidenceState = "idle",
  unavailableKinds,
  savingStudyAssociation,
  handlers,
  onSelectRecord = () => undefined,
  pendingKind = null,
  proposedRecord,
  onSaveRecord,
  locale,
  state,
  onDraftDirtyChange,
  factLabels,
}: {
  copy: PanelCopy;
  factLabels?: Readonly<Record<string, string>>;
  proposedRecord?: LinkableStudyEvidence | null;
  onSaveRecord?: () => void;
  locale?: string;
  evidence?: readonly LinkableStudyEvidence[];
  evidenceState?: EvidenceState;
  unavailableKinds?: readonly LinkableStudyEvidence["kind"][];
  savingStudyAssociation?: boolean;
  handlers: PreparationHandlers;
  onSelectRecord?: (record: LinkableStudyEvidence | null) => void;
  pendingKind?: string | null;
  state: PreparationSnapshot;
  onDraftDirtyChange?: (dirty: boolean) => void;
}) {
  if (state.loading && !state.view) {
    return (
      <section
        className="rounded-xl border border-slate-200 p-3"
        data-testid="prep-loading"
      >
        <p className="text-xs text-slate-600">{copy.prepLoading}</p>
      </section>
    );
  }
  if (!state.view) {
    return (
      <section
        className="rounded-xl border border-slate-200 p-3"
        data-testid="prep-unavailable"
      >
        <p className="text-xs text-slate-600">{copy.prepUnavailable}</p>
        {errorText(copy, state.error) ? (
          <p className="text-[11px] text-red-700" role="alert">
            {errorText(copy, state.error)}
          </p>
        ) : null}
      </section>
    );
  }
  const view = state.view;
  return (
    <section className="space-y-2" data-testid="prep-section">
      <header className="space-y-1">
        <h3 className="text-sm font-semibold text-slate-900">
          {copy.prepTitle}
        </h3>
        <p className="text-[11px] text-slate-600">{copy.prepSubtitle}</p>
      </header>
      {errorText(copy, state.error) ? (
        <p className="text-[11px] text-red-700" role="alert">
          {errorText(copy, state.error)}
        </p>
      ) : null}
      <PreparationStudyEvidence
        copy={copy}
        evidence={evidence}
        evidenceState={evidenceState}
        locale={locale}
        onSaveRecord={onSaveRecord}
        onSelectKind={(kind) => handlers.setSchoolContext(kind)}
        onSelectRecord={onSelectRecord}
        pendingKind={pendingKind}
        proposedRecord={proposedRecord}
        saving={
          savingStudyAssociation || state.pendingAction === "set_school_context"
        }
        unavailableKinds={unavailableKinds}
        view={view}
      />
      <PreparationFacts
        copy={copy}
        factLabels={factLabels}
        handlers={handlers}
        view={view}
      />
      <PreparationRequirements copy={copy} view={view} />
      <PreparationDraft
        copy={copy}
        handlers={handlers}
        locale={locale}
        onDirtyChange={onDraftDirtyChange}
        pending={state.loading || state.pendingAction !== null}
        saveError={state.error}
        view={view}
      />
      <PreparationSnapshots copy={copy} handlers={handlers} view={view} />
      <PreparationOverview copy={copy} view={view} />
      <p className="text-[10px] text-slate-500" data-testid="prep-disclosures">
        {copy.prepUnavailable === "" ? "" : copy.prepNotice}
      </p>
    </section>
  );
}

/** Runtime wrapper: one controller per application, keyed by Project + id. */
export function Student500PreparationSection({
  applicationId,
  applicationRevision,
  copy,
  projectId,
  onDirtyChange,
  onChanged,
  onSaved,
  locale = "en",
}: {
  applicationId: string;
  applicationRevision?: number;
  copy: PanelCopy;
  locale?: string;
  projectId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onChanged?: () => void;
  onSaved?: (save: BusinessSave) => void;
}) {
  const [controller] = useState(() => createStudent500PreparationController());
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );
  const loadedKey = useRef<string | null>(null);
  const [evidence, setEvidence] = useState<LinkableStudyEvidence[]>([]);
  const [evidenceState, setEvidenceState] = useState<EvidenceState>("idle");
  const [unavailableKinds, setUnavailableKinds] = useState<
    LinkableStudyEvidence["kind"][]
  >([]);
  const [savingStudyAssociation, setSavingStudyAssociation] = useState(false);
  const [pendingKind, setPendingKind] = useState<string | null>(null);
  const [proposedRecord, setProposedRecord] =
    useState<LinkableStudyEvidence | null>(null);
  const loadingEvidence = useRef(false);

  useEffect(() => {
    if (loadingEvidence.current || evidenceState !== "idle") {
      return;
    }
    loadingEvidence.current = true;
    setEvidenceState("loading");
    loadLinkableStudyEvidence({ projectId })
      .then((result) => {
        if (result.ok) {
          setEvidence(result.evidence);
          setUnavailableKinds(result.unavailableKinds);
          setEvidenceState("loaded");
        } else {
          setEvidence([]);
          setEvidenceState("error");
        }
      })
      .catch(() => setEvidenceState("error"))
      .finally(() => {
        loadingEvidence.current = false;
      });
  }, [evidenceState, projectId]);

  useEffect(() => {
    const key = `${projectId}:${applicationId}:${applicationRevision ?? ""}`;
    if (loadedKey.current === key) {
      return;
    }
    loadedKey.current = key;
    controller.load(projectId, applicationId).catch(() => undefined);
  }, [applicationId, applicationRevision, controller, projectId]);

  async function saveArtifact(
    kind: "draft" | "snapshot",
    action: () => ReturnType<typeof controller.createDraft>
  ) {
    const before = controller.getSnapshot().view;
    if (!before) {
      return false;
    }
    const ids = (view: typeof before) =>
      kind === "draft"
        ? view.drafts.map((draft) => draft.draftId)
        : view.snapshots.map((snapshot) => snapshot.snapshotId);
    const known = new Set(ids(before));
    const error = await action();
    const after = controller.getSnapshot().view;
    if (error !== null || after?.applicationId !== applicationId) {
      return false;
    }
    const artifactId = ids(after).find((id) => !known.has(id));
    if (artifactId && onSaved) {
      onSaved({
        kind: "student500_application",
        operation: "preparation",
        targetId: applicationId,
        artifactId,
        artifactKind: kind,
      });
    } else {
      onChanged?.();
    }
    return Boolean(artifactId);
  }

  function notifyPreparationChange(
    result: ReturnType<typeof controller.createDraft>
  ) {
    result
      .then((error) => {
        if (
          error === null &&
          controller.getSnapshot().view?.applicationId === applicationId
        ) {
          onChanged?.();
        }
      })
      .catch(() => undefined);
  }

  const handlers: PreparationHandlers = {
    createDraft: () => {
      saveArtifact("draft", controller.createDraft).catch(() => undefined);
    },
    createSnapshot: () => {
      saveArtifact("snapshot", controller.createSnapshot).catch(
        () => undefined
      );
    },
    saveDraft: (baseDraftId, edits) =>
      saveArtifact("draft", () =>
        controller.saveDraft(baseDraftId, edits)
      ).catch(() => false),
    refreshDraft: () => {
      controller.load(projectId, applicationId).catch(() => undefined);
    },
    selectFact: (factAssertionId, factVersion) => {
      notifyPreparationChange(
        controller.selectFact(factAssertionId, factVersion)
      );
    },
    setSchoolContext: (kind) => {
      setProposedRecord(null);
      const intent = resolveSchoolKindIntent(kind);
      if (intent.defer) {
        // First use: no mutation until an authorized record is chosen, because a
        // null identifier is not a valid binding.
        setPendingKind(kind);
        return;
      }
      // `none` / directly reported CoE clear any binding and pending selection.
      setPendingKind(null);
      notifyPreparationChange(controller.setSchoolContext(intent.request));
    },
    unselectFact: (factReferenceId) => {
      notifyPreparationChange(controller.unselectFact(factReferenceId));
    },
  };

  async function saveStudyAssociation() {
    if (!proposedRecord || state.pendingAction || savingStudyAssociation) {
      return;
    }
    setSavingStudyAssociation(true);
    try {
      const selection = proposedRecord;
      const request = schoolContextRequestFromRecord(selection);
      const error = await controller.setSchoolContext(request);
      const refreshed = controller.getSnapshot().view;
      const context = refreshed?.schoolContext;
      if (
        error === null &&
        refreshed?.applicationId === applicationId &&
        context?.kind === request.kind &&
        (request.kind === "school_application"
          ? context.schoolApplicationId
          : context.admissionCaseId) === selection.id
      ) {
        setPendingKind(null);
        setProposedRecord(null);
        onSaved?.({
          kind: "student500_application",
          targetId: applicationId,
          operation: "evidence",
        });
      }
    } finally {
      setSavingStudyAssociation(false);
    }
  }

  return (
    <Student500PreparationView
      copy={copy}
      evidence={evidence}
      evidenceState={evidenceState}
      factLabels={
        getWorkspaceCopy(locale.startsWith("zh") ? "zh-CN" : "en").projectEntry
          .facts.keyLabels
      }
      handlers={handlers}
      locale={locale}
      onDraftDirtyChange={onDirtyChange}
      onSaveRecord={() => saveStudyAssociation().catch(() => undefined)}
      onSelectRecord={setProposedRecord}
      pendingKind={pendingKind}
      proposedRecord={proposedRecord}
      savingStudyAssociation={savingStudyAssociation}
      state={state}
      unavailableKinds={unavailableKinds}
    />
  );
}
