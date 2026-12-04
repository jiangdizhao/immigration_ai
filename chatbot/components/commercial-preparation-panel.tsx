"use client";

import { useCallback, useEffect, useState } from "react";
import type { CommercialPreparationCustomerView } from "@/lib/school-commercial/preparation/contracts";
import { customerCollaborationState } from "@/lib/school-commercial/preparation/presentation";
import type { WorkspaceCopy } from "@/lib/workspace-copy";

type Copy = WorkspaceCopy["commercialPreparation"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function CommercialPreparationPanel({
  projectId,
  schoolApplicationId,
  copy,
  locale = "en",
  pendingStaff = false,
  onSaved,
}: {
  projectId: string;
  schoolApplicationId: string;
  copy: Copy;
  locale?: string;
  pendingStaff?: boolean;
  onSaved?: () => void;
}) {
  const [view, setView] = useState<CommercialPreparationCustomerView | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [aiContextAllowed, setAiContextAllowed] = useState(false);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const url = `/api/projects/${encodeURIComponent(projectId)}/schools/${encodeURIComponent(schoolApplicationId)}/commercial-preparation`;
  const reload = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      const body: unknown = await response.json();
      if (!response.ok || !isRecord(body) || !isRecord(body.preparation)) {
        setView(null);
        setError(true);
        return;
      }
      const next =
        body.preparation as unknown as CommercialPreparationCustomerView;
      setView(next);
      setAiContextAllowed(next.aiContextAllowed);
      return next;
    } catch {
      setView(null);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload]);

  const post = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    setError(false);
    setNotice(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(true);
        return;
      }
      const current = await reload();
      const verified =
        current &&
        ((body.action === "grant_consent" &&
          current.consent === "active" &&
          current.assignment?.assignmentId === body.assignmentId) ||
          (body.action === "withdraw_consent" &&
            current.consent === "withdrawn") ||
          (body.action === "respond" &&
            current.requests.some(
              (request) =>
                request.requestId === body.requestId &&
                request.status === "response_received"
            )));
      if (verified) {
        setNotice(success);
        onSaved?.();
      } else {
        setNotice(
          locale.startsWith("zh")
            ? "操作已受理。请刷新协作状态，确认结果后再继续。"
            : "The request was acknowledged. Refresh collaboration status before trying again."
        );
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !view) {
    return (
      <section
        aria-busy="true"
        className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
      >
        {copy.loading}
      </section>
    );
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-sky-200 bg-white p-4"
      data-testid="commercial-preparation-panel"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-950">{copy.title}</h3>
        <button
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
          disabled={busy || loading}
          onClick={() => reload().catch(() => undefined)}
          type="button"
        >
          {copy.retry}
        </button>
      </header>
      <details className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">
        <summary className="cursor-pointer font-semibold">
          {locale.startsWith("zh")
            ? "查看协作范围"
            : "Review collaboration scope"}
        </summary>
        <p className="mt-2">{copy.notice}</p>
      </details>
      {error || !view ? (
        <p
          className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900"
          role="alert"
        >
          {copy.unavailable}
        </p>
      ) : (
        <>
          {view.assignment ? (
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <p>
                <span className="font-semibold">{copy.assignedWorker}:</span>{" "}
                {view.assignment.workerLabel}
              </p>
              <p>
                <span className="font-semibold">
                  {(() => {
                    const state = customerCollaborationState(view);
                    if (state === "response_required") {
                      return locale.startsWith("zh")
                        ? "需要您补充信息"
                        : "Your response is needed";
                    }
                    if (state === "consent_required") {
                      return locale.startsWith("zh")
                        ? "需要您的授权"
                        : "Your consent is required";
                    }
                    if (state === "assignment_unavailable") {
                      return copy.assignmentUnavailable;
                    }
                    return copy.consentStatus[view.consent];
                  })()}.
                </span>
              </p>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              {pendingStaff
                ? locale.startsWith("zh")
                  ? "正在等待指定员工接受分配。您可同时继续准备申请。"
                  : "Waiting for the assigned worker to accept. You can continue preparing the application."
                : copy.noAssignment}
            </p>
          )}

          {view.canGrantConsent && view.consent !== "active" ? (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3">
              <label className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  checked={aiContextAllowed}
                  className="mt-1"
                  onChange={(event) =>
                    setAiContextAllowed(event.target.checked)
                  }
                  type="checkbox"
                />
                <span>
                  {copy.aiContextConsent}
                  <span className="mt-1 block text-xs leading-5 text-slate-600">
                    {copy.aiContextExplanation}
                  </span>
                </span>
              </label>
              <button
                className="min-h-10 rounded-lg bg-sky-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={busy}
                onClick={() =>
                  view.assignment &&
                  post(
                    {
                      action: "grant_consent",
                      assignmentId: view.assignment.assignmentId,
                      expectedTargetRevision: view.assignment.targetRevision,
                      aiContextAllowed,
                      operationKey: crypto.randomUUID(),
                    },
                    copy.saved
                  )
                }
                type="button"
              >
                {copy.grantConsent}
              </button>
            </div>
          ) : null}

          {view.consent === "active" &&
          view.consentId &&
          view.consentRevision ? (
            <button
              className="min-h-10 rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-900 disabled:opacity-50"
              disabled={busy}
              onClick={() =>
                post(
                  {
                    action: "withdraw_consent",
                    consentId: view.consentId,
                    expectedConsentRevision: view.consentRevision,
                    operationKey: crypto.randomUUID(),
                  },
                  copy.saved
                )
              }
              type="button"
            >
              {copy.withdrawConsent}
            </button>
          ) : view.assignment && !view.canGrantConsent ? (
            <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              {copy.assignmentUnavailable}
            </p>
          ) : null}

          <div className="space-y-2 border-t border-slate-200 pt-3">
            <h4 className="text-sm font-semibold text-slate-950">
              {copy.requestHistory}
            </h4>
            {view.historyTruncated ? (
              <p className="text-xs text-slate-600">{copy.historyTruncated}</p>
            ) : null}
            {view.requests.length === 0 ? (
              <p className="text-xs text-slate-600">{copy.noRequests}</p>
            ) : (
              <ul className="space-y-2">
                {view.requests.map((request) => (
                  <li
                    className="space-y-2 rounded-lg border border-slate-200 p-3"
                    key={request.requestId}
                  >
                    <p className="text-xs font-semibold text-slate-800">
                      {copy.requestCategories[request.category]} ·{" "}
                      {request.status === "open"
                        ? request.canRespond
                          ? copy.requestOpen
                          : copy.requestAuthorizationEnded
                        : copy.responseReceived}
                    </p>
                    <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800">
                      {request.requestText}
                    </p>
                    {request.responseText ? (
                      <div className="border-t border-slate-100 pt-2">
                        <p className="text-xs font-semibold text-slate-800">
                          {copy.responseLabel} · {copy.responseUnverified}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                          {request.responseText}
                        </p>
                      </div>
                    ) : request.canRespond ? (
                      <div className="space-y-2 border-t border-slate-100 pt-2">
                        <label className="grid gap-1 text-xs font-medium text-slate-700">
                          {copy.responseLabel}
                          <textarea
                            className="min-h-24 rounded-lg border border-slate-300 p-2 text-sm font-normal"
                            maxLength={2000}
                            onChange={(event) =>
                              setResponses((current) => ({
                                ...current,
                                [request.requestId]: event.target.value,
                              }))
                            }
                            placeholder={copy.responsePlaceholder}
                            value={responses[request.requestId] ?? ""}
                          />
                        </label>
                        <button
                          className="rounded-lg bg-sky-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                          disabled={
                            busy || !(responses[request.requestId] ?? "").trim()
                          }
                          onClick={() =>
                            post(
                              {
                                action: "respond",
                                requestId: request.requestId,
                                responseText: responses[request.requestId],
                                operationKey: crypto.randomUUID(),
                              },
                              copy.responseSaved
                            )
                          }
                          type="button"
                        >
                          {busy ? copy.submitting : copy.submitResponse}
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {notice ? (
            <output
              aria-live="polite"
              className="block rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"
            >
              {notice}
            </output>
          ) : null}
        </>
      )}
    </section>
  );
}
