"use client";

import { ArrowLeft, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSiteLocale } from "@/components/site-locale-provider";

type RegistryKind = "partner" | "institution" | "representation" | "form";
type Capability =
  | "list"
  | "create_partner"
  | "record_institution"
  | "verify_institution"
  | "record_representation"
  | "verify_representation"
  | "record_form"
  | "approve_form_not_required"
  | "deactivate";
type CapabilityStatus = "available" | "denied" | "unavailable";
type RegistryCapabilities = Record<Capability, CapabilityStatus>;
type RegistryItem = Record<string, unknown> & { id: string };
type RegistryData = {
  capabilities: RegistryCapabilities | null;
  items: Record<RegistryKind, RegistryItem[]>;
  unavailable: RegistryKind[];
};

const kinds: readonly RegistryKind[] = [
  "partner",
  "institution",
  "representation",
  "form",
];
const emptyItems = (): Record<RegistryKind, RegistryItem[]> => ({
  partner: [],
  institution: [],
  representation: [],
  form: [],
});

function isCapabilities(value: unknown): value is RegistryCapabilities {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return [
    "list",
    "create_partner",
    "record_institution",
    "verify_institution",
    "record_representation",
    "verify_representation",
    "record_form",
    "approve_form_not_required",
    "deactivate",
  ].every(
    (key) =>
      record[key] === "available" ||
      record[key] === "denied" ||
      record[key] === "unavailable"
  );
}

function text(item: RegistryItem, key: string): string {
  const value = item[key];
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "—";
}

function errorCopy(code: string | null, chinese: boolean): string {
  const labels: Record<string, readonly [string, string]> = {
    authority_unavailable: [
      "Authorization service unavailable.",
      "授权服务暂不可用。",
    ],
    authority_denied: ["This operation is not authorized.", "此操作未获授权。"],
    identity_unavailable: [
      "A required registry identity is unavailable.",
      "所需登记身份不可用。",
    ],
    revision_conflict: [
      "This record changed. Refresh and review it before retrying.",
      "记录已变更。请刷新并检查后重试。",
    ],
    state_conflict: [
      "The registry state conflicts with this operation.",
      "登记状态与此操作冲突。",
    ],
    idempotency_conflict: [
      "This operation key was already used for different data.",
      "此操作编号已用于不同数据。",
    ],
    limit_exceeded: [
      "The supported registry limit was reached.",
      "已达到登记记录上限。",
    ],
    invalid_request: ["Check the entered fields.", "请检查输入内容。"],
    registry_unavailable: [
      "Registry data is unavailable.",
      "登记数据暂不可用。",
    ],
  };
  const label = code ? labels[code] : undefined;
  return label
    ? label[chinese ? 1 : 0]
    : chinese
      ? "操作失败。"
      : "Operation failed.";
}

export function CommercialRegistryAdmin() {
  const { locale } = useSiteLocale();
  const chinese = locale === "zh-CN";
  const [data, setData] = useState<RegistryData>({
    capabilities: null,
    items: emptyItems(),
    unavailable: [...kinds],
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async (refreshKey = 0) => {
    const capabilityResponse = await fetch(
      "/api/internal/commercial-registry?capabilities=1",
      { cache: "no-store", headers: { Accept: "application/json" } }
    );
    let capabilities: RegistryCapabilities | null = null;
    if (capabilityResponse.ok) {
      const body: unknown = await capabilityResponse.json();
      if (
        typeof body === "object" &&
        body !== null &&
        "capabilities" in body &&
        isCapabilities(body.capabilities)
      ) {
        capabilities = body.capabilities;
      }
    }
    const results = await Promise.all(
      kinds.map(async (kind) => {
        try {
          const response = await fetch(
            `/api/internal/commercial-registry?kind=${kind}`,
            {
              cache: refreshKey === 0 ? "no-store" : "reload",
              headers: { Accept: "application/json" },
            }
          );
          if (!response.ok) {
            return { kind, items: null };
          }
          const body: unknown = await response.json();
          if (
            typeof body !== "object" ||
            body === null ||
            !("items" in body) ||
            !Array.isArray(body.items)
          ) {
            return { kind, items: null };
          }
          const items = body.items.filter(
            (item): item is RegistryItem =>
              typeof item === "object" &&
              item !== null &&
              "id" in item &&
              typeof item.id === "string"
          );
          return { kind, items };
        } catch {
          return { kind, items: null };
        }
      })
    );
    const items = emptyItems();
    const unavailable: RegistryKind[] = [];
    for (const result of results) {
      if (result.items === null) {
        unavailable.push(result.kind);
      } else {
        items[result.kind] = result.items;
      }
    }
    setData({ capabilities, items, unavailable });
    return { items, unavailable };
  }, []);

  useEffect(() => {
    load(refresh).catch(() => {
      setData({
        capabilities: null,
        items: emptyItems(),
        unavailable: [...kinds],
      });
    });
  }, [load, refresh]);

  const allowed = (capability: Capability) =>
    data.capabilities?.[capability] === "available";
  const operationKey = () => `m4-registry-${crypto.randomUUID()}`;
  const save = async (
    payload: Record<string, unknown>,
    readbackKind: RegistryKind
  ) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/internal/commercial-registry", {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const code =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : null;
        setMessage(errorCopy(code, chinese));
        return;
      }
      const refreshed = await load();
      setMessage(
        refreshed.unavailable.includes(readbackKind)
          ? chinese
            ? "已提交保存，但无法读取持久化结果。"
            : "Write accepted, but durable readback is unavailable."
          : chinese
            ? "已保存并重新读取登记记录。"
            : "Saved and read back from the registry."
      );
    } catch {
      setMessage(errorCopy("registry_unavailable", chinese));
    } finally {
      setBusy(false);
    }
  };
  const deactivate = (
    item: RegistryItem,
    entityKind: "partner" | "institution" | "representation"
  ) => {
    const revision = item.revision;
    if (
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    ) {
      setMessage(errorCopy("invalid_request", chinese));
      return;
    }
    return save(
      {
        action: "deactivate",
        entityKind,
        entityId: item.id,
        expectedRevision: revision,
        operationKey: operationKey(),
      },
      entityKind
    );
  };

  const labels: Record<RegistryKind, string> = chinese
    ? {
        partner: "合作机构",
        institution: "学校身份",
        representation: "代表关系",
        form: "学校表格版本",
      }
    : {
        partner: "Partner organizations",
        institution: "Institution identities",
        representation: "Representation records",
        form: "School form versions",
      };
  const cap = (key: Capability) => allowed(key);
  const capUnavailable = !data.capabilities;

  return (
    <main
      className="mx-auto max-w-5xl px-5 py-10 lg:px-8"
      data-testid="commercial-registry-admin"
    >
      <Link
        className="inline-flex items-center gap-2 text-sm font-semibold text-blue-800 hover:underline"
        href="/admin-portal"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {chinese ? "返回管理员门户" : "Back to Admin Portal"}
      </Link>
      <section className="mt-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">
          {chinese ? "商业合作登记维护" : "Commercial registry maintenance"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-700">
          {chinese
            ? "这里只维护经服务器授权的身份元数据。登记不构成合同、专业资格、代表权或外部提交授权。"
            : "This interface maintains only metadata operations authorized by the server. A registry entry is not a contract, professional credential, representation grant, or external-submission authority."}
        </p>
        <p className="mt-2 text-sm leading-6 text-slate-700">
          {chinese
            ? "直接代表与一级代理是不同的已记录渠道。客户希望获得协助并不自动建立代表权或工作人员任务；任务与客户授权需通过各自的现有流程处理。一级代理确认不代表学校已收件。"
            : "Direct representation and first-tier agency are distinct recorded channels. A customer's support preference does not create representation or a staff assignment; assignments and customer consent follow their own existing processes. A first-tier acknowledgement is not school receipt."}
        </p>
        <button
          className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          onClick={() => setRefresh((value) => value + 1)}
          type="button"
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          {chinese ? "刷新登记与授权" : "Refresh registry and authority"}
        </button>
        {capUnavailable ? (
          <output
            aria-live="polite"
            className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"
          >
            {chinese
              ? "服务器未提供可用授权；所有维护操作已禁用。"
              : "The server has not provided available authority; all maintenance actions are disabled."}
          </output>
        ) : null}
        {data.capabilities ? (
          <p
            className="mt-2 text-xs text-slate-600"
            data-testid="commercial-registry-capabilities"
          >
            {chinese ? "服务器授权" : "Server authority"}:{" "}
            {(
              [
                "list",
                "create_partner",
                "record_institution",
                "record_representation",
                "record_form",
                "deactivate",
              ] as const
            )
              .map(
                (key) =>
                  `${key}=${chinese ? ({ available: "可用", denied: "拒绝", unavailable: "不可用" } as const)[data.capabilities?.[key] ?? "unavailable"] : (data.capabilities?.[key] ?? "unavailable")}`
              )
              .join(" · ")}
          </p>
        ) : null}
        {message ? (
          <output
            aria-live="polite"
            className="mt-3 rounded-lg bg-slate-100 p-3 text-sm text-slate-800"
          >
            {message}
          </output>
        ) : null}

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              return save(
                {
                  action: "create_partner",
                  operationKey: operationKey(),
                  kind: form.get("kind"),
                  displayName: form.get("displayName"),
                  legalName: String(form.get("legalName") ?? "").trim() || null,
                },
                "partner"
              );
            }}
          >
            <h2 className="font-semibold">
              {chinese ? "登记合作机构" : "Create partner organization"}
            </h2>
            <select
              aria-label={chinese ? "机构类型" : "Organization kind"}
              className="w-full rounded border p-2 text-sm"
              name="kind"
            >
              <option value="own_organization">
                {chinese ? "本机构" : "Own organization"}
              </option>
              <option value="australian_first_tier">
                {chinese ? "澳洲一级代理" : "Australian first-tier agent"}
              </option>
              <option value="domestic_intake">
                {chinese ? "境内招生活动" : "Domestic intake partner"}
              </option>
            </select>
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={200}
              name="displayName"
              placeholder={chinese ? "显示名称" : "Display name"}
              required
            />
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={200}
              name="legalName"
              placeholder={
                chinese ? "法定名称（可选）" : "Legal name (optional)"
              }
            />
            <button
              className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300"
              disabled={!cap("create_partner") || busy}
              type="submit"
            >
              {chinese ? "创建元数据" : "Create metadata"}
            </button>
          </form>

          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              return save(
                {
                  action: "record_institution",
                  operationKey: operationKey(),
                  sourceInstitutionId: form.get("sourceInstitutionId"),
                  displayName: form.get("displayName"),
                  evidenceReference: form.get("evidenceReference"),
                },
                "institution"
              );
            }}
          >
            <h2 className="font-semibold">
              {chinese ? "登记学校身份" : "Record institution identity"}
            </h2>
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={128}
              name="sourceInstitutionId"
              placeholder={chinese ? "来源机构编号" : "Source institution ID"}
              required
            />
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={200}
              name="displayName"
              placeholder={chinese ? "显示名称" : "Display name"}
              required
            />
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={256}
              name="evidenceReference"
              placeholder={
                chinese ? "核实依据编号" : "Verification evidence reference"
              }
              required
            />
            <button
              className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300"
              disabled={
                !cap("record_institution") || !cap("verify_institution") || busy
              }
              type="submit"
            >
              {chinese ? "记录学校元数据" : "Record institution metadata"}
            </button>
          </form>

          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const optionalDate = (value: FormDataEntryValue | null) =>
                value ? new Date(String(value)).toISOString() : null;
              const verification = String(form.get("verification"));
              return save(
                {
                  action: "record_representation",
                  operationKey: operationKey(),
                  institutionId: form.get("institutionId"),
                  organizationId: form.get("organizationId"),
                  channel: form.get("channel"),
                  evidenceReference: form.get("evidenceReference"),
                  verification,
                  validFrom: optionalDate(form.get("validFrom")),
                  validUntil: optionalDate(form.get("validUntil")),
                },
                "representation"
              );
            }}
          >
            <h2 className="font-semibold">
              {chinese ? "登记代表关系" : "Record representation relationship"}
            </h2>
            <select
              aria-label={chinese ? "学校身份" : "Institution identity"}
              className="w-full rounded border p-2 text-sm"
              name="institutionId"
              required
            >
              <option value="">
                {chinese ? "选择学校身份" : "Select institution"}
              </option>
              {data.items.institution.map((item) => (
                <option key={item.id} value={item.id}>
                  {text(item, "displayName")} · {text(item, "status")}
                </option>
              ))}
            </select>
            <select
              aria-label={chinese ? "合作机构" : "Partner organization"}
              className="w-full rounded border p-2 text-sm"
              name="organizationId"
              required
            >
              <option value="">
                {chinese ? "选择合作机构" : "Select organization"}
              </option>
              {data.items.partner
                .filter((item) => item.status === "active")
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {text(item, "displayName")} · {text(item, "kind")}
                  </option>
                ))}
            </select>
            <select
              aria-label={chinese ? "渠道" : "Channel"}
              className="w-full rounded border p-2 text-sm"
              name="channel"
            >
              <option value="managed_direct">
                {chinese ? "直接代表" : "Managed direct"}
              </option>
              <option value="managed_first_tier">
                {chinese ? "一级代理" : "Managed first-tier"}
              </option>
            </select>
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={256}
              name="evidenceReference"
              placeholder={chinese ? "依据编号" : "Evidence reference"}
              required
            />
            <select
              aria-label={chinese ? "核验状态" : "Verification state"}
              className="w-full rounded border p-2 text-sm"
              name="verification"
            >
              <option value="operator_recorded">
                {chinese
                  ? "操作员记录（未核验）"
                  : "Operator recorded (unverified)"}
              </option>
              {cap("verify_representation") ? (
                <option value="authority_verified">
                  {chinese ? "授权核验" : "Authority verified"}
                </option>
              ) : null}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label={chinese ? "有效起始日" : "Valid from"}
                className="min-w-0 rounded border p-2 text-sm"
                name="validFrom"
                type="date"
              />
              <input
                aria-label={chinese ? "有效截止日" : "Valid until"}
                className="min-w-0 rounded border p-2 text-sm"
                name="validUntil"
                type="date"
              />
            </div>
            <button
              className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300"
              disabled={!cap("record_representation") || busy}
              type="submit"
            >
              {chinese ? "记录代表关系" : "Record relationship"}
            </button>
          </form>

          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const optionalDate = (value: FormDataEntryValue | null) =>
                value ? new Date(String(value)).toISOString() : null;
              const applicability = String(form.get("applicability"));
              return save(
                {
                  action: "record_form",
                  operationKey: operationKey(),
                  representationId: form.get("representationId"),
                  version: Number(form.get("version")),
                  applicability,
                  accessClass: form.get("accessClass"),
                  sourceReference: form.get("sourceReference"),
                  validFrom: optionalDate(form.get("validFrom")),
                  validUntil: optionalDate(form.get("validUntil")),
                },
                "form"
              );
            }}
          >
            <h2 className="font-semibold">
              {chinese ? "记录不可变表格版本" : "Record immutable form version"}
            </h2>
            <select
              aria-label={chinese ? "代表关系" : "Representation relationship"}
              className="w-full rounded border p-2 text-sm"
              name="representationId"
              required
            >
              <option value="">
                {chinese ? "选择代表关系" : "Select representation"}
              </option>
              {data.items.representation
                .filter((item) => item.status === "active")
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {text(item, "channel")} · {text(item, "id")}
                  </option>
                ))}
            </select>
            <input
              className="w-full rounded border p-2 text-sm"
              min={1}
              name="version"
              placeholder={chinese ? "版本" : "Version"}
              required
              step={1}
              type="number"
            />
            <select
              aria-label={chinese ? "适用性" : "Applicability"}
              className="w-full rounded border p-2 text-sm"
              name="applicability"
            >
              <option value="required">{chinese ? "需要" : "Required"}</option>
              <option value="unknown">{chinese ? "未知" : "Unknown"}</option>
              {cap("approve_form_not_required") ? (
                <option value="not_required">
                  {chinese ? "不需要（须授权）" : "Not required (authorized)"}
                </option>
              ) : null}
            </select>
            <select
              aria-label={chinese ? "访问类别" : "Access class"}
              className="w-full rounded border p-2 text-sm"
              name="accessClass"
            >
              <option value="public">
                {chinese ? "公开元数据" : "Public metadata"}
              </option>
              <option value="channel_restricted">
                {chinese ? "渠道受限" : "Channel restricted"}
              </option>
            </select>
            <input
              className="w-full rounded border p-2 text-sm"
              maxLength={256}
              name="sourceReference"
              placeholder={
                chinese
                  ? "来源编号（不上传文件）"
                  : "Source reference (no file upload)"
              }
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label={chinese ? "有效起始日" : "Valid from"}
                className="min-w-0 rounded border p-2 text-sm"
                name="validFrom"
                type="date"
              />
              <input
                aria-label={chinese ? "有效截止日" : "Valid until"}
                className="min-w-0 rounded border p-2 text-sm"
                name="validUntil"
                type="date"
              />
            </div>
            <button
              className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300"
              disabled={!cap("record_form") || busy}
              type="submit"
            >
              {chinese ? "记录表格版本" : "Record form version"}
            </button>
          </form>
        </div>

        <h2 className="mt-8 text-lg font-semibold">
          {chinese
            ? "当前授权可读取的记录"
            : "Records currently authorized for reading"}
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {kinds.map((kind) => (
            <li
              className="rounded-xl border border-slate-200 bg-slate-50 p-4"
              key={kind}
            >
              <h3 className="text-sm font-semibold text-slate-900">
                {labels[kind]}
              </h3>
              {data.unavailable.includes(kind) ? (
                <p className="mt-1 text-sm text-slate-700">
                  {chinese
                    ? "读取未授权或不可用。"
                    : "Read authority is denied or unavailable."}
                </p>
              ) : data.items[kind].length === 0 ? (
                <p className="mt-1 text-sm text-slate-700">
                  {chinese ? "没有记录。" : "No records."}
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {data.items[kind].map((item) => (
                    <li
                      className="rounded border bg-white p-2 text-xs"
                      key={item.id}
                    >
                      <p className="font-medium text-slate-900">
                        {text(item, "displayName")} · {text(item, "kind")}
                      </p>
                      <p className="break-all text-slate-600">
                        {item.id} · {text(item, "status")} · r
                        {text(item, "revision")}
                      </p>
                      {kind === "representation" ? (
                        <p className="text-slate-600">
                          {text(item, "channel")} · {text(item, "verification")}{" "}
                          · {text(item, "validUntil")}
                        </p>
                      ) : null}
                      {kind === "form" ? (
                        <p className="text-slate-600">
                          v{text(item, "version")} ·{" "}
                          {text(item, "applicability")} ·{" "}
                          {text(item, "availability")} ·{" "}
                          {text(item, "accessClass")}
                        </p>
                      ) : null}
                      {kind === "partner" ||
                      kind === "institution" ||
                      kind === "representation" ? (
                        item.status === "active" ? (
                          <button
                            className="mt-2 rounded border border-rose-300 px-2 py-1 text-rose-800 disabled:opacity-50"
                            disabled={!cap("deactivate") || busy}
                            onClick={() => deactivate(item, kind)}
                            type="button"
                          >
                            {chinese ? "停用" : "Deactivate"}
                          </button>
                        ) : null
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-5 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          {chinese
            ? "替换时请先创建新的独立元数据版本，再按当前修订号停用旧记录。表格版本不可覆盖或停用。代表关系、表格元数据及人工记录不会创建专业资格、合同、核验或外部操作授权。"
            : "To replace a record, create a new metadata record first, then deactivate the old record using its current revision. Form versions are immutable and cannot be overwritten or deactivated. Registry metadata and human-entered records do not create professional credentials, contracts, verification, or external-operation authority."}
        </p>
      </section>
    </main>
  );
}
