"use client";

import { useCallback, useState } from "react";
import {
  parseSubmissionAuthorizationView,
  type SubmissionAuthorizationWorkspaceView,
  submissionAuthorizationActionPath,
} from "@/lib/workspace/submission-authorization";
import {
  STAFF_OBSERVATION_STAGES,
  type StaffObservationStage,
  staffObservationRequest,
} from "@/lib/workspace/submission-handoff-admin-model";

type LoadState =
  | { readonly status: "empty" }
  | { readonly status: "loading" }
  | { readonly status: "unavailable"; readonly message: string }
  | {
      readonly status: "ready";
      readonly view: SubmissionAuthorizationWorkspaceView;
    };

const stageLabel: Record<
  StaffObservationStage | "school_outcome",
  readonly [string, string]
> = {
  first_tier_dispatch: [
    "Reported dispatch to first-tier agent",
    "已记录向一级代理发送",
  ],
  first_tier_acknowledgement: [
    "First-tier agent acknowledgement",
    "一级代理确认",
  ],
  school_dispatch: ["Reported dispatch to school", "已记录向学校发送"],
  school_acknowledgement: [
    "Reported school acknowledgement / receipt",
    "已记录学校确认／收件",
  ],
  school_outcome: ["Reported school outcome", "已记录学校结果"],
};

function externalStageLabel(
  stage: string | null | undefined,
  chinese: boolean
) {
  if (!stage) {
    return null;
  }
  return (
    (stageLabel as Record<string, readonly [string, string]>)[stage]?.[
      chinese ? 1 : 0
    ] ?? stage
  );
}

function operationId(kind: string): string {
  return `m4-staff-${kind}-${crypto.randomUUID()}`;
}

function httpError(status: number, chinese: boolean): string {
  if (status === 401) {
    return chinese ? "请重新登录。" : "Sign in again to continue.";
  }
  if (status === 403 || status === 404) {
    return chinese
      ? "未授权或目标不可用。"
      : "Not authorized or target unavailable.";
  }
  if (status === 409) {
    return chinese
      ? "授权、目标或版本已变化；请重新读取。"
      : "Authorization, target, or revision changed; reload before retrying.";
  }
  if (status === 503) {
    return chinese
      ? "权威服务不可用；没有记录任何外部操作。"
      : "Authority is unavailable; no external action was recorded.";
  }
  return chinese
    ? "操作失败；请重新读取状态。"
    : "The action failed; reload the current state.";
}

export function SubmissionHandoffAdmin() {
  const [chinese, setChinese] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [state, setState] = useState<LoadState>({ status: "empty" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const path = useCallback((project: string, target: string) => {
    const query = new URLSearchParams({
      targetId: target,
      targetKind: "managed_school_application",
      view: "staff",
    });
    return `/api/projects/${encodeURIComponent(project)}/submission-authorization?${query}`;
  }, []);

  const load = useCallback(
    async (project = projectId, target = targetId) => {
      if (!project || !target) {
        return false;
      }
      setState({ status: "loading" });
      try {
        const response = await fetch(path(project, target), {
          cache: "no-store",
        });
        if (!response.ok) {
          setState({
            status: "unavailable",
            message: httpError(response.status, chinese),
          });
          return false;
        }
        const view = parseSubmissionAuthorizationView(await response.json());
        if (
          !view?.staffCapabilities ||
          view.projectId !== project ||
          view.targetId !== target
        ) {
          setState({ status: "unavailable", message: httpError(503, chinese) });
          return false;
        }
        setState({ status: "ready", view });
        return true;
      } catch {
        setState({ status: "unavailable", message: httpError(503, chinese) });
        return false;
      }
    },
    [chinese, path, projectId, targetId]
  );

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setMessage(null);
      try {
        const response = await fetch(
          submissionAuthorizationActionPath(projectId),
          {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
            method: "POST",
          }
        );
        if (!response.ok) {
          setMessage(httpError(response.status, chinese));
          await load();
          return;
        }
        const refreshed = await load();
        setMessage(
          refreshed
            ? chinese
              ? "已保存并刷新权威状态与时间线。"
              : "Saved; authoritative state and timeline refreshed."
            : chinese
              ? "操作已接受，但权威状态读取失败。"
              : "The operation was accepted, but authoritative readback failed."
        );
      } catch {
        setMessage(httpError(503, chinese));
      } finally {
        setBusy(false);
      }
    },
    [chinese, load, projectId]
  );

  const ready = state.status === "ready" ? state.view : null;
  const now = new Date().toISOString().slice(0, 16);

  return (
    <section
      className="mt-6 rounded-xl border border-slate-200 bg-white p-5"
      data-testid="submission-handoff-admin"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {chinese
              ? "内部交接与外部事件记录"
              : "Internal handoff and external observations"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {chinese
              ? "仅限服务器授权的当前指派人员。此页面记录人工报告，不会发送、提交或核验任何外部材料。"
              : "Only the server-authorized current assignee can act. This page records human reports; it never sends, submits, or verifies external materials."}
          </p>
        </div>
        <button
          aria-label="Switch language"
          className="rounded border px-3 py-2 text-sm"
          onClick={() => setChinese((value) => !value)}
          type="button"
        >
          {chinese ? "English" : "中文"}
        </button>
      </div>

      <form
        className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          return load();
        }}
      >
        <label className="text-sm">
          {chinese ? "项目编号" : "Project ID"}
          <input
            className="mt-1 w-full rounded border p-2 font-mono text-xs"
            onChange={(event) => setProjectId(event.target.value.trim())}
            required
            value={projectId}
          />
        </label>
        <label className="text-sm">
          {chinese ? "学校申请编号" : "School Application ID"}
          <input
            className="mt-1 w-full rounded border p-2 font-mono text-xs"
            onChange={(event) => setTargetId(event.target.value.trim())}
            required
            value={targetId}
          />
        </label>
        <button
          className="self-end rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={state.status === "loading"}
          type="submit"
        >
          {chinese ? "读取授权状态" : "Load authorized state"}
        </button>
      </form>

      {state.status === "loading" ? (
        <output
          aria-live="polite"
          className="mt-4 block text-sm text-slate-600"
        >
          {chinese ? "正在读取…" : "Loading…"}
        </output>
      ) : null}
      {state.status === "unavailable" ? (
        <output
          aria-live="polite"
          className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-950"
        >
          {state.message}
        </output>
      ) : null}
      {message ? (
        <output
          aria-live="polite"
          className="mt-4 block rounded bg-slate-100 p-3 text-sm"
        >
          {message}
        </output>
      ) : null}

      {ready ? (
        <div
          className="mt-5 space-y-5"
          data-testid="submission-handoff-admin-state"
        >
          <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs">
            <p>
              {chinese ? "当前目标与材料包" : "Current target and package"}:{" "}
              <code>{ready.targetId}</code> ·{" "}
              {ready.currentPackageVersion ?? "—"} ·{" "}
              {ready.currentPackageVersionId ?? "—"}
            </p>
            <p className="mt-1">
              {chinese ? "交接" : "Handoff"}:{" "}
              {ready.handoff?.status ?? (chinese ? "无" : "none")} · r
              {ready.handoff?.revision ?? "—"} ·{" "}
              {ready.handoff?.recipientUserId ?? "—"}
            </p>
            <p className="mt-1 text-slate-600">
              {chinese
                ? "第一层代理确认不会被视为学校收件。所有录入均保留为未核验人工记录。"
                : "A first-tier acknowledgement is never treated as school receipt. All entries remain unverified human reports."}
            </p>
          </div>

          {ready.staffCapabilities?.canAcceptHandoff &&
          ready.handoff?.status === "requested" ? (
            <div className="rounded border p-3">
              <h3 className="font-medium">
                {chinese ? "接受内部交接" : "Accept internal handoff"}
              </h3>
              <button
                className="mt-2 rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
                disabled={busy}
                onClick={() =>
                  send({
                    action: "respond_to_handoff",
                    decision: "accept",
                    expectedRevision: ready.handoff?.revision,
                    handoffId: ready.handoff?.handoffId,
                    operationId: operationId("accept"),
                    targetId: ready.targetId,
                    targetKind: ready.targetKind,
                  })
                }
                type="button"
              >
                {chinese ? "接受交接" : "Accept handoff"}
              </button>
            </div>
          ) : null}

          {ready.staffCapabilities?.canRecordExternalEvidence &&
          ready.handoff?.status === "accepted" &&
          ready.currentPackageVersionId ? (
            <form
              className="grid gap-3 rounded border p-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const stage = String(
                  form.get("stage")
                ) as StaffObservationStage;
                const occurredValue = String(form.get("occurredAt") ?? "");
                const occurredAt = occurredValue
                  ? new Date(occurredValue).toISOString()
                  : new Date().toISOString();
                return send(
                  staffObservationRequest({
                    operationId: operationId(stage),
                    targetId: ready.targetId,
                    targetKind: ready.targetKind,
                    packageVersionId: ready.currentPackageVersionId as string,
                    handoffId: ready.handoff?.handoffId as string,
                    stage,
                    occurredAt,
                    reference:
                      String(form.get("reference") ?? "").trim() || null,
                  })
                );
              }}
            >
              <h3 className="font-medium">
                {chinese
                  ? "记录人工报告的外部事件"
                  : "Record a human-reported external event"}
              </h3>
              <label className="text-sm">
                {chinese ? "事件阶段" : "Event stage"}
                <select className="mt-1 w-full rounded border p-2" name="stage">
                  {STAFF_OBSERVATION_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stageLabel[stage][chinese ? 1 : 0]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  {chinese ? "发生时间" : "Occurrence time"}
                  <input
                    className="mt-1 w-full rounded border p-2"
                    defaultValue={now}
                    name="occurredAt"
                    type="datetime-local"
                  />
                </label>
                <label className="text-sm">
                  {chinese
                    ? "人工依据编号（可选）"
                    : "Human evidence reference (optional)"}
                  <input
                    className="mt-1 w-full rounded border p-2"
                    maxLength={128}
                    name="reference"
                  />
                </label>
              </div>
              <p className="text-xs text-slate-600">
                {chinese
                  ? "来源固定为工作人员记录，核验状态由服务器决定且不会被提升为已核验。"
                  : "Provenance is fixed to staff attestation; the server determines verification and will not promote this to verified."}
              </p>
              <button
                className="justify-self-start rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
                disabled={busy}
                type="submit"
              >
                {chinese ? "记录并刷新" : "Record and refresh"}
              </button>
            </form>
          ) : null}

          <ol
            className="space-y-2"
            data-testid="submission-handoff-admin-timeline"
          >
            {ready.handoffs
              .flatMap((handoff) =>
                handoff.history.map((entry, index) => (
                  <li
                    className="rounded border border-slate-100 p-2 text-xs text-slate-700"
                    key={`${handoff.handoffId}-${index}`}
                  >
                    {entry.at} · {entry.status} · {entry.actorUserId}
                  </li>
                ))
              )
              .concat(
                ready.externalRecords.map((record) => (
                  <li
                    className="rounded border border-slate-100 p-2 text-xs text-slate-700"
                    key={record.recordId}
                  >
                    {record.occurredAt} ·{" "}
                    {externalStageLabel(record.schoolStage, chinese) ??
                      record.kind}{" "}
                    · {record.outcomeCode ?? record.channel ?? ""} ·{" "}
                    {record.provenance} · {record.verification}
                  </li>
                ))
              )}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
