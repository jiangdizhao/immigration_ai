"use client";
import {
  gsInputs,
  type GsReadiness,
} from "@/lib/student-500/preparation/gs-readiness";
import { useSession } from "next-auth/react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type Student500GsSuggestion,
  Student500ReviewedDraft,
} from "@/components/student-500-reviewed-draft";

import {
  copyReadyGsText,
  editableGsSections,
  gsQuestions,
  gsWordCount,
} from "@/lib/student-500/preparation/gs-questions";
import { baselineParameters } from "@/lib/student-500/requirement-parameters";
import type { BusinessSave } from "@/lib/workspace/project-guidance";
import {
  createStudent500PreparationController,
  type LinkableStudyEvidence,
  loadLinkableStudyEvidence,
  needsLinkableStudyEvidence,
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
import {
  notifySavedStep,
  usePreparationCheck,
} from "./student-500-check-result";
import {
  useStudentWorkingDraft,
  WorkingDraftStatus,
} from "./student-500-working-draft";

type PanelCopy = WorkspaceCopy["student500"];

export type EvidenceState = "idle" | "loading" | "loaded" | "error";

export type PreparationHandlers = {
  readonly selectFact: (factAssertionId: string, factVersion: number) => void;
  readonly unselectFact: (factReferenceId: string) => void;
  readonly setSchoolContext: (kind: string) => void;
  readonly createDraft: () => void;
  readonly prepareDraft?: () => Promise<string | null>;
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
  other_relevant_information: "其他相关信息",
  additional_student_visa_history: "额外签证历史（如适用）",
};

const workingGsDrafts = new Map<
  string,
  {
    edits: Record<string, string>;
    generated: Record<string, string>;
    gaps: Record<string, string>;
    sources?: Record<string, string[]>;
    baseDraftId: string | null;
  }
>();

/** Editable provisional GS draft with immutable version history. */
export function GsInformation({
  assessment,
  zh,
}: {
  assessment: GsReadiness;
  zh: boolean;
}) {
  const label = (key: keyof typeof gsInputs) => gsInputs[key][zh ? 1 : 0];
  return (
    <section data-testid="gs-readiness" className="space-y-2 text-sm">
      <h4 className="font-semibold">
        {assessment.ready
          ? zh
            ? "已填写必要项目，生成时将核对内容"
            : "Required entries saved. Content will be checked during drafting."
          : zh
            ? "生成前请补充并保存"
            : "Complete and save before generating"}
      </h4>
      {assessment.questions.map((q, index) => (
        <div className="rounded border p-2" key={gsQuestions[index].en}>
          <strong>
            {index + 1}. {gsQuestions[index][zh ? "zh" : "en"]}
          </strong>
          <p className={q.missing.length ? "text-amber-900" : "text-slate-700"}>
            {q.applicability === "not_applicable"
              ? zh
                ? "不适用"
                : "Not applicable"
              : q.missing.length
                ? zh
                  ? "待补充或核对"
                  : "Needs attention"
                : zh
                  ? "已填写"
                  : "Required entries recorded"}
          </p>
          {q.available.length > 0 && (
            <p className="text-xs">
              {zh ? "已有资料 · " : "Available · "}
              {q.available.map(label).join(" / ")}
            </p>
          )}
          {q.missing.map((k) => (
            <button
              key={k}
              type="button"
              className="block text-left text-blue-800 underline"
              onClick={() => {
                const target =
                  k === "workConflict"
                    ? "employmentStatus"
                    : k === "confirmation"
                      ? "gsNotesConfirmed"
                      : k === "conflict"
                        ? "course"
                        : k === "gsOther" || k === "otherConflict"
                          ? "gsOtherStatus"
                          : k;
                const field = document.querySelector<HTMLElement>(
                  '[data-testid="student500-field-' + target + '"]'
                );
                field?.scrollIntoView({ block: "center" });
                field?.focus();
              }}
            >
              {label(k)}
            </button>
          ))}
          {q.optional.length > 0 && (
            <p className="text-xs">
              {zh ? "可选补充 · " : "Optional · "}
              {q.optional.map(label).join(" / ")}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
export function PreparationDraft({
  copy,
  handlers,
  view,
  onDirtyChange,
  detailsDirty = false,
  registerStepSave,
  saveError,
  pending = false,
  mutationPending = false,
  locale = "en",
}: {
  copy: PanelCopy;
  handlers: PreparationHandlers;
  view: PreparationView;
  onDirtyChange?: (dirty: boolean) => void;
  detailsDirty?: boolean;
  registerStepSave?: (save: (() => Promise<boolean>) | null) => void;
  saveError?: PreparationErrorKind | null;
  pending?: boolean;
  mutationPending?: boolean;
  locale?: string;
}) {
  const { data: session } = useSession();
  const draftKey = session?.user?.id
    ? JSON.stringify([session.user.id, view.projectId, view.applicationId])
    : null;
  const stored = draftKey ? workingGsDrafts.get(draftKey) : undefined;
  const latest = view.drafts.at(-1) ?? null;
  const [edits, setEdits] = useState<Record<string, string>>(
    stored?.edits ?? {}
  );
  const [generated, setGenerated] = useState<Record<string, string>>(
    stored?.generated ?? {}
  );
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [copyStatus, setCopyStatus] = useState("");
  const [generationGaps, setGenerationGaps] = useState<Record<string, string>>(
    stored?.gaps ?? {}
  );
  const [generationSources, setGenerationSources] = useState<
    Record<string, string[]>
  >(stored?.sources ?? {});
  const [generating, setGenerating] = useState(false);
  const [baseDraftId, setBaseDraftId] = useState<string | null>(
    stored?.baseDraftId ?? null
  );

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
    hasUnsavedPreparationEdits(
      editableGsSections((pinnedBase ?? latest)?.sections ?? []),
      edits
    );
  const { check } = usePreparationCheck(
    draftKey
      ? `/api/projects/${view.projectId}/student-500-applications/${view.applicationId}`
      : null,
    "student500_gs",
    JSON.stringify([view.applicationRevision, latest?.draftId])
  );
  const wordLimit =
    check?.parameters.gsWordLimit ?? baselineParameters.gsWordLimit;
  const checkpoint = useStudentWorkingDraft({
    projectId: view.projectId,
    applicationId: view.applicationId,
    step: "student500_gs",
    kind: "gs",
    enabled: !readOnly,
    baseVersion: baseDraftId ?? latest?.draftId ?? "",
    reset: () => setEdits({}),
    restore: (content, version) => {
      const source = view.drafts.find((d) => d.draftId === version);
      if (!source || source.redactedSectionCount) return;
      if (
        content.edits &&
        typeof content.edits === "object" &&
        Object.values(content.edits).every((value) => typeof value === "string")
      ) {
        setBaseDraftId(version);
        setEdits(content.edits as Record<string, string>);
      }
    },
  });
  const base = dirty ? (pinnedBase ?? latest) : latest;
  const editableSections = editableGsSections(base?.sections ?? []);
  const newerVersion =
    dirty && baseDraftId !== null && baseDraftId !== latest?.draftId;
  useLayoutEffect(() => {
    if (draftKey) {
      if (dirty) {
        workingGsDrafts.set(draftKey, {
          edits,
          generated,
          gaps: generationGaps,
          sources: generationSources,
          baseDraftId,
        });
      } else {
        workingGsDrafts.delete(draftKey);
      }
    }
    onDirtyChange?.(generating || mutationPending);
  }, [
    dirty,
    generating,
    mutationPending,
    draftKey,
    edits,
    generated,
    generationGaps,
    generationSources,
    baseDraftId,
    onDirtyChange,
  ]);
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
    const explicitEdits = Object.fromEntries(
      Object.entries(edits).filter(
        ([key, wording]) => generated[key] !== wording
      )
    );
    checkpoint.edit({ edits: { ...explicitEdits, [sectionKey]: text } });
    setEdits((current) => {
      const updated = { ...current, [sectionKey]: text };
      if (missingBase) {
        return updated;
      }
      return Object.fromEntries(
        changedPreparationSections(editableSections, updated).map((edit) => [
          edit.sectionKey,
          edit.text,
        ])
      );
    });
  }

  function applyGenerated(
    draftId: string,
    sections: Student500GsSuggestion[],
    sourceLabels: string[]
  ) {
    const suggestions = Object.fromEntries(
      sections
        .filter(({ text }) => text.trim())
        .map(({ sectionKey, text }) => [sectionKey, text])
    );
    const newWording = Object.fromEntries(
      Object.entries(suggestions).filter(
        ([key]) =>
          !base?.sections.some(
            (section) => section.sectionKey === key && section.text.trim()
          )
      )
    );
    setTranslations(
      Object.fromEntries(sections.map((s) => [s.sectionKey, s.translation]))
    );
    setGenerated(suggestions);
    setGenerationSources(
      Object.fromEntries(
        sections.map(({ sectionKey, sources }) => [
          sectionKey,
          sources.map((index) => sourceLabels[index - 1]).filter(Boolean),
        ])
      )
    );
    setGenerationGaps(
      Object.fromEntries(
        sections
          .filter(({ question }) => question)
          .map(({ sectionKey, question }) => [sectionKey, question ?? ""])
      )
    );
    setBaseDraftId(draftId);
    setEdits((current) => ({ ...newWording, ...current }));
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

  async function save(): Promise<boolean> {
    if (!dirty && !base?.stale) return true;
    if (
      !base ||
      newerVersion ||
      checkpoint.status === "conflict" ||
      checkpoint.status === "blocked" ||
      readOnly ||
      pending ||
      generating
    )
      return false;
    const sequence = checkpoint.editSequence();
    const saved = await handlers.saveDraft(
      base.draftId,
      changedPreparationSections(editableSections, edits)
    );
    if (saved === true && checkpoint.editSequence() === sequence) {
      notifySavedStep(view.projectId, view.applicationId, "student500_gs");
      checkpoint.edit(null);
      setEdits({});
      setGenerated({});
      setGenerationGaps({});
      setGenerationSources({});
      setBaseDraftId(null);
      return true;
    }
    return false;
  }
  const latestSave = useRef(save);
  latestSave.current = save;
  useEffect(() => {
    if (!registerStepSave) return;
    registerStepSave(() => latestSave.current());
    return () => registerStepSave(null);
  }, [registerStepSave]);

  const nextUnansweredQuestion =
    base?.redactedSectionCount === 0
      ? gsQuestions.find(
          (question, index) =>
            (index < 4 ||
              (index === 4 &&
                check?.requirements.find((r) => r.id === "gs_extra")
                  ?.applicability === "applicable")) &&
            !base.sections.some(
              (section) =>
                (question.sections as readonly string[]).includes(
                  section.sectionKey
                ) &&
                section.source === "customer_text" &&
                gsWordCount(section.text) > 0
            )
        )
      : undefined;
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <h4 className="text-xs font-semibold text-slate-900">
        {copy.prepDraftHeading}
      </h4>
      <WorkingDraftStatus draft={checkpoint} zh={zh} />
      {(historyId ?? latest?.draftId) && (
        <div className="flex gap-3 text-sm">
          {["docx", "pdf"].map((format) => (
            <a
              className="underline"
              href={`/api/projects/${view.projectId}/student-500-applications/${view.applicationId}/preparation/drafts/${historyId ?? latest?.draftId}?format=${format}`}
              key={format}
            >
              {zh ? "下载已保存版本" : "Download saved version"} ·{" "}
              {format.toUpperCase()}
            </a>
          ))}
        </div>
      )}
      {check?.gsReadiness ? (
        <GsInformation assessment={check.gsReadiness} zh={zh} />
      ) : (
        <p role="status">
          {zh
            ? "正在核对资料，暂不能生成。"
            : "Generation requires a current information check."}
        </p>
      )}
      {detailsDirty && (
        <p role="status">
          {zh ? "请先保存修改。" : "Save your changes first."}
        </p>
      )}
      {!readOnly && !base?.stale && handlers.prepareDraft ? (
        <Student500ReviewedDraft
          applicationId={view.applicationId}
          apply={applyGenerated}
          disabled={
            pending ||
            dirty ||
            newerVersion ||
            detailsDirty ||
            !check?.gsReadiness.ready
          }
          draftId={base?.draftId ?? null}
          locale={locale}
          onBusy={setGenerating}
          prepareDraft={async () =>
            base?.draftId ?? (await handlers.prepareDraft?.()) ?? null
          }
          projectId={view.projectId}
        />
      ) : null}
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
          <div
            className="rounded border border-slate-200 p-2 text-xs"
            data-guidance-control={
              nextUnansweredQuestion ? undefined : "student500-gs-responses"
            }
            data-testid="prep-gs-question-guide"
          >
            <p className="font-semibold">
              {zh ? "官方答题提纲" : "Official questions"}
            </p>
            <p>
              {zh
                ? `可用中文提供资料生成英文草稿，每题最多 ${wordLimit} 词。下方工作草稿仍可编辑。`
                : `Use Chinese or English notes to draft English answers of up to ${wordLimit} words per question. Edit the working sections below.`}
            </p>
            <ol className="ml-4 list-decimal space-y-1">
              {gsQuestions.map((question) => {
                const source = question.sections
                  .map((key) => {
                    const section = base.sections.find(
                      (item) => item.sectionKey === key
                    );
                    return (
                      edits[key] ??
                      (section?.source !== "customer_text"
                        ? ""
                        : (section?.text ?? ""))
                    );
                  })
                  .join(" ");
                const words = gsWordCount(source);
                return (
                  <li
                    className={words > wordLimit ? "text-amber-900" : undefined}
                    key={question.en}
                  >
                    {zh ? question.zh : question.en} · {words}/{wordLimit}{" "}
                    {zh ? "词" : "words"}
                    {words > 0 && (
                      <button
                        type="button"
                        className="ml-2 text-blue-800 underline"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              copyReadyGsText(source)
                            );
                            setCopyStatus(zh ? "已复制" : "Copied");
                          } catch {
                            setCopyStatus(
                              zh
                                ? "请手动复制"
                                : "Select and copy the answer manually"
                            );
                          }
                        }}
                      >
                        {zh ? "复制回答" : "Copy answer"}
                      </button>
                    )}
                    {words === 0 && (zh ? " · 尚无答案" : " · No answer yet")}
                  </li>
                );
              })}
            </ol>
            <output>{copyStatus}</output>
            <p className="mt-1">
              {zh
                ? "曾持学生签证，或在澳洲境内持非学生签证递交时，请核对额外问题。"
                : "Check for an extra question if you previously held a Student visa or apply in Australia on a different visa."}
            </p>
          </div>
          {gsQuestions.map((question) => (
            <fieldset className="space-y-2" key={question.en}>
              <legend className="text-xs font-semibold">
                {zh ? question.zh : question.en}
              </legend>
              {editableSections
                .filter((section) =>
                  (question.sections as readonly string[]).includes(
                    section.sectionKey
                  )
                )
                .map((section) => (
                  <div className="space-y-1" key={section.sectionKey}>
                    <label className="block">
                      <span className="text-[10px] font-semibold text-slate-600">
                        {locale.startsWith("zh")
                          ? (gsSectionChinese[section.sectionKey] ?? "草稿部分")
                          : section.heading}
                      </span>
                      <textarea
                        className="mt-1 h-24 w-full rounded-lg border border-slate-300 px-2 py-1 text-[11px] text-slate-900"
                        data-guidance-control={
                          section.sectionKey ===
                          nextUnansweredQuestion?.sections[0]
                            ? "student500-gs-responses"
                            : undefined
                        }
                        data-testid={`prep-draft-section-${section.sectionKey}`}
                        disabled={pending || generating}
                        onChange={(event) => {
                          setEditedSection(
                            section.sectionKey,
                            event.target.value
                          );
                        }}
                        readOnly={readOnly}
                        value={
                          edits[section.sectionKey] ??
                          (section.source === "missing" ? "" : section.text)
                        }
                      />
                      {(
                        edits[section.sectionKey] ??
                        (section.source === "missing" ? "" : section.text)
                      ).trim() ? (
                        <span className="text-[10px] text-slate-600">
                          {edits[section.sectionKey] === undefined
                            ? zh
                              ? "已保存文字"
                              : "Saved wording"
                            : edits[section.sectionKey] ===
                                generated[section.sectionKey]
                              ? zh
                                ? "AI 草稿，待核对"
                                : "AI working text. Check before saving."
                              : zh
                                ? "未保存的编辑"
                                : "Unsaved edit"}
                        </span>
                      ) : generationGaps[section.sectionKey] ? null : (
                        <span className="text-[10px] text-amber-900">
                          {copy.prepDraftPlaceholder}
                        </span>
                      )}
                    </label>
                    {translations[section.sectionKey] &&
                      generated[section.sectionKey] && (
                        <details className="text-xs">
                          <summary>
                            {zh
                              ? "AI 建议原文的中文翻译"
                              : "Chinese translation of the original suggestion"}
                          </summary>
                          <p lang="zh-CN">{translations[section.sectionKey]}</p>
                        </details>
                      )}
                    {generationGaps[section.sectionKey] ? (
                      <p className="text-xs text-amber-900">
                        {generationGaps[section.sectionKey]}
                      </p>
                    ) : null}
                    {generated[section.sectionKey] &&
                    (edits[section.sectionKey] ?? section.text) !==
                      generated[section.sectionKey] ? (
                      <details className="text-xs">
                        <summary>
                          {zh ? "查看建议措辞" : "View suggested wording"}
                        </summary>
                        <p className="whitespace-pre-wrap">
                          {generated[section.sectionKey]}
                        </p>
                        <button
                          className="underline"
                          disabled={readOnly || pending || generating}
                          onClick={() =>
                            setEditedSection(
                              section.sectionKey,
                              generated[section.sectionKey]
                            )
                          }
                          type="button"
                        >
                          {zh ? "使用此建议" : "Use this wording"}
                        </button>
                      </details>
                    ) : null}
                    {generationSources[section.sectionKey]?.length ? (
                      <details className="text-xs">
                        <summary>
                          {zh ? "建议依据" : "Sources for suggestion"}
                        </summary>
                        <ul className="list-disc pl-4">
                          {generationSources[section.sectionKey].map(
                            (label, index) => (
                              <li key={`${index}:${label}`}>{label}</li>
                            )
                          )}
                        </ul>
                      </details>
                    ) : null}
                    {section.text !== copyReadyGsText(section.text) &&
                    section.text.includes("(source: ") ? (
                      <p className="text-xs text-slate-600">
                        {zh
                          ? "复制用文本会单独处理系统来源编号。"
                          : "The copy-ready version omits the old source annotation."}
                      </p>
                    ) : null}
                  </div>
                ))}
            </fieldset>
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
                            editableGsSections(latest.sections),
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
          {!registerStepSave && (
            <button
              className="rounded-lg bg-[#001736] px-3 py-1.5 text-xs font-semibold text-white"
              data-testid="prep-draft-save"
              disabled={
                pending ||
                generating ||
                readOnly ||
                checkpoint.status === "blocked" ||
                checkpoint.status === "conflict" ||
                newerVersion ||
                (!dirty && !base.stale)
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
          )}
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
          disabled={readOnly || pending || dirty || generating}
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
                checkpoint.status === "blocked" ||
                checkpoint.status === "conflict" ||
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
            <li key={snapshot.snapshotId}>
              <details
                className="rounded-md border p-2 text-xs"
                data-testid={`prep-artifact-${snapshot.snapshotId}`}
              >
                <summary className="cursor-pointer font-medium">
                  {copy.prepSnapshotHeading} · v{snapshot.version} ·{" "}
                  {new Date(snapshot.createdAt).toLocaleDateString()}
                  {snapshot.stale ? ` · ${copy.prepSnapshotStale}` : ""}
                </summary>
                {snapshot.stale ? (
                  <p>
                    {snapshot.staleReasons
                      .map((reason) => copy.prepStaleReason[reason] ?? reason)
                      .join(", ")}
                  </p>
                ) : null}
                {snapshot.content ? (
                  <div className="mt-2 space-y-2">
                    <p>
                      {copy.prepDraftHeading} ·{" "}
                      {snapshot.content.draftVersion
                        ? `v${snapshot.content.draftVersion}`
                        : copy.prepDraftEmpty}
                    </p>
                    <p>
                      {copy.prepCoverage.covered_by_authorized_fact} ·{" "}
                      {snapshot.content.factCount}
                    </p>
                    <ul className="list-inside list-disc">
                      {snapshot.content.requirements.map(
                        ({ requirementKey, coverage, gaps }) => (
                          <li key={requirementKey}>
                            {copy.requirementLabels[requirementKey] ??
                              requirementKey}{" "}
                            · {copy.prepCoverage[coverage] ?? coverage}
                            {gaps.length
                              ? ` · ${gaps.map((gap) => copy.prepCoverage[gap] ?? gap.replaceAll("_", " ")).join(", ")}`
                              : ""}
                          </li>
                        )
                      )}
                    </ul>
                    <ul className="list-inside list-disc">
                      {snapshot.content.nextActions.map((action) => (
                        <li key={action}>
                          {copy.prepAction[action] ??
                            action.replaceAll("_", " ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </details>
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
    <section
      className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3"
      data-testid="prep-current-overview"
    >
      <h4 className="text-sm font-semibold text-slate-900">
        {copy.prepGapsHeading}
      </h4>
      <p className="text-xs text-slate-700">
        {copy.prepDraftHeading} ·{" "}
        {view.drafts.at(-1)
          ? `v${view.drafts.at(-1)?.version}`
          : copy.prepDraftEmpty}
        {view.drafts.at(-1)?.stale ? ` · ${copy.prepDraftStale}` : ""}
      </p>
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
    </section>
  );
}

/** Pure, SSR-testable composition of the whole preparation section. */
export function Student500PreparationView({
  compact = false,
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
  detailsDirty = false,
  registerStepSave,
  factLabels,
}: {
  copy: PanelCopy;
  compact?: boolean;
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
  detailsDirty?: boolean;
  registerStepSave?: (save: (() => Promise<boolean>) | null) => void;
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
      {compact ? (
        <details className="rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {locale?.startsWith("zh")
              ? "已选资料和要求"
              : "Selected information and requirements"}
          </summary>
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
              savingStudyAssociation ||
              state.pendingAction === "set_school_context"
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
        </details>
      ) : (
        <>
          {" "}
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
              savingStudyAssociation ||
              state.pendingAction === "set_school_context"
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
        </>
      )}
      <PreparationDraft
        copy={copy}
        handlers={handlers}
        locale={locale}
        mutationPending={state.pendingAction !== null}
        onDirtyChange={onDraftDirtyChange}
        detailsDirty={detailsDirty}
        registerStepSave={registerStepSave}
        pending={state.loading || state.pendingAction !== null}
        saveError={state.error}
        view={view}
      />
      {compact ? (
        <details className="rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {locale?.startsWith("zh")
              ? "已保存版本和准备概览"
              : "Saved versions and preparation overview"}
          </summary>
          <PreparationSnapshots copy={copy} handlers={handlers} view={view} />
          <PreparationOverview copy={copy} view={view} />
          <p
            className="text-[10px] text-slate-500"
            data-testid="prep-disclosures"
          >
            {copy.prepUnavailable === "" ? "" : copy.prepNotice}
          </p>
        </details>
      ) : (
        <>
          {" "}
          <PreparationSnapshots copy={copy} handlers={handlers} view={view} />
          <PreparationOverview copy={copy} view={view} />
          <p
            className="text-[10px] text-slate-500"
            data-testid="prep-disclosures"
          >
            {copy.prepUnavailable === "" ? "" : copy.prepNotice}
          </p>
        </>
      )}
    </section>
  );
}

/** Runtime wrapper: one controller per application, keyed by Project + id. */
export function Student500PreparationSection({
  applicationId,
  compact = false,
  applicationRevision,
  copy,
  projectId,
  onDirtyChange,
  onChanged,
  onSaved,
  detailsDirty = false,
  registerStepSave,
  locale = "en",
}: {
  applicationId: string;
  compact?: boolean;
  applicationRevision?: number;
  copy: PanelCopy;
  locale?: string;
  projectId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onChanged?: () => void;
  onSaved?: (save: BusinessSave) => void;
  detailsDirty?: boolean;
  registerStepSave?: (save: (() => Promise<boolean>) | null) => void;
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
    const reload = (event: Event) => {
      if (
        (event as CustomEvent).detail ===
        `/api/projects/${projectId}/student-500-applications/${applicationId}`
      )
        controller.load(projectId, applicationId).catch(() => undefined);
    };
    window.addEventListener("student500-preparation-checked", reload);
    return () =>
      window.removeEventListener("student500-preparation-checked", reload);
  }, [projectId, applicationId, controller]);
  const savedStudyKind = state.view?.schoolContext?.kind;
  const needsLinkedEvidence = needsLinkableStudyEvidence(
    pendingKind,
    savedStudyKind
  );
  useEffect(() => {
    // School/Admissions lookups are only needed for a selected or saved link.
    // They must not hold up an unrelated new Student 500 application.
    if (
      !needsLinkedEvidence ||
      loadingEvidence.current ||
      evidenceState !== "idle"
    ) {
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
  }, [evidenceState, projectId, needsLinkedEvidence]);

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
    prepareDraft: async () => {
      const before = controller.getSnapshot();
      if (
        before.projectId !== projectId ||
        before.applicationId !== applicationId
      ) {
        return null;
      }
      const existing = before.view?.drafts.at(-1);
      if (existing) {
        return existing.stale ? null : existing.draftId;
      }
      if ((await controller.createDraft()) !== null) {
        return null;
      }
      return controller.getSnapshot().view?.drafts.at(-1)?.draftId ?? null;
    },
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
      compact={compact}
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
      detailsDirty={detailsDirty}
      registerStepSave={registerStepSave}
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
