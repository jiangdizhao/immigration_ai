"use client";

import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  FileLock2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CommercialPreparationRequestView,
  CommercialPreparationSuggestion,
  CommercialPreparationWorkerView,
} from "@/lib/school-commercial/preparation/contracts";
import type { SiteLocale } from "@/lib/site-locale";
import type {
  StaffCopilotDraftKind,
  StaffCopilotLane,
  StaffCopilotLanguage,
  StaffCopilotQueue,
  StaffCopilotQueueItem,
} from "@/lib/staff-copilot/contracts";
import {
  assignmentScopedValue,
  isCurrentStaffAssignment,
  staffAssignmentMayChange,
} from "@/lib/staff-copilot/presentation";
import type { WorkspaceCopy } from "@/lib/workspace-copy";

type Copy = WorkspaceCopy["staffCopilot"];

const LANES: readonly StaffCopilotLane[] = [
  "needs_verification",
  "waiting_for_student",
  "response_received",
  "ready_for_team",
  "requires_escalation",
];

const DRAFT_KINDS: readonly StaffCopilotDraftKind[] = [
  "missing_document_request",
  "student_follow_up",
  "preparation_guidance",
  "internal_handoff_summary",
  "escalation_recommendation",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function itemLane(item: StaffCopilotQueueItem): StaffCopilotLane | null {
  return item.kind === "application" || item.kind === "restricted"
    ? item.lane
    : null;
}

function sourceLabel(copy: Copy, status: string): string {
  switch (status) {
    case "unverified_customer_declared":
      return copy.sourceStatuses.unverified_customer_declared;
    case "unverified_catalog_match":
      return copy.sourceStatuses.unverified_catalog_match;
    case "synthetic_catalog_match":
      return copy.sourceStatuses.synthetic_catalog_match;
    default:
      return copy.sourceUnverified;
  }
}

function applicationStatusLabel(copy: Copy, status: string): string {
  switch (status) {
    case "draft":
      return copy.laneLabels.needs_verification;
    case "preparing":
      return copy.laneLabels.needs_verification;
    case "package_prepared":
      return copy.packagePreparedRecorded;
    default:
      return copy.laneLabels.requires_escalation;
  }
}

export function StaffCopilotWorkspace({
  copy,
  locale,
  enabled,
}: {
  copy: Copy;
  locale: SiteLocale;
  enabled: boolean;
}) {
  const [queue, setQueue] = useState<StaffCopilotQueue | null>(null);
  const [activeLane, setActiveLane] =
    useState<StaffCopilotLane>("needs_verification");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftKind, setDraftKind] = useState<StaffCopilotDraftKind>(
    "missing_document_request"
  );
  const [language, setLanguage] = useState<StaffCopilotLanguage>(
    locale === "zh-CN" ? "bilingual" : "en"
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loadedPreparation, setPreparation] =
    useState<CommercialPreparationWorkerView | null>(null);
  const [preparationOwner, setPreparationOwner] = useState<string | null>(null);
  const [loadedSuggestion, setSuggestion] =
    useState<CommercialPreparationSuggestion | null>(null);
  const [suggestionOwner, setSuggestionOwner] = useState<string | null>(null);
  const [requestText, setRequestText] = useState("");
  const [preparationBusy, setPreparationBusy] = useState(false);
  const [preparationLoading, setPreparationLoading] = useState(false);
  const [_preparationRevision, setPreparationRevision] = useState(0);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const draftInProgress = draft !== null || loadedSuggestion !== null;
  const mayChangeAssignment = staffAssignmentMayChange({
    loading,
    busy,
    preparationBusy,
    draftOpen: draftInProgress,
  });

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/staff/copilot", {
        cache: "no-store",
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      if (!response.ok) {
        setQueue(null);
        setError(copy.requestFailed);
        return;
      }
      const body: unknown = await response.json();
      if (!isRecord(body) || !isRecord(body.queue)) {
        setQueue(null);
        setError(copy.requestFailed);
        return;
      }
      const next = body.queue as unknown as StaffCopilotQueue;
      if (!Array.isArray(next.items) || !isRecord(next.laneAvailability)) {
        setQueue(null);
        setError(copy.requestFailed);
        return;
      }
      setPreparation(null);
      setPreparationOwner(null);
      setQueue(next);
      const nextSelection =
        next.items.find(
          (item) => item.assignmentId === selectedIdRef.current
        ) ??
        next.items.find((item) => item.kind === "application") ??
        next.items.find((item) => item.kind === "restricted") ??
        next.items.find((item) => item.kind === "invitation") ??
        null;
      if (nextSelection?.assignmentId !== selectedIdRef.current) {
        setSuggestion(null);
        setSuggestionOwner(null);
        setRequestText("");
      }
      selectedIdRef.current = nextSelection?.assignmentId ?? null;
      setSelectedId(nextSelection?.assignmentId ?? null);
      const nextLane = nextSelection ? itemLane(nextSelection) : null;
      if (nextLane) {
        setActiveLane(nextLane);
      }
      setDraft(null);
      setPreparationRevision((revision) => revision + 1);
    } catch {
      setQueue(null);
      setError(copy.requestFailed);
    } finally {
      setLoading(false);
    }
  }, [copy.requestFailed]);

  useEffect(() => {
    if (enabled) {
      loadQueue().catch(() => undefined);
    }
  }, [enabled, loadQueue]);

  const selected = useMemo(
    () => queue?.items.find((item) => item.assignmentId === selectedId) ?? null,
    [queue, selectedId]
  );
  const preparation = assignmentScopedValue(
    preparationOwner,
    selected?.assignmentId ?? null,
    loadedPreparation
  );
  const suggestion = assignmentScopedValue(
    suggestionOwner,
    selected?.assignmentId ?? null,
    loadedSuggestion
  );
  const invitationItems = useMemo(
    () => queue?.items.filter((item) => item.kind === "invitation") ?? [],
    [queue]
  );
  const laneItems = useMemo(
    () =>
      queue?.items.filter(
        (item) => itemLane(item) === activeLane && item.kind !== "invitation"
      ) ?? [],
    [activeLane, queue]
  );

  const selectItem = (item: StaffCopilotQueueItem) => {
    if (!mayChangeAssignment) {
      return;
    }
    selectedIdRef.current = item.assignmentId;
    setSelectedId(item.assignmentId);
    const lane = itemLane(item);
    if (lane) {
      setActiveLane(lane);
    }
    setDraft(null);
    setPreparation(null);
    setPreparationOwner(null);
    setSuggestion(null);
    setRequestText("");
    setError(null);
  };

  useEffect(() => {
    if (!selected || selected.kind !== "application") {
      setPreparation(null);
      setPreparationLoading(false);
      setSuggestion(null);
      setRequestText("");
      return;
    }
    const assignmentId = selected.assignmentId;
    const controller = new AbortController();
    setPreparation(null);
    setPreparationOwner(null);
    setPreparationLoading(true);
    async function loadPreparation() {
      try {
        const response = await fetch(
          `/api/staff/copilot/preparation?assignmentId=${encodeURIComponent(assignmentId)}`,
          {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          }
        );
        const body: unknown = await response.json();
        if (
          controller.signal.aborted ||
          !isCurrentStaffAssignment(assignmentId, selectedIdRef.current)
        ) {
          return;
        }
        if (!response.ok || !isRecord(body) || !isRecord(body.preparation)) {
          setPreparation(null);
          return;
        }
        setPreparationOwner(assignmentId);
        setPreparation(
          body.preparation as unknown as CommercialPreparationWorkerView
        );
      } catch {
        if (!controller.signal.aborted) {
          setPreparation(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setPreparationLoading(false);
        }
      }
    }
    loadPreparation();
    return () => controller.abort();
  }, [selected]);

  const acceptInvitation = async (
    invitation: Extract<StaffCopilotQueueItem, { kind: "invitation" }>
  ) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(invitation.projectId)}/schools/${encodeURIComponent(invitation.schoolApplicationId)}/commercial-assignments`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "accept",
            assignmentId: invitation.assignmentId,
            expectedAssignmentRevision: invitation.assignmentRevision,
            expectedProjectRevision: invitation.projectRevision,
            operationKey: `m5-staff-accept:${crypto.randomUUID()}`,
          }),
        }
      );
      if (!response.ok) {
        setError(copy.requestFailed);
        return;
      }
      await loadQueue();
    } catch {
      setError(copy.requestFailed);
    } finally {
      setBusy(false);
    }
  };

  const generateDraft = async () => {
    if (!selected || selected.kind !== "application") {
      return;
    }
    const assignmentId = selected.assignmentId;
    setBusy(true);
    setError(null);
    setDraft(null);
    setCopied(false);
    try {
      const response = await fetch("/api/staff/copilot/draft", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assignmentId: selected.assignmentId,
          kind: draftKind,
          language,
        }),
      });
      const body: unknown = await response.json();
      if (!isCurrentStaffAssignment(assignmentId, selectedIdRef.current)) {
        return;
      }
      if (!response.ok || !isRecord(body) || typeof body.draft !== "string") {
        setError(copy.requestFailed);
        return;
      }
      setDraft(body.draft);
    } catch {
      setError(copy.requestFailed);
    } finally {
      setBusy(false);
    }
  };

  const copyDraft = async () => {
    if (!draft) {
      return;
    }
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {
      setError(copy.requestFailed);
    }
  };

  const suggestRequest = async () => {
    if (!selected || selected.kind !== "application") {
      return;
    }
    const assignmentId = selected.assignmentId;
    setPreparationBusy(true);
    setError(null);
    setSuggestion(null);
    setRequestText("");
    try {
      const response = await fetch("/api/staff/copilot/suggestion", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignmentId: selected.assignmentId, language }),
      });
      const body: unknown = await response.json();
      if (!isCurrentStaffAssignment(assignmentId, selectedIdRef.current)) {
        return;
      }
      if (
        !response.ok ||
        !isRecord(body) ||
        !isRecord(body.suggestion) ||
        typeof body.suggestion.category !== "string" ||
        typeof body.suggestion.requestText !== "string"
      ) {
        setError(copy.requestFailed);
        return;
      }
      const result =
        body.suggestion as unknown as CommercialPreparationSuggestion;
      setSuggestionOwner(assignmentId);
      setSuggestion(result);
      setRequestText(result.requestText);
    } catch {
      setError(copy.requestFailed);
    } finally {
      setPreparationBusy(false);
    }
  };

  const confirmRequest = async () => {
    if (
      !selected ||
      selected.kind !== "application" ||
      !preparation ||
      preparation.consent !== "active" ||
      !suggestion ||
      !requestText.trim()
    ) {
      return;
    }
    const assignmentId = selected.assignmentId;
    setPreparationBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/staff/copilot/preparation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assignmentId: selected.assignmentId,
          expectedTargetRevision: selected.targetRevision,
          category: suggestion.category,
          requestText,
          operationKey: crypto.randomUUID(),
        }),
      });
      const _body: unknown = await response.json();
      if (!isCurrentStaffAssignment(assignmentId, selectedIdRef.current)) {
        return;
      }
      if (!response.ok) {
        setError(
          response.status === 409 ? copy.duplicateRequest : copy.requestFailed
        );
        return;
      }
      setSuggestion(null);
      setRequestText("");
      setPreparationRevision((revision) => revision + 1);
      await loadQueue();
    } catch {
      setError(copy.requestFailed);
    } finally {
      setPreparationBusy(false);
    }
  };

  const copyReviewSummary = async () => {
    if (!selected || selected.kind !== "application") {
      return;
    }
    const rows = preparation?.requests ?? [];
    const requestSummary = rows.map(
      (request: CommercialPreparationRequestView) => {
        const response = request.responseText
          ? `\n${copy.customerResponse} (${copy.responseUnverified}): ${request.responseText}`
          : "";
        return `${copy.requestCategories[request.category]}: ${request.status === "open" ? copy.waitingCustomer : copy.responseReceived}\n${copy.requestText}: ${request.requestText}${response}`;
      }
    );
    const summary = [
      `${copy.selectedApplication}: ${selected.institutionName} — ${selected.courseTitle}`,
      `${copy.intake}: ${selected.intakeLabel ?? copy.intakeMissing}`,
      `${copy.sourceStatus}: ${sourceLabel(copy, selected.sourceStatus)}`,
      ...requestSummary,
      copy.ownerReviewInstruction,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    } catch {
      setError(copy.requestFailed);
    }
  };

  if (!enabled) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        {copy.disabled}
      </div>
    );
  }

  return (
    <section
      aria-label={copy.title}
      className="space-y-4"
      data-testid="staff-copilot-workspace"
    >
      <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-950 sm:text-2xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{copy.subtitle}</p>
          </div>
          <button
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            disabled={!mayChangeAssignment}
            onClick={() => loadQueue().catch(() => undefined)}
            type="button"
          >
            <RefreshCw aria-hidden="true" className="size-4" />
            {copy.retry}
          </button>
        </div>
        <details className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700">
          <summary className="cursor-pointer font-semibold">
            {locale === "zh-CN" ? "工作范围" : "Work scope"}
          </summary>
          <p className="mt-2">{copy.notice}</p>
        </details>
      </header>

      {error ? (
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      {loading && !queue ? (
        <output className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          {copy.loading}
        </output>
      ) : null}

      {queue ? (
        <>
          {invitationItems.length > 0 ? (
            <section
              aria-label={copy.invitationTitle}
              className="rounded-2xl border border-sky-200 bg-sky-50 p-4"
            >
              <h2 className="font-semibold text-sky-950">
                {copy.invitationTitle}
              </h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {invitationItems.map((item) => (
                  <article
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-white p-3"
                    key={item.assignmentId}
                  >
                    <div className="text-xs leading-5 text-slate-700">
                      <p>{copy.selectedApplication}</p>
                    </div>
                    <button
                      className="rounded-lg bg-sky-800 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-900 disabled:opacity-50"
                      disabled={!mayChangeAssignment}
                      onClick={() => acceptInvitation(item)}
                      type="button"
                    >
                      {busy ? copy.accepting : copy.acceptInvitation}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-[minmax(16rem,0.75fr)_minmax(0,1.6fr)]">
            <aside className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="grid grid-cols-2 gap-2 xl:grid-cols-1">
                {LANES.map((lane) => {
                  const count = queue.items.filter(
                    (item) => itemLane(item) === lane
                  ).length;
                  const unavailable =
                    queue.laneAvailability[lane] !== "available";
                  return (
                    <button
                      aria-pressed={activeLane === lane}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium ${activeLane === lane ? "border-sky-700 bg-sky-50 text-sky-950" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                      disabled={!mayChangeAssignment}
                      key={lane}
                      onClick={() => {
                        setActiveLane(lane);
                        selectedIdRef.current = null;
                        setSelectedId(null);
                        setDraft(null);
                      }}
                      type="button"
                    >
                      <span>{copy.laneLabels[lane]}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums">
                        {unavailable ? "—" : count}
                      </span>
                    </button>
                  );
                })}
              </div>
              {queue.laneAvailability[activeLane] !== "available" ? (
                <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                  {copy.laneUnavailable}
                </p>
              ) : laneItems.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                  {copy.empty}
                </p>
              ) : (
                <ul className="space-y-2">
                  {laneItems.map((item) => (
                    <li key={item.assignmentId}>
                      <button
                        aria-current={
                          selectedId === item.assignmentId ? "true" : undefined
                        }
                        className={`w-full rounded-xl border p-3 text-left ${selectedId === item.assignmentId ? "border-sky-700 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}
                        disabled={!mayChangeAssignment}
                        onClick={() => selectItem(item)}
                        type="button"
                      >
                        <span className="block text-sm font-semibold text-slate-900">
                          {item.kind === "application"
                            ? item.institutionName
                            : copy.laneLabels.requires_escalation}
                        </span>
                        {item.kind === "application" ? (
                          <span className="mt-1 block truncate text-xs text-slate-600">
                            {item.courseTitle}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>

            <div className="min-w-0 space-y-4">
              {selected?.kind === "application" ? (
                <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <header className="flex items-start gap-3">
                    <div className="rounded-xl bg-sky-50 p-2 text-sky-800">
                      <FileLock2 aria-hidden="true" className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-semibold text-slate-950">
                        {copy.selectedApplication}
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {selected.institutionName} · {selected.courseTitle}
                      </p>
                    </div>
                  </header>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                    <p className="font-medium text-slate-900">
                      {copy.customerAuthorization}:{" "}
                      {
                        copy.authorizationStatuses[
                          selected.customerAuthorization
                        ]
                      }
                    </p>
                    {selected.customerAuthorization === "active" ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {copy.requestCounts(
                          selected.openRequestCount,
                          selected.responseReceivedCount
                        )}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {copy.consentRequired}
                      </p>
                    )}
                  </div>
                  <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-950">
                    {selected.customerAuthorization !== "active"
                      ? copy.consentRequired
                      : selected.openRequestCount > 0
                        ? copy.waitingCustomer
                        : selected.responseReceivedCount > 0
                          ? copy.responseReceived
                          : locale === "zh-CN"
                            ? "准备并确认一项行政请求。"
                            : "Prepare and confirm an administrative request."}
                  </p>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-xs font-medium text-slate-500">
                        {copy.institution}
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-slate-900">
                        {selected.institutionName}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-xs font-medium text-slate-500">
                        {copy.course}
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-slate-900">
                        {selected.courseTitle}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-xs font-medium text-slate-500">
                        {copy.intake}
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-slate-900">
                        {selected.intakeLabel ?? "—"}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-xs font-medium text-slate-500">
                        {copy.applicationStatus}
                      </dt>
                      <dd className="mt-1 text-sm text-slate-900">
                        {applicationStatusLabel(
                          copy,
                          selected.applicationStatus
                        )}
                      </dd>
                    </div>
                  </dl>
                  {selected.missingInformation.length ? (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                      {copy.intakeMissing}
                    </p>
                  ) : null}
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                    {copy.sourceStatus}:{" "}
                    {sourceLabel(copy, selected.sourceStatus)}.{" "}
                    {copy.sourceUnverified}{" "}
                    {selected.applicationStatus === "package_prepared"
                      ? copy.packagePreparedRecorded
                      : ""}
                  </p>
                  <details className="rounded-xl border border-slate-200 p-3">
                    <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900">
                      <AlertTriangle
                        aria-hidden="true"
                        className="size-4 text-amber-700"
                      />
                      {copy.unavailableTitle}
                    </summary>
                    <ul className="mt-2 grid gap-2 text-xs leading-5 text-slate-600 sm:grid-cols-2">
                      <li>{copy.documentsUnavailable}</li>
                      <li>{copy.factsUnavailable}</li>
                      <li>{copy.packageUnavailable}</li>
                      <li>{copy.sourcesUnavailable}</li>
                      <li>{copy.conflictsUnavailable}</li>
                      <li>{copy.messagesUnavailable}</li>
                      <li>{copy.externalStatusUnavailable}</li>
                    </ul>
                  </details>
                  <section
                    className="space-y-3 rounded-xl border border-sky-200 p-3"
                    data-testid="staff-preparation-requests"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-950">
                        {copy.preparationTitle}
                      </h3>
                      <button
                        className="rounded-lg border border-sky-700 px-3 py-2 text-xs font-semibold text-sky-900 disabled:opacity-50"
                        disabled={
                          !mayChangeAssignment ||
                          preparation?.consent !== "active"
                        }
                        onClick={suggestRequest}
                        type="button"
                      >
                        {preparationBusy
                          ? copy.generatingSuggestion
                          : copy.suggestRequest}
                      </button>
                    </div>
                    {preparation === null ? (
                      <p
                        aria-live="polite"
                        className="text-xs leading-5 text-slate-600"
                      >
                        {preparationLoading
                          ? copy.preparationLoading
                          : copy.preparationUnavailable}
                      </p>
                    ) : preparation.consent === "active" ? (
                      preparation.requests.length ? (
                        <ul className="space-y-2">
                          {preparation.requests.map((request) => (
                            <li
                              className="rounded-lg bg-slate-50 p-3 text-sm"
                              key={request.requestId}
                            >
                              <p className="font-medium text-slate-900">
                                {copy.requestCategories[request.category]} ·{" "}
                                {request.status === "open"
                                  ? copy.waitingCustomer
                                  : copy.responseReceived}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-slate-700">
                                {request.requestText}
                              </p>
                              {request.responseText ? (
                                <div className="mt-2 border-t border-slate-200 pt-2">
                                  <p className="text-xs font-semibold text-amber-900">
                                    {copy.customerResponse} ·{" "}
                                    {copy.responseUnverified}
                                  </p>
                                  <p className="mt-1 whitespace-pre-wrap text-slate-700">
                                    {request.responseText}
                                  </p>
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-600">
                          {copy.noRequests}
                        </p>
                      )
                    ) : (
                      <p className="text-xs leading-5 text-slate-600">
                        {copy.consentRequired}
                      </p>
                    )}
                    {suggestion ? (
                      <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3">
                        <p className="text-xs font-semibold text-violet-950">
                          {copy.requestCategories[suggestion.category]} ·{" "}
                          {suggestion.source === "ai"
                            ? copy.aiSuggested
                            : copy.deterministicSuggested}
                        </p>
                        <label className="grid gap-1 text-xs font-medium text-slate-700">
                          {copy.requestText}
                          <textarea
                            className="min-h-28 rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal"
                            maxLength={1600}
                            onChange={(event) =>
                              setRequestText(event.target.value)
                            }
                            value={requestText}
                          />
                        </label>
                        <p className="text-xs leading-5 text-slate-600">
                          {copy.humanConfirmNotice}
                        </p>
                        <button
                          className="text-xs font-semibold underline"
                          onClick={() => {
                            setSuggestion(null);
                            setRequestText("");
                          }}
                          type="button"
                        >
                          {locale === "zh-CN"
                            ? "放弃此草稿"
                            : "Discard this draft"}
                        </button>
                        <button
                          className="rounded-lg bg-sky-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                          disabled={
                            preparationBusy ||
                            preparation?.consent !== "active" ||
                            !requestText.trim()
                          }
                          onClick={confirmRequest}
                          type="button"
                        >
                          {preparationBusy
                            ? copy.creatingRequest
                            : copy.confirmRequest}
                        </button>
                      </div>
                    ) : null}
                    <button
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"
                      onClick={copyReviewSummary}
                      type="button"
                    >
                      <ClipboardCopy aria-hidden="true" className="size-3.5" />
                      {copied ? copy.summaryCopied : copy.copyReviewSummary}
                    </button>
                  </section>
                </article>
              ) : selected?.kind === "restricted" ? (
                <article className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                  <h2 className="font-semibold">
                    {copy.laneLabels.requires_escalation}
                  </h2>
                  <p className="mt-2 leading-6">
                    {copy.escalationReasons[selected.reason]}
                  </p>
                </article>
              ) : selected?.kind === "invitation" ? (
                <article className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                  <h2 className="font-semibold text-slate-950">
                    {copy.invitationTitle}
                  </h2>
                  <p className="mt-2">
                    {locale === "zh-CN"
                      ? "请先接受任务以查看授权的申请信息。"
                      : "Accept the assignment to view its authorized application details."}
                  </p>
                </article>
              ) : (
                <article className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                  {copy.empty}
                </article>
              )}

              <section className="space-y-3 rounded-2xl border border-violet-200 bg-white p-4 sm:p-5">
                <header className="flex items-center gap-2">
                  <Sparkles
                    aria-hidden="true"
                    className="size-4 text-violet-700"
                  />
                  <h2 className="font-semibold text-slate-950">
                    {copy.draftTitle}
                  </h2>
                </header>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.6fr)_auto]">
                  <label className="grid gap-1 text-xs font-medium text-slate-700">
                    {copy.draftTitle}
                    <select
                      className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                      onChange={(event) =>
                        setDraftKind(
                          event.target.value as StaffCopilotDraftKind
                        )
                      }
                      value={draftKind}
                    >
                      {DRAFT_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {copy.draftKinds[kind]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-medium text-slate-700">
                    {copy.language}
                    <select
                      className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                      onChange={(event) =>
                        setLanguage(event.target.value as StaffCopilotLanguage)
                      }
                      value={language}
                    >
                      <option value="en">{copy.languageOptions.en}</option>
                      <option value="zh-CN">{copy.languageOptions.zhCN}</option>
                      <option value="bilingual">
                        {copy.languageOptions.bilingual}
                      </option>
                    </select>
                  </label>
                  <button
                    className="self-end rounded-lg bg-violet-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-900 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      !mayChangeAssignment || selected?.kind !== "application"
                    }
                    onClick={generateDraft}
                    type="button"
                  >
                    {busy ? copy.generatingDraft : copy.generateDraft}
                  </button>
                </div>
                <p className="text-xs leading-5 text-slate-600">
                  {copy.draftReviewNotice}
                </p>
                {draft ? (
                  <div className="space-y-2">
                    <button
                      className="text-xs font-semibold underline"
                      onClick={() => setDraft(null)}
                      type="button"
                    >
                      {locale === "zh-CN" ? "关闭草稿" : "Close draft"}
                    </button>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-800">
                      {draft}
                    </pre>
                    <button
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      onClick={copyDraft}
                      type="button"
                    >
                      {copied ? (
                        <Check aria-hidden="true" className="size-4" />
                      ) : (
                        <ClipboardCopy aria-hidden="true" className="size-4" />
                      )}
                      {copied ? copy.copied : copy.copyDraft}
                    </button>
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
