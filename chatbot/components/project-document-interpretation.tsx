"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  canReviewInterpretationField,
  DOCUMENT_INTERPRETATION_NOTICE,
  type DocumentInterpretation,
  documentInterpretationSchema,
  type InterpretationReview,
  interpretationDocumentLabels,
  interpretationFieldLabels,
  interpretationReview,
} from "@/lib/project-documents/interpretation";

export function ProjectDocumentInterpretation({
  endpoint,
  versionId,
  runId,
  locale,
  noticeVersion,
  onOpenText,
}: {
  endpoint: string;
  versionId: string;
  runId: string;
  locale: string;
  noticeVersion?: string;
  onOpenText: () => void;
}) {
  const zh = locale.startsWith("zh");
  const label = (en: string, cn: string) => (zh ? cn : en);
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [proposal, setProposal] = useState<DocumentInterpretation | null>(null);
  const [review, setReview] = useState<InterpretationReview>([]);
  const [revision, setRevision] = useState(0);

  async function request(method: "GET" | "POST" | "PATCH") {
    setBusy(true);
    setStatus(null);
    const target = { versionId, runId };
    try {
      const response = await fetch(
        method === "GET"
          ? `${endpoint}?${new URLSearchParams(target)}`
          : endpoint,
        {
          method,
          cache: "no-store",
          ...(method === "GET"
            ? {}
            : {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                  method === "POST"
                    ? {
                        ...target,
                        consent: noticeVersion
                          ? `${DOCUMENT_INTERPRETATION_NOTICE}:${noticeVersion}`
                          : DOCUMENT_INTERPRETATION_NOTICE,
                      }
                    : { ...target, review: { entries: review, revision } }
                ),
              }),
        }
      );
      const result = await response.json();
      if (!response.ok) {
        setStatus(response.status === 409 ? "conflict" : "unavailable");
        setProposal(null);
        return;
      }
      const parsed = documentInterpretationSchema.safeParse(result.proposal);
      setStatus(parsed.success && method === "PATCH" ? "saved" : result.status);
      setProposal(parsed.success ? parsed.data : null);
      setReview(interpretationReview.safeParse(result.review).data ?? []);
      setRevision(
        Number.isSafeInteger(result.reviewRevision) ? result.reviewRevision : 0
      );
    } catch {
      setStatus("unavailable");
      setProposal(null);
    } finally {
      setBusy(false);
      if (method === "POST") {
        setConsent(false);
      }
    }
  }

  function changeEntry(entry: InterpretationReview[number]) {
    setReview((current) => [
      ...current.filter((value) => value.index !== entry.index),
      entry,
    ]);
    setStatus(null);
  }

  return (
    <div
      className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
      data-testid={`project-document-interpretation-${versionId}`}
    >
      <Button
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) {
            request("GET").catch(() => undefined);
          }
        }}
        type="button"
        variant="outline"
      >
        {label("Review document with AI", "用 AI 解读并核对文件")}
      </Button>
      {open ? (
        <>
          {busy ? (
            <output className="block">
              {label("Reading the selected document…", "正在处理所选文件…")}
            </output>
          ) : null}
          {status === "saved" ? (
            <output className="block">
              {label("Your document review was saved.", "文件核对结果已保存。")}
            </output>
          ) : null}
          {status === "conflict" ||
          status === "pending" ||
          status === "unavailable" ? (
            <div>
              <output className="block">
                {status === "conflict"
                  ? label(
                      "The review changed elsewhere. Reload it before editing again.",
                      "核对结果已在其他位置修改。请重新加载后再编辑。"
                    )
                  : status === "pending"
                    ? label(
                        "An interpretation is in progress. Check its result shortly.",
                        "正在解读。稍后可查看结果。"
                      )
                    : label(
                        "AI interpretation is unavailable for this file. You can still inspect the extracted text.",
                        "此文件暂无法使用 AI 解读。您仍可查看提取的文字。"
                      )}
              </output>
              <Button
                disabled={busy}
                onClick={() => request("GET").catch(() => undefined)}
                type="button"
                variant="outline"
              >
                {label("Refresh result", "刷新结果")}
              </Button>
            </div>
          ) : null}
          {!proposal &&
          (status === "not_started" ||
            status === "failed" ||
            status === "pending") ? (
            <div className="space-y-2">
              {status === "failed" ? (
                <output className="block">
                  {label(
                    "The previous interpretation failed. You can try again or use the extracted text.",
                    "上次解读未完成。您可以重试或查看提取的文字。"
                  )}
                </output>
              ) : null}
              <label className="flex items-start gap-2 text-sm">
                <input
                  checked={consent}
                  disabled={busy}
                  onChange={(event) => setConsent(event.target.checked)}
                  type="checkbox"
                />
                {noticeVersion
                  ? label(
                      "I authorize sending the extracted text from this file version to the AI provider for interpretation. This test is for synthetic files only.",
                      "我授权将此文件版本中提取的文字发送给 AI 服务商进行解读。本测试仅限模拟文件。"
                    )
                  : label(
                      "I authorize AI processing of the extracted text from this file version. Use synthetic materials in this local workspace.",
                      "我授权 AI 处理此文件版本的提取文字。此本地工作区仅使用模拟材料。"
                    )}
              </label>
              <Button
                disabled={!consent || busy}
                onClick={() => request("POST").catch(() => undefined)}
                type="button"
              >
                {label("Interpret this file", "解读此文件")}
              </Button>
            </div>
          ) : null}
          {status === "no_text" ? (
            <p>
              {label(
                "There is no supported native text to interpret. You can still use the original file where available.",
                "没有可解读的原生文字。在支持的流程中仍可使用原文件。"
              )}
            </p>
          ) : null}
          {proposal ? (
            <div className="space-y-3">
              <h5 className="font-semibold">
                {
                  interpretationDocumentLabels[proposal.documentType][
                    zh ? 1 : 0
                  ]
                }
              </h5>
              <p className="text-sm">
                {label(
                  "Review these unverified suggestions before using them. Confirm who the document describes and correct any errors.",
                  "请在使用前核对此处未经核实的建议，确认文件描述的是谁，并修正错误。"
                )}
              </p>
              {proposal.subject === "other_or_unclear" ||
              proposal.truncated ||
              proposal.uncertainFields.length > 0 ? (
                <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">
                  {proposal.subject === "other_or_unclear"
                    ? label(
                        "The subject could not be identified. ",
                        "无法确定文件涉及的人员。"
                      )
                    : null}
                  {proposal.truncated
                    ? label(
                        "Only the beginning of the available text was processed. ",
                        "仅解读了可用文字的前半部分。"
                      )
                    : null}
                  {proposal.uncertainFields.length
                    ? label("Check: ", "待核对：") +
                      proposal.uncertainFields
                        .map(
                          (key) => interpretationFieldLabels[key][zh ? 1 : 0]
                        )
                        .join(zh ? "、" : ", ")
                    : null}
                </p>
              ) : null}
              {proposal.fields.length === 0 ? (
                <p>
                  {label(
                    "No supported fields could be linked to the source text.",
                    "未找到可追溯到原文的支持字段。"
                  )}
                </p>
              ) : null}
              <Button onClick={onOpenText} type="button" variant="outline">
                {label("Open extracted source text", "打开提取的原文")}
              </Button>
              {proposal.fields.map((field, index) => {
                if (!canReviewInterpretationField(proposal, field.key)) {
                  return null;
                }
                const entry = review.find((value) => value.index === index);
                const value =
                  entry?.decision === "accept" ? entry.value : field.value;
                return (
                  <fieldset
                    className="space-y-2 rounded border bg-white p-2"
                    key={JSON.stringify([
                      field.key,
                      field.value,
                      field.sources,
                    ])}
                  >
                    <legend className="px-1 font-medium">
                      {interpretationFieldLabels[field.key][zh ? 1 : 0]}
                    </legend>
                    <label className="block text-sm">
                      {label("Value to review", "待核对的值")}
                      <input
                        className="mt-1 w-full rounded border px-2 py-1"
                        disabled={busy || entry?.decision === "reject"}
                        maxLength={350}
                        onChange={(event) =>
                          changeEntry({
                            index,
                            decision: "accept",
                            value: event.target.value,
                          })
                        }
                        value={value}
                      />
                    </label>
                    <label className="block text-sm">
                      {label("Review decision", "核对决定")}
                      <select
                        className="ml-2 rounded border p-1"
                        disabled={busy}
                        onChange={(event) => {
                          if (event.target.value === "accept") {
                            changeEntry({ index, decision: "accept", value });
                          } else if (event.target.value === "reject") {
                            changeEntry({ index, decision: "reject" });
                          } else {
                            setReview((current) =>
                              current.filter((item) => item.index !== index)
                            );
                            setStatus(null);
                          }
                        }}
                        value={entry?.decision ?? ""}
                      >
                        <option value="">{label("Pending", "待核对")}</option>
                        <option value="accept">
                          {label(
                            "Use as my reported information",
                            "作为我申报的资料"
                          )}
                        </option>
                        <option value="reject">
                          {label("Exclude", "排除")}
                        </option>
                      </select>
                    </label>
                    <details className="text-sm">
                      <summary className="cursor-pointer">
                        {label("Supporting text", "支持原文")}
                      </summary>
                      <ul className="space-y-1 pt-1">
                        {field.sources.map((source) => (
                          <li key={`${source.ordinal}:${source.quote}`}>
                            <strong>
                              {label("Section", "段落")} {source.ordinal}
                            </strong>{" "}
                            · {source.quote}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </fieldset>
                );
              })}
              {proposal.fields.length > 0 ? (
                <Button
                  disabled={
                    busy || !interpretationReview.safeParse(review).success
                  }
                  onClick={() => request("PATCH").catch(() => undefined)}
                  type="button"
                >
                  {label("Save my review", "保存核对结果")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
